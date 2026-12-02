import type { Scenario } from "../../../types";
import type { CheckInContext } from "./airline";
import type { CheckInData } from "./types";

export const checkInFields: Scenario<CheckInData>["fields"] = {
	booking: [
		{ kind: "text", name: "bookingRef", label: "Booking reference" },
		{ kind: "text", name: "lastName", label: "Last name" },
	],
	passengers: [
		{ kind: "text", name: "passportNumber", label: "Passport number" },
		{
			kind: "select",
			name: "passportCountry",
			label: "Issued by",
			options: [
				{ value: "GB", label: "United Kingdom" },
				{ value: "US", label: "United States" },
				{ value: "DE", label: "Germany" },
			],
		},
	],
	seats: [
		{
			kind: "select",
			name: "seat",
			label: "Seat",
			// Not in the data: loaded by the step's onEnter into the context.
			options: (_data, context) =>
				(context as CheckInContext).seatMap.loaded.map((seat) => ({
					value: seat,
					label: seat,
				})),
		},
	],
	baggage: [
		{ kind: "number", name: "checkedBags", label: "Checked bags" },
		{
			kind: "checkbox",
			name: "noDangerousGoods",
			label: "My bags hold no dangerous goods",
		},
	],
	"boarding-pass": [
		{
			kind: "radio",
			name: "delivery",
			label: "Send the boarding pass",
			options: [
				{ value: "email", label: "By email" },
				{ value: "wallet", label: "To my phone's wallet" },
			],
		},
		{
			kind: "email",
			name: "email",
			label: "Email address",
			visibleWhen: (data) => data.delivery === "email",
		},
	],
};
