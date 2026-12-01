// Internal (for advanced use)
// Re-export from state package for convenience
export type {
	WizardProgress,
	WizardSerializedState,
} from "@wizardkit/core";
export { WizardRestoreError } from "@wizardkit/core";
export {
	type LoadingState,
	type NavigationState,
	type StateSnapshot,
	type SubscriptionChannel,
	type ValidationState,
	WizardStateManager,
} from "@wizardkit/state";

// Types from types.ts
export type {
	CancelFn,
	CanSubmitFn,
	ResetFn,
	RestoreFn,
	SerializeFn,
	SetDataFn,
	SubmitFn,
	UpdateDataFn,
	UpdateFieldFn,
	UseWizardActions,
	UseWizardLoading,
	UseWizardNavigation,
	UseWizardNavigationActions,
	UseWizardNavigationState,
	UseWizardOptions,
	UseWizardReturn,
	UseWizardState,
	UseWizardValidation,
	ValidateAllFn,
	ValidateFn,
} from "./types";

// Main composable
export { useWizard, useWizard as default } from "./use-wizard";

// Granular composables for fine-grained subscriptions
export {
	useWizardActions,
	useWizardData,
	useWizardField,
	useWizardLoading,
	useWizardNavigation,
	useWizardValidation,
} from "./use-wizard-granular";

// Provider for context sharing
export {
	createTypedWizardProvider,
	useWizardProviderContext,
	WizardProvider,
	type WizardProviderProps,
} from "./wizard-provider";
