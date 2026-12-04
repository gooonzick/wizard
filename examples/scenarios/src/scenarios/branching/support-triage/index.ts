import { defineScenario } from "../../../define-scenario";
import { createTriageDefinition } from "./definition";
import { triageFields } from "./fields";
import {
	createSupportDesk,
	createTriageFixture,
	type TriageContext,
	type TriageFixture,
} from "./support-desk";
import {
	initialTriageData,
	type TriageData,
	type TriageOptions,
} from "./types";
import { triageWalkthroughs } from "./walkthroughs";

export const supportTriage = defineScenario<
	TriageData,
	TriageOptions,
	TriageFixture
>({
	id: "support-triage",
	group: "branching",
	title: "Support troubleshooting tree",
	summary:
		'"The internet is not working": a decision tree five questions deep with three ways to end. Back follows the path that was taken, and the step list only shows the path ahead.',
	features: [
		"createWizard",
		"StepBuilder.onSubmit",
		"StepBuilder.nextWhen",
		"StepBuilder.enabled",
		"StepBuilder.required",
		"createValidator",
		"WizardMachine.goPrevious",
		"WizardMachine.goBack",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"GoToOptions.skipGuards",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardMachine.clearHistory",
		"WizardMachine.getPreviousStepId",
		"WizardContext",
	],
	createFixture: createTriageFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (options = {}, fixture = createTriageFixture()) => {
		const context: TriageContext = {
			desk: createSupportDesk(options, fixture),
		};
		return {
			definition: createTriageDefinition(),
			initialData: { ...initialTriageData },
			context,
		};
	},
	fields: triageFields,
	walkthroughs: triageWalkthroughs,
	dedicatedTests: [
		{
			features: [
				"WizardMachine.goBack",
				"WizardMachine.clearHistory",
				"WizardMachine.getPreviousStepId",
			],
			file: "scenarios/tests/support-triage.test.ts",
			why: "The runners have no goBack control, and getPreviousStepId and clearHistory are queries and commands only the machine has.",
		},
		// goBack(n) through the three bindings that expose it. The Solid
		// binding has none.
		{
			features: ["WizardMachine.goBack"],
			file: "react-examples/tests/support-triage-go-back.test.tsx",
			why: "The generic runner has no goBack control: the walkthroughs that use it run on the machine only.",
		},
		{
			features: ["WizardMachine.goBack"],
			file: "vue-examples/tests/support-triage-go-back.test.ts",
			why: "The generic runner has no goBack control: the walkthroughs that use it run on the machine only.",
		},
		{
			features: ["WizardMachine.goBack"],
			file: "svelte-examples/tests/support-triage-go-back.test.ts",
			why: "The generic runner has no goBack control: the walkthroughs that use it run on the machine only.",
		},
	],
});
