// Public surface for the example apps: the catalog, the authoring types and
// the runner contract. Framework-free and DOM-free. Test drivers live behind
// `@wizardkit/example-scenarios/testing` and `@wizardkit/example-scenarios/dom`.
export { defineScenario } from "./define-scenario";
export {
	FEATURE_GROUPS,
	FEATURES,
	type Feature,
	type FeatureGroup,
} from "./features";
export { createGates } from "./gates";
export {
	getScenario,
	scenarioGroups,
	scenarios,
	type WalkthroughCase,
	walkthroughCases,
} from "./registry";
export {
	controlShowsValue,
	fieldOptions,
	fromControlValue,
	GOTO_OPTIONS,
	type GoToOptionName,
	isBannerError,
	LOADING_ATTRIBUTES,
	loadingAttributes,
	NAVIGATION_ATTRIBUTES,
	navigationAttributes,
	PRIMARY_LABELS,
	type PrimaryAction,
	primaryAction,
	TEST_IDS,
	toControlValue,
	visibleFields,
} from "./runner-contract";
export {
	createRunnerController,
	type RunnerActionKind,
	type RunnerActionRecord,
	type RunnerActionState,
	type RunnerBinding,
	type RunnerButtons,
	type RunnerController,
	type RunnerSnapshot,
} from "./runner-controller";
export type {
	ActionOutcome,
	AnyScenario,
	DedicatedTest,
	DriverAction,
	Environment,
	Expectation,
	FieldKind,
	FieldName,
	FieldOption,
	FieldOptions,
	FieldSpec,
	FieldValue,
	Gates,
	KnownIssue,
	LoadingFlags,
	NavigationFlags,
	ObservedState,
	RunnerId,
	RunnerScope,
	Scenario,
	ScenarioCreateOptions,
	ScenarioFixture,
	ScenarioGroup,
	ScenarioInstance,
	Walkthrough,
	WalkthroughAction,
	WalkthroughStep,
	WizardDriver,
} from "./types";
