import type { StepStatus } from "@wizardkit/core";
import type { KnownIssue, Walkthrough, WalkthroughStep } from "../../../types";
import { TICKET_ERROR } from "./support-desk";
import {
	initialTriageData,
	type TriageData,
	type TriageOptions,
} from "./types";

type TriageWalkthrough = Walkthrough<TriageData, TriageOptions>;
type TriageStep = WalkthroughStep<TriageData>;

const STEP_IDS = [
	"scope",
	"router-lights",
	"power-check",
	"cable-check",
	"line-test",
	"restart-router",
	"connection",
	"wifi-signal",
	"reconnect",
	"wired-test",
	"resolved",
	"replace-router",
	"contact-support",
];

/**
 * The status of every step: the listed ones as given, every other step
 * "skipped". An expectation built with it checks the whole step list, so a
 * step that should have left the trail cannot hide.
 */
const onlyThese = (
	listed: Record<string, StepStatus>,
): Record<string, StepStatus> => ({
	...Object.fromEntries(STEP_IDS.map((id) => [id, "skipped" as const])),
	...listed,
});

/** Nothing is answered: the trail follows the catch-all branches. */
const untouched = onlyThese({
	scope: "active",
	connection: "pristine",
	"wired-test": "pristine",
	"contact-support": "pristine",
});

const caller: Partial<TriageData> = {
	contactName: "Ada Lovelace",
	contactPhone: "+44 20 7946 0000",
};

/** scope → router-lights → cable-check → line-test, nothing chosen there yet. */
const toLineTest: TriageStep[] = [
	{ do: "fill", data: { scope: "all-devices" } },
	{ do: "next", expect: { step: "router-lights" } },
	{ do: "fill", data: { routerLights: "red" } },
	{ do: "next", expect: { step: "cable-check" } },
	{ do: "fill", data: { internetLight: "red" } },
	{ do: "next", expect: { step: "line-test" } },
];

// FINDING-16. The docs promise 100% for a finished wizard. A wizard that was
// finished without completing every enabled step reports less.
const finishedBelowHundred = (observed: number): KnownIssue => ({
	finding:
		"FINDING-16: a finished wizard reports less than 100% when an enabled step was never completed",
	observed: { progress: observed },
});

// FINDING-17. goNext(), goTo() and submit() refuse to move a completed
// wizard; goPrevious() and goBack() move it and leave it completed.
const backAfterCompletion = (
	observed: Record<string, unknown>,
): KnownIssue => ({
	finding:
		"FINDING-17: goPrevious() and goBack() move a completed wizard, which every other navigation refuses",
	observed: { result: "ok", banner: null, ...observed },
});

const restartFixesIt: TriageWalkthrough = {
	id: "restart-fixes-it",
	title: "Everything is offline, the lights are green and a restart helps",
	steps: [
		{
			expect: {
				step: "scope",
				completed: false,
				isLastStep: false,
				progress: 0,
				statuses: untouched,
				visibleFields: ["scope"],
				data: { scope: "" },
				fixture: { cases: [] },
				navigation: {
					canGoNext: true,
					canGoPrevious: false,
					isFirstStep: true,
					isLastStep: false,
					availableSteps: [
						"scope",
						"connection",
						"wired-test",
						"contact-support",
					],
				},
				history: ["scope"],
				visited: ["scope"],
			},
		},
		{
			// Function guards are re-evaluated when the wizard navigates: the
			// statuses and the progress still describe the old trail. A binding's
			// `availableSteps` asks the guards after every change.
			do: "fill",
			data: { scope: "all-devices" },
			expect: {
				statuses: untouched,
				progress: 0,
				navigation: {
					availableSteps: [
						"scope",
						"router-lights",
						"restart-router",
						"contact-support",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "router-lights",
				isLastStep: false,
				// 1 of the 4 steps on the trail.
				progress: 25,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "active",
					"restart-router": "pristine",
					"contact-support": "pristine",
				}),
				visibleFields: ["routerLights"],
				navigation: {
					canGoNext: true,
					canGoPrevious: true,
					isFirstStep: false,
					isLastStep: false,
				},
				history: ["scope", "router-lights"],
				events: ["leave:scope", "enter:router-lights"],
			},
		},
		{ do: "fill", data: { routerLights: "green" } },
		{
			do: "next",
			expect: {
				step: "restart-router",
				progress: 50,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"restart-router": "active",
					"contact-support": "pristine",
				}),
				history: ["scope", "router-lights", "restart-router"],
			},
		},
		{
			// This step has two ways in. Back returns the way the user came.
			do: "previous",
			expect: {
				step: "router-lights",
				progress: 50,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"restart-router": "visited",
					"contact-support": "pristine",
				}),
				data: { routerLights: "green" },
				history: ["scope", "router-lights"],
				events: ["leave:restart-router", "enter:router-lights"],
			},
		},
		{
			do: "next",
			expect: {
				step: "restart-router",
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"restart-router": "active",
					"contact-support": "pristine",
				}),
			},
		},
		{
			do: "fill",
			data: { restartHelped: "yes" },
			expect: {
				isLastStep: false,
				navigation: {
					availableSteps: [
						"scope",
						"router-lights",
						"restart-router",
						"resolved",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "resolved",
				completed: false,
				// An outcome has no next step: the primary button reads "Finish".
				isLastStep: true,
				progress: 75,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"restart-router": "completed",
					resolved: "active",
				}),
				visibleFields: [],
				fixture: { cases: [] },
				navigation: {
					canGoNext: false,
					canGoPrevious: true,
					isFirstStep: false,
					isLastStep: true,
				},
				history: ["scope", "router-lights", "restart-router", "resolved"],
				visited: ["scope", "router-lights", "restart-router", "resolved"],
			},
		},
		{
			do: "next",
			expect: {
				step: "resolved",
				completed: true,
				progress: 100,
				banner: null,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"restart-router": "completed",
					resolved: "completed",
				}),
				fixture: {
					cases: [
						{
							outcome: "resolved",
							trail: ["scope", "router-lights", "restart-router", "resolved"],
						},
					],
				},
				events: ["submit:resolved", "complete"],
			},
		},
		{
			// A finished session takes no further step forward.
			do: "next",
			refused: true,
			expect: {
				step: "resolved",
				completed: true,
				banner: "Wizard is already completed",
				fixture: {
					cases: [
						{
							outcome: "resolved",
							trail: ["scope", "router-lights", "restart-router", "resolved"],
						},
					],
				},
			},
		},
	],
};

