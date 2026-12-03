import type { WizardError } from "../errors";
import { WizardConfigurationError } from "../errors";
import type {
	DeepReadonly,
	ErrorContext,
	TransitionEvent,
	WizardMachineReadonly,
	WizardPlugin,
} from "./types";

/** Reports an isolated hook throw back to the machine (which routes to onError).
 * The optional `phase` lets callers override the default "transition" phase used
 * by `handleError`. Lifecycle hooks (onComplete, onReset, destroy, onInit)
 * pass "lifecycle"; transition hooks leave it undefined (defaults to "transition").
 */
export type PluginErrorReporter = (
	error: unknown,
	phase?: ErrorContext<unknown>["phase"],
) => void;

/**
 * Owns the ordered plugin list and all hook dispatch logic. The machine holds
 * one PluginHost and injects an error reporter for isolated hook throws.
 *
 * Dispatch ordering: registration order, EXCEPT destroyAll which is reverse.
 */
export class PluginHost<TData> {
	private plugins: WizardPlugin<TData>[] = [];
	private destroyed = false;

	constructor(private readonly reportError: PluginErrorReporter) {}

	/** Whether destroyAll() has been called (terminal). */
	get isDestroyed(): boolean {
		return this.destroyed;
	}

	/** Registers a plugin. Throws on duplicate name or after destroyAll(). */
	add(plugin: WizardPlugin<TData>): void {
		if (this.destroyed) {
			throw new WizardConfigurationError(
				`Cannot add plugin "${plugin.name}" after the wizard has been destroyed`,
			);
		}
		if (this.plugins.some((p) => p.name === plugin.name)) {
			throw new WizardConfigurationError(
				`Plugin "${plugin.name}" is already registered`,
			);
		}
		this.plugins.push(plugin);
	}

	/** Removes a plugin by name, calling its destroy() first. No-op if absent. */
	async remove(name: string): Promise<void> {
		const index = this.plugins.findIndex((p) => p.name === name);
		if (index === -1) {
			return;
		}
		const [plugin] = this.plugins.splice(index, 1);
		await this.runIsolated(() => plugin.destroy?.(), "lifecycle");
	}

	/** Ordered (registration-order) snapshot of registered plugins. */
	list(): readonly WizardPlugin<TData>[] {
		return this.plugins;
	}

	/**
	 * Fire-and-forget onInit dispatch; rejections routed to the error reporter.
	 * A plugin that tears the wizard down (or removes a later plugin) from its
	 * `onInit` is the last one initialised.
	 */
	dispatchInit(view: WizardMachineReadonly<TData>): void {
		for (const plugin of [...this.plugins]) {
			if (!plugin.onInit || !this.isLive(plugin)) {
				continue;
			}
			try {
				const result = plugin.onInit(view);
				if (result instanceof Promise) {
					result.catch((err) => this.reportError(err, "lifecycle"));
				}
			} catch (err) {
				this.reportError(err, "lifecycle");
			}
		}
	}

	/** Fire-and-forget onInit for a single (late-added) plugin. */
	dispatchInitOne(
		plugin: WizardPlugin<TData>,
		view: WizardMachineReadonly<TData>,
	): void {
		if (!plugin.onInit) {
			return;
		}
		try {
			const result = plugin.onInit(view);
			if (result instanceof Promise) {
				result.catch((err) => this.reportError(err, "lifecycle"));
			}
		} catch (err) {
			this.reportError(err, "lifecycle");
		}
	}

	/**
	 * Sequentially awaits each beforeTransition. Returns `false` as soon as a
	 * plugin vetoes (stops dispatching further). A THROW propagates to the caller
	 * (navigateToStep rethrows it; runOperation's catch reports it once).
	 *
	 * `isSuperseded` says that the operation this dispatch belongs to is over
	 * (a reset / cancel / restore started a new session while a plugin was
	 * awaited): no further plugin is asked. The caller checks the same thing
	 * and ignores the result.
	 */
	async dispatchBeforeTransition(
		e: TransitionEvent<TData>,
		isSuperseded?: () => boolean,
	): Promise<boolean> {
		for (const plugin of [...this.plugins]) {
			if (isSuperseded?.()) {
				return true;
			}
			if (!plugin.beforeTransition || !this.isLive(plugin)) {
				continue;
			}
			const result = await plugin.beforeTransition(e);
			if (result === false) {
				return false;
			}
		}
		return true;
	}

	/**
	 * Isolated: each throw is reported; remaining plugins still run.
	 *
	 * Once `isSuperseded` says that the operation this dispatch belongs to is
	 * over, no further plugin is told, and a throw of the plugin that was
	 * being awaited is not reported: the error would be delivered against the
	 * state of the session after it.
	 */
	async dispatchAfterTransition(
		e: TransitionEvent<TData>,
		isSuperseded?: () => boolean,
	): Promise<void> {
		for (const plugin of [...this.plugins]) {
			if (isSuperseded?.()) {
				return;
			}
			if (!this.isLive(plugin)) {
				continue;
			}
			try {
				await plugin.afterTransition?.(e);
			} catch (err) {
				if (!isSuperseded?.()) {
					this.reportError(err);
				}
			}
		}
	}

