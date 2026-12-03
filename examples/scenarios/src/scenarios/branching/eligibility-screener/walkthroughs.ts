import type { KnownIssue, Walkthrough, WalkthroughStep } from "../../../types";
import { RECORD_ERROR } from "./rule-book";
import {
	initialScreenerData,
	type ScreenerData,
	type ScreenerOptions,
} from "./types";

type ScreenerWalkthrough = Walkthrough<ScreenerData, ScreenerOptions>;
type ScreenerStep = WalkthroughStep<ScreenerData>;

// Two flags say "this is the last step", and this scenario is about where
// they differ:
//
// - `isLastStep` is `progress.isLastStep`, the synchronous flag of the
//   machine. It picks the primary button, so `false` means the button reads
//   "Next" and calls goNext().
// - `navigation.isLastStep` is what a binding found by resolving the next
//   step in the background. Only the runners have it.
//
// Every step below that looks at one of them looks at both.

/** Nothing is answered: no region, so no hardship fund either. */
const untouched = {
	residency: "active",
	household: "pristine",
	circumstances: "pristine",
	contact: "pristine",
	"hardship-grant": "skipped",
} as const;

const contactDetails: Partial<ScreenerData> = {
	email: "ada@example.com",
	consent: true,
};

const notResident = { eligible: false, reason: "not-resident" };
/** A single person in the north may earn 1800 a month. */
const aboveNorthernLimit = {
	eligible: false,
	reason: "income-above-limit",
	limit: 1800,
};

/** residency → household, living alone in the north on 2000 a month. */
const toNorthernHouseholdAboveLimit: ScreenerStep[] = [
	{ do: "fill", data: { residency: "resident", region: "north" } },
	{ do: "next", expect: { step: "household" } },
	{
		do: "fill",
		data: { householdSize: 1, monthlyIncome: 2000 },
		expect: {
			step: "household",
			// The machine cannot know; a binding has asked the rule book.
			isLastStep: false,
			navigation: { isLastStep: true, canGoNext: false },
		},
	},
];

// FINDING-3. A move whose data changed while it was being decided is
// dropped: `WizardMachine` resolves, and a binding promises `false` for a
// move that was not made. The bindings resolve `true`.
const droppedReportedAsMoved: KnownIssue = {
	finding:
		"FINDING-3: a binding's navigation resolves true after the move was dropped",
	environments: ["dom"],
	observed: { result: "ok" },
};

// FINDING-16. The docs promise 100% for a finished wizard. A wizard that
// ends early leaves enabled steps that were never completed, and reports
// what it had reached.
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