const deadRouterReplaced: TriageWalkthrough = {
	id: "dead-router-replaced",
	title: "No lights and no power: the dead end is a replacement router",
	steps: [
		{ do: "fill", data: { scope: "all-devices" } },
		{ do: "next" },
		{ do: "fill", data: { routerLights: "off" } },
		{
			do: "next",
			expect: {
				step: "power-check",
				progress: 50,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"power-check": "active",
					// Where an unanswered question leads.
					"replace-router": "pristine",
				}),
				visibleFields: ["powerRestored"],
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "power-check",
				errors: { powerRestored: "Tell us whether the lights came on" },
				statuses: { "power-check": "error" },
				banner: null,
			},
		},
		{ do: "fill", data: { powerRestored: "yes" } },
		{
			do: "next",
			expect: {
				step: "resolved",
				isLastStep: true,
				errors: [],
				progress: 75,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"power-check": "completed",
					resolved: "active",
				}),
			},
		},
		{
			// The user looks again: the lights are off after all.
			do: "previous",
			expect: {
				step: "power-check",
				isLastStep: false,
				statuses: { "power-check": "completed", resolved: "visited" },
				history: ["scope", "router-lights", "power-check"],
			},
		},
		{
			do: "fill",
			data: { powerRestored: "no" },
			expect: {
				statuses: { resolved: "visited", "replace-router": "skipped" },
				progress: 75,
			},
		},
		{
			do: "next",
			expect: {
				step: "replace-router",
				isLastStep: true,
				progress: 75,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"power-check": "completed",
					"replace-router": "active",
				}),
				visibleFields: ["confirmReplacement"],
				data: { confirmReplacement: false },
				navigation: { canGoNext: false, isLastStep: true },
				history: ["scope", "router-lights", "power-check", "replace-router"],
				visited: [
					"scope",
					"router-lights",
					"power-check",
					"resolved",
					"replace-router",
				],
			},
		},
		{
			// A dead end validates like any other step before it ends the session.
			do: "next",
			refused: true,
			expect: {
				step: "replace-router",
				completed: false,
				errors: { confirmReplacement: "Confirm the replacement to order it" },
				statuses: { "replace-router": "error" },
				banner: null,
				fixture: { cases: [] },
				events: ["error:WizardValidationError"],
			},
		},
		{ do: "fill", data: { confirmReplacement: true } },
		{
			do: "next",
			expect: {
				step: "replace-router",
				completed: true,
				errors: [],
				progress: 100,
				statuses: { "replace-router": "completed" },
				fixture: {
					cases: [
						{
							outcome: "replacement",
							trail: [
								"scope",
								"router-lights",
								"power-check",
								"replace-router",
							],
						},
					],
				},
				events: ["submit:replace-router", "complete"],
			},
		},
	],
};

const fullLineFaultTrail = [
	"scope",
	"router-lights",
	"cable-check",
	"line-test",
	"contact-support",
];

