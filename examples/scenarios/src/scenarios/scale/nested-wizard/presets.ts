import { initialTripData, type Traveller, type TripData } from "./types";

// Bookings at the point where the inner wizard has done its work. The
// generic renderer cannot run the inner wizard, so a walkthrough starts from
// one of these with `{ do: "reset", to: "<name>" }`.

export const ada: Traveller = {
	firstName: "Ada",
	lastName: "Lovelace",
	dateOfBirth: "1985-12-10",
	passportNumber: "",
	meal: "vegetarian",
};

export const charles: Traveller = {
	firstName: "Charles",
	lastName: "Babbage",
	dateOfBirth: "1981-12-26",
	passportNumber: "",
	meal: "standard",
};

const lisbonForTwo: TripData = {
	...initialTripData,
	destination: "lisbon",
	departureDate: "2027-05-14",
	travellerCount: 2,
};

export function createPresets(): Record<string, TripData> {
	return {
		/** The trip is chosen, the inner wizard has not run yet. */
		"trip-for-two": structuredClone(lisbonForTwo),
		/** One run of the inner wizard is done, one is missing. */
		"one-of-two": structuredClone({ ...lisbonForTwo, travellers: [ada] }),
		/** Both travellers are entered. */
		"two-travellers": structuredClone({
			...lisbonForTwo,
			travellers: [ada, charles],
		}),
	};
}
