import {
	combineValidators,
	createValidator,
	createWizard,
	requiredFields,
	type Validator,
	type WizardDefinition,
} from "@wizardkit/core";
import type { BookingContext } from "./booking-service";
import { MESSAGES, travellersProblem } from "./rules";
import type { TripData } from "./types";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The list the inner wizard fills must fit the trip. The error is filed
 * under "travellers": that is a property of the data, and no field of the
 * form.
 */
const travellersComplete: Validator<TripData> = (data) => {
	const problem = travellersProblem(data);
	return problem === null
		? { valid: true }
		: { valid: false, errors: { travellers: problem } };
};

/**
 * trip → travellers → extras → confirm: the outer wizard of a group booking.
 *
 * The "travellers" step has no fields of its own. Its content is another
 * wizard, "add a traveller", which runs once per seat on a second
 * `WizardMachine` (see `traveller-wizard.ts`). The library has no sub-wizards
 * (WIZ-011), so this definition knows nothing about that machine. All it
 * holds is the rule that the list in `data.travellers` must fit the trip
 * before the booking moves on. Building the inner wizard, carrying its
 * result into this wizard's data and taking it down again is the work of
 * the application that renders the step.
 */
export function createTripDefinition(): WizardDefinition<TripData> {
	return createWizard<TripData>("nested-wizard")
		.step("trip", (step) =>
			step
				.title("Trip")
				.next("travellers")
				.validate(
					combineValidators(
						requiredFields<TripData>("destination", "departureDate", {
							messages: {
								destination: MESSAGES.destination,
								departureDate: MESSAGES.departureDate,
							},
						}),
						createValidator(
							(data) =>
								data.travellerCount !== null &&
								Number.isInteger(data.travellerCount) &&
								data.travellerCount >= 1 &&
								data.travellerCount <= 6,
							MESSAGES.travellerCount,
							"travellerCount",
						),
					),
				),
		)
		.step("travellers", (step) =>
			step.title("Travellers").next("extras").validate(travellersComplete),
		)
		.step("extras", (step) =>
			step
				.title("Extras")
				.next("confirm")
				.validate(
					createValidator(
						(data) => EMAIL.test(data.contactEmail),
						MESSAGES.contactEmail,
						"contactEmail",
					),
				),
		)
		.step("confirm", (step) =>
			step.title("Confirm").validate(
				combineValidators(
					// The trip can be changed from the step list after the travellers
					// were entered, so the last step looks at the list once more.
					travellersComplete,
					createValidator(
						(data) => data.acceptTerms,
						MESSAGES.acceptTerms,
						"acceptTerms",
					),
				),
			),
		)
		.onComplete(async (data, ctx) => {
			await (ctx as BookingContext).agency.book(data);
		})
		.build();
}