const lineFaultTicket: TriageWalkthrough = {
	id: "line-fault-ticket",
	title: "Five levels down to a ticket, and Back from every level",
	steps: [
		{ do: "fill", data: { scope: "all-devices" } },
		{ do: "next" },
		{ do: "fill", data: { routerLights: "red" } },
		{
			do: "next",
			expect: {
				step: "cable-check",
				// 2 of 5: this branch is one question longer.
				progress: 40,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"cable-check": "active",
					"line-test": "pristine",
					"contact-support": "pristine",
				}),
			},
		},
		{ do: "fill", data: { internetLight: "red" } },
		{
			do: "next",
			expect: { step: "line-test", progress: 60, visibleFields: ["lineTest"] },
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "line-test",
				errors: { lineTest: "Choose the result of the line test" },
				statuses: { "line-test": "error" },
			},
		},
		{ do: "fill", data: { lineTest: "fault" } },
		{
			do: "next",
			expect: {
				step: "contact-support",
				isLastStep: true,
				errors: [],
				progress: 80,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"cable-check": "completed",
					"line-test": "completed",
					"contact-support": "active",
				}),
				visibleFields: [
					"contactName",
					"contactPhone",
					"callbackTime",
					"problemNotes",
				],
				history: fullLineFaultTrail,
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "contact-support",
				completed: false,
				errors: {
					contactName: "Enter your name",
					contactPhone: "Enter a number we can call you back on",
				},
				statuses: { "contact-support": "error" },
				fixture: { cases: [] },
			},
		},
		{
			do: "fill",
			data: { contactName: "Ada Lovelace", contactPhone: "call me" },
		},
		{
			do: "next",
			refused: true,
			expect: {
				errors: { contactPhone: "Enter a phone number, digits only" },
				fixture: { cases: [] },
			},
		},

		// Back, level by level. Each step is the one the user came from.
		{
			do: "previous",
			expect: {
				step: "line-test",
				isLastStep: false,
				// The errors belonged to the step that was left.
				errors: [],
				statuses: { "line-test": "completed", "contact-support": "visited" },
				data: { lineTest: "fault" },
				navigation: { canGoPrevious: true, isFirstStep: false },
				history: ["scope", "router-lights", "cable-check", "line-test"],
				events: ["leave:contact-support", "enter:line-test"],
			},
		},
		{
			do: "previous",
			expect: {
				step: "cable-check",
				data: { internetLight: "red" },
				history: ["scope", "router-lights", "cable-check"],
			},
		},
		{
			do: "previous",
			expect: {
				step: "router-lights",
				data: { routerLights: "red" },
				history: ["scope", "router-lights"],
			},
		},
		{
			do: "previous",
			expect: {
				step: "scope",
				// Going back takes nothing away: four steps stay completed.
				progress: 80,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"cable-check": "completed",
					"line-test": "completed",
					"contact-support": "visited",
				}),
				data: { scope: "all-devices" },
				navigation: { canGoPrevious: false, isFirstStep: true },
				history: ["scope"],
				visited: fullLineFaultTrail,
			},
		},
		{
			do: "previous",
			refused: true,
			expect: {
				step: "scope",
				banner: "No previous step available",
				history: ["scope"],
				events: ["error:WizardNavigationError"],
			},
		},

		// And forward again: every answer is still there.
		{ do: "next", expect: { step: "router-lights", banner: null } },
		{ do: "next", expect: { step: "cable-check" } },
		{ do: "next", expect: { step: "line-test" } },
		{
			do: "next",
			expect: {
				step: "contact-support",
				progress: 80,
				statuses: { "line-test": "completed", "contact-support": "active" },
				data: { contactName: "Ada Lovelace", contactPhone: "call me" },
				history: fullLineFaultTrail,
			},
		},
		{
			do: "fill",
			data: {
				...caller,
				callbackTime: "morning",
				problemNotes:
					"The line test fails at 40%.\nThe router is two years old.",
			},
		},
		{
			do: "next",
			expect: {
				step: "contact-support",
				completed: true,
				errors: [],
				progress: 100,
				fixture: {
					cases: [
						{
							outcome: "ticket",
							trail: fullLineFaultTrail,
							callback: {
								...caller,
								callbackTime: "morning",
								problemNotes:
									"The line test fails at 40%.\nThe router is two years old.",
							},
						},
					],
				},
				events: ["submit:contact-support", "complete"],
			},
		},
	],
};

const lineIsFine: TriageWalkthrough = {
	id: "line-is-fine",
	title: "The line test passes: on to the restart step by its second way in",
	steps: [
		{ do: "fill", data: { scope: "all-devices" } },
		{ do: "next" },
		{ do: "fill", data: { routerLights: "red" } },
		{ do: "next", expect: { step: "cable-check" } },
		{ do: "fill", data: { internetLight: "green" } },
		{
			do: "next",
			expect: {
				step: "resolved",
				isLastStep: true,
				progress: 75,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"cable-check": "completed",
					resolved: "active",
				}),
			},
		},
		{ do: "previous", expect: { step: "cable-check", isLastStep: false } },
		{ do: "fill", data: { internetLight: "red" } },
		{
			do: "next",
			expect: {
				step: "line-test",
				// The outcome left the trail, the longer branch joined it: 3 of 5.
				progress: 60,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"cable-check": "completed",
					"line-test": "active",
					"contact-support": "pristine",
				}),
			},
		},
		{ do: "fill", data: { lineTest: "ok" } },
		{
			do: "next",
			expect: {
				step: "restart-router",
				progress: 67,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"cable-check": "completed",
					"line-test": "completed",
					"restart-router": "active",
					"contact-support": "pristine",
				}),
				history: [
					"scope",
					"router-lights",
					"cable-check",
					"line-test",
					"restart-router",
				],
			},
		},
		{
			// Not to "router-lights", the other step that leads here.
			do: "previous",
			expect: {
				step: "line-test",
				history: ["scope", "router-lights", "cable-check", "line-test"],
			},
		},
		{ do: "next", expect: { step: "restart-router" } },
		{ do: "fill", data: { restartHelped: "no" } },
		{
			do: "next",
			expect: {
				step: "contact-support",
				isLastStep: true,
				progress: 83,
				history: [
					"scope",
					"router-lights",
					"cable-check",
					"line-test",
					"restart-router",
					"contact-support",
				],
			},
		},
		{ do: "previous", expect: { step: "restart-router" } },
		{ do: "fill", data: { restartHelped: "yes" } },
		{
			do: "next",
			expect: {
				step: "resolved",
				isLastStep: true,
				progress: 83,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"cable-check": "completed",
					"line-test": "completed",
					"restart-router": "completed",
					resolved: "active",
				}),
				visited: [
					"scope",
					"router-lights",
					"cable-check",
					"resolved",
					"line-test",
					"restart-router",
					"contact-support",
				],
			},
		},
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: {
					cases: [
						{
							outcome: "resolved",
							trail: [
								"scope",
								"router-lights",
								"cable-check",
								"line-test",
								"restart-router",
								"resolved",
							],
						},
					],
				},
			},
		},
	],
};

