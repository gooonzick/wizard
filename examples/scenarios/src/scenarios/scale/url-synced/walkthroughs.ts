import type { KnownIssue, Walkthrough, WalkthroughStep } from "../../../types";
import { MESSAGES } from "./definition";
import { blockedError, stepPath, WELCOME_PATH } from "./router";
import {
	initialSignupData,
	type SignupData,
	type UrlSyncedOptions,
} from "./types";

type SignupWalkthrough = Walkthrough<SignupData, UrlSyncedOptions>;
type Step = WalkthroughStep<SignupData>;

const HOME = "/";
const ACCOUNT = stepPath("account");
const TEAM = stepPath("team");
const PLAN = stepPath("plan");
const BILLING = stepPath("billing");
const CONFIRM = stepPath("confirm");

/**
 * The browser tab: the path in the address bar, the entries Back would
 * return to (oldest first) and the ones Forward would.
 */
const tab = (path: string, back: string[], forward: string[] = []) => ({
	path,
	back,
	forward,
});

const account = {
	workEmail: "grace@example.com",
	password: "cobol-1959",
} satisfies Partial<SignupData>;

const team = {
	teamName: "Compilers",
	teamSize: "11-50",
} satisfies Partial<SignupData>;

const billing = {
	cardholderName: "Grace Hopper",
	billingEmail: "accounts@example.com",
} satisfies Partial<SignupData>;

/** From the first step to the plan step, nothing chosen there yet. */
const toPlan: Step[] = [
	{ do: "fill", data: account },
	{ do: "next" },
	{ do: "fill", data: team },
	{ do: "next" },
];

const happyPath: SignupWalkthrough = {
	id: "happy-path",
	title:
		"Every step shows its own URL, and the finished wizard leaves for the welcome page",
	steps: [
		{
			expect: {
				step: "account",
				completed: false,
				progress: 0,
				// No plan chosen yet, so no billing step.
				statuses: {
					account: "active",
					team: "pristine",
					plan: "pristine",
					billing: "skipped",
					confirm: "pristine",
				},
				visibleFields: ["workEmail", "password"],
				// The wizard was opened from the landing page.
				fixture: tab(ACCOUNT, [HOME]),
				history: ["account"],
			},
		},
		{
			// A move that is refused leaves the address bar alone.
			do: "next",
			refused: true,
			expect: {
				step: "account",
				errors: {
					workEmail: MESSAGES.workEmail,
					password: MESSAGES.password,
				},
				fixture: tab(ACCOUNT, [HOME]),
			},
		},
		{ do: "fill", data: account },
		{
			do: "next",
			expect: {
				step: "team",
				progress: 25,
				fixture: tab(TEAM, [HOME, ACCOUNT]),
				events: ["leave:account", "enter:team"],
			},
		},
		{ do: "fill", data: team },
		{
			do: "next",
			expect: {
				step: "plan",
				progress: 50,
				options: { plan: ["free", "pro", "business"] },
				fixture: tab(PLAN, [HOME, ACCOUNT, TEAM]),
			},
		},
		{ do: "fill", data: { plan: "pro" } },
		{
			do: "next",
			expect: {
				step: "billing",
				// A paid plan: the billing step is in, three of five are done.
				progress: 60,
				statuses: { plan: "completed", billing: "active" },
				fixture: tab(BILLING, [HOME, ACCOUNT, TEAM, PLAN]),
			},
		},
		{ do: "fill", data: billing },
		{
			do: "next",
			expect: {
				step: "confirm",
				progress: 80,
				isLastStep: true,
				fixture: tab(CONFIRM, [HOME, ACCOUNT, TEAM, PLAN, BILLING]),
				history: ["account", "team", "plan", "billing", "confirm"],
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "confirm",
				completed: false,
				errors: { acceptTerms: MESSAGES.acceptTerms },
				fixture: tab(CONFIRM, [HOME, ACCOUNT, TEAM, PLAN, BILLING]),
			},
		},
		{ do: "fill", data: { acceptTerms: true } },
		{
			do: "next",
			expect: {
				step: "confirm",
				completed: true,
				progress: 100,
				banner: null,
				// onComplete sent the user on.
				fixture: tab(WELCOME_PATH, [
					HOME,
					ACCOUNT,
					TEAM,
					PLAN,
					BILLING,
					CONFIRM,
				]),
				events: ["complete"],
			},
		},
		{
			// "Create another workspace": the first step again, as a new entry.
			do: "reset",
			expect: {
				step: "account",
				completed: false,
				data: initialSignupData,
				fixture: tab(ACCOUNT, [
					HOME,
					ACCOUNT,
					TEAM,
					PLAN,
					BILLING,
					CONFIRM,
					WELCOME_PATH,
				]),
			},
		},
	],
};

