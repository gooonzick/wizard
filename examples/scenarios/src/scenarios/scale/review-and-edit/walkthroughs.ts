import type { Walkthrough, WalkthroughStep } from "../../../types";
import { incompleteSection, MESSAGES, summarise } from "./sections";
import { initialRentalApplication, type RentalApplicationData } from "./types";

type RentalWalkthrough = Walkthrough<RentalApplicationData>;
type Step = WalkthroughStep<RentalApplicationData>;

const applicant = {
	fullName: "Ada Lovelace",
	email: "ada@example.com",
	phone: "+44 20 7946 0958",
} satisfies Partial<RentalApplicationData>;

const household = { adults: 2 } satisfies Partial<RentalApplicationData>;

// In key order: the employer field appears once "employed" is chosen.
const income = {
	employment: "employed",
	employer: "Analytical Engines Ltd",
	monthlyIncome: 4000,
} satisfies Partial<RentalApplicationData>;

const guarantor = {
	guarantorName: "Annabella Byron",
	guarantorEmail: "annabella@example.com",
} satisfies Partial<RentalApplicationData>;

/** The application as it stands on the review step, no guarantor needed. */
const application: RentalApplicationData = {
	...initialRentalApplication,
	...applicant,
	...household,
	...income,
};

const NOT_ENABLED = (step: string): string => `Step "${step}" is not enabled`;

/** Fills the three sections and arrives on the review. */
const toReview = (
	earnings: Partial<RentalApplicationData> = income,
): Step[] => [
	{ do: "fill", data: applicant },
	{ do: "next" },
	{ do: "fill", data: household },
	{ do: "next" },
	{ do: "fill", data: earnings },
	{ do: "next" },
];

