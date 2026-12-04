import type { WizardError } from "../errors";
import type {
	WizardSerializedState,
	WizardState,
} from "../machine/wizard-machine";
import type { StepId } from "../types/base";
import type { StepStatus, WizardStepDefinition } from "../types/step";

/**
 * Recursive readonly mapped type. Compile-time only — applied to plugin hook
 * payloads so plugins cannot mutate the machine's live state references.
 * Zero runtime cost: payloads are NOT cloned. Functions are left untouched.
 */
export type DeepReadonly<T> = T extends (...args: never[]) => unknown
	? T
	: T extends ReadonlyArray<infer U>
		? ReadonlyArray<DeepReadonly<U>>
		: T extends object
			? { readonly [K in keyof T]: DeepReadonly<T[K]> }
			: T;

/** Payload passed to beforeTransition / afterTransition. */
export interface TransitionEvent<TData> {
	type: "next" | "previous" | "goTo";
	fromStepId: StepId;
	toStepId: StepId;
	data: DeepReadonly<TData>;
	timestamp: number;
}

/** Context passed to a plugin's onError hook. */
export interface ErrorContext<TData> {
	stepId: StepId;
	phase:
		| "validation"
		| "transition"
		| "lifecycle"
		| "submit"
		| "data"
		| "state"
		| "load";
	data: DeepReadonly<TData>;
}

/**
 * Read-only machine view passed to onInit so plugins can inspect, not mutate.
 *
 * WIZ-006: `serialize`, `restore` and `isBusy` are OPTIONAL so hand-rolled facades
 * (tests, third-party plugin harnesses) written against the original 3-member shape keep
 * compiling. The real WizardMachine facade always provides all three; a plugin that needs
 * them MUST feature-detect and degrade gracefully.
 */
export interface WizardMachineReadonly<TData> {
	readonly snapshot: DeepReadonly<WizardState<TData>>;
	readonly currentStep: DeepReadonly<WizardStepDefinition<TData>>;
	getStepStatus(stepId: StepId): StepStatus;
	/** True while a navigation, a submit or a cancel is in flight (WizardMachine.isBusy). */
	readonly isBusy?: boolean;
	/** JSON-safe snapshot of the runtime state (WizardMachine.serialize). */
	serialize?(): WizardSerializedState<TData>;
	/** Re-applies a serialized snapshot in place; throws WizardRestoreError when invalid. */
	restore?(state: WizardSerializedState<TData>): void;
}

/**
 * A runtime plugin registered on a WizardMachine. All hooks are optional
 * except `name` (unique; used by removePlugin).
 *
 * **The life of a plugin on a wizard** begins with `onInit` and ends with
 * `destroy`, and **one plugin object serves one wizard at a time**: no hook
 * but `onInit` says which wizard is calling. The wizards see to it:
 *
 * - `machine.destroy()` and `removePlugin()` call `destroy()` before they
 *   return (reverse registration order), so a wizard that is built from the
 *   same plugin objects right afterwards finds every plugin torn down. What
 *   `destroy()` returns is awaited by `await machine.destroy()` and by
 *   nothing else;
 * - registering a plugin object that is still attached to another wizard
 *   **takes it over**: that wizard calls the plugin's `destroy()` and goes on
 *   without it, then the plugin is initialised on the new one. Several
 *   plugins taken from one wizard are torn down there in the reverse of its
 *   registration order. A plugin that is registered elsewhere from inside
 *   such a `destroy()` stays there: the registration made last wins. A
 *   plugin therefore sees `onInit`, hooks, `destroy`, `onInit`, hooks,
 *   `destroy`, … and never two wizards at once. Two wizards that are on
 *   screen together need a plugin object each.
 *
 * **An asynchronous `destroy()`** may still be working when the plugin has
 * been initialised for the next wizard (a remount). Whatever it does after
 * its first `await` must use what it captured before it, never state that
 * `onInit` sets up again:
 *
 * ```ts
 * let connection: Connection | null = null;
 * const plugin: WizardPlugin = {
 *   name: "sync",
 *   onInit() { connection = open(); },
 *   async destroy() {
 *     const mine = connection; // captured before the first await
 *     connection = null;
 *     await mine?.flush();
 *     mine?.close();
 *   },
 * };
 * ```
 *
 * **Which hooks are awaited.** `beforeTransition` and `afterTransition` are
 * part of a navigation and are awaited one plugin after the other. Every
 * other hook is a notification: all plugins are called synchronously, in
 * registration order (`destroy` in reverse), and a promise a hook returns is
 * not waited for. A failure of such a hook (a throw, or a rejection of that
 * promise) is reported through `onError` with the step and the data the hook
 * was called on. It is not reported once the session it was called in has
 * ended (`reset()`, `cancel()`, `restore()`) or the wizard was destroyed,
 * with one exception: a failing `destroy()` is always reported.
 */
