import type { Scenario } from "../../../types";
import type { OnboardingData } from "./types";

export const onboardingFields: Scenario<OnboardingData>["fields"] = {
	welcome: [{ kind: "text", name: "displayName", label: "Your name" }],
	role: [
		{
			kind: "radio",
			name: "role",
			label: "What do you do?",
			options: [
				{ value: "developer", label: "I write code" },
				{ value: "designer", label: "I design" },
				{ value: "manager", label: "I lead a team" },
			],
		},
	],
	goals: [
		{
			kind: "select",
			name: "goal",
			label: "What matters most right now?",
			options: [
				{ value: "ship-faster", label: "Ship faster" },
				{ value: "fewer-bugs", label: "Fewer bugs" },
				{ value: "smoother-handoffs", label: "Smoother handoffs" },
			],
		},
		{
			kind: "checkbox",
			name: "weeklyDigest",
			label: "Send me a weekly digest",
		},
	],
	"developer-setup": [
		{
			kind: "select",
			name: "repositoryHost",
			label: "Where does your code live?",
			options: [
				{ value: "github", label: "GitHub" },
				{ value: "gitlab", label: "GitLab" },
				{ value: "bitbucket", label: "Bitbucket" },
			],
		},
	],
	"designer-setup": [
		{
			kind: "radio",
			name: "designTool",
			label: "Which tool do you design in?",
			options: [
				{ value: "figma", label: "Figma" },
				{ value: "sketch", label: "Sketch" },
				{ value: "penpot", label: "Penpot" },
			],
		},
	],
	"manager-setup": [{ kind: "number", name: "teamSize", label: "Team size" }],
	invite: [
		{
			kind: "email",
			name: "inviteEmail",
			label: "Teammate's email (optional)",
		},
	],
	// "done" only congratulates: no fields.
};