const oneDeviceOnWifi: TriageWalkthrough = {
	id: "one-device-wifi",
	title: "One device on Wi-Fi is back online after reconnecting",
	steps: [
		{ do: "fill", data: { scope: "one-device" } },
		{
			do: "next",
			expect: {
				step: "connection",
				progress: 25,
				statuses: onlyThese({
					scope: "completed",
					connection: "active",
					"wired-test": "pristine",
					"contact-support": "pristine",
				}),
				visibleFields: ["connection"],
			},
		},
		{ do: "fill", data: { connection: "wifi" } },
		{
			do: "next",
			expect: {
				step: "wifi-signal",
				progress: 40,
				statuses: onlyThese({
					scope: "completed",
					connection: "completed",
					"wifi-signal": "active",
					"wired-test": "pristine",
					"contact-support": "pristine",
				}),
			},
		},
		{ do: "fill", data: { networkVisible: "yes" } },
		{
			do: "next",
			expect: {
				step: "reconnect",
				progress: 50,
				statuses: onlyThese({
					scope: "completed",
					connection: "completed",
					"wifi-signal": "completed",
					reconnect: "active",
					"wired-test": "pristine",
					"contact-support": "pristine",
				}),
			},
		},
		{ do: "fill", data: { reconnectHelped: "yes" } },
		{
			do: "next",
			expect: {
				step: "resolved",
				isLastStep: true,
				progress: 80,
				statuses: onlyThese({
					scope: "completed",
					connection: "completed",
					"wifi-signal": "completed",
					reconnect: "completed",
					resolved: "active",
				}),
				history: [
					"scope",
					"connection",
					"wifi-signal",
					"reconnect",
					"resolved",
				],
			},
		},
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: {
					cases: [
						{
							outcome: "resolved",
							trail: [
								"scope",
								"connection",
								"wifi-signal",
								"reconnect",
								"resolved",
							],
						},
					],
				},
			},
		},
	],
};

const cableTestThreeWays: TriageWalkthrough = {
	id: "cable-test-three-ways",
	title: "Three ways into the cable test, and Back knows each of them",
	steps: [
		{ do: "fill", data: { scope: "one-device" } },
		{ do: "next" },
		{ do: "fill", data: { connection: "cable" } },
		{
			do: "next",
			expect: {
				step: "wired-test",
				progress: 50,
				history: ["scope", "connection", "wired-test"],
			},
		},
		{ do: "previous", expect: { step: "connection" } },
		{ do: "fill", data: { connection: "wifi" } },
		{
			do: "next",
			expect: {
				step: "wifi-signal",
				progress: 40,
				statuses: onlyThese({
					scope: "completed",
					connection: "completed",
					"wifi-signal": "active",
					// Seen already, and still ahead.
					"wired-test": "visited",
					"contact-support": "pristine",
				}),
			},
		},
		{ do: "fill", data: { networkVisible: "no" } },
		{
			do: "next",
			expect: {
				step: "wired-test",
				progress: 60,
				history: ["scope", "connection", "wifi-signal", "wired-test"],
			},
		},
		{ do: "previous", expect: { step: "wifi-signal" } },
		{ do: "fill", data: { networkVisible: "yes" } },
		{ do: "next", expect: { step: "reconnect", progress: 50 } },
		{ do: "fill", data: { reconnectHelped: "no" } },
		{
			do: "next",
			expect: {
				step: "wired-test",
				progress: 67,
				statuses: onlyThese({
					scope: "completed",
					connection: "completed",
					"wifi-signal": "completed",
					reconnect: "completed",
					"wired-test": "active",
					"contact-support": "pristine",
				}),
				history: [
					"scope",
					"connection",
					"wifi-signal",
					"reconnect",
					"wired-test",
				],
				// In the order of the first visit, whatever the path was then.
				visited: [
					"scope",
					"connection",
					"wired-test",
					"wifi-signal",
					"reconnect",
				],
			},
		},
		{
			do: "previous",
			expect: {
				step: "reconnect",
				history: ["scope", "connection", "wifi-signal", "reconnect"],
			},
		},
		{ do: "next", expect: { step: "wired-test" } },
		{ do: "fill", data: { wiredWorks: "no" } },
		{
			do: "next",
			expect: {
				step: "contact-support",
				isLastStep: true,
				progress: 83,
				history: [
					"scope",
					"connection",
					"wifi-signal",
					"reconnect",
					"wired-test",
					"contact-support",
				],
			},
		},
		{ do: "previous", expect: { step: "wired-test", isLastStep: false } },
		{ do: "fill", data: { wiredWorks: "yes" } },
		{
			do: "next",
			expect: {
				step: "resolved",
				isLastStep: true,
				progress: 83,
				statuses: onlyThese({
					scope: "completed",
					connection: "completed",
					"wifi-signal": "completed",
					reconnect: "completed",
					"wired-test": "completed",
					resolved: "active",
				}),
			},
		},
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: {
					cases: [
						{
							outcome: "resolved",
							trail: [
								"scope",
								"connection",
								"wifi-signal",
								"reconnect",
								"wired-test",
								"resolved",
							],
						},
					],
				},
			},
		},
	],
};

