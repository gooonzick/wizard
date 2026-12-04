import type { Walkthrough } from "../../../types";
import {
	initialOnboardingData,
	type OnboardingData,
	type OnboardingOptions,
} from "./types";

type OnboardingWalkthrough = Walkthrough<OnboardingData, OnboardingOptions>;

// Time. The analytics plugin reads an injected clock that stands still until
// a walkthrough moves it: `{ do: "release", gate: "elapse:4000" }` lets four
// seconds pass. Every duration below is therefore exact.

/** `{ do: "release", gate: "elapse:<ms>" }`: that much time passes. */
const elapse = (ms: number) =>
	({ do: "release", gate: `elapse:${ms}` }) as const;

// What the logging plugin writes, as the fixture's logger records it.
const debug = (text: string): string => `debug [wizard:logging] ${text}`;
const initLine = (step: string): string => debug(`init @ step "${step}"`);
const moveLines = (type: string, from: string, to: string): string[] => [
	debug(`beforeTransition (${type}) ${from} -> ${to}`),
	debug(`afterTransition (${type}) ${from} -> ${to}`),
];

const developer: OnboardingData = {
	...initialOnboardingData,
	displayName: "Ada",
	role: "developer",
	goal: "ship-faster",
	repositoryHost: "github",
};

const developerPath: OnboardingWalkthrough = {
	id: "developer-path",
	title: "A developer goes straight through: every step is timed and logged",
	steps: [
		{
			expect: {
				step: "welcome",
				completed: false,
				isLastStep: false,
				progress: 0,
				// No role yet: none of the three setup steps is on the way.
				statuses: {
					welcome: "active",
					role: "pristine",
					goals: "pristine",
					"developer-setup": "skipped",
					"designer-setup": "skipped",
					"manager-setup": "skipped",
					invite: "pristine",
					done: "pristine",
				},
				// One session, started when the wizard was built. React
				// StrictMode builds it twice, and the report shows no trace of
				// the first time.
				fixture: {
					currentStep: "welcome",
					completed: false,
					startedAt: 0,
					totalDuration: 0,
					stepTimings: { welcome: 0 },
					backtrackCount: 0,
					backtracks: [],
					tracked: ["view:welcome"],
					log: [initLine("welcome")],
					dropOffs: [],
				},
			},
		},
		{
			// The report is live: the open visit counts while it lasts.
			...elapse(4000),
			expect: {
				step: "welcome",
				fixture: {
					now: 4000,
					totalDuration: 4000,
					stepTimings: { welcome: 4000 },
					tracked: ["view:welcome"],
				},
			},
		},
		{ do: "fill", data: { displayName: "Ada" } },
		{
			do: "next",
			expect: {
				step: "role",
				progress: 20,
				fixture: {
					currentStep: "role",
					stepTimings: { welcome: 4000, role: 0 },
					tracked: ["view:welcome", "step-complete:welcome:4000", "view:role"],
					log: [initLine("welcome"), ...moveLines("next", "welcome", "role")],
				},
			},
		},
		elapse(2500),
		{ do: "fill", data: { role: "developer" } },
		{
			do: "next",
			expect: {
				step: "goals",
				// The developer step joined the way: 2 of 6.
				progress: 33,
				statuses: {
					"developer-setup": "pristine",
					"designer-setup": "skipped",
					"manager-setup": "skipped",
				},
				fixture: {
					currentStep: "goals",
					stepTimings: { welcome: 4000, role: 2500, goals: 0 },
				},
			},
		},
		elapse(6000),
		{ do: "fill", data: { goal: "ship-faster" } },
		{
			do: "next",
			expect: {
				step: "developer-setup",
				progress: 50,
				visibleFields: ["repositoryHost"],
				fixture: {
					currentStep: "developer-setup",
					tracked: [
						"view:welcome",
						"step-complete:welcome:4000",
						"view:role",
						"step-complete:role:2500",
						"view:goals",
						"step-complete:goals:6000",
						"view:developer-setup",
					],
				},
			},
		},
		elapse(1500),
		{ do: "fill", data: { repositoryHost: "github" } },
		{ do: "next", expect: { step: "invite", progress: 67 } },
		elapse(500),
		{
			// The invitation is optional.
			do: "next",
			expect: {
				step: "done",
				progress: 83,
				isLastStep: true,
				fixture: {
					currentStep: "done",
					completed: false,
					totalDuration: 14500,
					stepTimings: {
						welcome: 4000,
						role: 2500,
						goals: 6000,
						"developer-setup": 1500,
						invite: 500,
						done: 0,
					},
					backtrackCount: 0,
				},
			},
		},
		elapse(1000),
		{
			do: "next",
			expect: {
				step: "done",
				completed: true,
				progress: 100,
				banner: null,
				fixture: {
					completed: true,
					totalDuration: 15500,
					stepTimings: {
						welcome: 4000,
						role: 2500,
						goals: 6000,
						"developer-setup": 1500,
						invite: 500,
						done: 1000,
					},
					tracked: [
						"view:welcome",
						"step-complete:welcome:4000",
						"view:role",
						"step-complete:role:2500",
						"view:goals",
						"step-complete:goals:6000",
						"view:developer-setup",
						"step-complete:developer-setup:1500",
						"view:invite",
						"step-complete:invite:500",
						"view:done",
						"step-complete:done:1000",
						"wizard-complete:15500",
					],
					log: [
						initLine("welcome"),
						...moveLines("next", "welcome", "role"),
						...moveLines("next", "role", "goals"),
						...moveLines("next", "goals", "developer-setup"),
						...moveLines("next", "developer-setup", "invite"),
						...moveLines("next", "invite", "done"),
						debug("complete"),
					],
					onboarded: [developer],
					dropOffs: [],
				},
				events: ["complete"],
			},
		},
		{
			// A finished session stops counting.
			...elapse(60000),
			expect: {
				completed: true,
				fixture: {
					now: 75500,
					completed: true,
					totalDuration: 15500,
					stepTimings: {
						welcome: 4000,
						role: 2500,
						goals: 6000,
						"developer-setup": 1500,
						invite: 500,
						done: 1000,
					},
				},
			},
		},
		{
			// Leaving after the end is not a drop-off. The new page starts a new
			// session, at the time it was opened.
			do: "remount",
			expect: {
				step: "welcome",
				completed: false,
				fixture: {
					dropOffs: [],
					currentStep: "welcome",
					completed: false,
					startedAt: 75500,
					totalDuration: 0,
					stepTimings: { welcome: 0 },
					tracked: ["view:welcome"],
					log: [initLine("welcome")],
					onboarded: [developer],
				},
			},
		},
	],
};

