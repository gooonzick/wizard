import type { KnownIssue, Walkthrough, WalkthroughStep } from "../../../types";
import { incompleteError } from "./assessment-service";
import { loadError } from "./chunks";
import {
	blankAnswers,
	completeAnswers,
	LAZY_IDS,
	MESSAGES,
	QUESTION_IDS,
	questionId,
} from "./questions";
import type { FiftyStepsOptions, QuestionId, QuestionnaireData } from "./types";

type FiftyStepsWalkthrough = Walkthrough<QuestionnaireData, FiftyStepsOptions>;
type Step = WalkthroughStep<QuestionnaireData>;

const BLANK = blankAnswers();
const ANSWERS = completeAnswers();

/** The valid answer to one question, as a `fill`. */
const answer = (id: QuestionId): Partial<QuestionnaireData> => ({
	[id]: ANSWERS[id],
});

/** `q<from>` … `q<to>`, both included. */
const range = (from: number, to: number): QuestionId[] =>
	Array.from({ length: to - from + 1 }, (_, index) => questionId(from + index));

/** "Each of these chunks was requested exactly once." */
const once = (ids: readonly QuestionId[]): Record<string, number> =>
	Object.fromEntries(ids.map((id) => [id, 1]));

/** `progress.percentage` for `done` completed steps out of `of` enabled ones. */
const percent = (done: number, of: number): number =>
	Math.round((done / of) * 100);

/** Questions 22 to 25 are asked only of a vendor that handles personal data. */
const PERSONAL_DATA_ONLY = range(22, 25);
const ASKED_BY_DEFAULT = QUESTION_IDS.filter(
	(id) => !PERSONAL_DATA_ONLY.includes(id),
);
const LAZY_ASKED_BY_DEFAULT = LAZY_IDS.filter(
	(id) => !PERSONAL_DATA_ONLY.includes(id),
);

/** Answers the current question and moves on, `count` times from `from`. */
const answerAndMoveOn = (from: number, count: number): Step[] =>
	range(from, from + count - 1).flatMap((id): Step[] => [
		{ do: "fill", data: answer(id) },
		{ do: "next" },
	]);

const firstSection: FiftyStepsWalkthrough = {
	id: "first-section",
	title: "A chunk is loaded when its step is first entered, and only then",
	steps: [
		{
			expect: {
				step: "q01",
				completed: false,
				isLastStep: false,
				isLoadingStep: false,
				// 46 of the 50 questions are asked until question 21 says otherwise.
				progress: 0,
				statuses: {
					q01: "active",
					q02: "pristine",
					q21: "pristine",
					q22: "skipped",
					q25: "skipped",
					q26: "pristine",
					q50: "pristine",
				},
				visibleFields: ["q01"],
				options: { q01: ["yes", "no"] },
				data: BLANK,
				// Fifty steps were built and not one chunk was fetched.
				fixture: { loads: {} },
				history: ["q01"],
			},
		},
		{
			// The first question of a section is not lazy: its rule is there.
			do: "next",
			refused: true,
			expect: {
				step: "q01",
				errors: { q01: MESSAGES.required },
				statuses: { q01: "error" },
				fixture: { loads: {} },
			},
		},
		{ do: "fill", data: answer("q01") },
		{
			do: "next",
			expect: {
				step: "q02",
				progress: percent(1, 46),
				isLoadingStep: false,
				statuses: { q01: "completed", q02: "active", q03: "pristine" },
				visibleFields: ["q02"],
				// Entering q02 fetched its chunk; q03 is still on the server.
				fixture: { loads: { q02: 1 } },
				events: ["leave:q01", "enter:q02"],
			},
		},
		{
			// The rule that refuses this came with the chunk.
			do: "next",
			refused: true,
			expect: {
				step: "q02",
				errors: { q02: MESSAGES.required },
				fixture: { loads: { q02: 1 } },
			},
		},
		{
			do: "fill",
			data: { q02: "2027-01-15" },
		},
		{
			do: "next",
			refused: true,
			expect: { step: "q02", errors: { q02: MESSAGES.inTheFuture } },
		},
		{ do: "fill", data: answer("q02") },
		{
			do: "next",
			expect: { step: "q03", fixture: { loads: once(range(2, 3)) } },
		},
		{ do: "fill", data: answer("q03") },
		{
			do: "next",
			expect: {
				step: "q04",
				visibleFields: ["q04"],
				fixture: { loads: once(range(2, 4)) },
			},
		},
		{
			// A free-text step: "required" is on the eager skeleton…
			do: "next",
			refused: true,
			expect: { step: "q04", errors: { q04: MESSAGES.required } },
		},
		{ do: "fill", data: { q04: "Ada" } },
		{
			// …and the format rule came with the chunk. Both apply.
			do: "next",
			refused: true,
			expect: { step: "q04", errors: { q04: MESSAGES.tooShort } },
		},
		{ do: "fill", data: answer("q04") },
		{ do: "next", expect: { step: "q05", errors: [] } },
		...answerAndMoveOn(5, 6),
		{
			expect: {
				// The second section starts with a step that needs no chunk.
				step: "q11",
				progress: percent(10, 46),
				statuses: { q10: "completed", q11: "active", q12: "pristine" },
				options: { q11: ["yes", "no"] },
				fixture: { loads: once(range(2, 10)) },
				history: range(1, 11),
			},
		},
		// Back over loaded steps: nothing is fetched twice.
		{ do: "previous", expect: { step: "q10", data: answer("q10") } },
		{ do: "previous", expect: { step: "q09" } },
		{ do: "next", expect: { step: "q10" } },
		{
			do: "next",
			expect: { step: "q11", fixture: { loads: once(range(2, 10)) } },
		},
	],
};