const switchBranchAtDepth: TriageWalkthrough = {
	id: "switch-branch-at-depth",
	title: "Four levels down, back to the first question and down another branch",
	steps: [
		...toLineTest,
		{
			expect: {
				step: "line-test",
				progress: 60,
				history: ["scope", "router-lights", "cable-check", "line-test"],
			},
		},
		{ do: "previous", expect: { step: "cable-check" } },
		{ do: "previous", expect: { step: "router-lights" } },
		{
			do: "previous",
			expect: {
				step: "scope",
				progress: 60,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"cable-check": "completed",
					"line-test": "visited",
					"contact-support": "pristine",
				}),
				history: ["scope"],
				visited: ["scope", "router-lights", "cable-check", "line-test"],
			},
		},
		{
			// The answer changes under three completed steps. Nothing moves until
			// the wizard navigates; only a binding's `availableSteps` is live.
			do: "fill",
			data: { scope: "one-device" },
			expect: {
				progress: 60,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"cable-check": "completed",
					"line-test": "visited",
					"contact-support": "pristine",
				}),
				navigation: {
					availableSteps: [
						"scope",
						"connection",
						"wired-test",
						"contact-support",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "connection",
				// The router branch left the trail with its three steps.
				progress: 25,
				statuses: onlyThese({
					scope: "completed",
					connection: "active",
					"wired-test": "pristine",
					"contact-support": "pristine",
				}),
				// Its answers stay in the data.
				data: { routerLights: "red", internetLight: "red", connection: "" },
				history: ["scope", "connection"],
				visited: [
					"scope",
					"router-lights",
					"cable-check",
					"line-test",
					"connection",
				],
				navigation: { canGoPrevious: true },
			},
		},
		{ do: "previous", expect: { step: "scope", history: ["scope"] } },
		{ do: "fill", data: { scope: "all-devices" } },
		{
			do: "next",
			expect: {
				step: "router-lights",
				// The branch is back on the trail, as if never seen: the answers
				// are remembered, the statuses are not.
				progress: 20,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "active",
					"cable-check": "pristine",
					"line-test": "pristine",
					"contact-support": "pristine",
				}),
				data: { routerLights: "red" },
				history: ["scope", "router-lights"],
				visited: [
					"scope",
					"router-lights",
					"cable-check",
					"line-test",
					"connection",
				],
			},
		},
		{
			do: "next",
			expect: { step: "cable-check", data: { internetLight: "red" } },
		},
		{ do: "next", expect: { step: "line-test", progress: 60 } },
		{ do: "fill", data: { lineTest: "fault" } },
		{ do: "next", expect: { step: "contact-support", progress: 80 } },
		{ do: "fill", data: caller },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"cable-check": "completed",
					"line-test": "completed",
					"contact-support": "completed",
				}),
				fixture: {
					cases: [
						{
							outcome: "ticket",
							trail: fullLineFaultTrail,
							callback: { ...caller, callbackTime: "", problemNotes: "" },
						},
					],
				},
			},
		},
	],
};

const backSeveralLevels: TriageWalkthrough = {
	id: "back-several-levels",
	title: "goBack(n) pops n entries of the history at once",
	// The runners have no control for goBack: it is deprecated and the Solid
	// binding does not expose it.
	environments: ["machine"],
	steps: [
		...toLineTest,
		{ do: "fill", data: { lineTest: "fault" } },
		{
			do: "next",
			expect: { step: "contact-support", history: fullLineFaultTrail },
		},
		{
			do: "back",
			steps: 2,
			expect: {
				step: "cable-check",
				banner: null,
				progress: 80,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"cable-check": "completed",
					// Passed over, not entered: it keeps its status.
					"line-test": "completed",
					"contact-support": "visited",
				}),
				history: ["scope", "router-lights", "cable-check"],
				visited: fullLineFaultTrail,
				// One move: the steps in between are neither entered nor left.
				events: ["leave:contact-support", "enter:cable-check"],
				isBusy: false,
			},
		},
		{
			// goBack(1) is goPrevious().
			do: "back",
			steps: 1,
			expect: {
				step: "router-lights",
				history: ["scope", "router-lights"],
				events: ["leave:cable-check", "enter:router-lights"],
			},
		},
		{ do: "fill", data: { routerLights: "off" } },
		{
			do: "next",
			expect: {
				step: "power-check",
				progress: 50,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"power-check": "active",
					"replace-router": "pristine",
				}),
				history: ["scope", "router-lights", "power-check"],
			},
		},
		{ do: "fill", data: { powerRestored: "no" } },
		{
			do: "next",
			expect: {
				step: "replace-router",
				history: ["scope", "router-lights", "power-check", "replace-router"],
			},
		},
		{
			// All the way to the first question in one move.
			do: "back",
			steps: 3,
			expect: {
				step: "scope",
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"power-check": "completed",
					"replace-router": "visited",
				}),
				history: ["scope"],
				events: ["leave:replace-router", "enter:scope"],
			},
		},
		{ do: "fill", data: { scope: "one-device" } },
		{
			do: "next",
			expect: {
				step: "connection",
				progress: 25,
				statuses: onlyThese({
					scope: "completed",
					connection: "active",
					"wired-test": "pristine",
					"contact-support": "pristine",
				}),
				history: ["scope", "connection"],
				visited: [
					"scope",
					"router-lights",
					"cable-check",
					"line-test",
					"contact-support",
					"power-check",
					"replace-router",
					"connection",
				],
			},
		},
	],
};

