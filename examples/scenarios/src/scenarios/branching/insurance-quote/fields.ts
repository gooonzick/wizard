import type { Scenario } from "../../../types";
import type { InsuranceQuoteData } from "./types";

export const insuranceQuoteFields: Scenario<InsuranceQuoteData>["fields"] = {
	product: [
		{
			kind: "radio",
			name: "product",
			label: "What do you want to insure?",
			options: [
				{ value: "auto", label: "My car" },
				{ value: "home", label: "My home" },
				{ value: "life", label: "My life" },
			],
		},
	],
	applicant: [
		{ kind: "text", name: "fullName", label: "Full name" },
		{ kind: "number", name: "age", label: "Age" },
		{
			kind: "checkbox",
			name: "previousClaims",
			label: "I made an insurance claim in the last five years",
		},
	],
	vehicle: [
		{ kind: "text", name: "vehicleMake", label: "Make" },
		{ kind: "number", name: "vehicleYear", label: "Year of registration" },
		{
			kind: "checkbox",
			name: "addNamedDriver",
			label: "Add a named driver",
		},
	],
	"named-driver": [
		{
			// The same answer as on the car step: unticking it here removes the
			// driver, and with it the reason this step exists.
			kind: "checkbox",
			name: "addNamedDriver",
			label: "Keep a named driver on the policy",
		},
		{
			kind: "text",
			name: "namedDriverName",
			label: "Named driver's full name",
			visibleWhen: (data) => data.addNamedDriver,
		},
		{
			kind: "number",
			name: "namedDriverAge",
			label: "Named driver's age",
			visibleWhen: (data) => data.addNamedDriver,
		},
	],
	"driving-history": [
		{
			kind: "number",
			name: "licenceYears",
			label: "Years the licence is held",
		},
		{ kind: "number", name: "penaltyPoints", label: "Penalty points" },
	],
	property: [
		{
			kind: "select",
			name: "propertyType",
			label: "Type of property",
			options: [
				{ value: "house", label: "House" },
				{ value: "flat", label: "Flat" },
			],
		},
		{ kind: "number", name: "rebuildCost", label: "Rebuild cost" },
	],
	health: [
		{ kind: "checkbox", name: "smoker", label: "I smoke" },
		{
			kind: "select",
			name: "coverAmount",
			label: "Cover",
			options: [
				{ value: "100000", label: "100,000" },
				{ value: "250000", label: "250,000" },
				{ value: "500000", label: "500,000" },
			],
		},
	],
	"medical-exam": [
		{ kind: "date", name: "examDate", label: "Date of the medical exam" },
	],
	claims: [
		{ kind: "number", name: "claimsCount", label: "Number of claims" },
		{ kind: "number", name: "claimsTotal", label: "Total amount paid out" },
	],
	quote: [
		{ kind: "email", name: "email", label: "Send the quote to" },
		{ kind: "checkbox", name: "acceptQuote", label: "I accept this quote" },
	],
};
