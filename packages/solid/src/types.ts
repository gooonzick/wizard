import type {
	GoToOptions,
	StepId,
	StepStatus,
	ValidationSummary,
	WizardContext,
	WizardData,
	WizardDefinition,
	WizardMachine,
	WizardPlugin,
	WizardProgress,
	WizardSerializedState,
	WizardState,
	WizardStepDefinition,
} from "@wizardkit/core";
import type {
	LoadingState,
	NavigationState,
	StateSnapshot,
	ValidationState,
	WizardStateManager,
} from "@wizardkit/state";

/**
 * Options accepted by `createWizard()`.
 */
export interface CreateWizardOptions<T extends WizardData> {
	/** Read ONCE at creation — NOT reactive. Recreate the wizard to reconfigure. */
	definition: WizardDefinition<T>;
	/** Read ONCE at creation — NOT reactive. */
	initialData: T;
	/** Read ONCE at creation — NOT reactive. Defaults to `{}`. */
	context?: WizardContext;

	onStateChange?: (state: WizardState<T>) => void;
	onStepEnter?: (stepId: StepId, data: T) => void;
	onStepLeave?: (stepId: StepId, data: T) => void;
	onComplete?: (data: T) => void;
	onCancel?: (data: T) => void | Promise<void>;
	onReset?: () => void;
	/**
	 * Receives machine errors AND errors thrown by Solid effects while the wizard
	 * pushes new state into its signals (when no `<ErrorBoundary>` catches them).
	 * When omitted, those effect errors and `reset()` / `restore()` failures are
	 * logged with `console.error` instead of being dropped.
	 * Must not throw — a throw propagates to the caller, as in every other binding.
	 */
	onError?: (error: Error) => void;
	onDataChange?: (prevData: T, nextData: T, changedFields: (keyof T)[]) => void;

	/**
	 * Plugins registered once at machine creation (read once, NOT reactive).
	 * `onInit` is dispatched fire-and-forget and may run concurrently with the
	 * initial step's `onEnter`. A plugin object serves one wizard at a time: a
	 * second wizard that is built from the same objects takes them over from
	 * the first (see `WizardPlugin`).
	 */
	plugins?: WizardPlugin<T>[];

	/**
	 * When true (default) and `createWizard()` runs under a Solid owner (a
	 * component or `createRoot`), the wizard registers
	 * `onCleanup(() => void wizard.destroy())`. Without an owner nothing is
	 * registered and you own `destroy()` yourself.
	 */
	autoDestroy?: boolean;
}

/** State slice (current step, data, statuses, progress). */
export type WizardStoreState<T extends WizardData> = StateSnapshot<T>;

/** Validation slice. */
export type WizardStoreValidation = ValidationState;

/** Navigation slice (computed asynchronously by the manager). */
export type WizardStoreNavigation = NavigationState;

/** Loading slice (async operation flags). */
export type WizardStoreLoading = LoadingState;

/**
 * Actions slice - data mutations and validation
 */
export interface WizardStoreActions<T extends WizardData> {
	updateData: (updater: (data: T) => T) => void;
	setData: (data: T) => void;
	updateField: <K extends keyof T>(field: K, value: T[K]) => void;
	validate: () => Promise<void>;
	validateAll: (options?: {
		updateStatuses?: boolean;
	}) => Promise<ValidationSummary>;
	canSubmit: () => Promise<boolean>;
	submit: () => Promise<boolean>;
	/** Fire-and-forget; failures are reported through `onError`. */
	reset: (data?: T) => void;
	cancel: () => Promise<void>;
	serialize: () => WizardSerializedState<T>;
	/** Fire-and-forget; failures (e.g. `WizardRestoreError`) go to `onError`. */
	restore: (state: WizardSerializedState<T>) => void;
	/**
	 * Loads a lazy step's implementation ahead of navigation (WIZ-013).
	 * Never rejects: meant for fire-and-forget hover/focus handlers; failures
	 * are reported by the navigation that needs the step.
	 */
	preloadStep: (stepId: StepId) => Promise<void>;
}

/**
 * A two-way binding target for one top-level data field.
 * `<input value={f.value} onInput={(e) => (f.value = e.currentTarget.value)} />`
 */
export interface WizardField<V> {
	get value(): V;
	set value(v: V);
}

/**
 * The signal-backed wizard returned by `createWizard()`.
 *
 * Every property below is a reactive getter: read it inside JSX, `createEffect`
 * or `createMemo` to track it. Destructuring (`const { canGoNext } = wizard`)
 * reads once and loses reactivity, exactly like Solid props.
 */
export interface Wizard<T extends WizardData> {
	// ---- flat reactive getters ----
	readonly currentStepId: StepId;
	readonly currentStep: WizardStepDefinition<T>;
	readonly data: T;
	readonly isCompleted: boolean;
	readonly stepStatuses: Record<StepId, StepStatus>;
	readonly progress: WizardProgress;
	readonly isValid: boolean;
	readonly validationErrors: Record<string, string> | undefined;
	readonly canGoNext: boolean;
	readonly canGoPrevious: boolean;
	readonly canGoBack: boolean;
	readonly isFirstStep: boolean;
	readonly isLastStep: boolean;
	readonly visitedSteps: StepId[];
	readonly availableSteps: StepId[];
	readonly stepHistory: StepId[];
	readonly isValidating: boolean;
	readonly isSubmitting: boolean;
	readonly isNavigating: boolean;
	readonly isLoadingStep: boolean;
	/**
	 * The step a session starts on is being entered (after creation, a reset
	 * or a cancel): its `onEnter` or lazy load is pending. A flag, not a
	 * lock; a `restore()` during the entry turns it off.
	 */
	readonly isEntering: boolean;

	// ---- slice getters ----
	readonly state: WizardStoreState<T>;
	readonly validation: WizardStoreValidation;
	readonly navigation: WizardStoreNavigation;
	readonly loading: WizardStoreLoading;

	readonly actions: WizardStoreActions<T>;

	goNext(): Promise<boolean>;
	goPrevious(): Promise<boolean>;
	goTo(stepId: StepId, options?: GoToOptions): Promise<boolean>;

	/** Stable reference per key; reads are reactive, writes go through `machine.updateField`. */
	field<K extends keyof T>(key: K): WizardField<T[K]>;

	getMachine(): WizardMachine<T>;
	getManager(): WizardStateManager<T>;
	destroy(): Promise<void>;
	readonly isDestroyed: boolean;
}