const designerPath: OnboardingWalkthrough = {
	id: "designer-path",
	title: "A designer gets the design step and no other setup step",
	steps: [
		{ do: "fill", data: { displayName: "Grace" } },
		{ do: "next", expect: { step: "role" } },
		{ do: "fill", data: { role: "designer" } },
		{
			do: "next",
			expect: {
				step: "goals",
				progress: 33,
				statuses: {
					"developer-setup": "skipped",
					"designer-setup": "pristine",
					"manager-setup": "skipped",
				},
			},
		},
		{ do: "fill", data: { goal: "smoother-handoffs", weeklyDigest: false } },
		{
			do: "next",
			expect: {
				step: "designer-setup",
				visibleFields: ["designTool"],
				fixture: { currentStep: "designer-setup" },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "designer-setup",
				errors: { designTool: "Choose your design tool" },
			},
		},
		{ do: "fill", data: { designTool: "figma" } },
		{ do: "next", expect: { step: "invite" } },
		{ do: "fill", data: { inviteEmail: "ada@example.com" } },
		{ do: "next", expect: { step: "done", isLastStep: true } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				statuses: {
					"developer-setup": "skipped",
					"designer-setup": "completed",
					"manager-setup": "skipped",
				},
				fixture: {
					completed: true,
					// No clock was moved: every visit took no time at all.
					stepTimings: {
						welcome: 0,
						role: 0,
						goals: 0,
						"designer-setup": 0,
						invite: 0,
						done: 0,
					},
					tracked: [
						"view:welcome",
						"step-complete:welcome:0",
						"view:role",
						"step-complete:role:0",
						"view:goals",
						"step-complete:goals:0",
						"view:designer-setup",
						"step-complete:designer-setup:0",
						"view:invite",
						"step-complete:invite:0",
						"view:done",
						"step-complete:done:0",
						"wizard-complete:0",
					],
					onboarded: [
						{
							...initialOnboardingData,
							displayName: "Grace",
							role: "designer",
							goal: "smoother-handoffs",
							weeklyDigest: false,
							designTool: "figma",
							inviteEmail: "ada@example.com",
						},
					],
				},
				history: [
					"welcome",
					"role",
					"goals",
					"designer-setup",
					"invite",
					"done",
				],
			},
		},
	],
};