const happyPath: RentalWalkthrough = {
	id: "happy-path",
	title: "Fills the sections in order, reviews and submits",
	steps: [
		{
			expect: {
				step: "applicant",
				completed: false,
				// Everything after the first step is locked, and to the library a
				// locked step is a skipped one: it does not count.
				progress: 0,
				statuses: {
					applicant: "active",
					household: "skipped",
					income: "skipped",
					guarantor: "skipped",
					review: "skipped",
				},
				visibleFields: ["fullName", "email", "phone"],
				// Every step ahead is locked, so there is no step to go to yet:
				// the way forward ends here. The guard of the guarantor step is
				// built with `andGuards` from plain functions and answers at
				// once, like the others, so the machine knows it synchronously.
				isLastStep: true,
				fixture: { summary: [], submitted: [] },
				history: ["applicant"],
				// A binding works it out by asking every guard, and agrees.
				navigation: {
					canGoNext: false,
					canGoPrevious: false,
					isFirstStep: true,
					isLastStep: true,
					availableSteps: ["applicant"],
				},
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "applicant",
				errors: {
					fullName: MESSAGES.fullName,
					email: MESSAGES.email,
					phone: MESSAGES.phone,
				},
				statuses: { applicant: "error" },
			},
		},
		{
			do: "fill",
			data: applicant,
			expect: {
				// The section is complete, so the next step is unlocked. A binding
				// sees that at once; the statuses follow when the wizard moves.
				statuses: { applicant: "error", household: "skipped" },
				navigation: {
					canGoNext: true,
					isLastStep: false,
					availableSteps: ["applicant", "household"],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "household",
				errors: [],
				// One of the two steps that are open is done.
				progress: 50,
				statuses: {
					applicant: "completed",
					household: "active",
					income: "skipped",
					review: "skipped",
				},
				visibleFields: ["adults", "hasPets"],
				history: ["applicant", "household"],
				navigation: { availableSteps: ["applicant", "household"] },
			},
		},
		{ do: "fill", data: household },
		{
			do: "next",
			expect: {
				step: "income",
				progress: 67,
				statuses: {
					household: "completed",
					income: "active",
					guarantor: "skipped",
					review: "skipped",
				},
				visibleFields: ["employment", "monthlyIncome"],
				options: {
					employment: ["employed", "self-employed", "student", "retired"],
				},
			},
		},
		{
			do: "fill",
			data: income,
			expect: {
				visibleFields: ["employment", "employer", "monthlyIncome"],
				// Enough income: the review is next, the guarantor stays out.
				navigation: {
					availableSteps: ["applicant", "household", "income", "review"],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "review",
				progress: 75,
				isLastStep: true,
				statuses: {
					applicant: "completed",
					household: "completed",
					income: "completed",
					guarantor: "skipped",
					review: "active",
				},
				visibleFields: ["confirmAccurate"],
				// The step's onEnter prepared what it lists.
				fixture: { summary: summarise(application), submitted: [] },
				history: ["applicant", "household", "income", "review"],
				events: ["leave:income", "enter:review"],
				navigation: {
					canGoNext: false,
					canGoPrevious: true,
					isFirstStep: false,
					isLastStep: true,
					availableSteps: ["applicant", "household", "income", "review"],
				},
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				errors: { confirmAccurate: MESSAGES.confirmAccurate },
				statuses: { review: "error" },
				fixture: { submitted: [] },
			},
		},
		{ do: "fill", data: { confirmAccurate: true } },
		{
			do: "next",
			expect: {
				step: "review",
				completed: true,
				progress: 100,
				banner: null,
				errors: [],
				statuses: { review: "completed", guarantor: "skipped" },
				fixture: { submitted: [{ ...application, confirmAccurate: true }] },
				events: ["complete"],
			},
		},
	],
};

const student = {
	employment: "student",
	monthlyIncome: 5000,
} satisfies Partial<RentalApplicationData>;

const guarantorNeeded: RentalWalkthrough = {
	id: "guarantor-needed",
	title: "A student is asked for a guarantor before the review",
	steps: [
		{ do: "fill", data: applicant },
		{ do: "next" },
		{ do: "fill", data: household },
		{ do: "next", expect: { step: "income" } },
		{
			do: "fill",
			data: student,
			expect: {
				// No employer to name, and whatever the income, a guarantor.
				visibleFields: ["employment", "monthlyIncome"],
				statuses: { guarantor: "skipped" },
				navigation: {
					availableSteps: ["applicant", "household", "income", "guarantor"],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "guarantor",
				// Three of four: the review is locked until this section is done.
				progress: 75,
				// With the review locked nothing follows this step, so the library
				// takes it for the last one: the button reads "Finish" and submits,
				// and the validation refuses.
				isLastStep: true,
				statuses: {
					income: "completed",
					guarantor: "active",
					review: "skipped",
				},
				visibleFields: ["guarantorName", "guarantorEmail"],
				history: ["applicant", "household", "income", "guarantor"],
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "guarantor",
				errors: {
					guarantorName: MESSAGES.guarantorName,
					guarantorEmail: MESSAGES.guarantorEmail,
				},
			},
		},
		{
			do: "fill",
			data: guarantor,
			// The section is complete: the review is unlocked and comes next.
			expect: { isLastStep: false, statuses: { review: "skipped" } },
		},
		{
			do: "next",
			expect: {
				step: "review",
				// Four of five now.
				progress: 80,
				isLastStep: true,
				statuses: { guarantor: "completed", review: "active" },
				fixture: {
					summary: summarise({
						...application,
						employer: "",
						...student,
						...guarantor,
					}),
				},
				navigation: {
					availableSteps: [
						"applicant",
						"household",
						"income",
						"guarantor",
						"review",
					],
				},
			},
		},
		{ do: "fill", data: { confirmAccurate: true } },
		{ do: "next", expect: { completed: true, progress: 100 } },
	],
};

const noJumpingAhead: RentalWalkthrough = {
	id: "no-jumping-ahead",
	title: "A step that was not reached yet cannot be jumped to",
	steps: [
		{
			// Past the validation of the current step, the guard still says no.
			do: "goTo",
			step: "review",
			options: { skipValidation: true },
			refused: true,
			expect: {
				step: "applicant",
				banner: NOT_ENABLED("review"),
				errors: [],
				statuses: { applicant: "active", review: "skipped" },
				events: ["error:WizardNavigationError"],
			},
		},
		{
			// Without the option the jump does not get that far.
			do: "goTo",
			step: "household",
			refused: true,
			expect: {
				step: "applicant",
				banner: null,
				errors: ["fullName", "email", "phone"],
				statuses: { applicant: "error" },
			},
		},
		{ do: "fill", data: applicant },
		{
			// The section is fine now, and the step after the next one is locked.
			do: "goTo",
			step: "income",
			refused: true,
			expect: {
				step: "applicant",
				banner: NOT_ENABLED("income"),
				errors: [],
				// The validation that passed cleared the error status.
				statuses: { applicant: "active", income: "skipped" },
			},
		},
		{
			do: "goTo",
			step: "household",
			expect: {
				step: "household",
				banner: null,
				// A jump leaves a step "visited", also when it validated it, so
				// nothing counts as done yet.
				statuses: { applicant: "visited", household: "active" },
				progress: 0,
				history: ["applicant", "household"],
			},
		},
		{ do: "previous", expect: { step: "applicant" } },
		{
			do: "next",
			expect: {
				step: "household",
				statuses: { applicant: "completed", household: "active" },
				progress: 50,
			},
		},
		{
			// The escape hatch: no validation, no guard. The review is entered
			// with half a form.
			do: "goTo",
			step: "review",
			options: { skipValidation: true, skipGuards: true },
			expect: {
				step: "review",
				banner: null,
				statuses: {
					household: "visited",
					income: "skipped",
					guarantor: "skipped",
					review: "active",
				},
				visibleFields: ["confirmAccurate"],
				history: ["applicant", "household", "review"],
			},
		},
		{ do: "fill", data: { confirmAccurate: true } },
		{
			// Which is why the review checks every section itself.
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				errors: {
					household: incompleteSection("household"),
					income: incompleteSection("income"),
				},
				statuses: { review: "error" },
				fixture: { submitted: [] },
			},
		},
		{
			do: "previous",
			expect: {
				step: "household",
				errors: [],
				// The review is locked again, as if it had never been opened.
				statuses: { household: "active", review: "skipped" },
				history: ["applicant", "household"],
			},
		},
	],
};

const editFromReview: RentalWalkthrough = {
	id: "edit-from-review",
	title: "Opens a section from the review, changes it and comes back",
	steps: [
		...toReview(),
		{ expect: { step: "review", progress: 75 } },
		{
			// "Edit" is a goTo, and a goTo validates the step it leaves: the
			// review is not confirmed yet, so it does not let go.
			do: "goTo",
			step: "applicant",
			refused: true,
			expect: {
				step: "review",
				errors: { confirmAccurate: MESSAGES.confirmAccurate },
				statuses: { review: "error" },
			},
		},
		{
			// Leaving the review to edit is not submitting it.
			do: "goTo",
			step: "applicant",
			options: { skipValidation: true },
			expect: {
				step: "applicant",
				errors: [],
				data: applicant,
				visibleFields: ["fullName", "email", "phone"],
				// A completed step stays completed when it is opened again.
				statuses: { applicant: "completed", review: "visited" },
				progress: 75,
				isLastStep: false,
				history: ["applicant", "household", "income", "review", "applicant"],
				events: ["leave:review", "enter:applicant"],
			},
		},
		{ do: "fill", data: { fullName: "Ada King" } },
		{
			// Back to the review in one jump, over two completed steps.
			do: "goTo",
			step: "review",
			expect: {
				step: "review",
				statuses: { applicant: "completed", review: "active" },
				progress: 75,
				// Entered again, so the list is up to date.
				fixture: {
					summary: summarise({ ...application, fullName: "Ada King" }),
				},
				history: [
					"applicant",
					"household",
					"income",
					"review",
					"applicant",
					"review",
				],
			},
		},
		{
			// Back is where the user came from: the section, not the step before
			// the review.
			do: "previous",
			expect: {
				step: "applicant",
				history: ["applicant", "household", "income", "review", "applicant"],
			},
		},
		{
			do: "previous",
			expect: {
				step: "review",
				history: ["applicant", "household", "income", "review"],
			},
		},
		{
			do: "goTo",
			step: "household",
			options: { skipValidation: true },
			expect: { step: "household", data: household },
		},
		{
			do: "fill",
			data: { hasPets: true },
			expect: { visibleFields: ["adults", "hasPets", "petDetails"] },
		},
		{
			// The way back validates the section that was edited.
			do: "goTo",
			step: "review",
			refused: true,
			expect: {
				step: "household",
				errors: { petDetails: MESSAGES.petDetails },
				banner: null,
				statuses: { household: "error", review: "visited" },
			},
		},
		{ do: "fill", data: { petDetails: "One cat" } },
		{
			do: "goTo",
			step: "review",
			expect: {
				step: "review",
				errors: [],
				// Left by a jump after an error: "visited", no longer "completed".
				statuses: { household: "visited", review: "active" },
				progress: 50,
				fixture: {
					summary: summarise({
						...application,
						fullName: "Ada King",
						hasPets: true,
						petDetails: "One cat",
					}),
				},
			},
		},
		{
			do: "goTo",
			step: "income",
			options: { skipValidation: true },
			expect: { step: "income" },
		},
		{ do: "fill", data: { employer: "Babbage & Co" } },
		{
			// A jump that skips the lifecycle does not run the review's onEnter:
			// the list still names the old employer.
			do: "goTo",
			step: "review",
			options: { skipLifecycle: true },
			expect: {
				step: "review",
				data: { employer: "Babbage & Co" },
				fixture: {
					summary: summarise({
						...application,
						fullName: "Ada King",
						hasPets: true,
						petDetails: "One cat",
					}),
				},
				events: [],
			},
		},
		{ do: "fill", data: { confirmAccurate: true } },
		{
			do: "next",
			expect: {
				completed: true,
				statuses: {
					applicant: "completed",
					household: "visited",
					income: "completed",
					review: "completed",
				},
				// Submitted, with every section valid: a finished wizard is at
				// 100%. The household step was left by a jump after its error
				// and stays "visited": three of four steps are completed.
				progress: 100,
				fixture: {
					submitted: [
						{
							...application,
							fullName: "Ada King",
							hasPets: true,
							petDetails: "One cat",
							employer: "Babbage & Co",
							confirmAccurate: true,
						},
					],
				},
			},
		},
	],
};

const lowIncome = { ...income, monthlyIncome: 2000 };

const editLocksTheReview: RentalWalkthrough = {
	id: "edit-locks-the-review",
	title: "An edit that makes a guarantor necessary locks the review",
	steps: [
		...toReview(),
		{ do: "fill", data: { confirmAccurate: true } },
		{
			do: "goTo",
			step: "income",
			expect: {
				step: "income",
				statuses: {
					income: "completed",
					guarantor: "skipped",
					review: "visited",
				},
				progress: 75,
			},
		},
		{
			do: "fill",
			data: { monthlyIncome: 2000 },
			expect: {
				// The statuses have not noticed yet. A binding's list has: the
				// guarantor step is open and the review is locked behind it.
				statuses: { guarantor: "skipped", review: "visited" },
				progress: 75,
				isLastStep: false,
				navigation: {
					canGoNext: true,
					isLastStep: false,
					availableSteps: ["applicant", "household", "income", "guarantor"],
				},
			},
		},
		{
			do: "goTo",
			step: "review",
			refused: true,
			expect: {
				step: "income",
				banner: NOT_ENABLED("review"),
				errors: [],
				statuses: { income: "completed", review: "visited" },
			},
		},
		{
			// Forced past the guard, the review opens on an application that
			// lacks a section.
			do: "goTo",
			step: "review",
			options: { skipGuards: true },
			expect: {
				step: "review",
				banner: null,
				// The navigation evaluated the guards: the guarantor step is in.
				statuses: {
					income: "completed",
					guarantor: "pristine",
					review: "active",
				},
				progress: 60,
				fixture: { summary: summarise({ ...application, ...lowIncome }) },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				// Filed under the step id: no field of the review has that name.
				errors: { guarantor: incompleteSection("guarantor") },
				statuses: { review: "error" },
				fixture: { submitted: [] },
			},
		},
		{
			do: "goTo",
			step: "guarantor",
			options: { skipValidation: true },
			expect: {
				step: "guarantor",
				errors: [],
				statuses: { guarantor: "active", review: "skipped" },
			},
		},
		{ do: "fill", data: guarantor },
		{
			do: "goTo",
			step: "review",
			expect: {
				step: "review",
				banner: null,
				statuses: { guarantor: "visited", review: "active" },
				fixture: {
					summary: summarise({ ...application, ...lowIncome, ...guarantor }),
				},
			},
		},
		{
			do: "next",
			expect: {
				completed: true,
				fixture: {
					submitted: [
						{
							...application,
							...lowIncome,
							...guarantor,
							confirmAccurate: true,
						},
					],
				},
			},
		},
	],
};

const guarantorNoLongerNeeded: RentalWalkthrough = {
	id: "guarantor-no-longer-needed",
	title:
		"An edit that makes the guarantor unnecessary takes the step out again",
	steps: [
		...toReview(lowIncome),
		{
			// The low income led to the guarantor step, not to the review.
			expect: {
				step: "guarantor",
				progress: 75,
				statuses: { guarantor: "active", review: "skipped" },
			},
		},
		{ do: "fill", data: guarantor },
		{
			do: "next",
			expect: {
				step: "review",
				progress: 80,
				history: ["applicant", "household", "income", "guarantor", "review"],
			},
		},
		{
			do: "goTo",
			step: "income",
			options: { skipValidation: true },
			expect: { step: "income" },
		},
		{
			do: "fill",
			data: { monthlyIncome: 4000 },
			expect: {
				statuses: { guarantor: "completed" },
				navigation: {
					availableSteps: ["applicant", "household", "income", "review"],
				},
			},
		},
		{
			do: "goTo",
			step: "review",
			expect: {
				step: "review",
				// The completed guarantor step is skipped again: three of four.
				statuses: {
					income: "completed",
					guarantor: "skipped",
					review: "active",
				},
				progress: 75,
				// Its data is kept; the summary no longer shows it.
				data: guarantor,
				fixture: { summary: summarise({ ...application, ...guarantor }) },
				history: [
					"applicant",
					"household",
					"income",
					"guarantor",
					"review",
					"income",
					"review",
				],
			},
		},
		{ do: "previous", expect: { step: "income" } },
		{ do: "previous", expect: { step: "review" } },
		{
			// The next entry of the path is the guarantor step, which is
			// disabled now: Back passes over it.
			do: "previous",
			expect: {
				step: "income",
				statuses: { guarantor: "skipped" },
				history: ["applicant", "household", "income"],
			},
		},
		{
			// And Next from the income goes straight to the review.
			do: "next",
			expect: {
				step: "review",
				history: ["applicant", "household", "income", "review"],
			},
		},
		{ do: "fill", data: { confirmAccurate: true } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				statuses: { guarantor: "skipped" },
			},
		},
	],
};

const editBreaksAnEarlierSection: RentalWalkthrough = {
	id: "edit-breaks-an-earlier-section",
	title: "A completed section that an edit breaks locks everything after it",
	steps: [
		...toReview(),
		{
			do: "goTo",
			step: "applicant",
			options: { skipValidation: true },
			expect: { step: "applicant", progress: 75 },
		},
		{
			// The application marks what is still to do: the review is not
			// confirmed.
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["review"],
					firstInvalidStepId: "review",
				},
				statuses: {
					applicant: "completed",
					household: "completed",
					income: "completed",
					review: "error",
				},
				progress: 75,
			},
		},
		{
			do: "fill",
			data: { email: "ada-at-example.com" },
			expect: {
				// Still "completed": a status does not follow the data.
				statuses: {
					applicant: "completed",
					household: "completed",
					income: "completed",
					review: "error",
				},
				progress: 75,
				// A binding's list does.
				navigation: { canGoNext: false, availableSteps: ["applicant"] },
			},
		},
		{
			// A run of validateAll does, for what it validates and for what it
			// had marked. The applicant step is marked. The review is locked
			// now: the run does not validate it and takes its mark off, and
			// having asked the guard it knows that the step is off the path.
			// The two sections in between are locked as well, but they carry
			// no mark: their statuses wait for the next navigation.
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["applicant"],
					firstInvalidStepId: "applicant",
				},
				statuses: {
					applicant: "error",
					household: "completed",
					income: "completed",
					guarantor: "skipped",
					review: "skipped",
				},
				// Two of the three steps that count.
				progress: 67,
				errors: [],
				isValid: true,
			},
		},
		{ do: "fill", data: { email: applicant.email } },
		{
			// Corrected: the mark comes off, and the step is "completed" again,
			// as it was before the run marked it. The review is back on the
			// path and still not confirmed.
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["review"],
					firstInvalidStepId: "review",
				},
				statuses: {
					applicant: "completed",
					household: "completed",
					income: "completed",
					guarantor: "skipped",
					review: "error",
				},
				progress: 75,
			},
		},
		{ do: "fill", data: { email: "ada-at-example.com" } },
		{
			do: "goTo",
			step: "review",
			refused: true,
			expect: {
				step: "applicant",
				errors: { email: MESSAGES.email },
				banner: null,
				statuses: { applicant: "error" },
			},
		},
		{
			do: "goTo",
			step: "household",
			options: { skipValidation: true },
			refused: true,
			expect: {
				step: "applicant",
				banner: NOT_ENABLED("household"),
				statuses: { applicant: "error", household: "completed" },
			},
		},
		{
			// A dry run over the steps that are open: only this one is.
			do: "validateAll",
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["applicant"],
					firstInvalidStepId: "applicant",
				},
			},
		},
		{ do: "fill", data: { email: applicant.email } },
		{
			do: "validate",
			expect: {
				step: "applicant",
				isValid: true,
				errors: [],
				// A validation that passes takes the error status away. This
				// mark was put by the refused move, not by validateAll: nothing
				// remembers that the step had been completed.
				statuses: { applicant: "active" },
			},
		},
		{
			do: "goTo",
			step: "review",
			expect: {
				step: "review",
				errors: [],
				statuses: {
					applicant: "visited",
					household: "completed",
					income: "completed",
					review: "active",
				},
				progress: 50,
			},
		},
	],
};

