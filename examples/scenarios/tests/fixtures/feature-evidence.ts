import type { AnyScenario, Feature } from "../../src";

type AnyStep = AnyScenario["walkthroughs"][number]["steps"][number];

/** What a scenario is made of, for the question "does it use this feature?". */
export interface FeatureEvidence {
	/** The sources of the scenario's folder, without comments. */
	code: string;
	/** The sources of its dedicated test files, without comments. */
	tests: string;
	/** Every step of every walkthrough. */
	steps: AnyStep[];
}

/**
 * How a feature shows in a scenario.
 *
 * - `used`: the scenario uses the API, so it must list the feature. Only for
 *   an API whose use can be told from the sources or the walkthroughs
 *   without a doubt: an export, a builder method, a config key, an action.
 * - `shown`: what must hold for a scenario that lists the feature. Default:
 *   `used`. Wider than `used` where a name has more than one owner
 *   (`onComplete` of a definition and of a plugin) or where listing is a
 *   choice (the state a walkthrough asserts).
 *
 * A feature with neither is a behaviour only a reader can judge.
 */
interface Detector {
	used?: (evidence: FeatureEvidence) => boolean;
	shown?: (evidence: FeatureEvidence) => boolean;
}

const inCode =
	(pattern: RegExp) =>
	({ code }: FeatureEvidence): boolean =>
		pattern.test(code);
const anywhere =
	(pattern: RegExp) =>
	({ code, tests }: FeatureEvidence): boolean =>
		pattern.test(code) || pattern.test(tests);
const inTests =
	(pattern: RegExp) =>
	({ tests }: FeatureEvidence): boolean =>
		pattern.test(tests);
const word = (name: string): RegExp => new RegExp(`\\b${name}\\b`);
const call = (name: string): RegExp => new RegExp(`\\.${name}\\(`);
const either =
	(...checks: Array<(evidence: FeatureEvidence) => boolean>) =>
	(evidence: FeatureEvidence): boolean =>
		checks.some((check) => check(evidence));

/** A step of some walkthrough satisfies `test`. */
const step =
	(test: (step: AnyStep) => boolean) =>
	({ steps }: FeatureEvidence): boolean =>
		steps.some(test);
const action = (name: NonNullable<AnyStep["do"]>) =>
	step((candidate) => candidate.do === name);
const goToWith = (option: "skipValidation" | "skipGuards" | "skipLifecycle") =>
	step(
		(candidate) =>
			candidate.do === "goTo" && candidate.options?.[option] === true,
	);
/** Some walkthrough asserts this key of an expectation. */
const asserts = (key: string, flag?: string) =>
	step((candidate) => {
		const expectation = candidate.expect as Record<string, unknown> | undefined;
		const value = expectation?.[key];
		if (value === undefined) {
			return false;
		}
		return flag === undefined
			? true
			: (value as Record<string, unknown>)[flag] !== undefined;
	});

/** An export of the library the scenario's own code names. */
const exported = (name: string): Detector => ({
	used: inCode(word(name)),
	// A dedicated test may bring an export of its own to the scenario.
	shown: anywhere(word(name)),
});
/** A type or an error class: named by the scenario, or by a test of it. */
const named = (name: string): Detector => ({ shown: anywhere(word(name)) });
/** A builder method. The same name as a property of an object also shows it. */
const builder = (name: string, property = name): Detector => ({
	used: inCode(call(name)),
	shown: inCode(new RegExp(`\\.${name}\\(|\\b${property}\\b`)),
});
/** A key of a plugin's configuration: nobody else uses the word. */
const configKey = (name: string): Detector => ({
	used: inCode(new RegExp(`\\b${name}\\b\\s*[:(,}]`)),
});
/** A method only the machine has: a dedicated test calls it. */
const machineOnly = (name: string): Detector => ({
	shown: anywhere(call(name)),
});
/** State a walkthrough may assert. Listing it is the scenario's choice. */
const asserted = (key: string, flag?: string): Detector => ({
	shown: asserts(key, flag),
});