const managerPath: OnboardingWalkthrough = {
	id: "manager-path",
	title: "A manager gets the team step",
	steps: [
		{ do: "fill", data: { displayName: "Katherine" } },
		{ do: "next" },
		{ do: "fill", data: { role: "manager" } },
		{
			do: "next",
			expect: {
				step: "goals",
				statuses: {
					"developer-setup": "skipped",
					"designer-setup": "skipped",
					"manager-setup": "pristine",
				},
			},
		},
		{ do: "fill", data: { goal: "fewer-bugs" } },
		{
			do: "next",
			expect: {
				step: "manager-setup",
				visibleFields: ["teamSize"],
				fixture: { currentStep: "manager-setup" },
			},
		},
		{ do: "fill", data: { teamSize: 0 } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: { teamSize: "Enter how many people are on your team" },
			},
		},
		{ do: "fill", data: { teamSize: 8 } },
		{ do: "next", expect: { step: "invite" } },
		{ do: "fill", data: { inviteEmail: "not an address" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "invite",
				errors: {
					inviteEmail: "Enter an email address, or leave the field empty",
				},
			},
		},
		{ do: "fill", data: { inviteEmail: "" } },
		{ do: "next", expect: { step: "done" } },
		{
			do: "next",
			expect: {
				completed: true,
				fixture: {
					completed: true,
					currentStep: "done",
					onboarded: [
						{
							...initialOnboardingData,
							displayName: "Katherine",
							role: "manager",
							goal: "fewer-bugs",
							teamSize: 8,
						},
					],
				},
				history: [
					"welcome",
					"role",
					"goals",
					"manager-setup",
					"invite",
					"done",
				],
			},
		},
	],
};

