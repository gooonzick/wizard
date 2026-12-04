import type { Scenario } from "../../../types";
import type { NewsletterData } from "./types";

export const newsletterFields: Scenario<NewsletterData>["fields"] = {
	email: [
		{ kind: "email", name: "email", label: "Email" },
		{ kind: "text", name: "name", label: "Name (optional)" },
	],
	preferences: [
		{
			kind: "radio",
			name: "frequency",
			label: "Frequency",
			options: [
				{ value: "daily", label: "Every day" },
				{ value: "weekly", label: "Once a week" },
				{ value: "monthly", label: "Once a month" },
			],
		},
		{ kind: "checkbox", name: "productNews", label: "Also send product news" },
	],
	// "confirm" only shows a summary: no fields.
};