export interface WizardPlugin<TData = unknown> {
	name: string;
	/**
	 * Called once per life of the plugin on a wizard, right after it was
	 * registered. Not awaited.
	 *
	 * A failure is reported (phase "lifecycle") and changes nothing else: the
	 * plugin stays registered, its other hooks are called, and its `destroy()`
	 * runs at teardown. A plugin that cannot work without what its `onInit`
	 * sets up has to check that in its own hooks. The report is made across a
	 * `reset()` (initialisation belongs to the plugin, not to a session of the
	 * wizard) and is dropped once the plugin's life on the wizard is over.
	 */
	onInit?(machine: WizardMachineReadonly<TData>): void | Promise<void>;
	/** Return `false` to veto the transition (silent cancel). */
	beforeTransition?(
		e: TransitionEvent<TData>,
	): boolean | undefined | Promise<boolean | undefined>;
	afterTransition?(e: TransitionEvent<TData>): void | Promise<void>;
	/**
	 * Told of every error the wizard reports, with the step, the phase and
	 * the data it belongs to. Every plugin is called synchronously, in
	 * registration order. During `machine.destroy()` the plugins that have not
	 * been torn down yet (the ones registered before the failing one) still
	 * hear of a `destroy()` that throws.
	 */
	onError?(
		error: WizardError | Error,
		ctx: ErrorContext<TData>,
	): void | Promise<void>;
	onComplete?(data: DeepReadonly<TData>): void | Promise<void>;
	/**
	 * Called when the wizard was reset (`reset()`, and the reset a `cancel()`
	 * ends with). The wizard stands on its initial step when this is called:
	 * read `machine.snapshot` (the view `onInit` was given) for where it is.
	 */
	onReset?(): void | Promise<void>;
	/**
	 * Called when a serialized state was put back with `restore()`, whoever
	 * called it (the persistence plugin, a binding's `actions.restore()`, the
	 * application): the wizard now stands on `state.currentStepId` with that
	 * data, history and validation state, and a new session has begun, as
	 * after a reset. `state` is the state as the machine holds it now
	 * (`machine.serialize()` right after the restore).
	 *
	 * A notification like `onReset`: every plugin is called synchronously, in
	 * registration order, after `onStateChange`; a failure is reported
	 * (phase "lifecycle") unless the session of the restore is over by then.
	 * A plugin whose `onInit` has not been called yet is not told: that
	 * happens when an earlier plugin restores from its own `onInit` (the
	 * persistence plugin over a synchronous adapter), and `onInit` then finds
	 * the restored state on the machine.
	 */
	onRestore?(
		state: DeepReadonly<WizardSerializedState<TData>>,
	): void | Promise<void>;
	/**
	 * Fired after a data mutation that changed at least one top-level field.
	 * Fire-and-forget: may be async (void | Promise<void>); the data update is
	 * synchronous and does NOT await this hook. A throw/rejection is isolated
	 * and routed to onError (phase "data"). Data params are DeepReadonly. WIZ-010.
	 *
	 * Every plugin is called synchronously, after `events.onDataChange` and the
	 * field watchers, once per change and in the order the changes were made.
	 * `prevData` and `nextData` are the data before and after THAT change: a
	 * write that somebody made in response to it (a dependent field) is a
	 * change of its own, announced to everyone after this one, so `nextData`
	 * may already be behind `machine.snapshot.data`.
	 */
	onDataChange?(
		prevData: DeepReadonly<TData>,
		nextData: DeepReadonly<TData>,
		changedFields: readonly (keyof TData)[],
	): void | Promise<void>;
	/**
	 * Ends the plugin's life on the wizard: called by `machine.destroy()`, by
	 * `removePlugin()` and when another wizard takes the plugin over, always
	 * before that call returns. See the interface comment for a `destroy()`
	 * that returns a promise.
	 */
	destroy?(): void | Promise<void>;
}