const backtracks: OnboardingWalkthrough = {
	id: "backtracks",
	title: "Every way back is counted, and a step's visits add up",
	steps: [
		{ do: "fill", data: { displayName: "Ada" } },
		elapse(1000),
		{ do: "next", expect: { step: "role" } },
		{ do: "fill", data: { role: "developer" } },
		elapse(2000),
		{ do: "next", expect: { step: "goals", fixture: { backtrackCount: 0 } } },
		elapse(3000),
		{
			do: "previous",
			expect: {
				step: "role",
				fixture: {
					currentStep: "role",
					backtrackCount: 1,
					backtracks: ["goals>role@6000"],
					stepTimings: { welcome: 1000, role: 2000, goals: 3000 },
					tracked: [
						"view:welcome",
						"step-complete:welcome:1000",
						"view:role",
						"step-complete:role:2000",
						"view:goals",
						"step-complete:goals:3000",
						"backtrack:goals>role",
						"view:role",
					],
				},
			},
		},
		elapse(500),
		{
			do: "previous",
			expect: {
				step: "welcome",
				fixture: {
					backtrackCount: 2,
					backtracks: ["goals>role@6000", "role>welcome@6500"],
					// The second visit of the role step was added to the first.
					stepTimings: { welcome: 1000, role: 2500, goals: 3000 },
				},
			},
		},
		elapse(100),
		{
			// A jump to a step that was seen before counts as a way back, in
			// whichever direction it goes.
			do: "goTo",
			step: "goals",
			expect: {
				step: "goals",
				fixture: {
					backtrackCount: 3,
					backtracks: [
						"goals>role@6000",
						"role>welcome@6500",
						"welcome>goals@6600",
					],
					stepTimings: { welcome: 1100, role: 2500, goals: 3000 },
				},
			},
		},
		{ do: "fill", data: { goal: "fewer-bugs" } },
		{
			// A jump ahead to a step nobody has seen is not one.
			do: "goTo",
			step: "invite",
			expect: {
				step: "invite",
				fixture: {
					currentStep: "invite",
					backtrackCount: 3,
					stepTimings: { welcome: 1100, role: 2500, goals: 3000, invite: 0 },
				},
			},
		},
		elapse(400),
		{
			do: "goTo",
			step: "role",
			expect: {
				step: "role",
				fixture: {
					backtrackCount: 4,
					backtracks: [
						"goals>role@6000",
						"role>welcome@6500",
						"welcome>goals@6600",
						"invite>role@7000",
					],
					stepTimings: { welcome: 1100, role: 2500, goals: 3000, invite: 400 },
					totalDuration: 7000,
				},
			},
		},
	],
};

const refusedMoves: OnboardingWalkthrough = {
	id: "refused-moves",
	title: "A refused move is logged as an error and tracked as nothing",
	steps: [
		{
			do: "next",
			refused: true,
			expect: {
				step: "welcome",
				errors: { displayName: "Tell us what to call you" },
				fixture: {
					currentStep: "welcome",
					tracked: ["view:welcome"],
					backtrackCount: 0,
					log: [
						initLine("welcome"),
						'warn [wizard:logging] error in phase "validation" @ step "welcome": Validation failed',
					],
				},
			},
		},
		{
			// The welcome step is not valid, so the jump is refused as well.
			do: "goTo",
			step: "goals",
			refused: true,
			expect: {
				step: "welcome",
				fixture: { tracked: ["view:welcome"], currentStep: "welcome" },
			},
		},
		{ do: "fill", data: { displayName: "Ada" } },
		{
			do: "next",
			expect: {
				step: "role",
				fixture: {
					tracked: ["view:welcome", "step-complete:welcome:0", "view:role"],
				},
			},
		},
	],
};

const switchRole: OnboardingWalkthrough = {
	id: "switch-role",
	title: "Back from the developer step to become a designer",
	steps: [
		{ do: "fill", data: { displayName: "Ada" } },
		{ do: "next" },
		{ do: "fill", data: { role: "developer" } },
		{ do: "next" },
		{ do: "fill", data: { goal: "ship-faster" } },
		{ do: "next", expect: { step: "developer-setup", progress: 50 } },
		elapse(2000),
		{ do: "previous", expect: { step: "goals" } },
		{
			do: "previous",
			expect: {
				step: "role",
				fixture: {
					backtrackCount: 2,
					backtracks: ["developer-setup>goals@2000", "goals>role@2000"],
				},
			},
		},
		{ do: "fill", data: { role: "designer" } },
		{
			do: "next",
			expect: {
				step: "goals",
				// The guards were read again on the way: the designer step is
				// in, the developer step is out although it was visited.
				statuses: {
					// Completed before, and still marked so on the way back in.
					goals: "completed",
					"developer-setup": "skipped",
					"designer-setup": "pristine",
				},
				// Three of six: the developer step no longer counts.
				progress: 50,
			},
		},
		{
			do: "next",
			expect: {
				step: "designer-setup",
				progress: 50,
				fixture: {
					currentStep: "designer-setup",
					// A returning visit is no way back: the count stays.
					backtrackCount: 2,
					// The time on the abandoned step stays in the report.
					stepTimings: {
						welcome: 0,
						role: 0,
						goals: 0,
						"developer-setup": 2000,
						"designer-setup": 0,
					},
					tracked: [
						"view:welcome",
						"step-complete:welcome:0",
						"view:role",
						"step-complete:role:0",
						"view:goals",
						"step-complete:goals:0",
						"view:developer-setup",
						"step-complete:developer-setup:2000",
						"backtrack:developer-setup>goals",
						"view:goals",
						"step-complete:goals:0",
						"backtrack:goals>role",
						"view:role",
						"step-complete:role:0",
						"view:goals",
						"step-complete:goals:0",
						"view:designer-setup",
					],
				},
				history: ["welcome", "role", "goals", "designer-setup"],
			},
		},
	],
};