	/**
	 * Isolated onComplete dispatch. Unlike the other async dispatchers, every
	 * live plugin's onComplete is INVOKED SYNCHRONOUSLY, in registration order,
	 * with no await between plugins — so a teardown triggered right after this
	 * call (e.g. `destroy()` from the app's `events.onComplete`) cannot pre-empt
	 * a later plugin. Sync throws and promise rejections are each reported via
	 * the error reporter (phase "lifecycle"); remaining plugins still run. The
	 * returned promise settles once every returned promise has settled and
	 * NEVER rejects.
	 *
	 * `isSuperseded` is asked before every plugin: a plugin whose `onComplete`
	 * ends the session (it resets the wizard) is the last one told.
	 */
	dispatchComplete(
		data: DeepReadonly<TData>,
		isSuperseded?: () => boolean,
	): Promise<void> {
		const pending: Promise<void>[] = [];
		for (const plugin of [...this.plugins]) {
			if (isSuperseded?.()) {
				break;
			}
			if (!plugin.onComplete || !this.isLive(plugin)) {
				continue;
			}
			try {
				const result = plugin.onComplete(data);
				if (result instanceof Promise) {
					pending.push(
						result.then(undefined, (err: unknown) =>
							this.reportError(err, "lifecycle"),
						),
					);
				}
			} catch (err) {
				this.reportError(err, "lifecycle");
			}
		}
		return Promise.all(pending).then(() => undefined);
	}

	/**
	 * Isolated onReset dispatch. Once `isSuperseded` says that the session
	 * this reset began is over as well (a listener or a plugin reset again,
	 * restored or destroyed), no further plugin is told: the reset that
	 * replaced it dispatches its own.
	 */
	async dispatchReset(isSuperseded?: () => boolean): Promise<void> {
		for (const plugin of [...this.plugins]) {
			if (isSuperseded?.()) {
				return;
			}
			if (!this.isLive(plugin)) {
				continue;
			}
			await this.runIsolated(() => plugin.onReset?.(), "lifecycle");
		}
	}

	/**
	 * Isolated onDataChange dispatch (fire-and-forget from the machine). Once
	 * `isSuperseded` says that the session the write was made in is over, no
	 * further plugin is told of it.
	 */
	async dispatchDataChange(
		prev: DeepReadonly<TData>,
		next: DeepReadonly<TData>,
		changedFields: readonly (keyof TData)[],
		isSuperseded?: () => boolean,
	): Promise<void> {
		for (const plugin of [...this.plugins]) {
			if (isSuperseded?.()) {
				return;
			}
			if (!this.isLive(plugin)) {
				continue;
			}
			await this.runIsolated(
				() => plugin.onDataChange?.(prev, next, changedFields),
				"data",
			);
		}
	}

	/**
	 * Isolated onError dispatch. A throw INSIDE a plugin's onError is swallowed
	 * (at most console.error) — never re-routed, to prevent infinite recursion.
	 * Once `isSuperseded` says that the session the error was reported in is
	 * over, no further plugin is told of it.
	 */
	async dispatchError(
		error: WizardError | Error,
		ctx: ErrorContext<TData>,
		isSuperseded?: () => boolean,
	): Promise<void> {
		for (const plugin of [...this.plugins]) {
			if (isSuperseded?.()) {
				return;
			}
			if (!plugin.onError || !this.isLive(plugin)) {
				continue;
			}
			try {
				await plugin.onError(error, ctx);
			} catch (innerError) {
				// Swallow — do NOT re-route through reportError (no recursion).
				console.error(
					`[WizardMachine] plugin "${plugin.name}" onError threw`,
					innerError,
				);
			}
		}
	}

	/** Runs all plugins' destroy() in REVERSE registration order, isolated. No-op after the first call. */
	async destroyAll(): Promise<void> {
		if (this.destroyed) {
			return;
		}
		this.destroyed = true;
		const reversed = [...this.plugins].reverse();
		this.plugins = [];
		for (const plugin of reversed) {
			await this.runIsolated(() => plugin.destroy?.(), "lifecycle");
		}
	}

	/**
	 * Async dispatch loops iterate a SNAPSHOT of the plugin list (so a
	 * remove() splicing mid-loop cannot skip the next plugin) and re-check this
	 * before each invocation, so a plugin removed — or torn down by
	 * destroyAll() — while an earlier plugin's hook was awaited is never invoked.
	 */
	private isLive(plugin: WizardPlugin<TData>): boolean {
		return !this.destroyed && this.plugins.includes(plugin);
	}

	/** Awaits a hook, catching + reporting any throw/rejection. */
	private async runIsolated(
		fn: () => void | Promise<void>,
		phase?: ErrorContext<unknown>["phase"],
	): Promise<void> {
		try {
			await fn();
		} catch (err) {
			this.reportError(err, phase);
		}
	}
}