const allFifty: FiftyStepsWalkthrough = {
	id: "all-fifty",
	title: "Walks all fifty steps and submits the questionnaire",
	steps: [
		{
			// A returning vendor: last year's answers as the starting point.
			do: "reset",
			to: "answered",
			expect: {
				step: "q01",
				data: ANSWERS,
				progress: 0,
				// Question 21 is answered "yes": all fifty are asked.
				statuses: { q01: "active", q22: "pristine", q25: "pristine" },
				fixture: { loads: {} },
			},
		},
		// 49 times Next: the step and the progress after every one of them.
		...range(2, 50).map(
			(id, index): Step => ({
				do: "next",
				expect: { step: id, progress: percent(index + 1, 50) },
			}),
		),
		{
			expect: {
				step: "q50",
				isLastStep: true,
				statuses: { q01: "completed", q49: "completed", q50: "active" },
				visibleFields: ["q50"],
				// 45 chunks, each fetched once, none ahead of its step.
				fixture: { loads: once(LAZY_IDS), signedBy: [], submitted: 0 },
				history: [...QUESTION_IDS],
				visited: [...QUESTION_IDS],
				navigation: {
					canGoNext: false,
					canGoPrevious: true,
					isFirstStep: false,
					isLastStep: true,
					availableSteps: [...QUESTION_IDS],
				},
			},
		},
		{
			// Finish: the `onSubmit` of the last step came with its chunk.
			do: "next",
			expect: {
				step: "q50",
				completed: true,
				progress: 100,
				banner: null,
				statuses: { q01: "completed", q25: "completed", q50: "completed" },
				fixture: {
					loads: once(LAZY_IDS),
					signedBy: [ANSWERS.q50],
					submitted: 1,
				},
				events: ["submit:q50", "complete"],
			},
		},
	],
};

const loadingIndicator: FiftyStepsWalkthrough = {
	id: "loading-indicator",
	title: "isLoadingStep is on while the chunk of the next step is on its way",
	options: { hold: ["load:q02"] },
	steps: [
		{ do: "fill", data: answer("q01") },
		{
			do: "next",
			pending: "go",
			expect: {
				// Still on the step it is leaving, with the spinner on.
				step: "q01",
				isLoadingStep: true,
				banner: null,
				busy: ["go", "load:q02"],
				statuses: { q01: "active", q02: "pristine" },
				fixture: { loads: { q02: 1 }, waiting: ["load:q02"] },
				isBusy: true,
				loading: { isNavigating: true, isLoadingStep: true },
			},
		},
		{
			// An impatient second click: refused, and the chunk is not asked for
			// again.
			do: "next",
			refused: true,
			expect: {
				step: "q01",
				banner: null,
				isLoadingStep: true,
				busy: ["go", "load:q02"],
				fixture: { loads: { q02: 1 } },
			},
		},
		{
			// A jump elsewhere is refused for the same reason.
			do: "goTo",
			step: "q11",
			refused: true,
			expect: {
				step: "q01",
				banner: null,
				busy: ["go", "load:q02"],
				fixture: { loads: { q02: 1 } },
			},
		},
		{ do: "release", gate: "load:q02" },
		{
			do: "await",
			pending: "go",
			expect: {
				step: "q02",
				isLoadingStep: false,
				banner: null,
				statuses: { q01: "completed", q02: "active" },
				fixture: { loads: { q02: 1 }, waiting: [] },
				history: ["q01", "q02"],
				loading: { isNavigating: false, isLoadingStep: false },
			},
		},
	],
};

const sharedLoad: FiftyStepsWalkthrough = {
	id: "shared-load",
	title: "A navigation joins the background request for the chunk it needs",
	options: { hold: ["load:q02"] },
	steps: [
		{ do: "fill", data: answer("q01") },
		{
			// validateAll asks for every chunk, in the background.
			do: "validateAll",
			pending: "check",
			expect: {
				step: "q01",
				// Background work: no spinner, and the wizard is free.
				isLoadingStep: false,
				busy: ["check", "load:q02"],
				fixture: { loads: once(LAZY_ASKED_BY_DEFAULT), waiting: ["load:q02"] },
				isBusy: false,
				loading: {
					isValidating: true,
					isNavigating: false,
					isLoadingStep: false,
				},
			},
		},
		{
			do: "next",
			pending: "go",
			expect: {
				step: "q01",
				// The same chunk is now needed in the foreground: the spinner is
				// on, and there is still one request for it.
				isLoadingStep: true,
				busy: ["check", "go", "load:q02"],
				fixture: { loads: once(LAZY_ASKED_BY_DEFAULT) },
				isBusy: true,
				loading: { isNavigating: true, isLoadingStep: true },
			},
		},
		{ do: "release", gate: "load:q02" },
		{
			do: "await",
			pending: "go",
			expect: {
				step: "q02",
				isLoadingStep: false,
				busy: [],
				statuses: { q01: "completed", q02: "active" },
				fixture: { loads: once(LAZY_ASKED_BY_DEFAULT) },
			},
		},
		{
			do: "await",
			pending: "check",
			expect: {
				step: "q02",
				summary: {
					valid: false,
					invalidStepIds: ASKED_BY_DEFAULT.filter((id) => id !== "q01"),
					firstInvalidStepId: "q02",
				},
				errors: [],
				fixture: { loads: once(LAZY_ASKED_BY_DEFAULT) },
			},
		},
	],
};

