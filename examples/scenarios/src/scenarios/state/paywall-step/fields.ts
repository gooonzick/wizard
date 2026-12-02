import type { FieldSpec, Scenario } from "../../../types";
import type { ReportData } from "./types";

// Shown on the two steps next to the paid one. A real app would open its
// upgrade dialog; here the user switches the plan in place.
const plan: FieldSpec<ReportData> = {
	kind: "radio",
	name: "plan",
	label: "Your plan",
	options: [
		{ value: "free", label: "Free" },
		{ value: "pro", label: "Pro" },
	],
};

export const reportFields: Scenario<ReportData>["fields"] = {
	source: [
		{ kind: "text", name: "reportName", label: "Report name" },
		{
			kind: "select",
			name: "dataset",
			label: "Data set",
			options: [
				{ value: "sales", label: "Sales" },
				{ value: "traffic", label: "Website traffic" },
				{ value: "support", label: "Support tickets" },
			],
		},
	],
	layout: [
		{
			kind: "radio",
			name: "chart",
			label: "Show the data as",
			options: [
				{ value: "table", label: "Table" },
				{ value: "bar", label: "Bar chart" },
				{ value: "line", label: "Line chart" },
			],
		},
		{
			kind: "checkbox",
			name: "customise",
			label: "Customise the advanced options (Pro)",
		},
		plan,
	],
	advanced: [
		{
			kind: "select",
			name: "schedule",
			label: "Send it",
			options: [
				{ value: "daily", label: "Every day" },
				{ value: "weekly", label: "Every week" },
				{ value: "monthly", label: "Every month" },
			],
		},
		{ kind: "checkbox", name: "whiteLabel", label: "Remove our branding" },
	],
	delivery: [{ kind: "email", name: "recipient", label: "Send it to" }, plan],
	review: [
		{ kind: "checkbox", name: "confirmed", label: "The report is correct" },
	],
};
