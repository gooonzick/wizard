import { defineScenario } from "../../../define-scenario";
import {
	createAssessmentService,
	type QuestionnaireContext,
} from "./assessment-service";
import { createChunkLoader } from "./chunks";
import { createQuestionnaireDefinition } from "./definition";
import { fiftyStepsFields } from "./fields";
import { createFiftyStepsFixture, type FiftyStepsFixture } from "./fixture";
import { blankAnswers, completeAnswers } from "./questions";
import type { FiftyStepsOptions, QuestionnaireData } from "./types";
import { fiftyStepsWalkthroughs } from "./walkthroughs";

export const fiftySteps = defineScenario<
	QuestionnaireData,
	FiftyStepsOptions,
	FiftyStepsFixture
>({
	id: "fifty-steps",
	group: "scale",
	title: "50-step wizard",
	summary:
		"A vendor security questionnaire generated from a question bank: fifty steps, forty-five of which load their rules on first use.",
	features: [
		"createWizard",
		"WizardBuilder.sequence",
		"WizardBuilder.onComplete",
		"StepBuilder.lazy",
		"StepBuilder.enabled",
		"StepBuilder.required",
		"requiredFields",
		"createValidator",
		"combineValidators",
		"WizardMachine.validate",
		"WizardMachine.validateAll",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"GoToOptions.skipGuards",
		"GoToOptions.skipLifecycle",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardMachine.preloadStep",
		"WizardState.progress",
		"WizardState.isLoadingStep",
		"WizardContext",
		"WizardStepLoadError",
		"reset with data",
		"performance at scale",
	],
	createFixture: createFiftyStepsFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (options = {}, fixture = createFiftyStepsFixture(options)) => {
		const context: QuestionnaireContext = {
			assessments: createAssessmentService(fixture),
		};
		return {
			definition: createQuestionnaireDefinition(
				createChunkLoader(options, fixture),
			),
			initialData: blankAnswers(),
			context,
			resets: { answered: completeAnswers() },
		};
	},
	fields: fiftyStepsFields,
	walkthroughs: fiftyStepsWalkthroughs,
	dedicatedTests: [
		{
			features: ["performance at scale"],
			file: "scenarios/tests/fifty-steps.test.ts",
			why: "A walkthrough has no clock and cannot count calls: the cost of building, walking, validating and reading fifty steps is measured on the machine.",
		},
		{
			features: ["WizardMachine.preloadStep"],
			file: "scenarios/tests/fifty-steps.test.ts",
			why: "What machine.preloadStep() itself answers when the chunk fails (a driver's preload never fails the action, as in the bindings), and how often the wizard notifies while a navigation joins a preload in flight. The walkthroughs cover the flags and the requests.",
		},
	],
});