const failedChunk: FiftyStepsWalkthrough = {
	id: "failed-chunk",
	title:
		"A chunk that fails to load refuses the move; the next try fetches it again",
	options: { failLoads: { q02: 1 } },
	steps: [
		{ do: "fill", data: answer("q01") },
		{
			do: "next",
			refused: true,
			expect: {
				step: "q01",
				banner: loadError("q02"),
				isLoadingStep: false,
				// Not a validation failure: the step it stayed on is not in error.
				errors: [],
				isValid: true,
				statuses: { q01: "active", q02: "pristine" },
				progress: 0,
				fixture: { loads: { q02: 1 } },
				history: ["q01"],
				events: ["error:WizardStepLoadError"],
			},
		},
		{
			// A failed load is not cached.
			do: "next",
			expect: {
				step: "q02",
				banner: null,
				statuses: { q01: "completed", q02: "active" },
				fixture: { loads: { q02: 2 } },
			},
		},
		// A loaded chunk is.
		{ do: "previous", expect: { step: "q01" } },
		{ do: "next", expect: { step: "q02", fixture: { loads: { q02: 2 } } } },
	],
};

const preloadAhead: FiftyStepsWalkthrough = {
	id: "preload-ahead",
	title: "preloadStep fetches a chunk ahead of the navigation that needs it",
	options: { failLoads: { q03: 1 } },
	steps: [
		{
			do: "preload",
			step: "q02",
			expect: {
				step: "q01",
				isLoadingStep: false,
				banner: null,
				fixture: { loads: { q02: 1 } },
			},
		},
		// Again, and for a step that has no chunk: nothing to do.
		{ do: "preload", step: "q02", expect: { fixture: { loads: { q02: 1 } } } },
		{ do: "preload", step: "q01", expect: { fixture: { loads: { q02: 1 } } } },
		{ do: "fill", data: answer("q01") },
		{
			do: "next",
			expect: {
				step: "q02",
				isLoadingStep: false,
				fixture: { loads: { q02: 1 } },
			},
		},
		{
			// A preload that fails says nothing: the navigation that needs the
			// chunk tries again and would report it.
			do: "preload",
			step: "q03",
			expect: {
				step: "q02",
				banner: null,
				fixture: { loads: { q02: 1, q03: 1 } },
			},
		},
		{ do: "fill", data: answer("q02") },
		{
			do: "next",
			expect: {
				step: "q03",
				banner: null,
				fixture: { loads: { q02: 1, q03: 2 } },
			},
		},
		{
			// A step the wizard may never show can be preloaded as well.
			do: "preload",
			step: "q23",
			expect: {
				step: "q03",
				statuses: { q23: "skipped" },
				fixture: { loads: { q02: 1, q03: 2, q23: 1 } },
			},
		},
	],
};

const preloadJoinedByNavigation: FiftyStepsWalkthrough = {
	id: "preload-joined-by-navigation",
	title:
		"A navigation joins a preload that is still in flight: one request, and the spinner only for the navigation",
	options: { hold: ["load:q02"] },
	steps: [
		{ do: "fill", data: answer("q01") },
		{
			// Background work: no flag, and the wizard is free.
			do: "preload",
			step: "q02",
			pending: "ahead",
			expect: {
				step: "q01",
				isLoadingStep: false,
				banner: null,
				busy: ["ahead", "load:q02"],
				fixture: { loads: { q02: 1 }, waiting: ["load:q02"] },
				isBusy: false,
				loading: { isNavigating: false, isLoadingStep: false },
			},
		},
		{
			// The navigation needs the same chunk in the foreground.
			do: "next",
			pending: "go",
			expect: {
				step: "q01",
				isLoadingStep: true,
				busy: ["ahead", "go", "load:q02"],
				fixture: { loads: { q02: 1 } },
				isBusy: true,
				loading: { isNavigating: true, isLoadingStep: true },
			},
		},
		{ do: "release", gate: "load:q02" },
		{
			do: "await",
			pending: "ahead",
			// Both have ended by now: the navigation is collected next.
			expect: { step: "q02", banner: null, isLoadingStep: false, busy: [] },
		},
		{
			do: "await",
			pending: "go",
			expect: {
				step: "q02",
				isLoadingStep: false,
				banner: null,
				statuses: { q01: "completed", q02: "active" },
				fixture: { loads: { q02: 1 }, waiting: [] },
				history: ["q01", "q02"],
				loading: { isNavigating: false, isLoadingStep: false },
			},
		},
	],
};

const preloadAndNavigationFailTogether: FiftyStepsWalkthrough = {
	id: "preload-and-navigation-fail-together",
	title:
		"A chunk that fails for a preload and the navigation that joined it: one request, one report",
	options: { hold: ["load:q02"], failLoads: { q02: 1 } },
	steps: [
		{ do: "fill", data: answer("q01") },
		{
			do: "preload",
			step: "q02",
			pending: "ahead",
			expect: {
				step: "q01",
				isLoadingStep: false,
				busy: ["ahead", "load:q02"],
			},
		},
		{
			do: "next",
			pending: "go",
			expect: {
				step: "q01",
				isLoadingStep: true,
				busy: ["ahead", "go", "load:q02"],
				fixture: { loads: { q02: 1 } },
			},
		},
		{ do: "release", gate: "load:q02" },
		{
			// The preload itself says nothing. The navigation reports.
			do: "await",
			pending: "ahead",
			expect: {
				step: "q01",
				banner: loadError("q02"),
				isLoadingStep: false,
				busy: [],
				fixture: { loads: { q02: 1 } },
			},
		},
		{
			do: "await",
			pending: "go",
			refused: true,
			expect: {
				step: "q01",
				banner: loadError("q02"),
				errors: [],
				isValid: true,
				statuses: { q01: "active", q02: "pristine" },
				fixture: { loads: { q02: 1 }, waiting: [] },
				// One attempt, one report.
				events: ["error:WizardStepLoadError"],
				loading: { isNavigating: false, isLoadingStep: false },
			},
		},
		{
			// The failure is not cached: the next attempt asks again.
			do: "next",
			expect: {
				step: "q02",
				banner: null,
				fixture: { loads: { q02: 2 } },
			},
		},
	],
};

