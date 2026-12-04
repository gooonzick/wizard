import {
	combineValidators,
	createValidator,
	createWizard,
	type ValidationResult,
	type Validator,
	type WizardContext,
	type WizardDefinition,
} from "@wizardkit/core";
import type { Airline, CheckInContext } from "./airline";
import type { CheckInData } from "./types";

const REFERENCE_PATTERN = /^[A-Za-z0-9]{6}$/;

const airline = (ctx: WizardContext): Airline =>
	(ctx as CheckInContext).airline;

const invalid = (errors: Record<string, string>): ValidationResult => ({
	valid: false,
	errors,
});

/**
 * Asks the airline for the booking. The format is checked first, so a
 * reference that cannot exist costs no request.
 */
const bookingExists: Validator<CheckInData> = async (data, ctx) => {
	const errors: Record<string, string> = {};
	if (!REFERENCE_PATTERN.test(data.bookingRef.trim())) {
		errors.bookingRef = "Enter the 6-character booking reference";
	}
	if (data.lastName.trim() === "") {
		errors.lastName = "Enter the last name on the booking";
	}
	if (Object.keys(errors).length > 0) {
		return invalid(errors);
	}
	return (await airline(ctx).findBooking(data.bookingRef, data.lastName))
		? { valid: true }
		: invalid({
				bookingRef:
					"We could not find this booking. Check the reference and the last name.",
			});
};

/** The seat map may be minutes old: ask again before the seat is taken. */
const seatIsFree: Validator<CheckInData> = async (data, ctx) => {
	if (data.seat === "") {
		return invalid({ seat: "Choose a seat" });
	}
	return (await airline(ctx).isSeatFree(data.seat))
		? { valid: true }
		: invalid({
				seat: `Seat ${data.seat} has just been taken. Choose another one.`,
			});
};

/**
 * booking → passengers → seats → baggage → boarding-pass.
 *
 * Every step but the baggage talks to the airline, and each in another
 * place, so that a reset or a cancel can meet the wizard at any of them:
 *
 * - booking: an asynchronous validator (the lookup);
 * - passengers: `onLeave` stores the travel document;
 * - seats: `onEnter` loads the seat map, an asynchronous validator asks
 *   whether the seat is still free, `onSubmit` holds it;
 * - `onComplete` issues the boarding pass;
 * - `onCancel` gives the held seats back.
 */
export function createCheckInDefinition(): WizardDefinition<CheckInData> {
	return createWizard<CheckInData>("flight-check-in")
		.step("booking", (step) =>
			step
				.title("Find your booking")
				.next("passengers")
				.validate(bookingExists),
		)
		.step("passengers", (step) =>
			step
				.title("Travel document")
				.next("seats")
				.required("passportNumber", "passportCountry", {
					messages: {
						passportNumber: "Enter the passport number",
						passportCountry: "Choose the country that issued the passport",
					},
				})
				.onLeave((data, ctx) =>
					airline(ctx).saveTravelDocument(data.passportNumber),
				),
		)
		.step("seats", (step) =>
			step
				.title("Seat")
				.next("baggage")
				.onEnter((_data, ctx) => airline(ctx).loadSeatMap())
				.validate(seatIsFree)
				.onSubmit((data, ctx) => airline(ctx).holdSeat(data.seat)),
		)
		.step("baggage", (step) =>
			step
				.title("Baggage")
				.next("boarding-pass")
				.validate(
					combineValidators(
						createValidator(
							(data) => data.checkedBags !== null,
							"Enter the number of bags, or 0",
							"checkedBags",
						),
						createValidator(
							(data) => data.checkedBags === null || data.checkedBags <= 3,
							"You can check in up to 3 bags",
							"checkedBags",
						),
						createValidator(
							(data) => data.noDangerousGoods,
							"Confirm that your bags hold no dangerous goods",
							"noDangerousGoods",
						),
					),
				),
		)
		.step("boarding-pass", (step) =>
			step.title("Boarding pass").validate(
				combineValidators(
					createValidator(
						(data) => data.delivery !== "",
						"Choose how to get your boarding pass",
						"delivery",
					),
					createValidator(
						(data) => data.delivery !== "email" || data.email.trim() !== "",
						"Enter the email address for the boarding pass",
						"email",
					),
				),
			),
		)
		.onComplete((data, ctx) => airline(ctx).issueBoardingPass(data))
		.onCancel((_data, ctx) => airline(ctx).releaseSeats())
		.build();
}
