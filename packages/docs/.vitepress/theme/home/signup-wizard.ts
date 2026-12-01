import { createWizard, requiredFields, type StepId } from "@wizardkit/core";
import type { Framework } from "../framework";

export type SignupData = {
	type: "personal" | "team";
	name: string;
	company: string;
	size: "1–10" | "11–50" | "50+";
	sso: string;
	plan: string;
};

export const initialData: SignupData = {
	type: "personal",
	name: "",
	company: "",
	size: "1–10",
	sso: "Okta",
	plan: "Free",
};

/**
 * The wizard that runs on the home page. The code shown next to the form
 * (`stepCode` below) mirrors this definition step by step — keep them in sync.
 */
export const signup = createWizard<SignupData>("signup")
	.initialStep("account")
	.addStep({
		id: "account",
		next: {
			type: "conditional",
			branches: [
				{ when: (d) => d.type === "team", to: "company" },
				{ when: () => true, to: "profile" },
			],
		},
	})
	.addStep({
		id: "profile",
		validate: requiredFields("name"),
		next: { type: "static", to: "plan" },
	})
	.addStep({
		id: "company",
		validate: requiredFields("company"),
		next: {
			type: "conditional",
			branches: [
				{ when: (d) => d.size === "50+", to: "sso" },
				{ when: () => true, to: "plan" },
			],
		},
	})
	.addStep({
		id: "sso",
		next: { type: "static", to: "plan" },
	})
	.addStep({
		id: "plan",
		next: { type: "static", to: "review" },
	})
	.addStep({ id: "review" })
	.build();

export const stepTitles: Record<StepId, string> = {
	account: "Who is this for?",
	profile: "Your profile",
	company: "Your company",
	sso: "Single sign-on",
	plan: "Pick a plan",
	review: "Review and submit",
};

export const edges: [StepId, StepId][] = [
	["account", "profile"],
	["account", "company"],
	["profile", "plan"],
	["company", "plan"],
	["company", "sso"],
	["sso", "plan"],
	["plan", "review"],
];

/**
 * Synchronous next-step lookup used to draw the route ahead. Every guard in
 * this wizard is synchronous, so the answer matches what the machine resolves.
 */
export function nextOf(id: StepId, data: SignupData): StepId | null {
	const next = signup.steps[id]?.next;
	if (!next) return null;
	if (next.type === "static") return next.to;
	if (next.type === "conditional") {
		return next.branches.find((b) => b.when(data, {}) === true)?.to ?? null;
	}
	return null;
}

export function routeAhead(from: StepId, data: SignupData): StepId[] {
	const out: StepId[] = [];
	for (let id = nextOf(from, data); id && !out.includes(id); ) {
		out.push(id);
		id = nextOf(id, data);
	}
	return out;
}

type CodeLine = [
	text: string,
	hot?: (data: SignupData, completed: boolean) => boolean,
];

const isTeam = (d: SignupData) => d.type === "team";
const isBig = (d: SignupData) => d.size === "50+";
const always = () => true;

export const stepCode: Record<StepId, CodeLine[]> = {
	account: [
		[".addStep({"],
		['  id: "account",'],
		["  next: {"],
		['    type: "conditional",'],
		["    branches: ["],
		['      { when: (d) => d.type === "team", to: "company" },', isTeam],
		['      { when: () => true, to: "profile" },', (d) => !isTeam(d)],
		["    ],"],
		["  },"],
		["})"],
	],
	profile: [
		[".addStep({"],
		['  id: "profile",'],
		['  validate: requiredFields("name"),'],
		['  next: { type: "static", to: "plan" },', always],
		["})"],
	],
	company: [
		[".addStep({"],
		['  id: "company",'],
		['  validate: requiredFields("company"),'],
		["  next: {"],
		['    type: "conditional",'],
		["    branches: ["],
		['      { when: (d) => d.size === "50+", to: "sso" },', isBig],
		['      { when: () => true, to: "plan" },', (d) => !isBig(d)],
		["    ],"],
		["  },"],
		["})"],
	],
	sso: [
		[".addStep({"],
		['  id: "sso",'],
		['  next: { type: "static", to: "plan" },', always],
		["})"],
	],
	plan: [
		[".addStep({"],
		['  id: "plan",'],
		['  next: { type: "static", to: "review" },', always],
		["})"],
	],
	review: [
		['.addStep({ id: "review" })'],
		[".build();"],
		[""],
		["// no next step: goNext() completes the wizard", (_d, done) => !done],
		["// onComplete(data) fired", (_d, done) => done],
	],
};

export const frameworkCode: Record<Framework, (id: StepId) => string> = {
	React: (id) =>
		`import { useWizard } from "@wizardkit/react";\n\nconst { state, navigation } = useWizard({\n  definition: signup,\n  initialData,\n});\n// state.currentStepId → "${id}"`,
	Vue: (id) =>
		`import { useWizard } from "@wizardkit/vue";\n\nconst { state, navigation } = useWizard({\n  definition: signup,\n  initialData,\n});\n// state.currentStepId.value → "${id}"`,
	Svelte: (id) =>
		`import { createWizardStore } from "@wizardkit/svelte";\n\nconst wizard = createWizardStore({\n  definition: signup,\n  initialData,\n});\n// $wizard.currentStepId → "${id}"`,
	Solid: (id) =>
		`import { createWizard } from "@wizardkit/solid";\n\nconst wizard = createWizard({\n  definition: signup,\n  initialData,\n});\n// wizard.currentStepId → "${id}"`,
};

const escapeHtml = (s: string) =>
	s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Tiny highlighter for the two code panels of the demo (comments, strings, keywords). */
export function highlight(code: string): string {
	return escapeHtml(code).replace(
		/(\/\/.*$)|("(?:[^"\\]|\\.)*")|\b(import|from|const|type|true)\b/gm,
		(match, comment, str, keyword) => {
			if (comment) return `<i class="c">${match}</i>`;
			if (str) return `<i class="s">${match}</i>`;
			if (keyword) return `<i class="k">${match}</i>`;
			return match;
		},
	);
}