const navigationJoinedByPreload: FiftyStepsWalkthrough = {
	id: "navigation-joined-by-preload",
	title: "A preload joins a navigation that is already loading the chunk",
	options: { hold: ["load:q02"] },
	steps: [
		{ do: "fill", data: answer("q01") },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "q01",
				isLoadingStep: true,
				busy: ["go", "load:q02"],
				fixture: { loads: { q02: 1 } },
			},
		},
		{
			do: "preload",
			step: "q02",
			pending: "ahead",
			expect: {
				step: "q01",
				isLoadingStep: true,
				busy: ["ahead", "go", "load:q02"],
				fixture: { loads: { q02: 1 } },
			},
		},
		{ do: "release", gate: "load:q02" },
		{
			do: "await",
			pending: "go",
			expect: { step: "q02", banner: null, isLoadingStep: false, busy: [] },
		},
		{
			do: "await",
			pending: "ahead",
			expect: {
				step: "q02",
				statuses: { q01: "completed", q02: "active" },
				fixture: { loads: { q02: 1 }, waiting: [] },
			},
		},
	],
};

const jumpFarAhead: FiftyStepsWalkthrough = {
	id: "jump-far-ahead",
	title: "goTo forty steps ahead loads the target and nothing in between",
	steps: [
		{ do: "fill", data: answer("q01") },
		{
			do: "goTo",
			step: "q40",
			expect: {
				step: "q40",
				visibleFields: ["q40"],
				// A jump leaves its step "visited", not "completed".
				progress: 0,
				statuses: {
					q01: "visited",
					q02: "pristine",
					q39: "pristine",
					q40: "active",
					q41: "pristine",
				},
				fixture: { loads: { q40: 1 } },
				history: ["q01", "q40"],
				visited: ["q01", "q40"],
				events: ["leave:q01", "enter:q40"],
			},
		},
		{
			// The step it jumped to is validated like any other.
			do: "next",
			refused: true,
			expect: { step: "q40", errors: { q40: MESSAGES.required } },
		},
		{ do: "fill", data: answer("q40") },
		{
			do: "next",
			expect: {
				step: "q41",
				progress: percent(1, 46),
				statuses: { q40: "completed", q41: "active" },
				fixture: { loads: { q40: 1 } },
				history: ["q01", "q40", "q41"],
			},
		},
		// Back follows the path that was taken, not the order of the steps.
		{ do: "previous", expect: { step: "q40", history: ["q01", "q40"] } },
		{
			do: "previous",
			expect: {
				step: "q01",
				statuses: { q01: "active", q40: "completed", q41: "visited" },
				fixture: { loads: { q40: 1 } },
				history: ["q01"],
			},
		},
		{
			// From here Next is the next question again.
			do: "next",
			expect: { step: "q02", fixture: { loads: { q02: 1, q40: 1 } } },
		},
		{
			// An unanswered question does not let a jump through…
			do: "goTo",
			step: "q50",
			refused: true,
			expect: {
				step: "q02",
				errors: { q02: MESSAGES.required },
				statuses: { q02: "error", q50: "pristine" },
				banner: null,
				fixture: { loads: { q02: 1, q40: 1 } },
			},
		},
		{
			// …unless the jump says so.
			do: "goTo",
			step: "q50",
			options: { skipValidation: true },
			expect: {
				step: "q50",
				isLastStep: true,
				errors: [],
				statuses: { q02: "visited", q50: "active" },
				fixture: { loads: { q02: 1, q40: 1, q50: 1 } },
			},
		},
	],
};

const jumpToSkippedStep: FiftyStepsWalkthrough = {
	id: "jump-to-skipped-step",
	title: "goTo refuses a step its guard disables, unless the guard is skipped",
	steps: [
		{ do: "fill", data: answer("q01") },
		{
			do: "goTo",
			step: "q23",
			refused: true,
			expect: {
				step: "q01",
				banner: 'Step "q23" is not enabled',
				errors: [],
				statuses: { q01: "active", q23: "skipped" },
				// The refusal came before anything was fetched.
				fixture: { loads: {} },
				events: ["error:WizardNavigationError"],
			},
		},
		{
			do: "goTo",
			step: "q23",
			options: { skipGuards: true },
			expect: {
				step: "q23",
				banner: null,
				visibleFields: ["q23"],
				statuses: { q01: "visited", q22: "skipped", q23: "active" },
				fixture: { loads: { q23: 1 } },
				history: ["q01", "q23"],
			},
		},
		{ do: "fill", data: answer("q23") },
		{
			// Next skips the disabled steps that follow: q24 and q25.
			do: "next",
			expect: {
				step: "q26",
				// The guard of q23 still says no, so the step it just completed is
				// "skipped" again and does not count.
				statuses: {
					q22: "skipped",
					q23: "skipped",
					q24: "skipped",
					q25: "skipped",
					q26: "active",
				},
				progress: 0,
				fixture: { loads: { q23: 1, q26: 1 } },
				history: ["q01", "q23", "q26"],
			},
		},
		{
			// Back goes to the nearest step of the path that is still enabled.
			do: "previous",
			expect: { step: "q01", history: ["q01"] },
		},
	],
};

