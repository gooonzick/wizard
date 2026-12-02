import { defineScenario } from "../../../define-scenario";
import type { ScenarioCreateOptions } from "../../../types";
import { createSurveyDefinition } from "./definition";
import { createSurveyFields } from "./fields";
import { feedbackSurvey } from "./survey-config";
import { emptyAnswers } from "./survey-engine";
import type { SurveyAnswers, SurveyContext, SurveyFixture } from "./types";
import { skipLogicSurveyWalkthroughs } from "./walkthroughs";

function createSurveyFixture(): SurveyFixture {
	const fixture: SurveyFixture = {
		responses: [],
		observe: () => ({ responses: fixture.responses }),
	};
	return fixture;
}

export const skipLogicSurvey = defineScenario<
	SurveyAnswers,
	ScenarioCreateOptions,
	SurveyFixture
>({
	id: "skip-logic-survey",
	group: "branching",
	title: "Survey with skip logic",
	summary:
		"Eighteen questions generated from a config: skip rules, a section only some respondents see, and answers that end the survey early.",
	features: [
		"createWizard",
		"createStep",
		"WizardBuilder.addStep",
		"WizardBuilder.onComplete",
		"StepBuilder.nextResolver",
		"StepBuilder.enabled",
		"requiredFields",
		"createValidator",
		"WizardMachine.validateAll",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"WizardState.progress",
		"WizardProgress.isLastStep",
		"WizardState.stepStatuses",
		"navigation.availableSteps",
		"WizardContext",
	],
	createFixture: createSurveyFixture,
	// The definition, the fields and the empty answers all come from the same
	// config. The app's Scenarios view passes no fixture: build one.
	create: (_options, fixture = createSurveyFixture()) => {
		const context: SurveyContext = {
			responses: {
				submit: (response) => {
					fixture.responses.push(response);
				},
			},
		};
		return {
			definition: createSurveyDefinition(feedbackSurvey),
			initialData: emptyAnswers(feedbackSurvey),
			context,
		};
	},
	fields: createSurveyFields(feedbackSurvey),
	walkthroughs: skipLogicSurveyWalkthroughs,
});