const resetAndCancel: OnboardingWalkthrough = {
	id: "reset-and-cancel-restart-the-session",
	title: "Reset and Cancel start the report over; neither is a drop-off",
	steps: [
		{ do: "fill", data: { displayName: "Ada" } },
		elapse(1000),
		{ do: "next" },
		{ do: "fill", data: { role: "manager" } },
		elapse(2000),
		{ do: "next", expect: { step: "goals" } },
		elapse(3000),
		{
			do: "previous",
			expect: { step: "role", fixture: { backtrackCount: 1 } },
		},
		{
			do: "cancel",
			expect: {
				step: "welcome",
				data: initialOnboardingData,
				// A new session on the first step, started now.
				fixture: {
					currentStep: "welcome",
					completed: false,
					startedAt: 6000,
					totalDuration: 0,
					stepTimings: { welcome: 0 },
					backtrackCount: 0,
					backtracks: [],
					// The callbacks hear nothing of it: the visit that was open is
					// not completed, the first step is not viewed again, and
					// nobody dropped off.
					tracked: [
						"view:welcome",
						"step-complete:welcome:1000",
						"view:role",
						"step-complete:role:2000",
						"view:goals",
						"step-complete:goals:3000",
						"backtrack:goals>role",
						"view:role",
					],
					dropOffs: [],
					log: [
						initLine("welcome"),
						...moveLines("next", "welcome", "role"),
						...moveLines("next", "role", "goals"),
						...moveLines("previous", "goals", "role"),
						debug("reset"),
					],
				},
			},
		},
		{
			...elapse(1500),
			expect: {
				step: "welcome",
				fixture: { totalDuration: 1500, stepTimings: { welcome: 1500 } },
			},
		},
		{ do: "fill", data: { displayName: "Grace" } },
		{
			do: "next",
			expect: {
				step: "role",
				fixture: {
					stepTimings: { welcome: 1500, role: 0 },
					// The new session knows nothing of the old one's visit.
					backtrackCount: 0,
				},
			},
		},
		elapse(700),
		{
			do: "reset",
			expect: {
				step: "welcome",
				fixture: {
					currentStep: "welcome",
					startedAt: 8200,
					stepTimings: { welcome: 0 },
					dropOffs: [],
				},
			},
		},
		elapse(300),
		{
			// Leaving is what a drop-off is. It names the step of the session
			// that was open, not the furthest step the visitor reached.
			do: "remount",
			expect: {
				step: "welcome",
				fixture: {
					dropOffs: ["welcome:300"],
					startedAt: 8500,
					tracked: ["view:welcome"],
				},
			},
		},
	],
};

const reloadIsADropOff: OnboardingWalkthrough = {
	id: "reload-is-a-drop-off",
	title: "Leaving the page reports where the visitor was and for how long",
	steps: [
		{ do: "fill", data: { displayName: "Ada" } },
		elapse(1000),
		{ do: "next" },
		{ do: "fill", data: { role: "developer" } },
		elapse(1000),
		{ do: "next", expect: { step: "goals", fixture: { dropOffs: [] } } },
		elapse(3000),
		{
			do: "remount",
			expect: {
				// Nothing was stored: the funnel starts again…
				step: "welcome",
				data: initialOnboardingData,
				fixture: {
					// …and the page that went away said where it was left.
					dropOffs: ["goals:3000"],
					currentStep: "welcome",
					startedAt: 5000,
					totalDuration: 0,
					stepTimings: { welcome: 0 },
					backtrackCount: 0,
					tracked: ["view:welcome"],
					log: [initLine("welcome")],
				},
			},
		},
		elapse(250),
		{
			do: "remount",
			expect: {
				step: "welcome",
				fixture: { dropOffs: ["goals:3000", "welcome:250"], startedAt: 5250 },
			},
		},
	],
};