const skipLifecycleJump: FiftyStepsWalkthrough = {
	id: "skip-lifecycle-jump",
	title: "A jump that skips the lifecycle arrives on a step without its chunk",
	options: { failLoads: { q30: 3 } },
	steps: [
		{ do: "fill", data: answer("q01") },
		{
			do: "goTo",
			step: "q30",
			options: { skipLifecycle: true },
			expect: {
				step: "q30",
				visibleFields: ["q30"],
				statuses: { q01: "visited", q30: "active" },
				// No hooks, so nothing was fetched.
				fixture: { loads: {} },
				events: [],
			},
		},
		{
			// Next needs the rules of the step it is on. The chunk fails: that is
			// reported as what it is, not as invalid answers.
			do: "next",
			refused: true,
			expect: {
				step: "q30",
				banner: loadError("q30"),
				errors: [],
				statuses: { q30: "active" },
				isLoadingStep: false,
				fixture: { loads: { q30: 1 } },
				events: ["error:WizardStepLoadError"],
			},
		},
		{
			// validate() meets the same failure. It does not reject: the state
			// says that the step could not be validated, as the call does.
			do: "validate",
			expect: {
				step: "q30",
				banner: loadError("q30"),
				errors: { general: "Failed to load step" },
				isValid: false,
				statuses: { q30: "active" },
				fixture: { loads: { q30: 2 } },
			},
		},
		{
			// A broken chunk never traps the user: Back leaves the step, and the
			// failed attempt to fetch its `onLeave` is reported on the way.
			do: "previous",
			expect: {
				step: "q01",
				banner: loadError("q30"),
				statuses: { q01: "active", q30: "visited" },
				fixture: { loads: { q30: 3 } },
				history: ["q01"],
			},
		},
		{
			// The fourth request succeeds.
			do: "goTo",
			step: "q30",
			expect: {
				step: "q30",
				banner: null,
				fixture: { loads: { q30: 4 } },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "q30",
				errors: { q30: MESSAGES.required },
				fixture: { loads: { q30: 4 } },
			},
		},
	],
};

const preloadCurrentStep: FiftyStepsWalkthrough = {
	id: "preload-current-step",
	title: "A chunk that arrives for the step on screen takes effect at once",
	steps: [
		{ do: "fill", data: answer("q01") },
		{
			do: "goTo",
			step: "q34",
			options: { skipLifecycle: true },
			expect: { step: "q34", fixture: { loads: {} } },
		},
		{ do: "fill", data: { q34: "2027-03-01" } },
		{
			do: "preload",
			step: "q34",
			expect: {
				step: "q34",
				isLoadingStep: false,
				fixture: { loads: { q34: 1 } },
			},
		},
		{
			do: "validate",
			expect: {
				step: "q34",
				isValid: false,
				errors: { q34: MESSAGES.inTheFuture },
				banner: null,
				fixture: { loads: { q34: 1 } },
			},
		},
		{ do: "fill", data: answer("q34") },
		{ do: "validate", expect: { isValid: true, errors: [] } },
	],
};

const sharedLoadFails: FiftyStepsWalkthrough = {
	id: "shared-load-fails",
	title:
		"A failed request that validateAll and a navigation share is reported once",
	options: { hold: ["load:q02"], failLoads: { q02: 1 } },
	steps: [
		{ do: "reset", to: "answered", expect: { step: "q01", data: ANSWERS } },
		{
			do: "validateAll",
			pending: "check",
			expect: {
				step: "q01",
				isLoadingStep: false,
				busy: ["check", "load:q02"],
				fixture: { loads: once(LAZY_IDS) },
			},
		},
		{
			do: "next",
			pending: "go",
			expect: {
				step: "q01",
				isLoadingStep: true,
				busy: ["check", "go", "load:q02"],
				fixture: { loads: once(LAZY_IDS) },
			},
		},
		{ do: "release", gate: "load:q02" },
		{
			// The navigation that needed the chunk reports the failure…
			do: "await",
			pending: "go",
			refused: true,
			expect: {
				step: "q01",
				banner: loadError("q02"),
				isLoadingStep: false,
				busy: [],
				errors: [],
				statuses: { q01: "active", q02: "pristine" },
				fixture: { loads: once(LAZY_IDS) },
				events: ["error:WizardStepLoadError"],
			},
		},
		{
			// …and validateAll, which keeps quiet, counts the step as invalid.
			do: "await",
			pending: "check",
			expect: {
				step: "q01",
				banner: loadError("q02"),
				summary: {
					valid: false,
					invalidStepIds: ["q02"],
					firstInvalidStepId: "q02",
				},
				statuses: { q02: "pristine" },
			},
		},
		{
			// Neither of them cached the failure.
			do: "next",
			expect: {
				step: "q02",
				banner: null,
				fixture: { loads: { ...once(LAZY_IDS), q02: 2 } },
			},
		},
	],
};