// FINDING-17. goNext(), goTo() and submit() refuse a finished wizard
// ("Wizard is already completed"); goPrevious() does not. It walks the
// finished wizard back, runs the hooks of the steps and, here, takes the
// address bar off the welcome page.
const finishedWizardWalksBack: KnownIssue = {
	finding:
		"FINDING-17: goPrevious() and goBack() move a completed wizard, which every other navigation refuses",
	observed: { result: "ok", step: "plan", "fixture.path": "/signup/plan" },
};

const finishedWizardStaysPut: SignupWalkthrough = {
	id: "finished-wizard-stays-put",
	title: "A finished wizard refuses every move and stays on the welcome page",
	steps: [
		...toPlan,
		{ do: "fill", data: { plan: "free" } },
		{ do: "next", expect: { step: "confirm" } },
		{ do: "fill", data: { acceptTerms: true } },
		{
			do: "next",
			expect: {
				step: "confirm",
				completed: true,
				fixture: tab(WELCOME_PATH, [HOME, ACCOUNT, TEAM, PLAN, CONFIRM]),
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "confirm",
				completed: true,
				banner: "Wizard is already completed",
				fixture: tab(WELCOME_PATH, [HOME, ACCOUNT, TEAM, PLAN, CONFIRM]),
			},
		},
		{
			do: "goTo",
			step: "account",
			options: { skipValidation: true },
			refused: true,
			expect: {
				step: "confirm",
				completed: true,
				banner: "Wizard is already completed",
				fixture: tab(WELCOME_PATH, [HOME, ACCOUNT, TEAM, PLAN, CONFIRM]),
			},
		},
		{
			// The last step of the walkthrough on purpose: what follows a move
			// that should not have happened would depend on it.
			do: "previous",
			refused: true,
			expect: {
				step: "confirm",
				completed: true,
				fixture: { path: WELCOME_PATH },
			},
			knownIssue: finishedWizardWalksBack,
		},
	],
};

const freePlan: SignupWalkthrough = {
	id: "free-plan",
	title: "A free plan skips the billing step and its URL",
	steps: [
		...toPlan,
		{ do: "fill", data: { plan: "free" } },
		{
			do: "next",
			expect: {
				step: "confirm",
				progress: 75,
				statuses: { plan: "completed", billing: "skipped", confirm: "active" },
				fixture: tab(CONFIRM, [HOME, ACCOUNT, TEAM, PLAN]),
				history: ["account", "team", "plan", "confirm"],
			},
		},
		{
			// The step list cannot open a step the plan does not need.
			do: "goTo",
			step: "billing",
			options: { skipValidation: true },
			refused: true,
			expect: {
				step: "confirm",
				banner: 'Step "billing" is not enabled',
				fixture: tab(CONFIRM, [HOME, ACCOUNT, TEAM, PLAN]),
			},
		},
		{
			do: "previous",
			expect: {
				step: "plan",
				banner: null,
				fixture: tab(PLAN, [HOME, ACCOUNT, TEAM], [CONFIRM]),
			},
		},
		{ do: "fill", data: { plan: "business" } },
		{
			// The paid plan brings the billing step back: a new entry, and the
			// confirm page is no longer ahead.
			do: "next",
			expect: {
				step: "billing",
				statuses: { billing: "active", confirm: "visited" },
				fixture: tab(BILLING, [HOME, ACCOUNT, TEAM, PLAN]),
			},
		},
	],
};