const forcedPastABrokenSection: RentalWalkthrough = {
	id: "forced-past-a-broken-section",
	title:
		"Forcing the way back to the review costs the completed steps their status",
	steps: [
		...toReview(),
		{
			do: "goTo",
			step: "applicant",
			options: { skipValidation: true },
			expect: { step: "applicant" },
		},
		{ do: "fill", data: { phone: "" } },
		{
			// No validation of the broken section, no guard on the review.
			do: "goTo",
			step: "review",
			options: { skipValidation: true, skipGuards: true },
			expect: {
				step: "review",
				banner: null,
				// The navigation evaluated the guards: the two sections behind
				// the broken one are locked, and "completed" is gone.
				statuses: {
					applicant: "completed",
					household: "skipped",
					income: "skipped",
					guarantor: "skipped",
					review: "active",
				},
				progress: 50,
				fixture: { summary: summarise({ ...application, phone: "" }) },
				navigation: { availableSteps: ["applicant"] },
			},
		},
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				// Only steps whose guard passes are validated. The review is the
				// current step, and its guard says no.
				summary: {
					valid: false,
					invalidStepIds: ["applicant"],
					firstInvalidStepId: "applicant",
				},
				statuses: { applicant: "error", review: "active" },
			},
		},
		{ do: "fill", data: { confirmAccurate: true } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				errors: { applicant: incompleteSection("applicant") },
				fixture: { submitted: [] },
			},
		},
		{
			// The step list sends the user to the first invalid step.
			do: "goTo",
			step: "applicant",
			options: { skipValidation: true },
			expect: {
				step: "applicant",
				// Entering a step takes its error status away, whatever its data.
				statuses: { applicant: "active", review: "skipped" },
			},
		},
		{ do: "fill", data: { phone: applicant.phone } },
		{
			do: "goTo",
			step: "review",
			expect: {
				step: "review",
				errors: [],
				// Unlocked again, but as steps that were never done.
				statuses: {
					applicant: "visited",
					household: "pristine",
					income: "pristine",
					guarantor: "skipped",
					review: "active",
				},
				progress: 0,
				navigation: {
					availableSteps: ["applicant", "household", "income", "review"],
				},
			},
		},
		{
			do: "next",
			expect: {
				completed: true,
				// Every section is filled in and the application is sent.
				fixture: { submitted: [{ ...application, confirmAccurate: true }] },
				// Only the review is completed, one step of four, and the
				// statuses keep saying so. The percentage is that of a finished
				// wizard.
				statuses: {
					applicant: "visited",
					household: "pristine",
					income: "pristine",
					guarantor: "skipped",
					review: "completed",
				},
				progress: 100,
			},
		},
	],
};

