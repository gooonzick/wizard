import type { WizardContext } from "@wizardkit/core";
import type { ScenarioFixture } from "../../../types";
import type { TripData } from "./types";

/** What one walkthrough run can look at besides the wizard. */
export interface NestedWizardFixture extends ScenarioFixture {
	/** The bookings the travel agency accepted. */
	booked: TripData[];
}

export function createNestedWizardFixture(): NestedWizardFixture {
	const fixture: NestedWizardFixture = {
		booked: [],
		observe: () => ({ booked: structuredClone(fixture.booked) }),
	};
	return fixture;
}

/** What the booking wizard expects to find in its context. */
export type BookingContext = WizardContext & {
	agency: { book: (trip: TripData) => Promise<void> };
};

export function createBookingContext(
	fixture: NestedWizardFixture,
): BookingContext {
	return {
		agency: {
			async book(trip) {
				fixture.booked.push(structuredClone(trip));
			},
		},
	};
}
