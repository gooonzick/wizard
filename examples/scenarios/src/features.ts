/**
 * The vocabulary of `Scenario.features` and `DedicatedTest.features`: every
 * library feature a scenario can say it exercises, under the heading a
 * reader looks it up by. `Feature` is the union of the names, so a name that
 * is not listed here does not compile.
 *
 * How a feature is named:
 *
 * - an export of `@wizardkit/core` by its name: `createWizard`,
 *   `requiredFields`, `WizardStepLoadError`, `RouterContext`;
 * - a member as `Owner.member`, the owner being the exported type it belongs
 *   to: `StepBuilder.nextWhen`, `GoToOptions.skipValidation`,
 *   `PersistencePluginConfig.debounceMs`, `WizardPlugin.beforeTransition`.
 *   Never the bare word: `validate`, `version` or `onComplete` alone do not
 *   say whose they are;
 * - `WizardMachine.<method>` also stands for the action of the same name
 *   that the bindings expose (`goTo`, `reset`, `validateAll`), and
 *   `StepBuilder.<method>` / `WizardBuilder.<method>` for the property of
 *   the same name in a definition written as an object;
 * - `loading.<flag>` and `navigation.<flag>` are the slices of a binding,
 *   which `@wizardkit/core` has no type for;
 * - a behaviour that is no single API is one of the phrases of the last
 *   group, in lower case.
 *
 * A scenario lists a feature when its definition, its plugins, a walkthrough
 * or a dedicated test of it uses the API or shows the behaviour. Nothing that
 * belongs to the catalog's own harness (field specs, fixtures, gates) is a
 * feature. `tests/features.test.ts` holds every scenario to its list.
 */
export const FEATURE_GROUPS = {
	"Building a wizard": [
		"createWizard",
		"createLinearWizard",
		"createStep",
		"WizardBuilder.addStep",
		"WizardBuilder.sequence",
		"WizardBuilder.onComplete",
		"WizardBuilder.onCancel",
		"StepBuilder.onEnter",
		"StepBuilder.onLeave",
		"StepBuilder.onSubmit",
		"StepBuilder.lazy",
	],
	"Branching and guards": [
		"StepBuilder.nextWhen",
		"StepBuilder.nextResolver",
		"StepBuilder.enabled",
		"andGuards",
		"orGuards",
		"notGuard",
	],
	Validation: [
		"StepBuilder.required",
		"StepBuilder.validateWithSchema",
		"requiredFields",
		"RequiredFieldsOptions",
		"createValidator",
		"combineValidators",
		"createStandardSchemaValidator",
		"StandardSchemaValidatorOptions.mapIssueToField",
		"StandardSchemaValidatorOptions.formatMessage",
		"WizardMachine.validate",
		"WizardMachine.validateAll",
		"ValidationSummary",
		"WizardState.isValid",
	],
	Navigation: [
		"WizardMachine.goPrevious",
		"WizardMachine.goBack",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"GoToOptions.skipGuards",
		"GoToOptions.skipLifecycle",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardMachine.preloadStep",
		"WizardMachine.clearHistory",
		"WizardMachine.canNavigateToStep",
		"WizardMachine.getAvailableSteps",
		"WizardMachine.getNextStepId",
		"WizardMachine.getPreviousStepId",
		"WizardMachine.canSubmit",
	],
	"State and progress": [
		"WizardState.progress",
		"WizardProgress.isLastStep",
		"WizardState.stepStatuses",
		"WizardMachine.getStepStatus",
		"WizardMachine.setStepStatus",
		"WizardState.isLoadingStep",
		"WizardMachine.isBusy",
		"loading.isNavigating",
		"loading.isSubmitting",
		"navigation.canGoNext",
		"navigation.canGoPrevious",
		"navigation.isLastStep",
		"navigation.availableSteps",
	],
	Data: [
		"WizardMachine.updateField",
		"WizardMachine.updateData",
		"WizardMachine.watchField",
		"WizardEvents.onDataChange",
		"WizardMachine.serialize",
		"WizardMachine.restore",
	],
	"Context and errors": [
		"WizardContext",
		"WizardContext.signal",
		"ApiContext",
		"RouterContext",
		"WizardEvents.onError",
		"WizardAbortError",
		"WizardDestroyedError",
		"WizardRestoreError",
		"WizardStepLoadError",
	],
	Plugins: [
		"WizardPlugin",
		"WizardPlugin.onInit",
		"WizardPlugin.destroy",
		"WizardPlugin.beforeTransition",
		"WizardPlugin.afterTransition",
		"WizardPlugin.onDataChange",
		"WizardPlugin.onReset",
		"WizardPlugin.onComplete",
		"WizardPlugin.onError",
		"createLoggingPlugin",
		"createAnalyticsPlugin",
		"AnalyticsPluginConfig.onStepView",
		"AnalyticsPluginConfig.onStepComplete",
		"AnalyticsPluginConfig.onBacktrack",
		"AnalyticsPluginConfig.onDropOff",
		"AnalyticsPluginConfig.onWizardComplete",
		"AnalyticsPluginConfig.now",
		"AnalyticsPlugin.getReport",
	],
	Persistence: [
		"createPersistencePlugin",
		"localStorageAdapter",
		"sessionStorageAdapter",
		"StorageLike",
		"WizardPersistenceAdapter",
		"PersistencePluginConfig.version",
		"PersistencePluginConfig.debounceMs",
		"PersistencePluginConfig.maxAgeMs",
		"PersistencePluginConfig.restoreOnInit",
		"PersistencePluginConfig.clearOnComplete",
		"PersistencePluginConfig.clearOnReset",
		"PersistencePluginConfig.flushOnUnload",
		"PersistencePluginConfig.beforeSave",
		"PersistencePluginConfig.onRestored",
		"PersistencePluginConfig.onRestoreSkipped",
		"PersistencePluginConfig.onRestoreError",
		"PersistencePluginConfig.onSaveError",
		"PersistenceSkipReason",
		"PersistencePlugin.ready",
		"PersistencePlugin.flush",
		"PersistencePlugin.clear",
	],
	Behaviours: [
		"async validator",
		"async guard",
		"async resolver",
		"failing resolver or guard",
		"failing submit and retry",
		"data patch from onSubmit",
		"early exit",
		"form-level error",
		"overlapping validations",
		"superseded operations",
		"after completion",
		"dependent fields",
		"reset with data",
		"plugin order and isolation",
		"two machines",
		"browser Back and Forward",
		"deep link",
		"performance at scale",
		"Zod",
		"Valibot",
	],
} as const satisfies Record<string, readonly string[]>;

/** A heading of the vocabulary: how the feature index of the docs is grouped. */
export type FeatureGroup = keyof typeof FEATURE_GROUPS;

/** A library feature a scenario can say it exercises. See `FEATURE_GROUPS`. */
export type Feature = (typeof FEATURE_GROUPS)[FeatureGroup][number];

/** Every feature of the vocabulary, in the order of `FEATURE_GROUPS`. */
export const FEATURES: readonly Feature[] =
	Object.values(FEATURE_GROUPS).flat();