const backPastTheStart: TriageWalkthrough = {
	id: "back-past-the-start",
	title: "goBack(n) refuses to go further back than the history reaches",
	environments: ["machine"],
	steps: [
		{ do: "fill", data: { scope: "all-devices" } },
		{ do: "next" },
		{ do: "fill", data: { routerLights: "red" } },
		{
			do: "next",
			expect: {
				step: "cable-check",
				history: ["scope", "router-lights", "cable-check"],
			},
		},
		{
			do: "back",
			steps: 3,
			refused: true,
			expect: {
				// Nothing moved, nothing was left and no status changed.
				step: "cable-check",
				banner: "Cannot go back 3 steps, only 2 steps in history",
				progress: 40,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "completed",
					"cable-check": "active",
					"line-test": "pristine",
					"contact-support": "pristine",
				}),
				history: ["scope", "router-lights", "cable-check"],
				events: ["error:WizardNavigationError"],
				isBusy: false,
			},
		},
		{
			do: "back",
			steps: 2,
			expect: {
				step: "scope",
				banner: null,
				history: ["scope"],
				events: ["leave:cable-check", "enter:scope"],
			},
		},
		{
			do: "back",
			steps: 1,
			refused: true,
			expect: {
				step: "scope",
				banner: "Cannot go back 1 steps, only 0 steps in history",
				history: ["scope"],
			},
		},
		{
			do: "previous",
			refused: true,
			expect: {
				step: "scope",
				banner: "No previous step available",
				history: ["scope"],
			},
		},
		{
			// A refused move leaves a wizard that still works.
			do: "next",
			expect: {
				step: "router-lights",
				banner: null,
				history: ["scope", "router-lights"],
			},
		},
	],
};

const jumpToAnotherBranch: TriageWalkthrough = {
	id: "jump-to-another-branch",
	title:
		"The step list: a step of another branch is closed unless guards are skipped",
	steps: [
		{ do: "fill", data: { scope: "all-devices" } },
		{ do: "next", expect: { step: "router-lights" } },
		{
			// goTo validates the step it leaves before it looks at the target.
			do: "goTo",
			step: "restart-router",
			refused: true,
			expect: {
				step: "router-lights",
				errors: { routerLights: "Tell us what the lights show" },
				statuses: { "router-lights": "error", "restart-router": "pristine" },
				banner: null,
				history: ["scope", "router-lights"],
			},
		},
		{ do: "fill", data: { routerLights: "green" } },
		{
			do: "goTo",
			step: "wifi-signal",
			refused: true,
			expect: {
				step: "router-lights",
				banner: 'Step "wifi-signal" is not enabled',
				// The validation passed before the guard said no.
				errors: [],
				statuses: { "router-lights": "active", "wifi-signal": "skipped" },
				history: ["scope", "router-lights"],
				events: ["error:WizardNavigationError"],
			},
		},
		{
			do: "goTo",
			step: "wifi-signal",
			options: { skipGuards: true },
			expect: {
				step: "wifi-signal",
				banner: null,
				isLastStep: false,
				// The current step is never "skipped", so it counts: 1 of 5.
				progress: 20,
				statuses: onlyThese({
					scope: "completed",
					// Left by a jump, not by Next.
					"router-lights": "visited",
					"restart-router": "pristine",
					"wifi-signal": "active",
					"contact-support": "pristine",
				}),
				visibleFields: ["networkVisible"],
				navigation: {
					canGoNext: true,
					canGoPrevious: true,
					// What the guards say: the current step is not among them.
					availableSteps: [
						"scope",
						"router-lights",
						"restart-router",
						"contact-support",
					],
				},
				history: ["scope", "router-lights", "wifi-signal"],
				events: ["leave:router-lights", "enter:wifi-signal"],
			},
		},
		{ do: "fill", data: { networkVisible: "yes" } },
		{
			// "reconnect" and "wired-test" are closed, so Next passes over them and
			// stops at the first open step their transitions lead to.
			do: "next",
			expect: {
				step: "contact-support",
				isLastStep: true,
				progress: 25,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "visited",
					"restart-router": "pristine",
					"contact-support": "active",
				}),
				history: ["scope", "router-lights", "wifi-signal", "contact-support"],
				visited: ["scope", "router-lights", "wifi-signal", "contact-support"],
			},
		},
		{
			// Back passes over a step of the history that is closed by now.
			do: "previous",
			expect: {
				step: "router-lights",
				isLastStep: false,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "active",
					"restart-router": "pristine",
					"contact-support": "visited",
				}),
				history: ["scope", "router-lights"],
				events: ["leave:contact-support", "enter:router-lights"],
			},
		},
		{
			do: "next",
			expect: {
				step: "restart-router",
				progress: 50,
				history: ["scope", "router-lights", "restart-router"],
			},
		},
	],
};

