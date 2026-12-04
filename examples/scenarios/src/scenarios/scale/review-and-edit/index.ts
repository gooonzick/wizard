import { defineScenario } from "../../../define-scenario";
import type { ScenarioCreateOptions } from "../../../types";
import {
	createRentalContext,
	createReviewAndEditFixture,
	type ReviewAndEditFixture,
} from "./application-service";
import { createRentalDefinition } from "./definition";
import { reviewAndEditFields } from "./fields";
import { initialRentalApplication, type RentalApplicationData } from "./types";
import { reviewAndEditWalkthroughs } from "./walkthroughs";

export const reviewAndEdit = defineScenario<
	RentalApplicationData,
	ScenarioCreateOptions,
	ReviewAndEditFixture
>({
	id: "review-and-edit",
	group: "scale",
	title: "Edit from the review step",
	summary:
		"A rental application in four sections and a review. A section can be opened again from the review, a step that was not reached yet cannot, and an edit can lock what was already done.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"StepBuilder.onEnter",
		"StepBuilder.enabled",
		"andGuards",
		"WizardMachine.validate",
		"WizardMachine.validateAll",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"GoToOptions.skipGuards",
		"GoToOptions.skipLifecycle",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardMachine.clearHistory",
		"WizardMachine.canNavigateToStep",
		"WizardMachine.getAvailableSteps",
		"WizardMachine.getStepStatus",
		"WizardMachine.setStepStatus",
		"navigation.availableSteps",
		"WizardContext",
	],
	createFixture: createReviewAndEditFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (_options, fixture = createReviewAndEditFixture()) => ({
		definition: createRentalDefinition(),
		initialData: { ...initialRentalApplication },
		context: createRentalContext(fixture),
	}),
	fields: reviewAndEditFields,
	walkthroughs: reviewAndEditWalkthroughs,
	dedicatedTests: [
		{
			features: [
				"WizardMachine.clearHistory",
				"WizardMachine.canNavigateToStep",
				"WizardMachine.getAvailableSteps",
				"WizardMachine.getStepStatus",
				"WizardMachine.setStepStatus",
			],
			file: "scenarios/tests/review-and-edit.test.ts",
			why: "Only WizardMachine answers these: no binding exposes them, so the generic runner has no control for them.",
		},
	],
});