// With the progress stored the funnel has four plugins, and the persistence
// plugin is registered first. Under React StrictMode `useWizard` destroys its
// first manager and builds a second one from the same plugin objects in the
// same task: every plugin is torn down for the first wizard before it is
// initialised for the second, so the persistence plugin goes on saving
// whatever its place in the list (FINDING-29, fixed).
const resumedSession: OnboardingWalkthrough = {
	id: "resumed-session",
	title:
		"A funnel that is resumed after a reload, and what the report makes of it",
	options: { resume: true },
	steps: [
		{ do: "fill", data: { displayName: "Ada" } },
		elapse(1000),
		{
			do: "next",
			expect: { step: "role", fixture: { savedStep: "role" } },
		},
		{ do: "fill", data: { role: "developer" } },
		elapse(1000),
		{
			do: "next",
			expect: { step: "goals", fixture: { savedStep: "goals" } },
		},
		elapse(2000),
		{
			do: "remount",
			expect: {
				// The persistence plugin restored the step before the other
				// plugins looked: they start on it.
				step: "goals",
				data: { displayName: "Ada", role: "developer" },
				fixture: {
					dropOffs: ["goals:2000"],
					currentStep: "goals",
					startedAt: 4000,
					stepTimings: { goals: 0 },
					tracked: ["view:goals"],
					log: [initLine("goals")],
				},
				history: ["welcome", "role", "goals"],
			},
		},
		elapse(500),
		{
			do: "previous",
			expect: {
				step: "role",
				fixture: {
					currentStep: "role",
					backtrackCount: 1,
					backtracks: ["goals>role@4500"],
					stepTimings: { goals: 500, role: 0 },
					tracked: [
						"view:goals",
						"step-complete:goals:500",
						"backtrack:goals>role",
						"view:role",
					],
				},
			},
		},
		{
			do: "reset",
			expect: {
				step: "welcome",
				data: initialOnboardingData,
				// "The initial step's timer restarts": on the wizard's initial
				// step, not on the step the session was restored on.
				fixture: {
					currentStep: "welcome",
					startedAt: 4500,
					stepTimings: { welcome: 0 },
					backtrackCount: 0,
					savedStep: null,
				},
			},
		},
		elapse(3000),
		{ do: "fill", data: { displayName: "Grace" } },
		{
			do: "next",
			expect: {
				step: "role",
				fixture: {
					currentStep: "role",
					stepTimings: { welcome: 3000, role: 0 },
					tracked: [
						"view:goals",
						"step-complete:goals:500",
						"backtrack:goals>role",
						"view:role",
						"step-complete:welcome:3000",
						"view:role",
					],
				},
			},
		},
	],
};

