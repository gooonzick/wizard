import { defineScenario } from "../../../define-scenario";
import type { ScenarioCreateOptions } from "../../../types";
import { createFeedbackDefinition } from "./definition";
import { feedbackFields } from "./fields";
import {
	createFeedbackFixture,
	createFeedbackInbox,
	type FeedbackContext,
} from "./inbox-service";
import {
	type FeedbackData,
	type FeedbackFixture,
	initialFeedbackData,
} from "./types";
import { feedbackWalkthroughs } from "./walkthroughs";

export const feedbackForm = defineScenario<
	FeedbackData,
	ScenarioCreateOptions,
	FeedbackFixture
>({
	id: "feedback-form",
	group: "basic",
	title: "Feedback form",
	summary:
		"Validators composed from small pieces: field messages, a form-level error, a requirement that depends on another field, and a review step that checks everything again.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"requiredFields",
		"RequiredFieldsOptions",
		"createValidator",
		"combineValidators",
		"WizardMachine.validate",
		"WizardMachine.validateAll",
		"WizardState.isValid",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardContext",
		"form-level error",
	],
	createFixture: createFeedbackFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (_options, fixture = createFeedbackFixture()) => {
		const context: FeedbackContext = { inbox: createFeedbackInbox(fixture) };
		return {
			definition: createFeedbackDefinition(),
			initialData: { ...initialFeedbackData },
			context,
		};
	},
	fields: feedbackFields,
	walkthroughs: feedbackWalkthroughs,
});
