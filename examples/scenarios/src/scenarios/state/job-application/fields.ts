import type { Scenario } from "../../../types";
import type { JobApplicationData } from "./types";

export const jobApplicationFields: Scenario<JobApplicationData>["fields"] = {
	personal: [
		{ kind: "text", name: "fullName", label: "Full name" },
		{ kind: "email", name: "email", label: "Email" },
		{ kind: "text", name: "phone", label: "Phone (optional)" },
	],
	experience: [
		{ kind: "text", name: "currentTitle", label: "Current job title" },
		{ kind: "number", name: "yearsOfExperience", label: "Years of experience" },
		{
			kind: "number",
			name: "salaryExpectation",
			label: "Salary expectation (optional, not saved on this device)",
		},
	],
	education: [
		{
			kind: "select",
			name: "degree",
			label: "Highest degree",
			options: [
				{ value: "none", label: "No degree" },
				{ value: "bachelor", label: "Bachelor" },
				{ value: "master", label: "Master" },
				{ value: "doctorate", label: "Doctorate" },
			],
		},
		{
			kind: "text",
			name: "school",
			label: "School",
			visibleWhen: (data) => data.degree !== "none",
		},
	],
	skills: [
		{
			kind: "radio",
			name: "primarySkill",
			label: "Strongest area",
			options: [
				{ value: "frontend", label: "Frontend" },
				{ value: "backend", label: "Backend" },
				{ value: "design", label: "Design" },
				{ value: "data", label: "Data" },
			],
		},
		{ kind: "textarea", name: "skillNotes", label: "Anything to add?" },
	],
	documents: [
		{ kind: "text", name: "resumeUrl", label: "Link to your résumé" },
		{ kind: "textarea", name: "coverLetter", label: "Cover letter (optional)" },
	],
	review: [
		{
			kind: "checkbox",
			name: "confirmAccuracy",
			label: "The information above is accurate",
		},
	],
};