// A validation belongs to the step it was started on. Here the validator of
// q30 answers a few microtasks after Back has moved the wizard to q01: what
// it found is written nowhere.
const leaveWhileValidating: FiftyStepsWalkthrough = {
	id: "leave-while-validating",
	title: "Leaving a step whose validation is waiting for the chunk",
	options: { hold: ["load:q30"] },
	steps: [
		{
			do: "goTo",
			step: "q30",
			options: { skipValidation: true, skipLifecycle: true },
			expect: { step: "q30", fixture: { loads: {} }, history: ["q01", "q30"] },
		},
		{
			// validate() needs the rules of the step: a foreground load, but not
			// a navigation.
			do: "validate",
			pending: "check",
			expect: {
				step: "q30",
				isLoadingStep: true,
				busy: ["check", "load:q30"],
				fixture: { loads: { q30: 1 } },
				isBusy: false,
				loading: {
					isValidating: true,
					isNavigating: false,
					isLoadingStep: true,
				},
			},
		},
		{
			// Back wants the chunk too, for the onLeave it may hold.
			do: "previous",
			pending: "back",
			expect: {
				step: "q30",
				isLoadingStep: true,
				busy: ["back", "check", "load:q30"],
				fixture: { loads: { q30: 1 } },
				isBusy: true,
			},
		},
		{ do: "release", gate: "load:q30" },
		{
			do: "await",
			pending: "back",
			expect: { step: "q01", busy: [], isLoadingStep: false },
		},
		{
			do: "await",
			pending: "check",
			expect: {
				step: "q01",
				// What the validation found belongs to the step that was left.
				isValid: true,
				errors: [],
				banner: null,
				statuses: { q01: "active", q30: "visited" },
				fixture: { loads: { q30: 1 } },
				loading: { isValidating: false, isLoadingStep: false },
			},
		},
		{
			// The step itself has lost nothing: its rules are loaded, and Next
			// on it finds what the abandoned validation had found.
			do: "goTo",
			step: "q30",
			options: { skipValidation: true },
			expect: { step: "q30", isValid: true, errors: [] },
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "q30",
				isValid: false,
				errors: ["q30"],
				fixture: { loads: { q30: 1 } },
			},
		},
	],
};

const validateEverything: FiftyStepsWalkthrough = {
	id: "validate-all",
	title:
		"validateAll fetches the chunk of every step that is asked, in the background",
	steps: [
		{ expect: { step: "q01", summary: null, fixture: { loads: {} } } },
		{
			do: "validateAll",
			expect: {
				step: "q01",
				summary: {
					valid: false,
					invalidStepIds: ASKED_BY_DEFAULT,
					firstInvalidStepId: "q01",
				},
				// A dry run: no spinner, no errors on screen, no status touched.
				isLoadingStep: false,
				banner: null,
				errors: [],
				statuses: { q01: "active", q02: "pristine", q22: "skipped" },
				// 41 chunks at once; the four skipped steps were left alone.
				fixture: { loads: once(LAZY_ASKED_BY_DEFAULT) },
			},
		},
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: { valid: false, firstInvalidStepId: "q01" },
				statuses: {
					q01: "error",
					q02: "error",
					q22: "skipped",
					q25: "skipped",
					q50: "error",
				},
				progress: 0,
				fixture: { loads: once(LAZY_ASKED_BY_DEFAULT) },
			},
		},
		{ do: "fill", data: answer("q01") },
		{
			// A second run takes the mark off the one question that is
			// answered now, and gives it back what it had: it is the step the
			// user is on. The 44 others keep theirs.
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ASKED_BY_DEFAULT.filter((id) => id !== "q01"),
					firstInvalidStepId: "q02",
				},
				statuses: {
					q01: "active",
					q02: "error",
					q22: "skipped",
					q50: "error",
				},
				progress: 0,
				// Nothing is fetched twice.
				fixture: { loads: once(LAZY_ASKED_BY_DEFAULT) },
			},
		},
		{
			do: "reset",
			to: "answered",
			expect: {
				step: "q01",
				statuses: { q01: "active", q02: "pristine", q22: "pristine" },
				// The loaded chunks outlive a reset.
				fixture: { loads: once(LAZY_ASKED_BY_DEFAULT) },
			},
		},
		{
			do: "validateAll",
			expect: {
				summary: { valid: true, invalidStepIds: [], firstInvalidStepId: null },
				// Question 21 now says "yes": the four missing chunks came too.
				fixture: { loads: once(LAZY_IDS) },
			},
		},
		{ do: "goTo", step: "q24" },
		{ do: "fill", data: { q24: "" } },
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				step: "q24",
				summary: {
					valid: false,
					invalidStepIds: ["q24"],
					firstInvalidStepId: "q24",
				},
				statuses: { q01: "visited", q23: "pristine", q24: "error" },
				fixture: { loads: once(LAZY_IDS) },
			},
		},
		{ do: "fill", data: answer("q24") },
		{
			// Answered again: the next run takes the mark off, and the
			// question is the active one as before.
			do: "validateAll",
			updateStatuses: true,
			expect: {
				step: "q24",
				summary: { valid: true, invalidStepIds: [], firstInvalidStepId: null },
				statuses: { q01: "visited", q23: "pristine", q24: "active" },
				isValid: true,
				errors: [],
			},
		},
	],
};

const validateAllFailedChunk: FiftyStepsWalkthrough = {
	id: "validate-all-failed-chunk",
	title:
		"validateAll counts a step whose chunk failed as invalid and tells nobody",
	options: { failLoads: { q30: 1 } },
	steps: [
		{ do: "reset", to: "answered", expect: { step: "q01", data: ANSWERS } },
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["q30"],
					firstInvalidStepId: "q30",
				},
				banner: null,
				isLoadingStep: false,
				// The mark is all anybody is told.
				statuses: { q01: "active", q29: "pristine", q30: "error" },
				fixture: { loads: once(LAZY_IDS) },
			},
		},
		{
			// The second run fetches the chunk again, finds the answer valid
			// and takes the mark off: the question is one nobody has been on.
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: { valid: true, invalidStepIds: [] },
				banner: null,
				statuses: { q01: "active", q29: "pristine", q30: "pristine" },
				fixture: { loads: { ...once(LAZY_IDS), q30: 2 } },
			},
		},
	],
};

