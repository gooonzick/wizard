import {
	type GoToOptions,
	type NavigationOutcome,
	type StepId,
	type ValidationSummary,
	WizardAbortError,
	type WizardData,
	WizardDestroyedError,
	WizardNavigationError,
	type WizardSerializedState,
	WizardValidationError,
} from "@wizardkit/core";
import type { WizardStateManager } from "./manager";

/**
 * The imperative action surface every binding exposes.
 *
 * Actions that outlive their wizard (kept in a ref, a closure, a timer) are
 * inert once it is destroyed, which a binding does when its component
 * unmounts. No user code runs and nothing changes:
 *
 * - `goNext` / `goPrevious` / `goBack` / `goTo` / `goToStep` / `submit`
 *   resolve `false`;
 * - `validate` and `validateAll` run no validator (`validateAll` resolves a
 *   summary with `valid: false` and no steps), `canSubmit` resolves `false`,
 *   `preloadStep` resolves;
 * - `updateData` / `setData` / `updateField` / `reset` / `restore` do nothing;
 * - `cancel` rejects with `WizardDestroyedError`: the cancel handlers did not
 *   run, and the caller is told so;
 * - `serialize` returns the state the wizard was destroyed in.
 */
export interface WizardBindingActions<T extends WizardData> {
	updateData: (updater: (data: T) => T) => void;
	setData: (data: T) => void;
	updateField: <K extends keyof T>(field: K, value: T[K]) => void;
	validate: () => Promise<void>;
	validateAll: (options?: {
		updateStatuses?: boolean;
	}) => Promise<ValidationSummary>;
	canSubmit: () => Promise<boolean>;
	/**
	 * Resolves `true` when the step was submitted (on the last step: the
	 * wizard completed), `false` when it was not, also when a `reset()` or a
	 * change of the data dropped it. Never rejects; see
	 * {@link WizardBindingActions.goNext}.
	 */
	submit: () => Promise<boolean>;
	reset: (data?: T) => void;
	/**
	 * Abandons the wizard: awaits the cancel handlers, then resets. Rejects
	 * when `definition.onCancel` throws (the wizard is reset all the same); a
	 * throwing `onCancel` callback is reported to `onError` and the cancel
	 * resolves (callbacks are observers). `isNavigating`
	 * is on, and navigation and `submit` resolve `false`, until it has ended.
	 * A second call while one is pending joins it: the handlers run once.
	 */
	cancel: () => Promise<void>;
	serialize: () => WizardSerializedState<T>;
	restore: (state: WizardSerializedState<T>) => void;
	/**
	 * Navigation never rejects, so it is safe to call from an event handler
	 * without `await` or `catch`. It resolves `true` when the wizard moved (or
	 * completed) and `false` when it did not:
	 *
	 * - validation failed: the messages are in `validationErrors`;
	 * - the move was refused: another navigation or a `cancel()` is in flight,
	 *   the wizard is completed (Back included), there is no step to go to,
	 *   or the target is disabled;
	 * - a plugin vetoed it (`beforeTransition` returned `false`): nothing is
	 *   reported;
	 * - it was dropped: a `reset()`, `cancel()` or `restore()` superseded it,
	 *   or the data changed while it was being decided (the user presses the
	 *   button again). Nothing is reported;
	 * - something threw (the definition's `onComplete`, a hook, a resolver, a
	 *   lazy step load): the error is delivered to `onError`, or logged with
	 *   `console.error` when no `onError` is registered. When the target's
	 *   `onEnter` threw, the wizard is back on the step it left, and the same
	 *   call retries. (A callback that throws, such as `onStepEnter` or
	 *   `onComplete`, is reported the same way and does not count: the move
	 *   or the completion stands, and this resolves `true`.)
	 * - the wizard was destroyed (its component unmounted) before the call:
	 *   nothing runs and nothing is reported.
	 *
	 * The answer comes from the machine's {@link NavigationOutcome}: `true`
	 * for `"done"` only. `WizardMachine` itself keeps throwing and resolves
	 * the outcome; this contract is for the bindings.
	 */
	goNext: () => Promise<boolean>;
	goPrevious: () => Promise<boolean>;
	goBack: (steps?: number) => Promise<boolean>;
	goTo: (stepId: StepId, options?: GoToOptions) => Promise<boolean>;
	goToStep: (stepId: StepId) => Promise<boolean>;
	/**
	 * WIZ-013: prefetch a lazy step's implementation (no loading flag).
	 * Never rejects (including an unknown step id): meant for fire-and-forget
	 * hover/focus handlers; failures are reported by the navigation that needs
	 * the step. `machine.preloadStep()` itself still rejects.
	 */
	preloadStep: (stepId: StepId) => Promise<void>;
}

