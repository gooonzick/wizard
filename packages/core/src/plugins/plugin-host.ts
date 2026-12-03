import type { WizardError } from "../errors";
import { WizardConfigurationError } from "../errors";
import type { WizardSerializedState } from "../machine/wizard-machine";
import type { StepId } from "../types/base";
import type {
	DeepReadonly,
	ErrorContext,
	TransitionEvent,
	WizardMachineReadonly,
	WizardPlugin,
} from "./types";

/**
 * Where the wizard was when a hook was called: the step and the data a
 * failure of that hook is reported with, however late it arrives.
 */
export interface PluginHookOrigin<TData> {
	stepId: StepId;
	data: DeepReadonly<TData>;
}

/** Reports an isolated hook throw back to the machine (which routes to onError).
 * The optional `phase` lets callers override the default "transition" phase used
 * by `handleError`. Lifecycle hooks (onComplete, onReset, onRestore, destroy, onInit)
 * pass "lifecycle"; transition hooks leave it undefined (defaults to "transition").
 * `origin` is the step and the data the hook was called on, for the hooks
 * nobody awaits; without it the report describes the wizard as it is.
 */
export type PluginErrorReporter<TData = unknown> = (
	error: unknown,
	phase?: ErrorContext<unknown>["phase"],
	origin?: PluginHookOrigin<TData>,
) => void;

/** What the registry below needs of a host, whatever its data type. */
interface PluginOwner {
	/**
	 * Ends the life of `plugins` on this host, in the reverse of this host's
	 * registration order, skipping each one that `stillWanted` no longer
	 * says yes to when its turn comes.
	 */
	surrender(
		plugins: readonly object[],
		stillWanted: (plugin: object) => boolean,
	): void;
}

/**
 * The host every plugin object is attached to. **A plugin object serves one
 * wizard at a time**: its hooks carry no word about which wizard is calling
 * (only `onInit` gets the machine), so two wizards calling into one object
 * at once could not be told apart by it. The hosts therefore keep a plugin's
 * life on a wizard in one piece, `onInit` … `destroy`, and never let two of
 * them overlap: a host that registers a plugin which is still attached to
 * another wizard takes it over, and that wizard ends the plugin's life
 * first (`surrender`).
 */
const attachments = new WeakMap<object, PluginOwner>();

/**
 * The registration a plugin object is being taken over by, while the wizard
 * that has it is tearing it down. The teardown is user code (`destroy()`),
 * and may register the same object somewhere else: **the registration made
 * last wins**. It replaces the entry here, and the registration it
 * interrupted finds, when the teardown returns, that the plugin is no longer
 * its to install (FINDING-43).
 */
const acquisitions = new WeakMap<object, object>();

function isPromiseLike(value: unknown): value is Promise<unknown> {
	return (
		typeof (value as { then?: unknown } | null | undefined)?.then === "function"
	);
}

/**
 * Owns the ordered plugin list and all hook dispatch logic. The machine holds
 * one PluginHost and injects an error reporter for isolated hook throws.
 *
 * Dispatch ordering: registration order, EXCEPT destroyAll which is reverse.
 *
 * **Which hooks are awaited.** `beforeTransition` and `afterTransition`
 * belong to a navigation, which awaits each plugin before it asks the next.
 * Every other hook is a notification: all plugins are called **synchronously,
 * one after the other, in the same task**, and what a hook returns is not
 * waited for. That is what keeps the order of things the same for every
 * plugin (the second plugin hears a reset before the write that followed
 * it, exactly like the first), and what lets a teardown that cannot be
 * awaited (the cleanup of an effect) still reach every plugin before the
 * next wizard is built.
 *
 * **A failure of a hook nobody awaits** (it throws, or the promise it
 * returned rejects) is reported with the step and the data the hook was
 * called on, and only while it still belongs to something: not after the
 * session it was called in has ended (`isSuperseded`), and not on a
 * destroyed wizard. A hook that throws is reported once the notification
 * has reached every plugin, so no plugin hears of the failure before it
 * has heard of the thing itself. The one exception to all of this is
 * `destroy()`, whose failure is always reported, and at once: the plugins
 * that are torn down after it would otherwise never hear of it.
 */
