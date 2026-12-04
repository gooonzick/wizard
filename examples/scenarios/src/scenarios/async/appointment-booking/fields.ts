import type { Scenario } from "../../../types";
import type { BookingContext } from "./booking-api";
import { SERVICES, specialistsFor } from "./salon";
import type { BookingData } from "./types";

export const bookingFields: Scenario<BookingData>["fields"] = {
	service: [
		{ kind: "radio", name: "service", label: "Service", options: SERVICES },
	],
	specialist: [
		{
			kind: "radio",
			name: "specialist",
			label: "Specialist",
			// Cascading choices: who is offered depends on the service.
			options: (data) => specialistsFor(data.service),
		},
	],
	date: [{ kind: "date", name: "date", label: "Date" }],
	slot: [
		{
			kind: "select",
			name: "slot",
			label: "Time",
			// Loaded choices: the step's onEnter put them into the context.
			options: (_data, context) =>
				(context as BookingContext).session.slots.map((time) => ({
					value: time,
					label: time,
				})),
		},
	],
	contact: [
		{ kind: "text", name: "name", label: "Name" },
		{ kind: "text", name: "phone", label: "Phone" },
		{ kind: "textarea", name: "notes", label: "Anything we should know?" },
	],
	confirm: [
		{
			kind: "checkbox",
			name: "acceptPolicy",
			label: "I accept the cancellation policy",
		},
	],
};