const backOverClosedStep: TriageWalkthrough = {
	id: "back-over-a-closed-step",
	title: "goBack(n) refuses a closed step that goPrevious() passes over",
	environments: ["machine"],
	steps: [
		{ do: "fill", data: { scope: "all-devices" } },
		{ do: "next" },
		{ do: "fill", data: { routerLights: "green" } },
		{ do: "goTo", step: "wifi-signal", options: { skipGuards: true } },
		{ do: "fill", data: { networkVisible: "yes" } },
		{
			do: "next",
			expect: {
				step: "contact-support",
				history: ["scope", "router-lights", "wifi-signal", "contact-support"],
			},
		},
		{
			do: "back",
			steps: 1,
			refused: true,
			expect: {
				step: "contact-support",
				banner: 'Step "wifi-signal" is no longer enabled',
				statuses: { "wifi-signal": "skipped", "contact-support": "active" },
				history: ["scope", "router-lights", "wifi-signal", "contact-support"],
				events: ["error:WizardNavigationError"],
			},
		},
		{
			do: "back",
			steps: 2,
			expect: {
				step: "router-lights",
				banner: null,
				history: ["scope", "router-lights"],
			},
		},
	],
};

const backToTheSameStep: TriageWalkthrough = {
	id: "back-to-the-same-step",
	title:
		"Back from a step the step list returned to, when the way back has closed",
	steps: [
		{ do: "fill", data: { scope: "all-devices" } },
		{ do: "next" },
		{ do: "fill", data: { routerLights: "green" } },
		{
			do: "goTo",
			step: "scope",
			expect: {
				step: "scope",
				statuses: { scope: "completed", "router-lights": "visited" },
				navigation: { isFirstStep: true, canGoPrevious: true },
				history: ["scope", "router-lights", "scope"],
			},
		},
		{
			// Back from the first question: to where the user came from.
			do: "previous",
			expect: { step: "router-lights", history: ["scope", "router-lights"] },
		},
		{
			do: "goTo",
			step: "scope",
			expect: { step: "scope", history: ["scope", "router-lights", "scope"] },
		},
		{
			// The answer changes, and the step the user came from closes.
			do: "fill",
			data: { scope: "one-device" },
			expect: {
				statuses: { "router-lights": "visited" },
				navigation: {
					canGoPrevious: true,
					availableSteps: [
						"scope",
						"connection",
						"wired-test",
						"contact-support",
					],
				},
				history: ["scope", "router-lights", "scope"],
			},
		},
		{
			// goPrevious() goes to the nearest earlier entry of the history that
			// is open. That is the first question itself: the move is made, the
			// step is left and entered, and the user sees nothing change.
			do: "previous",
			expect: {
				step: "scope",
				banner: null,
				progress: 25,
				statuses: onlyThese({
					scope: "completed",
					connection: "pristine",
					"wired-test": "pristine",
					"contact-support": "pristine",
				}),
				data: { scope: "one-device" },
				navigation: { isFirstStep: true, canGoPrevious: false },
				history: ["scope"],
				events: ["leave:scope", "enter:scope"],
			},
		},
		{
			do: "previous",
			refused: true,
			expect: {
				step: "scope",
				banner: "No previous step available",
				history: ["scope"],
			},
		},
		{ do: "next", expect: { step: "connection", banner: null } },
	],
};

const jumpOverQuestions: TriageWalkthrough = {
	id: "jump-over-questions",
	title:
		"The step list jumps to an open step and back, past unanswered questions",
	steps: [
		{ do: "fill", data: { scope: "all-devices" } },
		{ do: "next" },
		{ do: "fill", data: { routerLights: "red" } },
		{
			// "contact-support" is on the trail while the questions before it
			// are unanswered, so it is open. goTo checks nothing in between.
			do: "goTo",
			step: "contact-support",
			expect: {
				step: "contact-support",
				isLastStep: true,
				progress: 20,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "visited",
					"cable-check": "pristine",
					"line-test": "pristine",
					"contact-support": "active",
				}),
				history: ["scope", "router-lights", "contact-support"],
				visited: ["scope", "router-lights", "contact-support"],
			},
		},
		{
			// Leaving by the step list validates like leaving by Next.
			do: "goTo",
			step: "scope",
			refused: true,
			expect: {
				step: "contact-support",
				errors: {
					contactName: "Enter your name",
					contactPhone: "Enter a number we can call you back on",
				},
				statuses: { "contact-support": "error" },
				banner: null,
			},
		},
		{
			do: "goTo",
			step: "scope",
			options: { skipValidation: true },
			expect: {
				step: "scope",
				errors: [],
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "visited",
					"cable-check": "pristine",
					"line-test": "pristine",
					"contact-support": "visited",
				}),
				navigation: { isFirstStep: true, canGoPrevious: true },
				// A jump is a step forward in the history, wherever it leads.
				history: ["scope", "router-lights", "contact-support", "scope"],
				visited: ["scope", "router-lights", "contact-support"],
			},
		},
		{
			// So Back from the first question returns to where the jump started.
			do: "previous",
			expect: {
				step: "contact-support",
				history: ["scope", "router-lights", "contact-support"],
			},
		},
		{ do: "fill", data: caller },
		{
			do: "next",
			expect: {
				step: "contact-support",
				completed: true,
				// Two questions were never asked and stay "pristine".
				progress: 100,
				statuses: onlyThese({
					scope: "completed",
					"router-lights": "visited",
					"cable-check": "pristine",
					"line-test": "pristine",
					"contact-support": "completed",
				}),
				fixture: {
					cases: [
						{
							outcome: "ticket",
							trail: fullLineFaultTrail,
							callback: { ...caller, callbackTime: "", problemNotes: "" },
						},
					],
				},
			},
			knownIssue: finishedBelowHundred(40),
		},
	],
};