const backAndForth: SignupWalkthrough = {
	id: "back-and-forth",
	title: "A step back in the wizard is a step back in the browser",
	steps: [
		...toPlan,
		{ expect: { step: "plan", fixture: tab(PLAN, [HOME, ACCOUNT, TEAM]) } },
		{
			do: "previous",
			expect: {
				step: "team",
				data: team,
				// Not a new entry: the plan page is what Forward returns to.
				fixture: tab(TEAM, [HOME, ACCOUNT], [PLAN]),
				history: ["account", "team"],
				events: ["leave:plan", "enter:team"],
			},
		},
		{
			do: "previous",
			expect: {
				step: "account",
				fixture: tab(ACCOUNT, [HOME], [TEAM, PLAN]),
				navigation: { canGoPrevious: false, isFirstStep: true },
			},
		},
		{
			// There is no step before the first one. The wizard does not leave
			// for the landing page on its own.
			do: "previous",
			refused: true,
			expect: {
				step: "account",
				banner: "No previous step available",
				fixture: tab(ACCOUNT, [HOME], [TEAM, PLAN]),
			},
		},
		{
			// Forward again by the wizard's own button: a new entry, which drops
			// what was ahead.
			do: "next",
			expect: {
				step: "team",
				banner: null,
				fixture: tab(TEAM, [HOME, ACCOUNT]),
			},
		},
		{
			do: "next",
			expect: { step: "plan", fixture: tab(PLAN, [HOME, ACCOUNT, TEAM]) },
		},
	],
};

const stepListJumps: SignupWalkthrough = {
	id: "step-list-jumps",
	title:
		"A jump from the step list shows the target's URL, and Back returns from it",
	steps: [
		{
			do: "goTo",
			step: "plan",
			refused: true,
			expect: {
				step: "account",
				errors: ["workEmail", "password"],
				fixture: tab(ACCOUNT, [HOME]),
			},
		},
		{ do: "fill", data: account },
		{
			do: "goTo",
			step: "plan",
			expect: {
				step: "plan",
				statuses: { account: "visited", team: "pristine", plan: "active" },
				// One jump, one entry: the team page was never shown.
				fixture: tab(PLAN, [HOME, ACCOUNT]),
				history: ["account", "plan"],
			},
		},
		{
			// Back follows the wizard's history, and the browser's agrees.
			do: "previous",
			expect: {
				step: "account",
				fixture: tab(ACCOUNT, [HOME], [PLAN]),
				history: ["account"],
			},
		},
		{
			do: "goTo",
			step: "confirm",
			expect: { step: "confirm", fixture: tab(CONFIRM, [HOME, ACCOUNT]) },
		},
		{
			// A jump to a step that is not the page behind: a new entry.
			do: "goTo",
			step: "team",
			options: { skipValidation: true },
			expect: {
				step: "team",
				fixture: tab(TEAM, [HOME, ACCOUNT, CONFIRM]),
				history: ["account", "confirm", "team"],
			},
		},
		{
			// A jump to the page behind: a step back.
			do: "goTo",
			step: "confirm",
			options: { skipValidation: true },
			expect: {
				step: "confirm",
				fixture: tab(CONFIRM, [HOME, ACCOUNT], [TEAM]),
				// The wizard's own history only ever grows with a jump.
				history: ["account", "confirm", "team", "confirm"],
			},
		},
	],
};

const resetAndCancel: SignupWalkthrough = {
	id: "reset-and-cancel",
	title: "reset and cancel bring the address bar back to the first step",
	steps: [
		{ do: "fill", data: account },
		{
			do: "next",
			expect: { step: "team", fixture: tab(TEAM, [HOME, ACCOUNT]) },
		},
		{
			// From the second step the first one is the page behind.
			do: "reset",
			expect: {
				step: "account",
				data: initialSignupData,
				fixture: tab(ACCOUNT, [HOME], [TEAM]),
				history: ["account"],
			},
		},
		...toPlan,
		{ expect: { step: "plan", fixture: tab(PLAN, [HOME, ACCOUNT, TEAM]) } },
		{
			// From further on it is not: the first step is a new entry.
			do: "cancel",
			expect: {
				step: "account",
				data: initialSignupData,
				banner: null,
				fixture: tab(ACCOUNT, [HOME, ACCOUNT, TEAM, PLAN]),
				history: ["account"],
			},
		},
		{
			// Starting over on the first step changes nothing in the browser.
			do: "reset",
			expect: {
				step: "account",
				fixture: tab(ACCOUNT, [HOME, ACCOUNT, TEAM, PLAN]),
			},
		},
	],
};