const eligibleWithHardshipGrant: ScreenerWalkthrough = {
	id: "eligible-with-hardship-grant",
	title:
		"A household in the south passes every check and applies for the grant",
	steps: [
		{
			expect: {
				step: "residency",
				completed: false,
				progress: 0,
				statuses: untouched,
				visibleFields: ["residency"],
				fixture: { decisions: [] },
				isLastStep: false,
				navigation: {
					isLastStep: false,
					canGoNext: true,
					canGoPrevious: false,
					isFirstStep: true,
					availableSteps: [
						"residency",
						"household",
						"circumstances",
						"contact",
					],
				},
				history: ["residency"],
			},
		},
		{
			do: "fill",
			data: { residency: "resident" },
			expect: {
				visibleFields: ["residency", "region"],
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{
			do: "fill",
			data: { region: "south" },
			expect: {
				// The guard is asked again when the wizard navigates. A binding's
				// `availableSteps` asks after every change.
				statuses: untouched,
				navigation: {
					availableSteps: [
						"residency",
						"household",
						"circumstances",
						"contact",
						"hardship-grant",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "household",
				// The south runs a hardship fund: 1 of 5.
				progress: 20,
				statuses: {
					residency: "completed",
					household: "active",
					circumstances: "pristine",
					contact: "pristine",
					"hardship-grant": "pristine",
				},
				visibleFields: ["householdSize", "monthlyIncome"],
				isLastStep: false,
				navigation: {
					isLastStep: false,
					canGoNext: true,
					canGoPrevious: true,
					isFirstStep: false,
				},
				events: ["leave:residency", "enter:household"],
			},
		},
		{
			// Three people in the south may earn 3200.
			do: "fill",
			data: { householdSize: 3, monthlyIncome: 2900 },
			expect: {
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{
			do: "next",
			expect: {
				step: "circumstances",
				completed: false,
				progress: 40,
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{ do: "fill", data: { heating: "gas", receivesPension: true } },
		{
			do: "next",
			expect: {
				step: "contact",
				progress: 60,
				// The grant step is open, so this is not the end.
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{ do: "fill", data: contactDetails },
		{
			do: "next",
			expect: {
				step: "hardship-grant",
				progress: 80,
				statuses: { contact: "completed", "hardship-grant": "active" },
				visibleFields: ["requestHardshipGrant"],
				// The one step whose end both flags know at once.
				isLastStep: true,
				navigation: { isLastStep: true, canGoNext: false },
				history: [
					"residency",
					"household",
					"circumstances",
					"contact",
					"hardship-grant",
				],
			},
		},
		{
			do: "fill",
			data: { requestHardshipGrant: true },
			expect: { visibleFields: ["requestHardshipGrant", "hardshipReason"] },
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "hardship-grant",
				completed: false,
				errors: { hardshipReason: "Tell us why you need the grant" },
				fixture: { decisions: [] },
			},
		},
		{ do: "fill", data: { hardshipReason: "The boiler broke in November." } },
		{
			do: "next",
			expect: {
				step: "hardship-grant",
				completed: true,
				progress: 100,
				banner: null,
				errors: [],
				statuses: {
					residency: "completed",
					household: "completed",
					circumstances: "completed",
					contact: "completed",
					"hardship-grant": "completed",
				},
				fixture: {
					decisions: [
						{
							eligible: true,
							region: "south",
							email: "ada@example.com",
							hardshipGrant: true,
						},
					],
				},
				events: ["complete"],
			},
		},
	],
};

const eligibleWithoutFund: ScreenerWalkthrough = {
	id: "eligible-without-a-fund",
	title:
		'The north has no hardship fund: "Next" on the contact step ends the wizard',
	steps: [
		{ do: "fill", data: { residency: "resident", region: "north" } },
		{
			do: "next",
			expect: {
				step: "household",
				// The grant step stays closed: 1 of 4.
				progress: 25,
				statuses: {
					residency: "completed",
					household: "active",
					circumstances: "pristine",
					contact: "pristine",
					"hardship-grant": "skipped",
				},
			},
		},
		{
			// Two people in the north may earn 2200.
			do: "fill",
			data: { householdSize: 2, monthlyIncome: 2000 },
			expect: {
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{ do: "next", expect: { step: "circumstances", progress: 50 } },
		{ do: "fill", data: { heating: "oil" } },
		{
			do: "next",
			expect: {
				step: "contact",
				completed: false,
				progress: 75,
				statuses: { contact: "active", "hardship-grant": "skipped" },
				// The step has a `next`, and the guard of its target is async:
				// the machine says "not last" and the button reads "Next".
				isLastStep: false,
				navigation: {
					isLastStep: true,
					canGoNext: false,
					canGoPrevious: true,
					availableSteps: [
						"residency",
						"household",
						"circumstances",
						"contact",
					],
				},
			},
		},
		{ do: "fill", data: contactDetails },
		{
			do: "next",
			expect: {
				step: "contact",
				completed: true,
				progress: 100,
				banner: null,
				statuses: {
					residency: "completed",
					household: "completed",
					circumstances: "completed",
					contact: "completed",
					"hardship-grant": "skipped",
				},
				fixture: {
					decisions: [
						{
							eligible: true,
							region: "north",
							email: "ada@example.com",
							hardshipGrant: false,
						},
					],
				},
				events: ["complete"],
			},
		},
	],
};

const livesAbroad: ScreenerWalkthrough = {
	id: "lives-abroad",
	title:
		"Living abroad ends the wizard on the first step, and the button says so",
	steps: [
		{
			do: "fill",
			data: { residency: "abroad" },
			expect: {
				step: "residency",
				// The region is not asked.
				visibleFields: ["residency"],
				// A synchronous transition: both flags follow the answer.
				isLastStep: true,
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{
			do: "fill",
			data: { residency: "resident" },
			expect: {
				visibleFields: ["residency", "region"],
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{
			do: "fill",
			data: { residency: "abroad" },
			expect: {
				isLastStep: true,
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{
			do: "next",
			expect: {
				step: "residency",
				completed: true,
				banner: null,
				errors: [],
				progress: 100,
				statuses: {
					residency: "completed",
					household: "pristine",
					circumstances: "pristine",
					contact: "pristine",
					"hardship-grant": "skipped",
				},
				fixture: { decisions: [notResident] },
				history: ["residency"],
				events: ["complete"],
			},
			knownIssue: finishedBelowHundred(25),
		},
	],
};

const incomeAboveLimit: ScreenerWalkthrough = {
	id: "income-above-limit",
	title: 'An income above the limit: "Next" ends the wizard on the second step',
	steps: [
		...toNorthernHouseholdAboveLimit,
		{
			expect: {
				step: "household",
				completed: false,
				progress: 25,
				fixture: { decisions: [] },
				isLastStep: false,
				navigation: { isLastStep: true, canGoNext: false, canGoPrevious: true },
			},
		},
		{
			do: "next",
			expect: {
				step: "household",
				completed: true,
				banner: null,
				errors: [],
				progress: 100,
				statuses: {
					residency: "completed",
					household: "completed",
					circumstances: "pristine",
					contact: "pristine",
					"hardship-grant": "skipped",
				},
				fixture: { decisions: [aboveNorthernLimit] },
				history: ["residency", "household"],
				events: ["complete"],
			},
			knownIssue: finishedBelowHundred(50),
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "household",
				completed: true,
				banner: "Wizard is already completed",
				fixture: { decisions: [aboveNorthernLimit] },
			},
		},
	],
};

const slowRulesThenOn: ScreenerWalkthrough = {
	id: "slow-rules-then-on",
	title: "The rule book answers late, and the wizard goes on",
	steps: [
		{ do: "fill", data: { residency: "resident", region: "south" } },
		{ do: "next", expect: { step: "household" } },
		{
			// Two people in the south may earn 2700.
			do: "fill",
			data: { householdSize: 2, monthlyIncome: 2500 },
			expect: {
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		// Held right before the click: a binding asks the rule book in the
		// background after every change, and would wait here as well.
		{ do: "hold", gate: "limit:south" },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "household",
				completed: false,
				busy: ["go", "next:household"],
				fixture: { waiting: ["limit:south"], decisions: [] },
				isBusy: true,
				loading: { isNavigating: true, isSubmitting: false },
			},
		},
		{
			// The double click: refused at once, and it tells nobody why.
			do: "next",
			refused: true,
			expect: {
				step: "household",
				banner: null,
				errors: [],
				busy: ["go", "next:household"],
			},
		},
		{ do: "release", gate: "limit:south" },
		{
			do: "await",
			pending: "go",
			expect: {
				step: "circumstances",
				completed: false,
				progress: 40,
				fixture: { waiting: [], decisions: [] },
				loading: { isNavigating: false },
				history: ["residency", "household", "circumstances"],
			},
		},
	],
};

const slowRulesThenOut: ScreenerWalkthrough = {
	id: "slow-rules-then-out",
	title:
		'The rule book answers late, and the "Next" that waited ends the wizard',
	steps: [
		...toNorthernHouseholdAboveLimit,
		{ do: "hold", gate: "limit:north" },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "household",
				completed: false,
				// Still "Next" while it waits.
				isLastStep: false,
				busy: ["go", "next:household"],
				fixture: { waiting: ["limit:north"], decisions: [] },
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "household",
				completed: false,
				banner: null,
				busy: ["go", "next:household"],
			},
		},
		{ do: "release", gate: "limit:north" },
		{
			do: "await",
			pending: "go",
			expect: {
				step: "household",
				completed: true,
				banner: null,
				fixture: { waiting: [], decisions: [aboveNorthernLimit] },
				loading: { isNavigating: false },
			},
		},
	],
};

const fundLookupPending: ScreenerWalkthrough = {
	id: "fund-lookup-pending",
	title: "The guard of the last step answers late, and there is no last step",
	steps: [
		{ do: "fill", data: { residency: "resident", region: "north" } },
		{ do: "next" },
		{ do: "fill", data: { householdSize: 2, monthlyIncome: 2000 } },
		{ do: "next" },
		{ do: "fill", data: { heating: "electric" } },
		{ do: "next", expect: { step: "contact" } },
		{
			do: "fill",
			data: contactDetails,
			expect: {
				isLastStep: false,
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{ do: "hold", gate: "fund:north" },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "contact",
				completed: false,
				busy: ["go", "enabled:hardship-grant"],
				fixture: { waiting: ["fund:north"], decisions: [] },
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{ do: "release", gate: "fund:north" },
		{
			do: "await",
			pending: "go",
			expect: {
				step: "contact",
				completed: true,
				banner: null,
				statuses: { contact: "completed", "hardship-grant": "skipped" },
				fixture: {
					waiting: [],
					decisions: [
						{
							eligible: true,
							region: "north",
							email: "ada@example.com",
							hardshipGrant: false,
						},
					],
				},
			},
		},
	],
};

const answerChangedWhileRulesLoad: ScreenerWalkthrough = {
	id: "answer-changed-while-rules-load",
	title:
		"An income corrected while the rule book is asked drops the move; the second click decides on the corrected income",
	steps: [
		...toNorthernHouseholdAboveLimit,
		{ do: "hold", gate: "limit:north" },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "household",
				busy: ["go", "next:household"],
				fixture: { waiting: ["limit:north"] },
			},
		},
		{
			// Nothing stops the applicant from typing while the wizard waits.
			do: "fill",
			data: { monthlyIncome: 1500 },
			expect: {
				step: "household",
				completed: false,
				data: { monthlyIncome: 1500 },
				busy: ["go", "next:household"],
			},
		},
		{ do: "release", gate: "limit:north" },
		{
			// The resolver was asked with 2000 and found no next step: the
			// wizard would end here. It holds 1500 by now, an income nobody
			// decided on, so it neither ends nor moves, and `onComplete` is not
			// called.
			do: "await",
			pending: "go",
			dropped: true,
			expect: {
				step: "household",
				completed: false,
				banner: null,
				data: { monthlyIncome: 1500 },
				statuses: { residency: "completed", household: "active" },
				fixture: { waiting: [], decisions: [] },
				history: ["residency", "household"],
				events: [],
				isBusy: false,
				loading: { isNavigating: false },
			},
			knownIssue: droppedReportedAsMoved,
		},
		{
			// The second click asks the rule book about 1500, which is below
			// the limit: there is a next step after all.
			do: "next",
			expect: {
				step: "circumstances",
				completed: false,
				banner: null,
				statuses: { household: "completed", circumstances: "active" },
				fixture: { decisions: [] },
				history: ["residency", "household", "circumstances"],
			},
		},
	],
};

const answersChangeTheEnding: ScreenerWalkthrough = {
	id: "answers-change-the-ending",
	title: "Going back and changing an answer opens and closes the way on",
	steps: [
		...toNorthernHouseholdAboveLimit,
		{
			do: "previous",
			expect: {
				step: "residency",
				statuses: { residency: "completed", household: "visited" },
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true, isFirstStep: true },
			},
		},
		{
			// On the islands a person living alone may earn 2600.
			do: "fill",
			data: { region: "islands" },
		},
		{
			do: "next",
			expect: {
				step: "household",
				data: { householdSize: 1, monthlyIncome: 2000 },
				// The islands run a hardship fund.
				progress: 20,
				statuses: {
					residency: "completed",
					household: "active",
					circumstances: "pristine",
					contact: "pristine",
					"hardship-grant": "pristine",
				},
				// The same answers, and now there is a next step.
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{
			do: "next",
			expect: { step: "circumstances", completed: false, progress: 40 },
		},
		{
			do: "previous",
			expect: {
				step: "household",
				statuses: { household: "completed", circumstances: "visited" },
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{
			// The other way round, without leaving the step.
			do: "fill",
			data: { monthlyIncome: 9000 },
			expect: {
				isLastStep: false,
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{
			do: "fill",
			data: { monthlyIncome: 2000 },
			expect: {
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{ do: "previous", expect: { step: "residency" } },
		{
			do: "fill",
			data: { residency: "abroad" },
			expect: {
				// Hidden, not cleared.
				visibleFields: ["residency"],
				data: { region: "islands" },
				isLastStep: true,
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{
			do: "fill",
			data: { residency: "resident" },
			expect: {
				visibleFields: ["residency", "region"],
				data: { region: "islands" },
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{ do: "fill", data: { region: "north" } },
		{
			do: "next",
			expect: {
				step: "household",
				completed: false,
				// Back in the north: no fund, and 2000 is above the limit again.
				progress: 50,
				statuses: {
					residency: "completed",
					household: "completed",
					circumstances: "visited",
					contact: "pristine",
					"hardship-grant": "skipped",
				},
				isLastStep: false,
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{
			do: "next",
			expect: {
				step: "household",
				completed: true,
				banner: null,
				fixture: { decisions: [aboveNorthernLimit] },
				history: ["residency", "household"],
				visited: ["residency", "household", "circumstances"],
				events: ["complete"],
			},
		},
	],
};

const rulesArriveForAnOldAnswer: ScreenerWalkthrough = {
	id: "rules-arrive-for-an-old-answer",
	title:
		"The income changes twice while the rule book is asked: the last answer counts",
	steps: [
		{ do: "fill", data: { residency: "resident", region: "north" } },
		{ do: "next", expect: { step: "household" } },
		{
			do: "fill",
			data: { householdSize: 1, monthlyIncome: 1000 },
			expect: {
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{ do: "hold", gate: "limit:north" },
		{
			// Above the limit, and nobody can know yet: the flags are those of
			// the answer before.
			do: "fill",
			data: { monthlyIncome: 2000 },
			expect: {
				busy: ["next:household"],
				fixture: { waiting: ["limit:north"] },
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{
			do: "fill",
			data: { monthlyIncome: 1500 },
			expect: { busy: ["next:household"] },
		},
		{
			do: "fill",
			data: { monthlyIncome: 2500 },
			expect: { busy: ["next:household"] },
		},
		{
			// Every question gets its answer now, the oldest first.
			do: "release",
			gate: "limit:north",
			expect: {
				step: "household",
				data: { monthlyIncome: 2500 },
				fixture: { waiting: [] },
				isLastStep: false,
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{ do: "hold", gate: "limit:north" },
		{
			do: "fill",
			data: { monthlyIncome: 1200 },
			expect: {
				busy: ["next:household"],
				isLastStep: false,
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{
			do: "fill",
			data: { monthlyIncome: 3000 },
			expect: { busy: ["next:household"] },
		},
		{
			do: "fill",
			data: { monthlyIncome: 1300 },
			expect: { busy: ["next:household"] },
		},
		{
			do: "release",
			gate: "limit:north",
			expect: {
				data: { monthlyIncome: 1300 },
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{
			do: "next",
			expect: {
				step: "circumstances",
				completed: false,
				fixture: { decisions: [] },
			},
		},
	],
};

const leftTheStepWhileRulesLoad: ScreenerWalkthrough = {
	id: "left-the-step-while-rules-load",
	title:
		"The applicant goes back and changes the region while the rule book is asked",
	steps: [
		{ do: "fill", data: { residency: "resident", region: "islands" } },
		{ do: "next", expect: { step: "household" } },
		{
			// On the islands a person living alone may earn 2600.
			do: "fill",
			data: { householdSize: 1, monthlyIncome: 2000 },
			expect: {
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true, canGoPrevious: true },
			},
		},
		{ do: "hold", gate: "limit:islands" },
		{
			do: "fill",
			data: { monthlyIncome: 2100 },
			expect: {
				busy: ["next:household"],
				fixture: { waiting: ["limit:islands"] },
			},
		},
		{
			// Back works while the question is open. A binding seeds
			// `isLastStep` and `canGoNext` for the new step at once. Its
			// `canGoPrevious` is not stated here: it keeps the value of the
			// step before until the open question is answered (see the
			// findings, "Observations").
			do: "previous",
			expect: {
				step: "residency",
				busy: ["next:household"],
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true, isFirstStep: true },
				history: ["residency"],
			},
		},
		{
			// In the north the same person may earn 1800.
			do: "fill",
			data: { region: "north" },
			expect: { busy: ["next:household"] },
		},
		{
			do: "next",
			expect: {
				step: "household",
				completed: false,
				data: { region: "north", monthlyIncome: 2100 },
				// Nothing is said about a binding's flags here: it asks the rule
				// book one question at a time, and its question about the
				// islands is still open.
				busy: ["next:household"],
				isLastStep: false,
			},
		},
		{
			// The answer about the islands arrives for a step that is current
			// again. It must not stand: the north has to be asked.
			do: "release",
			gate: "limit:islands",
			expect: {
				step: "household",
				completed: false,
				fixture: { waiting: [], decisions: [] },
				isLastStep: false,
				navigation: { isLastStep: true, canGoNext: false, canGoPrevious: true },
			},
		},
		{
			do: "next",
			expect: {
				step: "household",
				completed: true,
				fixture: {
					decisions: [
						{ eligible: false, reason: "income-above-limit", limit: 1800 },
					],
				},
			},
		},
	],
};

// FINDING-3. A reset supersedes the navigation that was completing the
// wizard. The machine lets the abandoned call resolve; a binding must report
// it as a move that was not made, and reports `true`.
const supersededReportedAsMoved: KnownIssue = {
	finding:
		"FINDING-3: a binding's navigation resolves true after a reset superseded it",
	environments: ["dom"],
	observed: { result: "ok" },
};

const resetWhileTheDecisionIsSaved: ScreenerWalkthrough = {
	id: "reset-while-the-decision-is-saved",
	title:
		"A reset while the early exit is being saved: saved, and not completed",
	steps: [
		...toNorthernHouseholdAboveLimit,
		{ do: "hold", gate: "record" },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "household",
				completed: false,
				busy: ["go", "onComplete"],
				fixture: { waiting: ["record"], decisions: [] },
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			do: "reset",
			expect: {
				step: "residency",
				completed: false,
				data: initialScreenerData,
				// The service still has the request; the binding's flag is off.
				busy: ["go", "onComplete"],
				fixture: { waiting: ["record"], decisions: [] },
				loading: { isNavigating: false },
			},
		},
		{ do: "release", gate: "record" },
		{
			do: "await",
			pending: "go",
			dropped: true,
			expect: {
				// The service stored what it was sent. The wizard that sent it
				// is gone: the new one is not completed and hears of nothing.
				step: "residency",
				completed: false,
				banner: null,
				progress: 0,
				data: initialScreenerData,
				statuses: untouched,
				fixture: { waiting: [], decisions: [aboveNorthernLimit] },
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
				events: ["reset", "enter:residency"],
			},
			knownIssue: supersededReportedAsMoved,
		},
	],
};

const regionChangedUnderTheGrantStep: ScreenerWalkthrough = {
	id: "region-changed-under-the-grant-step",
	title:
		"The region changes after the grant step was reached: the step closes behind the user",
	steps: [
		{ do: "fill", data: { residency: "resident", region: "south" } },
		{ do: "next" },
		{ do: "fill", data: { householdSize: 3, monthlyIncome: 2400 } },
		{ do: "next" },
		{ do: "fill", data: { heating: "gas" } },
		{ do: "next" },
		{ do: "fill", data: contactDetails },
		{ do: "next", expect: { step: "hardship-grant", isLastStep: true } },
		{
			do: "fill",
			data: {
				requestHardshipGrant: true,
				hardshipReason: "The boiler broke in November.",
			},
		},
		{
			do: "goTo",
			step: "residency",
			expect: {
				step: "residency",
				statuses: { contact: "completed", "hardship-grant": "visited" },
				isLastStep: false,
				navigation: {
					isLastStep: false,
					isFirstStep: true,
					canGoPrevious: true,
				},
				history: [
					"residency",
					"household",
					"circumstances",
					"contact",
					"hardship-grant",
					"residency",
				],
			},
		},
		{
			do: "fill",
			data: { region: "north" },
			expect: {
				// The guard is asked again when the wizard navigates.
				statuses: { "hardship-grant": "visited" },
				navigation: {
					availableSteps: [
						"residency",
						"household",
						"circumstances",
						"contact",
					],
				},
			},
		},
		{
			// Back to where the user came from, which has closed: one further.
			do: "previous",
			expect: {
				step: "contact",
				completed: false,
				// Every open step is completed, and the wizard is not.
				progress: 100,
				statuses: {
					residency: "completed",
					household: "completed",
					circumstances: "completed",
					contact: "completed",
					"hardship-grant": "skipped",
				},
				// The step that was second to last is the last one now.
				isLastStep: false,
				navigation: { isLastStep: true, canGoNext: false },
				history: ["residency", "household", "circumstances", "contact"],
				events: ["leave:residency", "enter:contact"],
			},
		},
		{
			do: "next",
			expect: {
				step: "contact",
				completed: true,
				progress: 100,
				// The request stays in the data; the north has no fund to grant it.
				data: { requestHardshipGrant: true },
				fixture: {
					decisions: [
						{
							eligible: true,
							region: "north",
							email: "ada@example.com",
							hardshipGrant: false,
						},
					],
				},
			},
		},
	],
};

const exitIsValidated: ScreenerWalkthrough = {
	id: "exit-is-validated",
	title: "A step that would end the wizard still refuses invalid answers",
	steps: [
		{
			do: "next",
			refused: true,
			expect: {
				step: "residency",
				errors: { residency: "Tell us where you live" },
				statuses: { residency: "error" },
				banner: null,
				isLastStep: false,
				navigation: { isLastStep: false },
			},
		},
		{ do: "fill", data: { residency: "resident" } },
		{
			do: "next",
			refused: true,
			expect: { step: "residency", errors: { region: "Choose your region" } },
		},
		{ do: "fill", data: { region: "north" } },
		{ do: "next", expect: { step: "household", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "household",
				errors: {
					householdSize:
						"Enter how many people live in your home, yourself included",
					monthlyIncome: "Enter your household's monthly income",
				},
				statuses: { household: "error" },
			},
		},
		{
			// Without the size of the household there is no limit to be above.
			do: "fill",
			data: { monthlyIncome: 5000 },
			expect: {
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "household",
				completed: false,
				errors: {
					householdSize:
						"Enter how many people live in your home, yourself included",
				},
				fixture: { decisions: [] },
			},
		},
		{
			// Half a person: the answer ends the wizard, and it is refused first.
			do: "fill",
			data: { householdSize: 1.5 },
			expect: {
				isLastStep: false,
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "household",
				completed: false,
				errors: {
					householdSize:
						"Enter how many people live in your home, yourself included",
				},
				statuses: { household: "error" },
				fixture: { decisions: [] },
				events: ["error:WizardValidationError"],
			},
		},
		{ do: "fill", data: { householdSize: 1 } },
		{
			do: "next",
			expect: {
				step: "household",
				completed: true,
				errors: [],
				fixture: {
					decisions: [
						{ eligible: false, reason: "income-above-limit", limit: 1800 },
					],
				},
			},
		},
	],
};

const decisionServiceDown: ScreenerWalkthrough = {
	id: "decision-service-down",
	title:
		"The decision cannot be saved: the early exit is refused, then retried",
	options: { failRecordTimes: 1 },
	steps: [
		...toNorthernHouseholdAboveLimit,
		{
			do: "next",
			refused: true,
			expect: {
				step: "household",
				completed: false,
				errors: [],
				banner: RECORD_ERROR,
				progress: 25,
				statuses: { household: "active" },
				fixture: { decisions: [] },
				events: ["error:Error"],
				isLastStep: false,
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{
			do: "next",
			expect: {
				step: "household",
				completed: true,
				banner: null,
				statuses: { household: "completed" },
				fixture: { decisions: [aboveNorthernLimit] },
				events: ["complete"],
			},
		},
	],
};

const startOver: ScreenerWalkthrough = {
	id: "start-over",
	title: "Reset and Cancel take the ending away with the answers",
	steps: [
		{
			do: "fill",
			data: { residency: "abroad" },
			expect: {
				isLastStep: true,
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{
			// The wizard stays on its first step: what a binding knew about that
			// step has to go with the data.
			do: "reset",
			expect: {
				step: "residency",
				banner: null,
				data: initialScreenerData,
				visibleFields: ["residency"],
				statuses: untouched,
				isLastStep: false,
				navigation: {
					isLastStep: false,
					canGoNext: true,
					canGoPrevious: false,
				},
				events: ["reset", "enter:residency"],
			},
		},
		{ do: "fill", data: { residency: "resident", region: "south" } },
		{
			do: "next",
			expect: { step: "household", statuses: { "hardship-grant": "pristine" } },
		},
		{
			do: "fill",
			data: { householdSize: 1, monthlyIncome: 9000 },
			expect: {
				isLastStep: false,
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{
			do: "cancel",
			expect: {
				step: "residency",
				completed: false,
				progress: 0,
				data: initialScreenerData,
				statuses: untouched,
				fixture: { decisions: [] },
				isLastStep: false,
				navigation: {
					isLastStep: false,
					canGoNext: true,
					canGoPrevious: false,
					isFirstStep: true,
					availableSteps: [
						"residency",
						"household",
						"circumstances",
						"contact",
					],
				},
				history: ["residency"],
				visited: ["residency"],
				events: ["cancel", "reset", "enter:residency"],
			},
		},
		{ do: "fill", data: { residency: "abroad" } },
		{
			do: "next",
			expect: { completed: true, fixture: { decisions: [notResident] } },
		},
		{
			// A finished wizard starts over too, and is not at its end any more.
			do: "reset",
			expect: {
				step: "residency",
				completed: false,
				progress: 0,
				data: initialScreenerData,
				statuses: untouched,
				// What was decided stays decided.
				fixture: { decisions: [notResident] },
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{ do: "fill", data: { residency: "abroad" } },
		{
			do: "next",
			expect: {
				completed: true,
				fixture: { decisions: [notResident, notResident] },
			},
		},
	],
};

const stepListPassesTheCheck: ScreenerWalkthrough = {
	id: "step-list-passes-the-income-check",
	title:
		"The step list goes where Next would have ended; the decision does not follow",
	steps: [
		...toNorthernHouseholdAboveLimit,
		{
			// A closed step stays closed for the step list: goTo asks the guards.
			do: "goTo",
			step: "hardship-grant",
			refused: true,
			expect: {
				step: "household",
				banner: 'Step "hardship-grant" is not enabled',
				errors: [],
				statuses: { household: "active", "hardship-grant": "skipped" },
				events: ["error:WizardNavigationError"],
			},
		},
		{
			// It does not ask the transition that would have ended the wizard.
			do: "goTo",
			step: "contact",
			expect: {
				step: "contact",
				completed: false,
				banner: null,
				statuses: {
					residency: "completed",
					household: "visited",
					circumstances: "pristine",
					contact: "active",
					"hardship-grant": "skipped",
				},
				isLastStep: false,
				navigation: { isLastStep: true, canGoNext: false, canGoPrevious: true },
				history: ["residency", "household", "contact"],
			},
		},
		{ do: "fill", data: contactDetails },
		{
			do: "next",
			expect: {
				step: "contact",
				completed: true,
				// The decision is taken from the answers, not from the last step.
				fixture: { decisions: [aboveNorthernLimit] },
			},
		},
	],
};

const backFromTheDecision: ScreenerWalkthrough = {
	id: "back-from-the-decision",
	title: "A finished wizard does not go back",
	steps: [
		...toNorthernHouseholdAboveLimit,
		{
			do: "next",
			expect: {
				step: "household",
				completed: true,
				fixture: { decisions: [aboveNorthernLimit] },
			},
		},
		{
			do: "goTo",
			step: "residency",
			refused: true,
			expect: {
				step: "household",
				completed: true,
				banner: "Wizard is already completed",
			},
		},
		{
			do: "previous",
			refused: true,
			expect: {
				step: "household",
				completed: true,
				banner: "Wizard is already completed",
				fixture: { decisions: [aboveNorthernLimit] },
			},
			knownIssue: backAfterCompletion({ step: "residency" }),
		},
	],
};

export const screenerWalkthroughs: ScreenerWalkthrough[] = [
	eligibleWithHardshipGrant,
	eligibleWithoutFund,
	livesAbroad,
	incomeAboveLimit,
	slowRulesThenOn,
	slowRulesThenOut,
	fundLookupPending,
	answerChangedWhileRulesLoad,
	answersChangeTheEnding,
	rulesArriveForAnOldAnswer,
	leftTheStepWhileRulesLoad,
	resetWhileTheDecisionIsSaved,
	regionChangedUnderTheGrantStep,
	exitIsValidated,
	decisionServiceDown,
	startOver,
	stepListPassesTheCheck,
	backFromTheDecision,
];
