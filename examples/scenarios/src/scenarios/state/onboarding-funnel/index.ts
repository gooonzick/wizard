import { defineScenario } from "../../../define-scenario";
import {
	createOnboardingDefinition,
	type OnboardingContext,
} from "./definition";
import { onboardingFields } from "./fields";
import { createOnboardingFixture, type OnboardingFixture } from "./fixture";
import { createFunnelPlugins } from "./plugins";
import {
	initialOnboardingData,
	type OnboardingData,
	type OnboardingOptions,
} from "./types";
import { onboardingWalkthroughs } from "./walkthroughs";

export const onboardingFunnel = defineScenario<
	OnboardingData,
	OnboardingOptions,
	OnboardingFixture
>({
	id: "onboarding-funnel",
	group: "state",
	title: "Onboarding funnel",
	summary:
		"An onboarding with a role-specific step, measured from outside: the analytics plugin times every step, counts the ways back and reports who left, and the logging plugin writes down every hook.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"StepBuilder.nextWhen",
		"StepBuilder.enabled",
		"StepBuilder.required",
		"createValidator",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardContext",
		"WizardPlugin",
		"WizardPlugin.onInit",
		"WizardPlugin.beforeTransition",
		"WizardPlugin.afterTransition",
		"createLoggingPlugin",
		"createAnalyticsPlugin",
		"AnalyticsPluginConfig.onStepView",
		"AnalyticsPluginConfig.onStepComplete",
		"AnalyticsPluginConfig.onBacktrack",
		"AnalyticsPluginConfig.onDropOff",
		"AnalyticsPluginConfig.onWizardComplete",
		"AnalyticsPluginConfig.now",
		"AnalyticsPlugin.getReport",
		"createPersistencePlugin",
		"localStorageAdapter",
		"StorageLike",
		"PersistencePluginConfig.debounceMs",
	],
	createFixture: createOnboardingFixture,
	// The app's Scenarios view passes no fixture: the reports then go to one
	// that nobody reads.
	create: (options = {}, fixture = createOnboardingFixture(options)) => {
		const context: OnboardingContext = {
			accounts: {
				async finishOnboarding(answers) {
					await fixture.gates.pass("finish");
					fixture.onboarded.push({ ...answers });
				},
			},
		};
		return {
			definition: createOnboardingDefinition(),
			initialData: { ...initialOnboardingData },
			context,
			plugins: createFunnelPlugins(
				options,
				fixture.openPage(),
				fixture.clock,
				fixture.storage,
			),
		};
	},
	fields: onboardingFields,
	walkthroughs: onboardingWalkthroughs,
	dedicatedTests: [
		{
			features: ["createAnalyticsPlugin", "createPersistencePlugin"],
			file: "scenarios/tests/onboarding-funnel.test.ts",
			why: "A walkthrough cannot build two machines from one set of plugin objects, which is what a binding does under React StrictMode.",
		},
	],
});