export class PluginHost<TData> {
	private plugins: WizardPlugin<TData>[] = [];
	/**
	 * One object per registration: a plugin that was removed and registered
	 * again is attached anew, and a late failure of its first `onInit` no
	 * longer belongs to it.
	 */
	private registrations = new Map<WizardPlugin<TData>, object>();
	/**
	 * The registrations whose life has begun: `dispatchInit()` has reached
	 * them (their `onInit` was called, or they have none). Between `addAll()`
	 * and that call a plugin is registered but not yet initialised, and an
	 * earlier plugin's `onInit` may change the wizard meanwhile.
	 */
	private begun = new WeakSet<object>();
	private destroyed = false;

	constructor(
		private readonly reportError: PluginErrorReporter<TData>,
		/** The step and the data of the wizard right now (`PluginHookOrigin`). */
		private readonly describe?: () => PluginHookOrigin<TData>,
	) {}

	/** Whether destroyAll() has been called (terminal). */
	get isDestroyed(): boolean {
		return this.destroyed;
	}

	/** Registers one plugin (see `addAll`); `false` when it was not registered. */
	add(plugin: WizardPlugin<TData>): boolean {
		return this.addAll([plugin]).length > 0;
	}

	/**
	 * Registers several plugins, in order, and returns the ones that were
	 * registered. Throws, registering nothing, on a duplicate name or after
	 * destroyAll().
	 *
	 * A plugin object that is still attached to another wizard is taken
	 * over: that wizard calls the plugin's `destroy()` and goes on without
	 * it, and then the plugin belongs to this one (see `attachments`). The
	 * plugins taken from one wizard are torn down there in the reverse of
	 * *that* wizard's registration order, as its own teardown would
	 * (FINDING-44).
	 *
	 * A teardown is user code. A plugin that is registered somewhere else
	 * while it runs (from inside a `destroy()`) stays there, and is not
	 * registered here; nothing is registered once this wizard has been
	 * destroyed meanwhile (`acquisitions`, FINDING-43).
	 */
	addAll(plugins: readonly WizardPlugin<TData>[]): WizardPlugin<TData>[] {
		const names = new Set(this.plugins.map((p) => p.name));
		for (const plugin of plugins) {
			if (this.destroyed) {
				throw new WizardConfigurationError(
					`Cannot add plugin "${plugin.name}" after the wizard has been destroyed`,
				);
			}
			if (names.has(plugin.name)) {
				throw new WizardConfigurationError(
					`Plugin "${plugin.name}" is already registered`,
				);
			}
			names.add(plugin.name);
		}
		// Reserve every plugin before any teardown runs, so that a
		// registration made from inside one of them is seen to be later.
		const claim = {};
		for (const plugin of plugins) {
			acquisitions.set(plugin, claim);
		}
		const owners = new Map<PluginOwner, WizardPlugin<TData>[]>();
		for (const plugin of plugins) {
			const owner = attachments.get(plugin);
			if (owner && owner !== this) {
				const taken = owners.get(owner);
				if (taken) {
					taken.push(plugin);
				} else {
					owners.set(owner, [plugin]);
				}
			}
		}
		for (const [owner, taken] of owners) {
			owner.surrender(
				taken,
				(plugin) =>
					!this.destroyed &&
					acquisitions.get(plugin) === claim &&
					attachments.get(plugin) === owner,
			);
		}
		// The teardowns have returned: install what is still this
		// registration's to install.
		const registered: WizardPlugin<TData>[] = [];
		for (const plugin of plugins) {
			if (acquisitions.get(plugin) !== claim) {
				continue;
			}
			acquisitions.delete(plugin);
			if (
				this.destroyed ||
				attachments.has(plugin) ||
				this.plugins.some((p) => p.name === plugin.name)
			) {
				continue;
			}
			attachments.set(plugin, this);
			this.registrations.set(plugin, {});
			this.plugins.push(plugin);
			registered.push(plugin);
		}
		return registered;
	}

	/**
	 * Removes a plugin by name, calling its destroy() first. No-op if absent.
	 * `destroy()` is called before this returns; the promise settles when a
	 * promise it returned has.
	 */
	async remove(name: string): Promise<void> {
		const index = this.plugins.findIndex((p) => p.name === name);
		if (index === -1) {
			return;
		}
		const [plugin] = this.plugins.splice(index, 1);
		await this.endLife(plugin);
	}