const ticketDeskDown: TriageWalkthrough = {
	id: "ticket-desk-down",
	title: "The support desk fails once, the second attempt opens the ticket",
	options: { failTicketTimes: 1 },
	steps: [
		{ do: "fill", data: { scope: "one-device" } },
		{ do: "next" },
		{ do: "fill", data: { connection: "cable" } },
		{ do: "next", expect: { step: "wired-test" } },
		{ do: "fill", data: { wiredWorks: "no" } },
		{ do: "next", expect: { step: "contact-support", progress: 75 } },
		{ do: "fill", data: caller },
		{
			do: "next",
			refused: true,
			expect: {
				step: "contact-support",
				completed: false,
				errors: [],
				banner: TICKET_ERROR,
				progress: 75,
				statuses: { "contact-support": "active" },
				fixture: { cases: [] },
				events: ["error:Error"],
			},
		},
		{
			do: "next",
			expect: {
				completed: true,
				banner: null,
				progress: 100,
				fixture: {
					cases: [
						{
							outcome: "ticket",
							trail: ["scope", "connection", "wired-test", "contact-support"],
							callback: { ...caller, callbackTime: "", problemNotes: "" },
						},
					],
				},
				events: ["submit:contact-support", "complete"],
			},
		},
	],
};

const startOver: TriageWalkthrough = {
	id: "start-over",
	title: "Reset and Cancel at depth return to an untouched first question",
	steps: [
		...toLineTest,
		{
			do: "reset",
			expect: {
				step: "scope",
				completed: false,
				progress: 0,
				banner: null,
				statuses: untouched,
				data: initialTriageData,
				navigation: {
					canGoNext: true,
					canGoPrevious: false,
					isFirstStep: true,
					isLastStep: false,
					availableSteps: [
						"scope",
						"connection",
						"wired-test",
						"contact-support",
					],
				},
				history: ["scope"],
				visited: ["scope"],
				events: ["reset", "enter:scope"],
			},
		},
		{
			do: "previous",
			refused: true,
			expect: { step: "scope", banner: "No previous step available" },
		},
		{ do: "fill", data: { scope: "one-device" } },
		{ do: "next", expect: { step: "connection", banner: null } },
		{ do: "fill", data: { connection: "wifi" } },
		{
			do: "next",
			expect: {
				step: "wifi-signal",
				history: ["scope", "connection", "wifi-signal"],
			},
		},
		{
			// The definition has no cancel handler: cancel() announces itself and
			// resets.
			do: "cancel",
			expect: {
				step: "scope",
				progress: 0,
				statuses: untouched,
				data: initialTriageData,
				history: ["scope"],
				visited: ["scope"],
				events: ["cancel", "reset", "enter:scope"],
			},
		},
		{ do: "fill", data: { scope: "all-devices" } },
		{ do: "next" },
		{ do: "fill", data: { routerLights: "off" } },
		{ do: "next", expect: { step: "power-check", progress: 50 } },
		{ do: "fill", data: { powerRestored: "yes" } },
		{ do: "next", expect: { step: "resolved", isLastStep: true } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: {
					cases: [
						{
							outcome: "resolved",
							trail: ["scope", "router-lights", "power-check", "resolved"],
						},
					],
				},
			},
		},
		{
			// A finished session starts over as well.
			do: "reset",
			expect: {
				step: "scope",
				completed: false,
				progress: 0,
				statuses: untouched,
				data: initialTriageData,
				history: ["scope"],
			},
		},
	],
};

const backFromFinishedSession: TriageWalkthrough = {
	id: "back-from-a-finished-session",
	title: "A finished session does not go back",
	steps: [
		{ do: "fill", data: { scope: "all-devices" } },
		{ do: "next" },
		{ do: "fill", data: { routerLights: "green" } },
		{ do: "next" },
		{ do: "fill", data: { restartHelped: "yes" } },
		{ do: "next", expect: { step: "resolved" } },
		{
			do: "next",
			expect: {
				step: "resolved",
				completed: true,
				history: ["scope", "router-lights", "restart-router", "resolved"],
			},
		},
		{
			do: "goTo",
			step: "scope",
			refused: true,
			expect: {
				step: "resolved",
				completed: true,
				banner: "Wizard is already completed",
			},
		},
		{
			do: "previous",
			refused: true,
			expect: {
				step: "resolved",
				completed: true,
				banner: "Wizard is already completed",
			},
			knownIssue: backAfterCompletion({ step: "restart-router" }),
		},
	],
};

export const triageWalkthroughs: TriageWalkthrough[] = [
	restartFixesIt,
	deadRouterReplaced,
	lineFaultTicket,
	lineIsFine,
	oneDeviceOnWifi,
	cableTestThreeWays,
	switchBranchAtDepth,
	backSeveralLevels,
	backPastTheStart,
	jumpToAnotherBranch,
	backOverClosedStep,
	backToTheSameStep,
	jumpOverQuestions,
	ticketDeskDown,
	startOver,
	backFromFinishedSession,
];
