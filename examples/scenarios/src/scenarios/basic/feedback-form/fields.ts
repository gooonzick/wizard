import type { Scenario } from "../../../types";
import type { FeedbackData } from "./types";
import { isBug, isIdea, wantsReply } from "./validators";

export const feedbackFields: Scenario<FeedbackData>["fields"] = {
	topic: [
		{
			kind: "radio",
			name: "topic",
			label: "What is your feedback about?",
			options: [
				{ value: "bug", label: "Something is broken" },
				{ value: "idea", label: "I have an idea" },
				{ value: "praise", label: "I like something" },
			],
		},
		{
			kind: "select",
			name: "area",
			label: "Product area",
			options: [
				{ value: "web", label: "Web app" },
				{ value: "mobile", label: "Mobile app" },
				{ value: "api", label: "API" },
			],
		},
	],
	details: [
		{ kind: "text", name: "summary", label: "Summary" },
		{
			kind: "textarea",
			name: "stepsToReproduce",
			label: "Steps to reproduce",
			visibleWhen: isBug,
		},
		{
			kind: "select",
			name: "severity",
			label: "Severity",
			options: [
				{ value: "minor", label: "Minor: I can work around it" },
				{ value: "major", label: "Major: it slows me down" },
				{ value: "blocker", label: "Blocker: I cannot work" },
			],
			visibleWhen: isBug,
		},
		{
			kind: "textarea",
			name: "useCase",
			label: "What are you trying to achieve?",
			visibleWhen: isIdea,
		},
	],
	rating: [
		{ kind: "number", name: "rating", label: "Rating, 1 to 5 (optional)" },
		{ kind: "textarea", name: "comment", label: "Comment (optional)" },
	],
	contact: [
		{ kind: "checkbox", name: "wantsReply", label: "Contact me about this" },
		{
			kind: "email",
			name: "email",
			label: "Email",
			// The same condition that makes the email required.
			visibleWhen: wantsReply,
		},
	],
	// "review" only shows a summary: no fields. Its validation errors are
	// about fields of the other steps.
};