	/**
	 * Another wizard registered `plugins`: their life on this one ends here,
	 * each with its `destroy()`, as if they had been removed, in the reverse
	 * of the order they were registered here in. Each `destroy()` is user
	 * code: `stillWanted` is asked again before every plugin.
	 */
	surrender(
		plugins: readonly object[],
		stillWanted: (plugin: object) => boolean,
	): void {
		const ordered = this.plugins
			.filter((plugin) => plugins.includes(plugin))
			.reverse();
		for (const plugin of ordered) {
			const index = this.plugins.indexOf(plugin);
			if (index === -1 || !stillWanted(plugin)) {
				continue;
			}
			this.plugins.splice(index, 1);
			void this.endLife(plugin);
		}
	}

	/** Ordered (registration-order) snapshot of registered plugins. */
	list(): readonly WizardPlugin<TData>[] {
		return this.plugins;
	}

	/**
	 * Fire-and-forget onInit dispatch; rejections routed to the error reporter.
	 * A plugin that tears the wizard down (or removes a later plugin) from its
	 * `onInit` is the last one initialised. `plugins` (default: every plugin)
	 * are the ones to initialise, in their order: those that `addAll()` has
	 * just registered.
	 *
	 * What is initialised is a **registration**, taken when the dispatch
	 * begins: a plugin that an earlier `onInit` removed and registered again
	 * belongs to a registration of its own, which the call that made it has
	 * initialised already (FINDING-55). Each registration is initialised at
	 * most once.
	 */
	dispatchInit(
		view: WizardMachineReadonly<TData>,
		plugins: readonly WizardPlugin<TData>[] = this.plugins,
	): void {
		const failures: (() => void)[] = [];
		const batch = plugins.map(
			(plugin) => [plugin, this.registrations.get(plugin)] as const,
		);
		for (const [plugin, registration] of batch) {
			if (
				!registration ||
				this.registrations.get(plugin) !== registration ||
				this.begun.has(registration) ||
				!this.isLive(plugin)
			) {
				continue;
			}
			this.begun.add(registration);
			const failure = this.initialise(plugin, view);
			if (failure) {
				failures.push(failure);
			}
		}
		// Reported once every plugin has been initialised: a plugin that
		// reports errors is not told of one before its own `onInit` has run.
		for (const report of failures) {
			report();
		}
	}