const validateAllWhileLoading: FiftyStepsWalkthrough = {
	id: "validate-all-while-loading",
	title: "validateAll waits for a slow chunk without blocking the wizard",
	options: { hold: ["load:q30"] },
	steps: [
		{
			do: "validateAll",
			pending: "check",
			expect: {
				step: "q01",
				summary: null,
				// Background loads: neither the spinner nor the busy lock.
				isLoadingStep: false,
				busy: ["check", "load:q30"],
				fixture: { waiting: ["load:q30"] },
				isBusy: false,
				loading: {
					isValidating: true,
					isNavigating: false,
					isLoadingStep: false,
				},
			},
		},
		{
			// The user goes on answering meanwhile.
			do: "fill",
			data: answer("q01"),
			expect: { busy: ["check", "load:q30"], data: answer("q01") },
		},
		{
			do: "next",
			expect: {
				step: "q02",
				busy: ["check", "load:q30"],
				statuses: { q01: "completed", q02: "active" },
			},
		},
		{ do: "release", gate: "load:q30" },
		{
			do: "await",
			pending: "check",
			expect: {
				step: "q02",
				// The validators ran once every chunk was there, on the answers
				// of that moment: question 1 is answered.
				summary: {
					valid: false,
					invalidStepIds: ASKED_BY_DEFAULT.filter((id) => id !== "q01"),
					firstInvalidStepId: "q02",
				},
				fixture: { loads: once(LAZY_ASKED_BY_DEFAULT), waiting: [] },
				loading: { isValidating: false },
			},
		},
	],
};

const validateAllJoinsNavigation: FiftyStepsWalkthrough = {
	id: "validate-all-joins-navigation",
	title:
		"validateAll and a navigation that need the same chunk share one request",
	options: { hold: ["load:q02"] },
	steps: [
		{ do: "fill", data: answer("q01") },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "q01",
				isLoadingStep: true,
				busy: ["go", "load:q02"],
				fixture: { loads: { q02: 1 } },
			},
		},
		{
			do: "validateAll",
			pending: "check",
			expect: {
				step: "q01",
				// The spinner is the navigation's. Every other chunk has arrived.
				isLoadingStep: true,
				busy: ["check", "go", "load:q02"],
				fixture: { loads: once(LAZY_ASKED_BY_DEFAULT), waiting: ["load:q02"] },
				loading: { isValidating: true, isNavigating: true },
			},
		},
		{ do: "release", gate: "load:q02" },
		{
			do: "await",
			pending: "go",
			expect: {
				step: "q02",
				isLoadingStep: false,
				busy: [],
				statuses: { q01: "completed", q02: "active" },
				fixture: { loads: once(LAZY_ASKED_BY_DEFAULT) },
			},
		},
		{
			do: "await",
			pending: "check",
			expect: {
				step: "q02",
				summary: {
					valid: false,
					invalidStepIds: ASKED_BY_DEFAULT.filter((id) => id !== "q01"),
					firstInvalidStepId: "q02",
				},
				// The dry run left the step it found invalid alone.
				errors: [],
				statuses: { q02: "active" },
				loading: { isValidating: false, isNavigating: false },
			},
		},
	],
};

const personalDataBranch: FiftyStepsWalkthrough = {
	id: "personal-data-branch",
	title: "Four of the fifty steps are asked only after a yes to question 21",
	steps: [
		{ do: "fill", data: answer("q01") },
		{
			do: "goTo",
			step: "q21",
			expect: {
				step: "q21",
				statuses: { q22: "skipped", q25: "skipped" },
				// A step that is not lazy: nothing to fetch.
				fixture: { loads: {} },
				navigation: { availableSteps: ASKED_BY_DEFAULT },
			},
		},
		{ do: "fill", data: { q21: "no" } },
		{
			do: "next",
			expect: {
				step: "q26",
				progress: percent(1, 46),
				statuses: {
					q21: "completed",
					q22: "skipped",
					q25: "skipped",
					q26: "active",
				},
				// The chunks of the skipped steps stay on the server.
				fixture: { loads: { q26: 1 } },
				history: ["q01", "q21", "q26"],
			},
		},
		{ do: "previous", expect: { step: "q21" } },
		{
			do: "fill",
			data: { q21: "yes" },
			// The statuses and the progress follow a function guard only when
			// the wizard navigates. A binding's list of available steps is
			// computed anew after every change.
			expect: {
				statuses: { q22: "skipped" },
				progress: percent(1, 46),
				navigation: { availableSteps: [...QUESTION_IDS] },
			},
		},
		{
			do: "next",
			expect: {
				step: "q22",
				// All fifty are asked now.
				progress: percent(1, 50),
				statuses: {
					q21: "completed",
					q22: "active",
					q23: "pristine",
					q25: "pristine",
					q26: "visited",
				},
				fixture: { loads: { q22: 1, q26: 1 } },
			},
		},
		...answerAndMoveOn(22, 4),
		{
			expect: {
				step: "q26",
				progress: percent(5, 50),
				fixture: { loads: once(range(22, 26)) },
			},
		},
	],
};