export const FEATURE_DETECTORS: Record<Feature, Detector> = {
	// Building a wizard
	createWizard: exported("createWizard"),
	createLinearWizard: exported("createLinearWizard"),
	createStep: exported("createStep"),
	"WizardBuilder.addStep": builder("addStep"),
	"WizardBuilder.sequence": builder("sequence"),
	"WizardBuilder.onComplete": builder("onComplete"),
	"WizardBuilder.onCancel": builder("onCancel"),
	"StepBuilder.onEnter": builder("onEnter"),
	"StepBuilder.onLeave": builder("onLeave"),
	"StepBuilder.onSubmit": builder("onSubmit"),
	"StepBuilder.lazy": builder("lazy", "load"),

	// Branching and guards
	"StepBuilder.nextWhen": builder("nextWhen", "conditional"),
	"StepBuilder.nextResolver": builder("nextResolver", "resolver"),
	"StepBuilder.enabled": builder("enabled"),
	andGuards: exported("andGuards"),
	orGuards: exported("orGuards"),
	notGuard: exported("notGuard"),

	// Validation
	"StepBuilder.required": builder("required"),
	"StepBuilder.validateWithSchema": builder("validateWithSchema"),
	requiredFields: exported("requiredFields"),
	RequiredFieldsOptions: {
		shown: inCode(/\b(defaultMessage|messages)\b\s*:/),
	},
	createValidator: exported("createValidator"),
	combineValidators: exported("combineValidators"),
	createStandardSchemaValidator: exported("createStandardSchemaValidator"),
	"StandardSchemaValidatorOptions.mapIssueToField":
		configKey("mapIssueToField"),
	"StandardSchemaValidatorOptions.formatMessage": configKey("formatMessage"),
	"WizardMachine.validate": {
		used: action("validate"),
		shown: either(action("validate"), inTests(/\.validate\(\)/)),
	},
	"WizardMachine.validateAll": {
		used: action("validateAll"),
		shown: either(action("validateAll"), inTests(call("validateAll"))),
	},
	ValidationSummary: {
		shown: either(asserts("summary"), anywhere(word("ValidationSummary"))),
	},
	"WizardState.isValid": asserted("isValid"),

	// Navigation
	"WizardMachine.goPrevious": { used: action("previous") },
	"WizardMachine.goBack": {
		used: action("back"),
		shown: either(action("back"), inTests(/\bgoBack\b/)),
	},
	"WizardMachine.goTo": { used: action("goTo") },
	"GoToOptions.skipValidation": { used: goToWith("skipValidation") },
	"GoToOptions.skipGuards": { used: goToWith("skipGuards") },
	"GoToOptions.skipLifecycle": { used: goToWith("skipLifecycle") },
	"WizardMachine.reset": { used: action("reset") },
	"WizardMachine.cancel": { used: action("cancel") },
	"WizardMachine.preloadStep": { used: action("preload") },
	"WizardMachine.clearHistory": machineOnly("clearHistory"),
	"WizardMachine.canNavigateToStep": machineOnly("canNavigateToStep"),
	"WizardMachine.getAvailableSteps": machineOnly("getAvailableSteps"),
	"WizardMachine.getNextStepId": machineOnly("getNextStepId"),
	"WizardMachine.getPreviousStepId": machineOnly("getPreviousStepId"),
	"WizardMachine.canSubmit": machineOnly("canSubmit"),

	// State and progress
	"WizardState.progress": asserted("progress"),
	"WizardProgress.isLastStep": asserted("isLastStep"),
	"WizardState.stepStatuses": asserted("statuses"),
	"WizardMachine.getStepStatus": machineOnly("getStepStatus"),
	"WizardMachine.setStepStatus": machineOnly("setStepStatus"),
	"WizardState.isLoadingStep": asserted("isLoadingStep"),
	"WizardMachine.isBusy": {
		shown: either(asserts("isBusy"), inTests(/\.isBusy\b/)),
	},
	"loading.isNavigating": asserted("loading", "isNavigating"),
	"loading.isSubmitting": asserted("loading", "isSubmitting"),
	"navigation.canGoNext": asserted("navigation", "canGoNext"),
	"navigation.canGoPrevious": asserted("navigation", "canGoPrevious"),
	"navigation.isLastStep": asserted("navigation", "isLastStep"),
	"navigation.availableSteps": asserted("navigation", "availableSteps"),

	// Data
	"WizardMachine.updateField": {
		shown: either(action("fill"), inTests(call("updateField"))),
	},
	"WizardMachine.updateData": {
		used: inCode(/\bderive\b/),
		shown: either(inCode(/\bderive\b/), inTests(call("updateData"))),
	},
	"WizardMachine.watchField": machineOnly("watchField"),
	"WizardEvents.onDataChange": {
		used: inCode(/\bderive\b/),
		shown: either(inCode(/\bderive\b/), inTests(word("onDataChange"))),
	},
	"WizardMachine.serialize": machineOnly("serialize"),
	"WizardMachine.restore": machineOnly("restore"),

	// Context and errors
	WizardContext: { used: inCode(/\bcontext\b\s*[:,}]/) },
	"WizardContext.signal": { shown: anywhere(word("signal")) },
	ApiContext: exported("ApiContext"),
	RouterContext: exported("RouterContext"),
	"WizardEvents.onError": {
		shown: either(
			step(
				(candidate) =>
					typeof candidate.expect?.banner === "string" ||
					(candidate.expect?.events ?? []).some((event) =>
						event.startsWith("error:"),
					),
			),
			inTests(word("onError")),
		),
	},
	WizardAbortError: named("WizardAbortError"),
	WizardDestroyedError: named("WizardDestroyedError"),
	WizardRestoreError: named("WizardRestoreError"),
	WizardStepLoadError: named("WizardStepLoadError"),

	// Plugins
	WizardPlugin: exported("WizardPlugin"),
	"WizardPlugin.onInit": configKey("onInit"),
	"WizardPlugin.destroy": {
		shown: inCode(/\bdestroy\b\s*[:(]/),
	},
	"WizardPlugin.beforeTransition": configKey("beforeTransition"),
	"WizardPlugin.afterTransition": configKey("afterTransition"),
	"WizardPlugin.onDataChange": {
		shown: inCode(/\bonDataChange\b\s*[:(]/),
	},
	"WizardPlugin.onReset": configKey("onReset"),
	"WizardPlugin.onComplete": {
		shown: inCode(/\bonComplete\b\s*[:(]/),
	},
	"WizardPlugin.onError": {
		shown: inCode(/\bonError\b\s*[:(]/),
	},
	createLoggingPlugin: exported("createLoggingPlugin"),
	createAnalyticsPlugin: exported("createAnalyticsPlugin"),
	"AnalyticsPluginConfig.onStepView": configKey("onStepView"),
	"AnalyticsPluginConfig.onStepComplete": configKey("onStepComplete"),
	"AnalyticsPluginConfig.onBacktrack": configKey("onBacktrack"),
	"AnalyticsPluginConfig.onDropOff": configKey("onDropOff"),
	"AnalyticsPluginConfig.onWizardComplete": configKey("onWizardComplete"),
	"AnalyticsPluginConfig.now": { shown: inCode(/\bnow\b\s*[:,(]/) },
	"AnalyticsPlugin.getReport": { used: anywhere(call("getReport")) },

	// Persistence
	createPersistencePlugin: exported("createPersistencePlugin"),
	localStorageAdapter: exported("localStorageAdapter"),
	sessionStorageAdapter: exported("sessionStorageAdapter"),
	StorageLike: exported("StorageLike"),
	WizardPersistenceAdapter: exported("WizardPersistenceAdapter"),
	// `version` is also a property of a stored record: no proof of use.
	"PersistencePluginConfig.version": { shown: inCode(/\bversion\b\s*:/) },
	"PersistencePluginConfig.debounceMs": configKey("debounceMs"),
	"PersistencePluginConfig.maxAgeMs": configKey("maxAgeMs"),
	"PersistencePluginConfig.restoreOnInit": configKey("restoreOnInit"),
	"PersistencePluginConfig.clearOnComplete": configKey("clearOnComplete"),
	"PersistencePluginConfig.clearOnReset": {
		used: inCode(/\bclearOnReset\b\s*[:(,}]/),
		// Its default is shown by a reset of a wizard that keeps a draft.
		shown: either(
			inCode(/\bclearOnReset\b/),
			(evidence) =>
				/\bcreatePersistencePlugin\b/.test(evidence.code) &&
				action("reset")(evidence),
		),
	},
	"PersistencePluginConfig.flushOnUnload": configKey("flushOnUnload"),
	"PersistencePluginConfig.beforeSave": configKey("beforeSave"),
	"PersistencePluginConfig.onRestored": configKey("onRestored"),
	"PersistencePluginConfig.onRestoreSkipped": configKey("onRestoreSkipped"),
	"PersistencePluginConfig.onRestoreError": configKey("onRestoreError"),
	"PersistencePluginConfig.onSaveError": configKey("onSaveError"),
	PersistenceSkipReason: {
		shown: either(inCode(/\bonRestoreSkipped\b/), inTests(/status: "skipped"/)),
	},
	"PersistencePlugin.ready": { shown: anywhere(/\.ready\b/) },
	"PersistencePlugin.flush": { shown: anywhere(call("flush")) },
	"PersistencePlugin.clear": { shown: anywhere(call("clear")) },

	// Behaviours: a reader judges them, with a few exceptions.
	"async validator": {},
	"async guard": {},
	"async resolver": {},
	"failing resolver or guard": {},
	"failing submit and retry": {},
	"data patch from onSubmit": {},
	"early exit": {},
	"form-level error": {},
	"overlapping validations": {},
	"superseded operations": {},
	"after completion": {
		shown: step((candidate) => candidate.expect?.completed === true),
	},
	"dependent fields": { used: inCode(/\bderive\b/) },
	"reset with data": {
		used: step(
			(candidate) => candidate.do === "reset" && candidate.to !== undefined,
		),
	},
	"plugin order and isolation": {},
	"two machines": { shown: inTests(/new WizardMachine/) },
	"browser Back and Forward": {},
	"deep link": {},
	"performance at scale": {},
	Zod: { used: inCode(/from "zod"/) },
	Valibot: { used: inCode(/from "valibot"/) },
};

/** A source without its comments, so that a word in prose is no evidence. */
export function withoutComments(source: string): string {
	return source
		.replace(/\/\*[\s\S]*?\*\//g, "")
		.replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

/**
 * What is wrong with the features a scenario lists: one it uses and does not
 * list, one it lists and does not show, one listed twice, or a list that is
 * not in the order of the vocabulary.
 */
export function featureProblems(
	listed: readonly Feature[],
	vocabulary: readonly Feature[],
	evidence: FeatureEvidence,
): string[] {
	const problems: string[] = [];
	for (const feature of vocabulary) {
		const detector = FEATURE_DETECTORS[feature];
		const shown = detector.shown ?? detector.used;
		if (detector.used?.(evidence) && !listed.includes(feature)) {
			problems.push(`uses "${feature}" and does not list it`);
		}
		if (listed.includes(feature) && shown && !shown(evidence)) {
			problems.push(`lists "${feature}" and does not show it`);
		}
	}
	if (new Set(listed).size !== listed.length) {
		problems.push("lists a feature twice");
	}
	const ordered = vocabulary.filter((feature) => listed.includes(feature));
	if (ordered.join("\n") !== listed.join("\n")) {
		problems.push(
			`is not in the order of the vocabulary: expected ${JSON.stringify(ordered)}`,
		);
	}
	return problems;
}