const blockedNavigation: SignupWalkthrough = {
	id: "blocked-navigation",
	title:
		"A router that refuses leaves the wizard on the step and the address bar behind",
	options: { blockNavigation: { [PLAN]: 1 } },
	steps: [
		{ do: "fill", data: account },
		{ do: "next" },
		{ do: "fill", data: team },
		{
			do: "next",
			refused: true,
			expect: {
				// The step's onEnter failed after the wizard had moved: it is on
				// the plan step, and the URL still says team.
				step: "plan",
				banner: blockedError(PLAN),
				errors: [],
				statuses: { team: "completed", plan: "active" },
				visibleFields: ["plan"],
				fixture: tab(TEAM, [HOME, ACCOUNT]),
				history: ["account", "team", "plan"],
				events: ["leave:team", "error:Error"],
			},
		},
		{
			// Back agrees with the address bar again, without touching it.
			do: "previous",
			expect: {
				step: "team",
				banner: null,
				fixture: tab(TEAM, [HOME, ACCOUNT]),
				history: ["account", "team"],
			},
		},
		{
			do: "next",
			expect: {
				step: "plan",
				banner: null,
				fixture: tab(PLAN, [HOME, ACCOUNT, TEAM]),
			},
		},
	],
};

const blockedThenOnwards: SignupWalkthrough = {
	id: "blocked-then-onwards",
	title: "Going on from a step whose URL was refused skips that URL for good",
	options: { blockNavigation: { [PLAN]: 1 } },
	steps: [
		...toPlan.slice(0, 3),
		{
			do: "next",
			refused: true,
			expect: {
				step: "plan",
				banner: blockedError(PLAN),
				fixture: tab(TEAM, [HOME, ACCOUNT]),
			},
		},
		{ do: "fill", data: { plan: "free" } },
		{
			do: "next",
			expect: {
				step: "confirm",
				banner: null,
				// The plan page never made it into the browser's history.
				fixture: tab(CONFIRM, [HOME, ACCOUNT, TEAM]),
				history: ["account", "team", "plan", "confirm"],
			},
		},
		{
			// So the wizard's Back and the browser's Back now disagree: the
			// wizard returns to the plan step and has to push its URL.
			do: "previous",
			expect: {
				step: "plan",
				fixture: tab(PLAN, [HOME, ACCOUNT, TEAM, CONFIRM]),
				history: ["account", "team", "plan"],
			},
		},
	],
};

const reload: SignupWalkthrough = {
	id: "reload",
	title:
		"A reload without a stored draft starts over, and the address bar follows",
	steps: [
		{ do: "fill", data: account },
		{ do: "next" },
		{ do: "fill", data: { teamName: "Compilers" } },
		{ expect: { step: "team", fixture: tab(TEAM, [HOME, ACCOUNT]) } },
		{
			// The tab keeps its history; the wizard is built anew on its first
			// step, with nothing filled in. Honouring the URL that was in the
			// address bar is the application's part (see the dedicated tests).
			do: "remount",
			expect: {
				step: "account",
				data: initialSignupData,
				statuses: { account: "active", team: "pristine" },
				fixture: tab(ACCOUNT, [HOME], [TEAM]),
				history: ["account"],
			},
		},
		{ do: "fill", data: account },
		{
			do: "next",
			expect: { step: "team", fixture: tab(TEAM, [HOME, ACCOUNT]) },
		},
	],
};

export const urlSyncedWalkthroughs: SignupWalkthrough[] = [
	happyPath,
	finishedWizardStaysPut,
	freePlan,
	backAndForth,
	stepListJumps,
	resetAndCancel,
	blockedNavigation,
	blockedThenOnwards,
	reload,
];
