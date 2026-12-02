import { defineScenario } from "../../../define-scenario";
import { createInsuranceQuoteDefinition } from "./definition";
import { insuranceQuoteFields } from "./fields";
import {
	type InsuranceQuoteData,
	type InsuranceQuoteOptions,
	initialInsuranceQuoteData,
} from "./types";
import { createUnderwritingRules, type QuoteContext } from "./underwriting";
import { insuranceQuoteWalkthroughs } from "./walkthroughs";

export const insuranceQuote = defineScenario<
	InsuranceQuoteData,
	InsuranceQuoteOptions
>({
	id: "insurance-quote",
	group: "branching",
	title: "Insurance quote",
	summary:
		"Car, home or life: which steps are asked follows from combined rules, and the progress follows the steps.",
	features: [
		"createWizard",
		"StepBuilder.enabled",
		"andGuards",
		"orGuards",
		"notGuard",
		"StepBuilder.required",
		"createValidator",
		"combineValidators",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"GoToOptions.skipGuards",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardState.progress",
		"WizardState.stepStatuses",
		"navigation.availableSteps",
		"WizardContext",
		"WizardEvents.onError",
		"async guard",
		"failing resolver or guard",
	],
	create: (options) => {
		const context: QuoteContext = {
			underwriting: createUnderwritingRules(options),
		};
		return {
			definition: createInsuranceQuoteDefinition(),
			initialData: { ...initialInsuranceQuoteData },
			context,
		};
	},
	fields: insuranceQuoteFields,
	walkthroughs: insuranceQuoteWalkthroughs,
	dedicatedTests: [
		{
			features: ["andGuards", "orGuards"],
			file: "scenarios/tests/insurance-quote.test.ts",
			why: "A guard built with a combinator rejects where a plain one throws, and the rejections the library drops are unhandled. The harness observes every promise of a definition, so no walkthrough can show them: the test counts them on a bare machine.",
		},
	],
});