/**
 * Builds the binding action callbacks on top of a manager.
 *
 * - Data mutators call the machine directly (updateField keeps its Object.is
 *   no-op guard).
 * - validate/validateAll hold "isValidating", submit holds "isSubmitting", and
 *   navigation holds "isNavigating", all via the reference-counted
 *   `manager.trackLoading()`: a busy-rejected double click does not clear the
 *   flag of the navigation still in flight.
 * - navigation and submit resolve a boolean and never reject (see
 *   `WizardBindingActions.goNext`): `true` for the machine's outcome
 *   `"done"`, `false` for any other outcome and for a rejection. The machine
 *   has already delivered the underlying error to `onError` by the time its
 *   promise rejects.
 * - reset/restore are fire-and-forget; their failures (e.g. a malformed
 *   snapshot raising WizardRestoreError) go to `reportError` instead of
 *   becoming unhandled rejections. `reset(data)` passes `data` through
 *   unchanged, so `reset()` uses the machine's current reset baseline.
 */
export function createWizardActions<T extends WizardData>(
	manager: WizardStateManager<T>,
	reportError: (error: unknown) => void,
): WizardBindingActions<T> {
	const machine = manager.getMachine();

	// `true` only for a move that was made: a vetoed, superseded or outdated
	// one resolves on the machine and is reported as not made.
	const settled = (operation: Promise<NavigationOutcome>): Promise<boolean> =>
		operation.then(
			(outcome) => outcome === "done",
			() => false,
		);

	const navigating = (fn: () => Promise<NavigationOutcome>): Promise<boolean> =>
		settled(manager.trackLoading("isNavigating", fn));

	const goTo = (stepId: StepId, options?: GoToOptions): Promise<boolean> =>
		navigating(() => machine.goTo(stepId, options));

	return {
		updateData: (updater) => machine.updateData(updater),
		setData: (data) => machine.setData(data),
		updateField: (field, value) => machine.updateField(field, value),
		validate: () =>
			manager.trackLoading("isValidating", async () => {
				await machine.validate();
			}),
		validateAll: (options) =>
			manager.trackLoading("isValidating", () => machine.validateAll(options)),
		canSubmit: () => machine.canSubmit(),
		submit: () =>
			settled(manager.trackLoading("isSubmitting", () => machine.submit())),
		reset: (data) => {
			void manager.runReset(data).catch(reportError);
		},
		cancel: () => manager.runCancel(),
		serialize: () => machine.serialize(),
		restore: (state) => {
			void manager.runRestore(state).catch(reportError);
		},
		goNext: () => navigating(() => machine.goNext()),
		goPrevious: () => navigating(() => machine.goPrevious()),
		goBack: (steps) => navigating(() => machine.goBack(steps)),
		goTo,
		goToStep: (stepId) => goTo(stepId, { skipValidation: true }),
		preloadStep: (stepId) => machine.preloadStep(stepId).catch(() => {}),
	};
}

/**
 * Whether an error is an ordinary "the wizard did not move" outcome rather
 * than a failure: invalid data, a refused move, an aborted or a destroyed
 * wizard. The bindings log every other error when the app registered no
 * `onError`.
 */
export function isNavigationRefusal(error: unknown): boolean {
	try {
		if (
			error instanceof WizardValidationError ||
			error instanceof WizardAbortError ||
			error instanceof WizardDestroyedError
		) {
			return true;
		}
		return (
			error instanceof WizardNavigationError &&
			error.reason !== "not-found" &&
			error.reason !== "circular"
		);
	} catch {
		// A value that cannot be looked at (a revoked `Proxy`: `instanceof`
		// throws) is no refusal.
		return false;
	}
}
