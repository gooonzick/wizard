import {
	combineValidators,
	createValidator,
	createWizard,
	requiredFields,
	type WizardContext,
	type WizardDefinition,
} from "@wizardkit/core";
import { PASSPORT } from "./rules";
import type { Traveller, TravellerDraft } from "./types";

// The inner wizard: "add a traveller". It is an ordinary wizard with its own
// definition, data and machine. The library has no sub-wizards (WIZ-011 in
// docs/ROADMAP.md), so nothing connects it to the booking wizard: whoever
// hosts it builds a second `WizardMachine` and carries the result over.

/**
 * What the traveller wizard needs to know about the trip it is part of. The
 * host hands it over through the context: there is no other way for one
 * wizard to see another's data.
 */
export type TravellerContext = WizardContext & {
	trip: { readonly needsPassport: boolean };
};

/** Birth dates are checked against this date, not against the clock. */
export const BOOKING_DATE = "2026-12-01";

export const TRAVELLER_MESSAGES = {
	firstName: "Enter the first name",
	lastName: "Enter the last name",
	dateOfBirth: "Enter the date of birth",
	bornInTheFuture: "The date of birth cannot be in the future",
	passportNumber: "Enter the passport number: 6 to 9 letters and digits",
	meal: "Choose a meal",
} as const;

/** identity → (passport) → meal. */
export function createTravellerDefinition(): WizardDefinition<TravellerDraft> {
	return createWizard<TravellerDraft>("traveller")
		.step("identity", (step) =>
			step
				.title("Who is travelling")
				.next("passport")
				.validate(
					combineValidators(
						requiredFields<TravellerDraft>(
							"firstName",
							"lastName",
							"dateOfBirth",
							{
								messages: {
									firstName: TRAVELLER_MESSAGES.firstName,
									lastName: TRAVELLER_MESSAGES.lastName,
									dateOfBirth: TRAVELLER_MESSAGES.dateOfBirth,
								},
							},
						),
						createValidator(
							(data) =>
								data.dateOfBirth === "" || data.dateOfBirth <= BOOKING_DATE,
							TRAVELLER_MESSAGES.bornInTheFuture,
							"dateOfBirth",
						),
					),
				),
		)
		.step("passport", (step) =>
			step
				.title("Passport")
				// Asked only when the trip of the outer wizard needs one.
				.enabled((_data, ctx) => (ctx as TravellerContext).trip.needsPassport)
				.next("meal")
				.validate(
					createValidator(
						(data) => PASSPORT.test(data.passportNumber),
						TRAVELLER_MESSAGES.passportNumber,
						"passportNumber",
					),
				),
		)
		.step("meal", (step) =>
			step
				.title("Meal")
				.required("meal", { messages: { meal: TRAVELLER_MESSAGES.meal } }),
		)
		.build();
}

/**
 * The entry a finished traveller wizard adds to the booking. A passport
 * number that was typed for a trip that no longer needs one is dropped.
 */
export function toTraveller(
	draft: TravellerDraft,
	needsPassport: boolean,
): Traveller {
	return {
		firstName: draft.firstName.trim(),
		lastName: draft.lastName.trim(),
		dateOfBirth: draft.dateOfBirth,
		passportNumber: needsPassport ? draft.passportNumber : "",
		meal: draft.meal === "" ? "standard" : draft.meal,
	};
}

/** The other way round: an entry of the booking opened for editing. */
export const toDraft = (traveller: Traveller): TravellerDraft => ({
	...traveller,
});
