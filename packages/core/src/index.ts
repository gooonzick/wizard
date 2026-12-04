// Base types

// Builders
export { createStep, StepBuilder } from "./builders/create-step";
export {
	createLinearWizard,
	createWizard,
	WizardBuilder,
} from "./builders/create-wizard";
// Errors
export {
	WizardAbortError,
	WizardConfigurationError,
	WizardDestroyedError,
	WizardError,
	WizardNavigationError,
	WizardRestoreError,
	WizardStepLoadError,
	WizardValidationError,
} from "./errors";
// The patch an `onSubmit` returns
export { type DataPatch, patchData } from "./machine/data-patch";
// Transitions
export {
	andGuards,
	evaluateGuard,
	notGuard,
	orGuards,
	resolveTransition,
} from "./machine/transitions";
// Validators
export {
	alwaysValid,
	combineValidators,
	createStandardSchemaValidator,
	createValidator,
	type RequiredFieldsOptions,
	requiredFields,
	type StandardSchemaValidatorOptions,
} from "./machine/validators";

// Machine
export {
	type GoToOptions,
	type NavigationOutcome,
	type WizardEvents,
	WizardMachine,
	type WizardSerializedState,
	type WizardState,
} from "./machine/wizard-machine";
export type {
	AnalyticsPlugin,
	AnalyticsPluginConfig,
	AnalyticsReport,
	BacktrackEntry,
} from "./plugins/analytics";
// Plugins (WIZ-007)
export { createAnalyticsPlugin } from "./plugins/analytics";
export { createLoggingPlugin } from "./plugins/logging";
export type {
	PersistedWizardSnapshot,
	PersistencePlugin,
	PersistencePluginConfig,
	PersistenceRestoreOutcome,
	PersistenceSkipReason,
	WizardPersistenceAdapter,
} from "./plugins/persistence";
// Persistence plugin (WIZ-006)
export { createPersistencePlugin } from "./plugins/persistence";
export type {
	StorageLike,
	WebStorageAdapterOptions,
} from "./plugins/storage-adapters";
export {
	localStorageAdapter,
	sessionStorageAdapter,
} from "./plugins/storage-adapters";
export type {
	DeepReadonly,
	ErrorContext,
	TransitionEvent,
	WizardMachineReadonly,
	WizardPlugin,
} from "./plugins/types";
export type {
	StepId,
	StepValidationSummary,
	SyncOrAsync,
	ValidationResult,
	ValidationSummary,
	WizardContext,
	WizardData,
} from "./types/base";
// Context utilities
export {
	type ApiContext,
	createWizardContext,
	type ExtendContext,
	type LoggerContext,
	type RouterContext,
} from "./types/context";
// Definition types
export type { CompleteHandler, WizardDefinition } from "./types/definition";
// Step types
export type {
	LazyStepImplementation,
	LifecycleHook,
	StepLoader,
	StepMeta,
	StepStatus,
	SubmitHandler,
	Validator,
	WizardProgress,
	WizardStepDefinition,
} from "./types/step";
// Transition types
export type {
	ConditionalBranch,
	StepGuard,
	StepTransition,
	StepTransitionResolver,
} from "./types/transitions";
