import type { ScenarioInstance } from "@wizardkit/example-scenarios";
import type {
	BookingContext,
	BookingFixture,
} from "@wizardkit/example-scenarios/scenarios/async/appointment-booking/booking-api";
import { appointmentBooking } from "@wizardkit/example-scenarios/scenarios/async/appointment-booking/index";
import { SERVICES } from "@wizardkit/example-scenarios/scenarios/async/appointment-booking/salon";
import type {
	BookingData,
	BookingOptions,
} from "@wizardkit/example-scenarios/scenarios/async/appointment-booking/types";
import type { UseWizardReturn } from "@wizardkit/react";
import type { Choice } from "../shared/form-controls";

// The wizard itself (steps, hooks, validators, the mock salon) is the
// catalog scenario `appointment-booking`:
// examples/scenarios/src/scenarios/async/appointment-booking.

export type BookingWizard = UseWizardReturn<BookingData>;

/**
 * Builds one booking: the definition, the context with the salon's API, the
 * plugin that gives a reservation back on reset, and `derive`, the cascading
 * resets. The catalog keeps scenarios of every data type in one list and
 * erases their types for that; this is where they are put back.
 */
export function createBooking(
	options?: BookingOptions,
	fixture?: BookingFixture,
) {
	const instance = appointmentBooking.create(
		options,
		fixture,
	) as unknown as ScenarioInstance<BookingData>;
	return { ...instance, context: instance.context as BookingContext };
}

/** Every step of the definition, in order, with the title of its `meta`. */
export function stepsOf(booking: ReturnType<typeof createBooking>) {
	return Object.entries(booking.definition.steps).map(([id, step]) => ({
		id,
		title: step.meta?.title ?? id,
	}));
}

// The catalogue lists its services as plain strings.
export const SERVICE_CHOICES = SERVICES as Array<
	Choice<BookingData["service"]>
>;

/** "2026-12-08" as "Tuesday 8 December". No clock and no time zone involved. */
export function formatDate(date: string): string {
	return new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", {
		weekday: "long",
		day: "numeric",
		month: "long",
		timeZone: "UTC",
	});
}
