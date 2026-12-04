import type { Scenario } from "../../../types";
import type { RentalApplicationData } from "./types";

export const reviewAndEditFields: Scenario<RentalApplicationData>["fields"] = {
	applicant: [
		{ kind: "text", name: "fullName", label: "Full name" },
		{ kind: "email", name: "email", label: "Email" },
		{ kind: "text", name: "phone", label: "Phone" },
	],
	household: [
		{ kind: "number", name: "adults", label: "Adults moving in" },
		{ kind: "checkbox", name: "hasPets", label: "We have pets" },
		{
			kind: "text",
			name: "petDetails",
			label: "Which pets?",
			visibleWhen: (data) => data.hasPets,
		},
	],
	income: [
		{
			kind: "select",
			name: "employment",
			label: "Employment",
			options: [
				{ value: "employed", label: "Employed" },
				{ value: "self-employed", label: "Self-employed" },
				{ value: "student", label: "Student" },
				{ value: "retired", label: "Retired" },
			],
		},
		{
			kind: "text",
			name: "employer",
			label: "Employer",
			visibleWhen: (data) => data.employment === "employed",
		},
		{ kind: "number", name: "monthlyIncome", label: "Monthly income" },
	],
	guarantor: [
		{ kind: "text", name: "guarantorName", label: "Guarantor's name" },
		{ kind: "email", name: "guarantorEmail", label: "Guarantor's email" },
	],
	// The review lists the sections; each entry of the step list is its
	// "Edit" link.
	review: [
		{
			kind: "checkbox",
			name: "confirmAccurate",
			label: "I confirm that these details are accurate",
		},
	],
};
