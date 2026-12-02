import {
	combineValidators,
	createValidator,
	createWizard,
	requiredFields,
	type WizardContext,
	type WizardDefinition,
} from "@wizardkit/core";
import type { ListingData } from "./types";

/** The backend that publishes a finished listing. */
export interface ListingService {
	publish: (listing: ListingData) => Promise<void>;
}

/** What the wizard expects to find in its context. */
export type ListingContext = WizardContext & { listings: ListingService };

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * basics → details → availability → publish.
 *
 * The definition does not know that its draft lives on a server: that is the
 * persistence plugin with the adapter of `draft-api.ts`.
 */
export function createListingDefinition(): WizardDefinition<ListingData> {
	return createWizard<ListingData>("server-draft")
		.step("basics", (step) =>
			step
				.title("Basics")
				.next("details")
				.required("title", "propertyType", {
					messages: {
						title: "Give the listing a title",
						propertyType: "Choose what you are letting",
					},
				}),
		)
		.step("details", (step) =>
			step
				.title("Details")
				.next("availability")
				.validate(
					combineValidators(
						createValidator(
							(data) => data.bedrooms !== null && data.bedrooms >= 0,
							"Enter the number of bedrooms",
							"bedrooms",
						),
						createValidator(
							(data) => data.monthlyRent !== null && data.monthlyRent > 0,
							"Enter the monthly rent",
							"monthlyRent",
						),
					),
				),
		)
		.step("availability", (step) =>
			step
				.title("Availability")
				.next("publish")
				.validate(
					combineValidators(
						requiredFields<ListingData>("availableFrom", "contactEmail", {
							messages: {
								availableFrom: "Choose the first day the place is free",
								contactEmail: "Enter an email for enquiries",
							},
						}),
						createValidator(
							(data) =>
								data.contactEmail === "" || EMAIL.test(data.contactEmail),
							"Enter a valid email address",
							"contactEmail",
						),
					),
				),
		)
		.step("publish", (step) =>
			step
				.title("Publish")
				.validate(
					createValidator(
						(data) => data.acceptTerms,
						"Accept the listing terms to publish",
						"acceptTerms",
					),
				),
		)
		.onComplete(async (data, context) => {
			await (context as ListingContext).listings.publish(data);
		})
		.build();
}
