import type { StepId, SyncOrAsync, WizardContext } from "./base";
import type { WizardStepDefinition } from "./step";

/**
 * Complete handler for wizard completion (and the type of `onCancel`).
 *
 * As `onComplete`: calling it is the point of no return of a `submit()`.
 * `data` is the payload that was validated (with the patch of `onSubmit`),
 * captured before the call, and once the handler has answered the wizard is
 * completed, whatever was written to its data while the handler worked. A
 * handler that throws leaves the wizard open. See `WizardMachine.submit`.
 */
export type CompleteHandler<T> = (
	data: T,
	ctx: WizardContext,
) => SyncOrAsync<void>;

/**
 * Complete declarative definition of a wizard
 */
export interface WizardDefinition<T> {
	id: string;
	initialStepId: StepId;
	steps: Record<StepId, WizardStepDefinition<T>>;

	// Final handler (optional)
	onComplete?: CompleteHandler<T>;

	// Cancellation handler (optional). Invoked by `WizardMachine.cancel()`
	// before the machine is reset.
	onCancel?: CompleteHandler<T>;
}
