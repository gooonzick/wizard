import type { Scenario } from "../../../types";
import type { ScreenerData } from "./types";

export const screenerFields: Scenario<ScreenerData>["fields"] = {
	residency: [
		{
			kind: "radio",
			name: "residency",
			label: "Where do you live?",
			options: [
				{ value: "resident", label: "In the country" },
				{ value: "abroad", label: "Abroad" },
			],
		},
		{
			kind: "select",
			name: "region",
			label: "Region",
			options: [
				{ value: "north", label: "North" },
				{ value: "south", label: "South" },
				{ value: "islands", label: "Islands" },
			],
			visibleWhen: (data) => data.residency === "resident",
		},
	],
	household: [
		{
			kind: "number",
			name: "householdSize",
			label: "People living in your home, yourself included",
		},
		{
			kind: "number",
			name: "monthlyIncome",
			label: "Monthly income of the household",
		},
	],
	circumstances: [
		{
			kind: "select",
			name: "heating",
			label: "How is your home heated?",
			options: [
				{ value: "electric", label: "Electricity" },
				{ value: "gas", label: "Gas" },
				{ value: "oil", label: "Heating oil" },
			],
		},
		{
			kind: "checkbox",
			name: "receivesPension",
			label: "Someone in the home receives a state pension",
		},
	],
	contact: [
		{ kind: "email", name: "email", label: "Email" },
		{
			kind: "checkbox",
			name: "consent",
			label: "You may check my answers with the tax office",
		},
	],
	"hardship-grant": [
		{
			kind: "checkbox",
			name: "requestHardshipGrant",
			label: "I also apply for the hardship grant",
		},
		{
			kind: "textarea",
			name: "hardshipReason",
			label: "Why do you need the grant?",
			visibleWhen: (data) => data.requestHardshipGrant,
		},
	],
};
