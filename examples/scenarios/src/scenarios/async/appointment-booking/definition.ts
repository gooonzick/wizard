import {
	combineValidators,
	createValidator,
	createWizard,
	requiredFields,
	type StepGuard,
	type Validator,
	type WizardDefinition,
} from "@wizardkit/core";
import type { BookingContext, Hold } from "./booking-api";
import { isSunday, offersService } from "./salon";
import type { BookingData } from "./types";

// Each later step opens when what it needs has been chosen. The guards keep
// a click in the step list from jumping to a step that cannot work yet: the
// times of nobody, a reservation of no time.
const canPickTime: StepGuard<BookingData> = (data) =>
	offersService(data.specialist, data.service) && data.date !== "";
const hasTime: StepGuard<BookingData> = (data) => data.slot !== "";
const hasContact: StepGuard<BookingData> = (data) =>
	data.slot !== "" && data.name.trim() !== "" && data.phone.trim() !== "";

/** The chosen time must be one of those that were loaded for this visit. */
const offeredTime: Validator<BookingData> = (data, ctx) => {
	const { slots } = (ctx as BookingContext).session;
	if (slots.length === 0) {
		return {
			valid: false,
			errors: { slot: "No times are free on this day. Pick another date." },
		};
	}
	if (data.slot === "") {
		return { valid: false, errors: { slot: "Choose a time" } };
	}
	return slots.includes(data.slot)
		? { valid: true }
		: { valid: false, errors: { slot: "Choose one of the offered times" } };
};

const giveBack = (booking: BookingContext, hold: Hold): Promise<void> =>
	booking.api.fetch<void>(`/holds/${hold.id}`, { method: "DELETE" });

async function releaseHold(booking: BookingContext): Promise<void> {
	const hold = booking.session.hold;
	if (hold) {
		booking.session.hold = null;
		await giveBack(booking, hold);
	}
}

/**
 * The visitor cancelled or started over: nothing stays reserved, and what
 * is still on its way to them is not theirs any more. `onCancel` of the
 * definition calls it, and the scenario's plugin calls it from `onReset`.
 */
export async function endVisit(booking: BookingContext): Promise<void> {
	booking.session.visit += 1;
	await releaseHold(booking);
}

/**
 * service → specialist → date → slot → contact → confirm.
 *
 * Three hooks talk to the backend, through the `api` of the context:
 *
 * - `onEnter` of the slot step loads the free times of the chosen specialist
 *   and date, every time the step is entered: after Back and a new date the
 *   list is the new date's.
 * - `onEnter` of the confirm step reserves the chosen time for as long as
 *   the visitor looks at the summary, and `onLeave` gives it back when they
 *   go back to change something. Finishing runs no `onLeave`: the
 *   appointment takes the reservation over.
 * - `onComplete` books the appointment.
 *
 * `cancel()` gives the reservation back through `onCancel`. `reset()` runs
 * no hook of the definition (it is a restart, not a navigation), so the
 * scenario adds a plugin whose `onReset` does the same.
 *
 * A hook that is waiting for the backend is not interrupted by a cancel or
 * a reset, and nothing tells it that its navigation was abandoned. The
 * reservation therefore remembers the visit it was requested in and is
 * given back at once when it arrives in another one.
 */
export function createBookingDefinition(): WizardDefinition<BookingData> {
	return createWizard<BookingData>("appointment-booking")
		.step("service", (step) =>
			step
				.title("Service")
				.next("specialist")
				.required("service", { messages: { service: "Choose a service" } }),
		)
		.step("specialist", (step) =>
			step
				.title("Specialist")
				.next("date")
				.validate(
					createValidator(
						(data) => offersService(data.specialist, data.service),
						"Choose who you would like to see",
						"specialist",
					),
				),
		)
		.step("date", (step) =>
			step
				.title("Date")
				.next("slot")
				.validate(
					combineValidators(
						requiredFields<BookingData>("date", {
							messages: { date: "Choose a date" },
						}),
						createValidator(
							(data) => data.date === "" || !isSunday(data.date),
							"The salon is closed on Sundays",
							"date",
						),
					),
				),
		)
		.step("slot", (step) =>
			step
				.title("Time")
				.enabled(canPickTime)
				.next("contact")
				.onEnter(async (data, ctx) => {
					const booking = ctx as BookingContext;
					// The list of another date must not stay on screen while this
					// one loads, or when it fails to.
					booking.session.slots = [];
					booking.session.slots = await booking.api.fetch<string[]>(
						`/specialists/${data.specialist}/slots?date=${data.date}`,
					);
				})
				.validate(offeredTime),
		)
		.step("contact", (step) =>
			step
				.title("Your details")
				.enabled(hasTime)
				.next("confirm")
				.required("name", "phone", {
					messages: {
						name: "Enter your name",
						phone: "Enter a phone number we can reach you on",
					},
				}),
		)
		.step("confirm", (step) =>
			step
				.title("Confirm")
				.enabled(hasContact)
				.onEnter(async (data, ctx) => {
					const booking = ctx as BookingContext;
					const { visit } = booking.session;
					const hold = await booking.api.fetch<Hold>("/holds", {
						method: "POST",
						body: JSON.stringify({
							specialist: data.specialist,
							date: data.date,
							time: data.slot,
						}),
					});
					if (booking.session.visit === visit) {
						booking.session.hold = hold;
					} else {
						await giveBack(booking, hold);
					}
				})
				.onLeave((_data, ctx) => releaseHold(ctx as BookingContext))
				.validate(
					createValidator(
						(data) => data.acceptPolicy,
						"Accept the cancellation policy to book",
						"acceptPolicy",
					),
				),
		)
		.onComplete(async (data, ctx) => {
			const booking = ctx as BookingContext;
			await booking.api.fetch("/appointments", {
				method: "POST",
				body: JSON.stringify({
					holdId: booking.session.hold?.id ?? null,
					name: data.name,
					phone: data.phone,
				}),
			});
			booking.session.hold = null;
		})
		.onCancel((_data, ctx) => endVisit(ctx as BookingContext))
		.build();
}
