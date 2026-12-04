import type { Traveller, TripData } from "./types";

// What the booking demands of its travellers. Both wizards read these: the
// outer one to validate the step that hosts the inner wizard, the inner one
// to decide whether it asks for a passport.

/** Travellers start in the Schengen area: only Kyoto needs a passport. */
export const needsPassport = (destination: TripData["destination"]): boolean =>
	destination === "kyoto";

export const PASSPORT = /^[A-Z0-9]{6,9}$/;

export const MESSAGES = {
	destination: "Choose a destination",
	departureDate: "Choose a departure date",
	travellerCount: "Book for 1 to 6 travellers",
	contactEmail: "Enter an email for the booking confirmation",
	acceptTerms: "Accept the terms to book",
	addTravellers: (missing: number): string =>
		missing === 1 ? "Add 1 more traveller" : `Add ${missing} more travellers`,
	removeTravellers: (extra: number): string =>
		extra === 1 ? "Remove 1 traveller" : `Remove ${extra} travellers`,
	passportMissing: (traveller: Traveller): string =>
		`${traveller.firstName} ${traveller.lastName} needs a passport for this trip`,
} as const;

/**
 * What is wrong with the list of travellers, or `null`. The list is checked
 * against the trip as it is now: a change of the number of seats or of the
 * destination can break a list that was complete.
 */
export function travellersProblem(data: TripData): string | null {
	const seats = data.travellerCount ?? 0;
	if (data.travellers.length < seats) {
		return MESSAGES.addTravellers(seats - data.travellers.length);
	}
	if (data.travellers.length > seats) {
		return MESSAGES.removeTravellers(data.travellers.length - seats);
	}
	if (needsPassport(data.destination)) {
		const without = data.travellers.find(
			(traveller) => !PASSPORT.test(traveller.passportNumber),
		);
		if (without) {
			return MESSAGES.passportMissing(without);
		}
	}
	return null;
}
