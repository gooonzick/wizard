import type { Scenario } from "../../../types";
import type { SignupData } from "./types";

export const urlSyncedFields: Scenario<SignupData>["fields"] = {
	account: [
		{ kind: "email", name: "workEmail", label: "Work email" },
		{ kind: "password", name: "password", label: "Password" },
	],
	team: [
		{ kind: "text", name: "teamName", label: "Team name" },
		{
			kind: "select",
			name: "teamSize",
			label: "Team size",
			options: [
				{ value: "1-10", label: "Up to 10 people" },
				{ value: "11-50", label: "11 to 50 people" },
				{ value: "51+", label: "More than 50 people" },
			],
		},
	],
	plan: [
		{
			kind: "radio",
			name: "plan",
			label: "Plan",
			options: [
				{ value: "free", label: "Free" },
				{ value: "pro", label: "Pro" },
				{ value: "business", label: "Business" },
			],
		},
	],
	billing: [
		{ kind: "text", name: "cardholderName", label: "Name on the card" },
		{ kind: "email", name: "billingEmail", label: "Email for invoices" },
	],
	confirm: [
		{ kind: "checkbox", name: "acceptTerms", label: "I accept the terms" },
	],
};