	/**
	 * Calls `plugin.onInit`. When it throws, returns the report of that
	 * failure for the caller to make (a rejection is reported when it arrives).
	 *
	 * A failure is reported (phase "lifecycle") and changes nothing else: the
	 * plugin stays registered, its other hooks are called and its `destroy()`
	 * runs at teardown. `onInit` belongs to the plugin's life on the wizard,
	 * not to a session, so a rejection is reported across a `reset()`; it is
	 * dropped once that life is over (the plugin was removed or taken over, or
	 * the wizard was destroyed).
	 */
	private initialise(
		plugin: WizardPlugin<TData>,
		view: WizardMachineReadonly<TData>,
	): (() => void) | undefined {
		if (!plugin.onInit) {
			return undefined;
		}
		const registration = this.registrations.get(plugin);
		const origin = this.describe?.();
		const report = (err: unknown) => {
			if (this.destroyed || this.registrations.get(plugin) !== registration) {
				return;
			}
			this.reportError(err, "lifecycle", origin);
		};
		try {
			const result = plugin.onInit(view);
			if (isPromiseLike(result)) {
				result.then(undefined, report);
			}
		} catch (err) {
			return () => report(err);
		}
		return undefined;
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
	 *
	 * **A plugin that has left while its answer was pending has no say**
	 * (FINDING-56): it was removed, taken over by another wizard, or removed
	 * and registered again (its registration is not the one that was asked).
	 * Its answer is ignored, as if it had allowed the move, and a rejection is
	 * not reported against the wizard it has left: the dispatch goes on with
	 * the next plugin.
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
			const registration = this.registrations.get(plugin);
			const left = () =>
				!this.isLive(plugin) || this.registrations.get(plugin) !== registration;
			let result: boolean | undefined;
			try {
				result = await plugin.beforeTransition(e);
			} catch (err) {
				if (left()) {
					continue;
				}
				throw err;
			}
			if (result === false && !left()) {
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
				this.reportHookFailure(err, undefined, undefined, isSuperseded);
			}
		}
	}

	/**
	 * Isolated onComplete dispatch. Every live plugin's onComplete is INVOKED
	 * SYNCHRONOUSLY, in registration order, with no await between plugins — so
	 * a teardown triggered right after this call (e.g. `destroy()` from the
	 * app's `events.onComplete`) cannot pre-empt a later plugin. Sync throws
	 * and promise rejections are each reported via the error reporter (phase
	 * "lifecycle"); remaining plugins still run. The returned promise settles
	 * once every returned promise has settled and NEVER rejects.
	 *
	 * `isSuperseded` is asked before every plugin: a plugin whose `onComplete`
	 * ends the session (it resets the wizard) is the last one told. A failure
	 * that arrives after the session has ended is not reported.
	 */
	dispatchComplete(
		data: DeepReadonly<TData>,
		isSuperseded?: () => boolean,
	): Promise<void> {
		const origin = this.originOf(data);
		return this.notifyAll(
			(plugin) => plugin.onComplete?.(data),
			"lifecycle",
			origin,
			isSuperseded,
		);
	}

	/**
	 * Isolated onReset dispatch, every plugin called synchronously in
	 * registration order (see the class comment). Once `isSuperseded` says
	 * that the session this reset began is over as well (a listener or a
	 * plugin reset again, restored or destroyed), no further plugin is told:
	 * the reset that replaced it dispatches its own. A failure that arrives
	 * after that session has ended is not reported.
	 */
	dispatchReset(isSuperseded?: () => boolean): Promise<void> {
		return this.notifyAll(
			(plugin) => plugin.onReset?.(),
			"lifecycle",
			this.describe?.(),
			isSuperseded,
		);
	}

	/**
	 * Isolated onRestore dispatch, every plugin called synchronously in
	 * registration order (see the class comment), like `dispatchReset`. A
	 * plugin whose life has not begun yet (`dispatchInit()` has not reached
	 * it: an earlier plugin restores from its own `onInit`) is not told: its
	 * `onInit` finds the restored state on the machine. Once `isSuperseded`
	 * says that the session the restore began is over, no further plugin is
	 * told, and a failure that arrives after that is not reported.
	 */
	dispatchRestore(
		state: DeepReadonly<WizardSerializedState<TData>>,
		isSuperseded?: () => boolean,
	): Promise<void> {
		return this.notifyAll(
			(plugin) => {
				const registration = this.registrations.get(plugin);
				if (registration && this.begun.has(registration)) {
					return plugin.onRestore?.(state);
				}
			},
			"lifecycle",
			this.describe?.(),
			isSuperseded,
		);
	}

	/**
	 * Isolated onDataChange dispatch, every plugin called synchronously in
	 * registration order (see the class comment): a plugin hears the changes
	 * in the order they were made, each with the data as of that change. Once
	 * `isSuperseded` says that the session the write was made in is over, no
	 * further plugin is told of it, and a failure that arrives after that is
	 * not reported.
	 */
	dispatchDataChange(
		prev: DeepReadonly<TData>,
		next: DeepReadonly<TData>,
		changedFields: readonly (keyof TData)[],
		isSuperseded?: () => boolean,
	): Promise<void> {
		return this.notifyAll(
			(plugin) => plugin.onDataChange?.(prev, next, changedFields),
			"data",
			this.originOf(next),
			isSuperseded,
		);
	}

	/**
	 * Isolated onError dispatch, every plugin called synchronously in
	 * registration order. A throw INSIDE a plugin's onError is swallowed
	 * (at most console.error) — never re-routed, to prevent infinite recursion.
	 * Once `isSuperseded` says that the session the error was reported in is
	 * over, no further plugin is told of it.
	 *
	 * During `destroyAll()` the plugins that have not been torn down yet are
	 * still told: that is how they hear of another plugin's failing `destroy()`.
	 */
	dispatchError(
		error: WizardError | Error,
		ctx: ErrorContext<TData>,
		isSuperseded?: () => boolean,
	): Promise<void> {
		const pending: Promise<void>[] = [];
		const swallow = (plugin: WizardPlugin<TData>, innerError: unknown) => {
			// Swallow — do NOT re-route through reportError (no recursion).
			console.error(
				`[WizardMachine] plugin "${plugin.name}" onError threw`,
				innerError,
			);
		};
		for (const plugin of [...this.plugins]) {
			if (isSuperseded?.()) {
				break;
			}
			if (!plugin.onError || !this.isLive(plugin)) {
				continue;
			}
			try {
				const result = plugin.onError(error, ctx);
				if (isPromiseLike(result)) {
					pending.push(
						result.then(
							() => undefined,
							(innerError: unknown) => swallow(plugin, innerError),
						),
					);
				}
			} catch (innerError) {
				swallow(plugin, innerError);
			}
		}
		return Promise.all(pending).then(() => undefined);
	}

	/**
	 * Ends every plugin's life: each `destroy()` is CALLED SYNCHRONOUSLY, in
	 * REVERSE registration order, before this returns; the promise settles
	 * when every promise a `destroy()` returned has. No-op after the first
	 * call.
	 *
	 * A plugin leaves the list as its own `destroy()` is called, so a failure
	 * of that call still reaches the `onError` of the plugins registered
	 * before it (`dispatchError`), which are torn down after it. A `destroy()`
	 * that rejects later reaches the machine's `onError` only: by then every
	 * plugin is gone.
	 */
	destroyAll(): Promise<void> {
		if (this.destroyed) {
			return Promise.resolve();
		}
		this.destroyed = true;
		const pending: Promise<void>[] = [];
		for (
			let plugin = this.plugins.pop();
			plugin !== undefined;
			plugin = this.plugins.pop()
		) {
			pending.push(this.endLife(plugin));
		}
		return Promise.all(pending).then(() => undefined);
	}

	/**
	 * Calls `plugin.destroy()`, now. The plugin is out of the list already and
	 * is detached before the call, so a `destroy()` that registers the plugin
	 * elsewhere, or a wizard that is built from the same plugin object right
	 * after, starts a new life that this one no longer touches. A failure is
	 * always reported, also on a destroyed wizard.
	 */
	private endLife(plugin: WizardPlugin<TData>): Promise<void> {
		this.registrations.delete(plugin);
		if (attachments.get(plugin) === this) {
			attachments.delete(plugin);
		}
		const report = (err: unknown) => this.reportError(err, "lifecycle");
		try {
			const result = plugin.destroy?.();
			if (isPromiseLike(result)) {
				return result.then(() => undefined, report);
			}
		} catch (err) {
			report(err);
		}
		return Promise.resolve();
	}

	/**
	 * Async dispatch loops iterate a SNAPSHOT of the plugin list (so a
	 * remove() splicing mid-loop cannot skip the next plugin) and re-check this
	 * before each invocation, so a plugin removed — or torn down by
	 * destroyAll(), or taken over by another wizard — while an earlier plugin's
	 * hook was awaited is never invoked.
	 */
	private isLive(plugin: WizardPlugin<TData>): boolean {
		return this.plugins.includes(plugin);
	}

	private originOf(
		data: DeepReadonly<TData>,
	): PluginHookOrigin<TData> | undefined {
		const origin = this.describe?.();
		return origin ? { stepId: origin.stepId, data } : undefined;
	}

	/**
	 * Calls one hook of every live plugin synchronously, in registration
	 * order, isolated. Returns a promise that settles when every promise a
	 * hook returned has, and never rejects.
	 */
	private notifyAll(
		call: (plugin: WizardPlugin<TData>) => void | Promise<void>,
		phase: ErrorContext<unknown>["phase"],
		origin: PluginHookOrigin<TData> | undefined,
		isSuperseded?: () => boolean,
	): Promise<void> {
		const pending: Promise<void>[] = [];
		const thrown: unknown[] = [];
		const report = (err: unknown) =>
			this.reportHookFailure(err, phase, origin, isSuperseded);
		for (const plugin of [...this.plugins]) {
			if (isSuperseded?.()) {
				break;
			}
			if (!this.isLive(plugin)) {
				continue;
			}
			try {
				const result = call(plugin);
				if (isPromiseLike(result)) {
					pending.push(result.then(() => undefined, report));
				}
			} catch (err) {
				thrown.push(err);
			}
		}
		// A notification reaches every plugin before the failure of one of
		// them is reported: the plugins hear "completed" and then "the
		// onComplete of that plugin failed", whatever order they were
		// registered in.
		for (const err of thrown) {
			report(err);
		}
		return Promise.all(pending).then(() => undefined);
	}

	/**
	 * Reports the failure of a hook, unless it no longer belongs to anything:
	 * the wizard is destroyed, or the session the hook was called in is over.
	 */
	private reportHookFailure(
		err: unknown,
		phase: ErrorContext<unknown>["phase"] | undefined,
		origin: PluginHookOrigin<TData> | undefined,
		isSuperseded?: () => boolean,
	): void {
		if (this.destroyed || isSuperseded?.()) {
			return;
		}
		this.reportError(err, phase, origin);
	}
}
