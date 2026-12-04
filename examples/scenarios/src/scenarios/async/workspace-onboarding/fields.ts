import type { Scenario } from "../../../types";
import type { OnboardingData } from "./types";

export const onboardingFields: Scenario<OnboardingData>["fields"] = {
	workspace: [
		{ kind: "text", name: "workspaceName", label: "Workspace name" },
		{
			kind: "text",
			name: "workspaceUrl",
			label: "Workspace address (<address>.example.app)",
		},
	],
	team: [
		{
			kind: "select",
			name: "teamSize",
			label: "Team size",
			options: [
				{ value: "solo", label: "Just me" },
				{ value: "small", label: "2 to 10 people" },
				{ value: "large", label: "11 people or more" },
			],
		},
		{
			kind: "radio",
			name: "plan",
			label: "Plan",
			options: [
				{ value: "free", label: "Free" },
				{ value: "team", label: "Team" },
				{ value: "business", label: "Business" },
			],
		},
	],
	invites: [
		{
			kind: "textarea",
			name: "inviteEmails",
			label: "Email addresses, one per line",
			visibleWhen: (data) => !data.inviteLater,
		},
		{
			kind: "checkbox",
			name: "inviteLater",
			label: "I will invite them later",
		},
	],
	integrations: [
		{ kind: "checkbox", name: "connectChat", label: "Connect the team chat" },
		{ kind: "checkbox", name: "connectCode", label: "Connect code hosting" },
		{
			kind: "checkbox",
			name: "connectCalendar",
			label: "Connect the calendar",
		},
	],
	finish: [
		{
			kind: "checkbox",
			name: "acceptTerms",
			label: "I accept the terms of service",
		},
	],
};