const finishTooEarly: FiftyStepsWalkthrough = {
	id: "finish-too-early",
	title:
		"Finish on the last step of an unfinished questionnaire is refused, twice",
	options: { failLoads: { q50: 1 } },
	steps: [
		{ do: "fill", data: answer("q01") },
		{
			do: "goTo",
			step: "q50",
			options: { skipLifecycle: true },
			expect: { step: "q50", isLastStep: true, fixture: { loads: {} } },
		},
		{ do: "fill", data: answer("q50") },
		{
			// Finish calls submit(), which needs the chunk of the step first.
			do: "next",
			refused: true,
			expect: {
				step: "q50",
				completed: false,
				banner: loadError("q50"),
				errors: [],
				statuses: { q50: "active" },
				fixture: { loads: { q50: 1 }, signedBy: [], submitted: 0 },
				events: ["error:WizardStepLoadError"],
				loading: { isSubmitting: false, isLoadingStep: false },
			},
		},
		{
			// The chunk arrives and its onSubmit runs. Then the service counts:
			// 46 questions are asked and two are answered.
			do: "next",
			refused: true,
			expect: {
				step: "q50",
				completed: false,
				banner: incompleteError(44),
				errors: [],
				fixture: { loads: { q50: 2 }, signedBy: [ANSWERS.q50], submitted: 0 },
				events: ["submit:q50", "error:Error"],
			},
		},
		{
			// Where to go: the first step validateAll finds invalid.
			do: "validateAll",
			expect: {
				summary: {
					valid: false,
					firstInvalidStepId: "q02",
					invalidStepIds: ASKED_BY_DEFAULT.filter(
						(id) => id !== "q01" && id !== "q50",
					),
				},
			},
		},
		{
			do: "goTo",
			step: "q02",
			expect: {
				step: "q02",
				banner: null,
				statuses: { q50: "visited", q02: "active" },
				history: ["q01", "q50", "q02"],
			},
		},
	],
};

const resetKeepsChunks: FiftyStepsWalkthrough = {
	id: "reset-keeps-chunks",
	title: "reset and cancel start over without fetching a chunk again",
	steps: [
		{ do: "fill", data: answer("q01") },
		{ do: "next", expect: { step: "q02", fixture: { loads: { q02: 1 } } } },
		{ do: "fill", data: answer("q02") },
		{
			do: "next",
			expect: { step: "q03", fixture: { loads: once(range(2, 3)) } },
		},
		{
			do: "reset",
			expect: {
				step: "q01",
				data: BLANK,
				progress: 0,
				statuses: { q01: "active", q02: "pristine", q03: "pristine" },
				fixture: { loads: once(range(2, 3)) },
				history: ["q01"],
			},
		},
		{ do: "fill", data: answer("q01") },
		{
			do: "next",
			expect: { step: "q02", fixture: { loads: once(range(2, 3)) } },
		},
		{
			// The rules are still the loaded ones.
			do: "next",
			refused: true,
			expect: { step: "q02", errors: { q02: MESSAGES.required } },
		},
		{
			do: "cancel",
			expect: { step: "q01", data: BLANK, errors: [], history: ["q01"] },
		},
		{ do: "fill", data: answer("q01") },
		{
			do: "next",
			expect: { step: "q02", fixture: { loads: once(range(2, 3)) } },
		},
	],
};

// FINDING-3. The reset supersedes the navigation that was waiting for a
// chunk. The machine lets the abandoned call resolve; a binding must report
// a move that was not made, and reports `true`.
const supersededReportedAsMoved: KnownIssue = {
	finding:
		"FINDING-3: a binding's navigation resolves true after a reset superseded it",
	environments: ["dom"],
	observed: { result: "ok" },
};

const resetWhileLoading: FiftyStepsWalkthrough = {
	id: "reset-while-loading",
	title:
		"A reset while a chunk is on its way drops the navigation and keeps the chunk",
	options: { hold: ["load:q02"] },
	steps: [
		{ do: "fill", data: answer("q01") },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "q01",
				isLoadingStep: true,
				busy: ["go", "load:q02"],
				fixture: { loads: { q02: 1 } },
			},
		},
		{
			do: "reset",
			expect: {
				step: "q01",
				data: BLANK,
				// The spinner belongs to the navigation that is gone.
				isLoadingStep: false,
				banner: null,
				busy: ["go", "load:q02"],
				loading: { isNavigating: false, isLoadingStep: false },
			},
		},
		{ do: "release", gate: "load:q02" },
		{
			do: "await",
			pending: "go",
			dropped: true,
			expect: {
				step: "q01",
				completed: false,
				banner: null,
				isLoadingStep: false,
				data: BLANK,
				statuses: { q01: "active", q02: "pristine" },
				fixture: { loads: { q02: 1 } },
			},
			knownIssue: supersededReportedAsMoved,
		},
		{ do: "fill", data: answer("q01") },
		{
			// The chunk arrived for nobody, and is there for the next visit.
			do: "next",
			expect: { step: "q02", fixture: { loads: { q02: 1 } } },
		},
	],
};

export const fiftyStepsWalkthroughs: FiftyStepsWalkthrough[] = [
	firstSection,
	allFifty,
	loadingIndicator,
	sharedLoad,
	sharedLoadFails,
	failedChunk,
	preloadAhead,
	preloadJoinedByNavigation,
	preloadAndNavigationFailTogether,
	navigationJoinedByPreload,
	jumpFarAhead,
	jumpToSkippedStep,
	skipLifecycleJump,
	preloadCurrentStep,
	leaveWhileValidating,
	validateEverything,
	validateAllFailedChunk,
	validateAllWhileLoading,
	validateAllJoinsNavigation,
	personalDataBranch,
	finishTooEarly,
	resetKeepsChunks,
	resetWhileLoading,
];
