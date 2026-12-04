import {
	createLinearWizard,
	requiredFields,
	type WizardDefinition,
} from "@wizardkit/core";
import type { NewsletterData } from "./types";

/**
 * Three steps in a row. `createLinearWizard` links them; `requiredFields` is
 * the validator behind `StepBuilder.required()`.
 */
export function createNewsletterDefinition(): WizardDefinition<NewsletterData> {
	return createLinearWizard<NewsletterData>({
		id: "newsletter-signup",
		steps: [
			{
				id: "email",
				title: "Your email",
				description: "Where should we send the newsletter?",
				validate: requiredFields<NewsletterData>("email"),
			},
			{
				id: "preferences",
				title: "Preferences",
				description: "How often do you want to hear from us?",
				validate: requiredFields<NewsletterData>("frequency", {
					messages: { frequency: "Choose how often to receive emails" },
				}),
			},
			{
				id: "confirm",
				title: "Confirm",
				description: "Check your choices and subscribe.",
			},
		],
	});
}