// The same session with the persistence plugin registered after the
// analytics plugin. The analytics plugin starts on the initial step and is
// then told of the restore (`onRestore`), so its report is the same as above.
// What its callbacks and the logger received on the reload is not asserted:
// they hear the initial step first and the restore after it, and under React
// StrictMode, where the plugins are initialised twice on one wizard, the
// second time on the restored step.
const resumedSessionPersistenceLast: OnboardingWalkthrough = {
	id: "resumed-session-persistence-last",
	title:
		"The resumed funnel with the persistence plugin registered last: the report still follows the wizard",
	options: { resume: true, persistenceLast: true },
	steps: [
		{ do: "fill", data: { displayName: "Ada" } },
		elapse(1000),
		{
			do: "next",
			expect: { step: "role", fixture: { savedStep: "role" } },
		},
		{ do: "fill", data: { role: "developer" } },
		elapse(1000),
		{
			do: "next",
			expect: { step: "goals", fixture: { savedStep: "goals" } },
		},
		elapse(2000),
		{
			do: "remount",
			expect: {
				step: "goals",
				data: { displayName: "Ada", role: "developer" },
				fixture: {
					dropOffs: ["goals:2000"],
					currentStep: "goals",
					startedAt: 4000,
					stepTimings: { goals: 0 },
					backtrackCount: 0,
				},
				history: ["welcome", "role", "goals"],
			},
		},
		elapse(500),
		{
			do: "previous",
			expect: {
				step: "role",
				fixture: {
					currentStep: "role",
					backtrackCount: 1,
					backtracks: ["goals>role@4500"],
					stepTimings: { goals: 500, role: 0 },
				},
			},
		},
		{
			do: "reset",
			expect: {
				step: "welcome",
				data: initialOnboardingData,
				fixture: {
					currentStep: "welcome",
					startedAt: 4500,
					stepTimings: { welcome: 0 },
					backtrackCount: 0,
					savedStep: null,
				},
			},
		},
		elapse(3000),
		{ do: "fill", data: { displayName: "Grace" } },
		{
			do: "next",
			expect: {
				step: "role",
				fixture: {
					currentStep: "role",
					stepTimings: { welcome: 3000, role: 0 },
				},
			},
		},
	],
};

const infoLevel: OnboardingWalkthrough = {
	id: "log-level-info",
	title: 'Level "info": the same lines through logger.log',
	options: { logLevel: "info" },
	steps: [
		{
			expect: {
				step: "welcome",
				fixture: { log: ['log [wizard:logging] init @ step "welcome"'] },
			},
		},
		{ do: "next", refused: true, expect: { step: "welcome" } },
		{ do: "fill", data: { displayName: "Ada" } },
		{
			do: "next",
			expect: {
				step: "role",
				fixture: {
					log: [
						'log [wizard:logging] init @ step "welcome"',
						'warn [wizard:logging] error in phase "validation" @ step "welcome": Validation failed',
						"log [wizard:logging] beforeTransition (next) welcome -> role",
						"log [wizard:logging] afterTransition (next) welcome -> role",
					],
				},
			},
		},
		{
			do: "reset",
			expect: {
				step: "welcome",
				fixture: {
					log: [
						'log [wizard:logging] init @ step "welcome"',
						'warn [wizard:logging] error in phase "validation" @ step "welcome": Validation failed',
						"log [wizard:logging] beforeTransition (next) welcome -> role",
						"log [wizard:logging] afterTransition (next) welcome -> role",
						"log [wizard:logging] reset",
					],
				},
			},
		},
	],
};

const warnLevel: OnboardingWalkthrough = {
	id: "log-level-warn",
	title: 'Level "warn": only errors are logged, and the analytics do not care',
	options: { logLevel: "warn" },
	steps: [
		{
			expect: {
				step: "welcome",
				fixture: { log: [], tracked: ["view:welcome"] },
			},
		},
		{ do: "fill", data: { displayName: "Ada" } },
		{
			do: "next",
			expect: {
				step: "role",
				fixture: {
					log: [],
					tracked: ["view:welcome", "step-complete:welcome:0", "view:role"],
				},
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "role",
				errors: { role: "Choose your role" },
				fixture: {
					log: [
						'warn [wizard:logging] error in phase "validation" @ step "role": Validation failed',
					],
				},
			},
		},
	],
};

export const onboardingWalkthroughs: OnboardingWalkthrough[] = [
	developerPath,
	designerPath,
	managerPath,
	backtracks,
	refusedMoves,
	switchRole,
	resetAndCancel,
	reloadIsADropOff,
	resumedSession,
	resumedSessionPersistenceLast,
	infoLevel,
	warnLevel,
];
