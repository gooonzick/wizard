import { createWizard, type WizardDefinition } from "@wizardkit/core";
import { type FeedbackContext, toSubmission } from "./inbox-service";
import type { FeedbackData } from "./types";
import {
	contactValidator,
	detailsValidator,
	ratingValidator,
	reviewValidator,
	topicValidator,
} from "./validators";

/**
 * topic → details → rating → contact → review, in a row.
 *
 * Nothing branches: the topic changes which fields the details step shows
 * (`visibleWhen` in `fields.ts`) and which of them its validator requires.
 * The validators are in `validators.ts`, composed from small pieces.
 */
export function createFeedbackDefinition(): WizardDefinition<FeedbackData> {
	return createWizard<FeedbackData>("feedback-form")
		.step("topic", (step) =>
			step.title("Topic").next("details").validate(topicValidator),
		)
		.step("details", (step) =>
			step.title("Details").next("rating").validate(detailsValidator),
		)
		.step("rating", (step) =>
			step.title("Rating").next("contact").validate(ratingValidator),
		)
		.step("contact", (step) =>
			step.title("Contact").next("review").validate(contactValidator),
		)
		.step("review", (step) => step.title("Review").validate(reviewValidator))
		.onComplete((data, ctx) => {
			(ctx as FeedbackContext).inbox.send(toSubmission(data));
		})
		.build();
}