const resetAndCancel: RentalWalkthrough = {
	id: "reset-and-cancel",
	title: "reset and cancel lock every step again",
	steps: [
		...toReview(),
		{
			do: "goTo",
			step: "household",
			options: { skipValidation: true },
			expect: { step: "household" },
		},
		{
			do: "reset",
			expect: {
				step: "applicant",
				data: initialRentalApplication,
				progress: 0,
				errors: [],
				statuses: {
					applicant: "active",
					household: "skipped",
					income: "skipped",
					guarantor: "skipped",
					review: "skipped",
				},
				history: ["applicant"],
				navigation: { availableSteps: ["applicant"], canGoPrevious: false },
			},
		},
		{
			do: "goTo",
			step: "review",
			options: { skipValidation: true },
			refused: true,
			expect: { step: "applicant", banner: NOT_ENABLED("review") },
		},
		...toReview(),
		{ expect: { step: "review", progress: 75 } },
		{
			do: "cancel",
			expect: {
				step: "applicant",
				data: initialRentalApplication,
				banner: null,
				statuses: {
					applicant: "active",
					household: "skipped",
					review: "skipped",
				},
				history: ["applicant"],
			},
		},
	],
};

export const reviewAndEditWalkthroughs: RentalWalkthrough[] = [
	happyPath,
	guarantorNeeded,
	noJumpingAhead,
	editFromReview,
	editLocksTheReview,
	guarantorNoLongerNeeded,
	editBreaksAnEarlierSection,
	forcedPastABrokenSection,
	resetAndCancel,
];
