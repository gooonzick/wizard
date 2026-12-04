import type {
	StepId,
	StepStatus,
	WizardData,
	WizardProgress,
	WizardStepDefinition,
} from "@wizardkit/core";

/**
 * Subscription channels for fine-grained re-renders
 */
export type SubscriptionChannel =
	| "state"
	| "navigation"
	| "validation"
	| "loading"
	| "all";

/**
 * Navigation state computed from wizard machine
 */
export interface NavigationState {
	canGoNext: boolean;
	canGoPrevious: boolean;
	canGoBack: boolean;
	availableSteps: StepId[];
	isFirstStep: boolean;
	isLastStep: boolean;
	visitedSteps: StepId[];
	stepHistory: StepId[];
}

/**
 * Validation state slice
 */
export interface ValidationState {
	isValid: boolean;
	validationErrors?: Record<string, string>;
}

/**
 * Loading flags. `isValidating` / `isSubmitting` / `isNavigating` are UI flags
 * owned by the manager; `isLoadingStep` and `isEntering` mirror the machine.
 */
export interface LoadingState {
	isValidating: boolean;
	isSubmitting: boolean;
	isNavigating: boolean;
	/**
	 * WIZ-013: a lazy step implementation is loading. Mirrors
	 * `machine.snapshot.isLoadingStep` (owned by the machine, not by
	 * `trackLoading()`).
	 */
	isLoadingStep: boolean;
	/**
	 * The wizard is entering the step a session starts on: after it was
	 * built, a `reset()` or a `cancel()`, until that step's `onEnter` (and the
	 * load of a lazy initial step) has settled. Mirrors
	 * `machine.snapshot.isEntering` (owned by the machine, not by
	 * `trackLoading()`). A flag, not a lock: nothing is refused while it is
	 * on. A `restore()` during the entry turns it off.
	 */
	isEntering: boolean;
}

/** Loading flags owned by the manager's reference-counted `trackLoading()`. */
export type TrackedLoadingFlag = Exclude<
	keyof LoadingState,
	"isLoadingStep" | "isEntering"
>;

/**
 * State snapshot interface for wizard state
 */
export interface StateSnapshot<T extends WizardData> {
	currentStepId: StepId;
	currentStep: WizardStepDefinition<T>;
	data: T;
	isCompleted: boolean;
	stepStatuses: Record<StepId, StepStatus>;
	progress: WizardProgress;
}

/**
 * Listener type for subscription callbacks
 */
export type SubscriptionListener = () => void;

/**
 * Options for {@link WizardStateManager}.
 */
export interface WizardStateManagerOptions {
	/**
	 * Receives errors the manager catches itself — currently failures of the
	 * background navigation recompute (a throwing user guard / transition
	 * resolver). When omitted they are logged with `console.error`.
	 */
	onError?: (error: Error) => void;
}
