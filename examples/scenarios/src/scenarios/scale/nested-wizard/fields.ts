import type { Scenario } from "../../../types";
import type { TripData } from "./types";

export const nestedWizardFields: Scenario<TripData>["fields"] = {
	trip: [
		{
			kind: "select",
			name: "destination",
			label: "Destination",
			options: [
				{ value: "lisbon", label: "Lisbon" },
				{ value: "reykjavik", label: "Reykjavik" },
				{ value: "kyoto", label: "Kyoto (passport needed)" },
			],
		},
		{ kind: "date", name: "departureDate", label: "Departure" },
		{ kind: "number", name: "travellerCount", label: "Travellers" },
	],
	// "travellers" has no fields: the step hosts the inner wizard, which the
	// generic renderer does not know. The walkthroughs start from bookings
	// whose travellers are already entered (`resets`).
	extras: [
		{
			kind: "email",
			name: "contactEmail",
			label: "Email for the confirmation",
		},
		{ kind: "checkbox", name: "insurance", label: "Add travel insurance" },
	],
	confirm: [
		{ kind: "checkbox", name: "acceptTerms", label: "I accept the terms" },
	],
};
