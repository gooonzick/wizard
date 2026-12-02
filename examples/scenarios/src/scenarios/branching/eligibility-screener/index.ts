import { defineScenario } from "../../../define-scenario";
import { createScreenerDefinition } from "./definition";
import { screenerFields } from "./fields";
import {
	createScreenerContext,
	createScreenerFixture,
	type ScreenerFixture,
} from "./rule-book";
import {
	initialScreenerData,
	type ScreenerData,
	type ScreenerOptions,
} from "./types";
import { screenerWalkthroughs } from "./walkthroughs";

export const eligibilityScreener = defineScenario<
	ScreenerData,
	ScreenerOptions,
	ScreenerFixture
>({
	id: "eligibility-screener",
	group: "branching",
	title: "Eligibility screener",
	summary:
		'A benefits screener that ends as soon as an answer rules the applicant out. One exit is known at once, two depend on a rule lookup: there the button reads "Next" and completes the wizard.',
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"StepBuilder.nextWhen",
		"StepBuilder.nextResolver",
		"StepBuilder.enabled",
		"StepBuilder.required",
		"requiredFields",
		"createValidator",
		"combineValidators",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardMachine.getNextStepId",
		"WizardMachine.canSubmit",
		"WizardProgress.isLastStep",
		"navigation.canGoNext",
		"navigation.isLastStep",
		"WizardContext",
		"async guard",
		"async resolver",
		"early exit",
	],
	createFixture: createScreenerFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (options = {}, fixture = createScreenerFixture(options)) => ({
		definition: createScreenerDefinition(),
		initialData: { ...initialScreenerData },
		context: createScreenerContext(options, fixture),
	}),
	fields: screenerFields,
	walkthroughs: screenerWalkthroughs,
	dedicatedTests: [
		{
			features: ["WizardMachine.getNextStepId", "WizardMachine.canSubmit"],
			file: "scenarios/tests/eligibility-screener.test.ts",
			why: "Queries only the machine answers: the generic runner has no control for them.",
		},
	],
});
