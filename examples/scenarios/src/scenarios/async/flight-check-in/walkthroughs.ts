import type { KnownIssue, Walkthrough, WalkthroughStep } from "../../../types";
import { LOOKUP_TIMEOUT, SEATS, SESSION_EXPIRED, TAKEN_SEAT } from "./airline";
import {
	type CheckInData,
	type CheckInOptions,
	initialCheckInData,
} from "./types";

type CheckInWalkthrough = Walkthrough<CheckInData, CheckInOptions>;
type CheckInStep = WalkthroughStep<CheckInData>;

const REFERENCE = "QK7M2P";
const OTHER_REFERENCE = "H4T9XZ";
/** Well-formed, and no booking has it. */
const UNKNOWN_REFERENCE = "ZZ0000";

const booking: Partial<CheckInData> = {
	bookingRef: REFERENCE,
	lastName: "Lovelace",
};
const passport: Partial<CheckInData> = {
	passportNumber: "533401372",
	passportCountry: "GB",
};

const NOT_FOUND =
	"We could not find this booking. Check the reference and the last name.";
const SEAT_TAKEN = `Seat ${TAKEN_SEAT} has just been taken. Choose another one.`;

/** Every status of a check-in that has just been started (or started over). */
const untouched = {
	booking: "active",
	passengers: "pristine",
	seats: "pristine",
	baggage: "pristine",
	"boarding-pass": "pristine",
} as const;

// The way to each step, with every answer the steps before it need.
const toPassengers: CheckInStep[] = [
	{ do: "fill", data: booking },
	{ do: "next", expect: { step: "passengers" } },
];
const toSeats: CheckInStep[] = [
	...toPassengers,
	{ do: "fill", data: passport },
	{ do: "next", expect: { step: "seats", options: { seat: SEATS } } },
];
const toBaggage: CheckInStep[] = [
	...toSeats,
	{ do: "fill", data: { seat: "12A" } },
	{ do: "next", expect: { step: "baggage" } },
];
const toBoardingPass: CheckInStep[] = [
	...toBaggage,
	{ do: "fill", data: { checkedBags: 1, noDangerousGoods: true } },
	{ do: "next", expect: { step: "boarding-pass", isLastStep: true } },
	{ do: "fill", data: { delivery: "wallet" } },
];

// FINDING-3. A reset or a cancel supersedes the operation that was in
// flight. The machine lets the abandoned call resolve; a binding must report
// it as a move that was not made, and reports `true`.
const supersededReportedAsMoved: KnownIssue = {
	finding:
		"FINDING-3: a binding's navigation resolves true after a reset superseded it",
	environments: ["dom"],
	observed: { result: "ok" },
};

// FINDING-22. The request of a superseded operation fails after the reset.
// A superseded operation is a silent no-op, and its error belongs to a
// session that is over. The machine reports it all the same: through
// `onError`, and by rejecting. A binding resolves `false` then, which is
// what it owes a dropped move, so only the banner gives it away there: one
// bug, one marker per environment.
const STALE_ERROR_REPORTED =
	"FINDING-22: a superseded operation reports the error of the request it abandoned";
const staleErrorReported: KnownIssue[] = [
	{
		finding: STALE_ERROR_REPORTED,
		environments: ["machine"],
		observed: { result: "refused", banner: SESSION_EXPIRED },
	},
	{
		finding: STALE_ERROR_REPORTED,
		environments: ["dom"],
		observed: { banner: SESSION_EXPIRED },
	},
];

// FINDING-7. validate() commits its result to whatever step is current
// when the validator answers.
const validationLandsOnAnotherStep: KnownIssue = {
	finding:
		"FINDING-7: a validation that ends after the wizard has moved on writes its result onto the new step",
	observed: { isValid: false, errors: { seat: SEAT_TAKEN } },
};

const checkIn: CheckInWalkthrough = {
	id: "check-in",
	title: "Checks in, picks a seat and gets the boarding pass",
	steps: [
		{
			expect: {
				step: "booking",
				completed: false,
				isLastStep: false,
				progress: 0,
				statuses: untouched,
				visibleFields: ["bookingRef", "lastName"],
				fixture: { session: 1, lookups: [], issued: [] },
			},
		},
		// The airline does not mind the case.
		{ do: "fill", data: { bookingRef: "qk7m2p", lastName: "Lovelace" } },
		{
			do: "next",
			expect: {
				step: "passengers",
				progress: 20,
				fixture: { lookups: [REFERENCE] },
				events: ["leave:booking", "enter:passengers"],
			},
		},
		{ do: "fill", data: passport },
		{
			do: "next",
			expect: {
				step: "seats",
				progress: 40,
				// Loaded by the step's onEnter, and there when the step is shown.
				options: { seat: SEATS },
				data: { seat: "" },
				fixture: { documents: ["533401372"] },
				events: ["leave:passengers", "enter:seats"],
			},
		},
		{ do: "fill", data: { seat: "12F" } },
		{
			do: "next",
			expect: {
				step: "baggage",
				progress: 60,
				fixture: { seatChecks: 1, heldSeats: ["12F"] },
				events: ["submit:seats", "leave:seats", "enter:baggage"],
			},
		},
		{ do: "fill", data: { checkedBags: 2, noDangerousGoods: true } },
		{
			do: "next",
			expect: {
				step: "boarding-pass",
				progress: 80,
				isLastStep: true,
				visibleFields: ["delivery"],
			},
		},
		{
			do: "fill",
			data: { delivery: "email" },
			expect: { visibleFields: ["delivery", "email"] },
		},
		{ do: "fill", data: { email: "ada@example.com" } },
		{
			do: "next",
			expect: {
				step: "boarding-pass",
				completed: true,
				progress: 100,
				banner: null,
				statuses: {
					booking: "completed",
					passengers: "completed",
					seats: "completed",
					baggage: "completed",
					"boarding-pass": "completed",
				},
				fixture: {
					session: 1,
					issued: [`${REFERENCE} 12F`],
					heldSeats: ["12F"],
					releases: 0,
				},
				events: ["complete"],
			},
		},
	],
};

const bookingNotFound: CheckInWalkthrough = {
	id: "booking-not-found",
	title: "The booking step refuses what the airline does not know",
	steps: [
		{
			// A reference that cannot exist costs no request.
			do: "next",
			refused: true,
			expect: {
				step: "booking",
				errors: {
					bookingRef: "Enter the 6-character booking reference",
					lastName: "Enter the last name on the booking",
				},
				statuses: { booking: "error" },
				banner: null,
				fixture: { lookups: [] },
			},
		},
		{ do: "fill", data: { bookingRef: "QK7", lastName: "Lovelace" } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: { bookingRef: "Enter the 6-character booking reference" },
				fixture: { lookups: [] },
			},
		},
		{ do: "fill", data: { bookingRef: UNKNOWN_REFERENCE } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "booking",
				errors: { bookingRef: NOT_FOUND },
				banner: null,
				fixture: { lookups: [UNKNOWN_REFERENCE] },
			},
		},
		// The right reference under another name is not a booking either.
		{ do: "fill", data: { bookingRef: REFERENCE, lastName: "Hopper" } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: { bookingRef: NOT_FOUND },
				statuses: { booking: "error" },
				fixture: { lookups: [UNKNOWN_REFERENCE, REFERENCE] },
			},
		},
		{ do: "fill", data: { lastName: "Lovelace" } },
		{
			do: "next",
			expect: {
				step: "passengers",
				errors: [],
				statuses: { booking: "completed" },
			},
		},
	],
};

const stepValidation: CheckInWalkthrough = {
	id: "step-validation",
	title: "A seat that was taken meanwhile, too many bags, no delivery",
	steps: [
		...toPassengers,
		{
			do: "next",
			refused: true,
			expect: {
				step: "passengers",
				errors: {
					passportNumber: "Enter the passport number",
					passportCountry: "Choose the country that issued the passport",
				},
				// The step was not left: nothing was stored.
				fixture: { documents: [] },
			},
		},
		{ do: "fill", data: passport },
		{ do: "next", expect: { step: "seats", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "seats",
				errors: { seat: "Choose a seat" },
				fixture: { seatChecks: 0 },
			},
		},
		{ do: "fill", data: { seat: TAKEN_SEAT } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "seats",
				errors: { seat: SEAT_TAKEN },
				statuses: { seats: "error" },
				// Checked, and not held.
				fixture: { seatChecks: 1, heldSeats: [] },
				events: ["error:WizardValidationError"],
			},
		},
		{ do: "fill", data: { seat: "21D" } },
		{
			do: "next",
			expect: {
				step: "baggage",
				fixture: { seatChecks: 2, heldSeats: ["21D"] },
			},
		},
		{ do: "fill", data: { checkedBags: 4 } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					checkedBags: "You can check in up to 3 bags",
					noDangerousGoods: "Confirm that your bags hold no dangerous goods",
				},
			},
		},
		{ do: "fill", data: { checkedBags: null, noDangerousGoods: true } },
		{
			do: "next",
			refused: true,
			expect: { errors: { checkedBags: "Enter the number of bags, or 0" } },
		},
		{ do: "fill", data: { checkedBags: 0 } },
		{ do: "next", expect: { step: "boarding-pass", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: {
				completed: false,
				errors: { delivery: "Choose how to get your boarding pass" },
			},
		},
		{ do: "fill", data: { delivery: "email" } },
		{
			do: "next",
			refused: true,
			expect: {
				completed: false,
				errors: { email: "Enter the email address for the boarding pass" },
				fixture: { issued: [] },
			},
		},
		{
			do: "fill",
			data: { delivery: "wallet" },
			expect: { visibleFields: ["delivery"] },
		},
		{
			do: "next",
			expect: {
				completed: true,
				errors: [],
				fixture: { issued: [`${REFERENCE} 21D`] },
			},
		},
	],
};

const lookupTimeout: CheckInWalkthrough = {
	id: "lookup-timeout",
	title: "The booking system times out once; the second attempt goes through",
	options: { lookupTimeouts: 1 },
	steps: [
		{ do: "fill", data: booking },
		{
			// A validator that throws is not a validator that says "invalid":
			// its error is reported once, as an error, and the step is marked.
			// No validation error is written, and `isValid` stays as it was.
			do: "next",
			refused: true,
			expect: {
				step: "booking",
				banner: LOOKUP_TIMEOUT,
				errors: [],
				isValid: true,
				statuses: { booking: "error" },
				fixture: { lookups: [REFERENCE] },
				events: ["error:Error"],
			},
		},
		{
			do: "next",
			expect: {
				step: "passengers",
				banner: null,
				errors: [],
				statuses: { booking: "completed" },
				fixture: { lookups: [REFERENCE, REFERENCE] },
			},
		},
	],
};

const busyDuringLookup: CheckInWalkthrough = {
	id: "busy-during-lookup",
	title: "While the booking is looked up, every other move is refused",
	options: { hold: [`lookup:${REFERENCE}`] },
	steps: [
		{ do: "fill", data: booking },
		{
			do: "next",
			pending: "lookup",
			expect: {
				step: "booking",
				banner: null,
				busy: ["lookup", "validate:booking"],
				fixture: { lookups: [REFERENCE], waiting: [`lookup:${REFERENCE}`] },
				isBusy: true,
				// A validation inside a navigation is a navigation.
				loading: {
					isNavigating: true,
					isValidating: false,
					isSubmitting: false,
					isLoadingStep: false,
				},
			},
		},
		{
			// The double click: refused at once, with no error, and no second
			// request.
			do: "next",
			refused: true,
			expect: {
				step: "booking",
				banner: null,
				busy: ["lookup", "validate:booking"],
				fixture: { lookups: [REFERENCE] },
				loading: { isNavigating: true },
			},
		},
		{
			do: "goTo",
			step: "passengers",
			options: { skipValidation: true, skipGuards: true, skipLifecycle: true },
			refused: true,
			expect: {
				step: "booking",
				banner: null,
				busy: ["lookup", "validate:booking"],
			},
		},
		{
			// On an idle first step Back is refused with "No previous step
			// available". Here it does not get that far.
			do: "previous",
			refused: true,
			expect: {
				step: "booking",
				banner: null,
				busy: ["lookup", "validate:booking"],
				loading: { isNavigating: true },
			},
		},
		{ do: "release", gate: `lookup:${REFERENCE}` },
		{
			do: "await",
			pending: "lookup",
			expect: {
				step: "passengers",
				banner: null,
				statuses: { booking: "completed", passengers: "active" },
				fixture: { lookups: [REFERENCE] },
				isBusy: false,
				loading: { isNavigating: false },
			},
		},
	],
};

const sessionTimeoutDuringLookup: CheckInWalkthrough = {
	id: "session-timeout-during-lookup",
	title: "The session times out while the booking is looked up",
	options: { hold: [`lookup:${REFERENCE}`] },
	steps: [
		{ do: "fill", data: booking },
		{
			do: "next",
			pending: "lookup",
			expect: {
				step: "booking",
				busy: ["lookup", "validate:booking"],
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			// The idle timer of the application fires and calls reset(). The
			// wizard is new; the lookup of the old session is still on its way.
			do: "reset",
			expect: {
				step: "booking",
				banner: null,
				errors: [],
				data: initialCheckInData,
				statuses: untouched,
				busy: ["lookup", "validate:booking"],
				fixture: { session: 2, lookups: [REFERENCE] },
				events: ["reset", "enter:booking"],
				// The machine stays busy until the abandoned call returns, and a
				// binding has forced its flags off (FINDING-35, asserted as it is).
				isBusy: true,
				loading: { isNavigating: false, isValidating: false },
			},
		},
		{ do: "fill", data: { bookingRef: OTHER_REFERENCE, lastName: "Hoper" } },
		{
			// So the new session cannot move: refused as "another navigation is
			// in flight", with no error and no request, on a wizard that shows
			// no sign of being busy (FINDING-35, asserted as it is: the step
			// becomes a plain `next` when the reset releases the lock).
			do: "next",
			refused: true,
			expect: {
				step: "booking",
				banner: null,
				errors: [],
				statuses: { booking: "active" },
				busy: ["lookup", "validate:booking"],
				fixture: { lookups: [REFERENCE] },
				loading: { isNavigating: false },
			},
		},
		{
			// validate() is not a navigation and is not held up: the new session
			// is validated while the old lookup is still running.
			do: "validate",
			expect: {
				step: "booking",
				errors: { bookingRef: NOT_FOUND },
				isValid: false,
				statuses: { booking: "active" },
				busy: ["lookup", "validate:booking"],
				fixture: { lookups: [REFERENCE, OTHER_REFERENCE] },
			},
		},
		{ do: "fill", data: { lastName: "Hopper" } },
		{
			do: "validate",
			expect: {
				errors: [],
				isValid: true,
				busy: ["lookup", "validate:booking"],
				fixture: { lookups: [REFERENCE, OTHER_REFERENCE, OTHER_REFERENCE] },
			},
		},
		{ do: "release", gate: `lookup:${REFERENCE}` },
		{
			// The old lookup found its booking. That is no reason for the new
			// session to move.
			do: "await",
			pending: "lookup",
			dropped: true,
			expect: {
				step: "booking",
				completed: false,
				banner: null,
				errors: [],
				isValid: true,
				data: { bookingRef: OTHER_REFERENCE, lastName: "Hopper" },
				statuses: untouched,
				history: ["booking"],
				visited: ["booking"],
				events: [],
				isBusy: false,
				loading: { isNavigating: false },
			},
			knownIssue: supersededReportedAsMoved,
		},
		{
			do: "next",
			expect: {
				step: "passengers",
				statuses: { booking: "completed" },
				fixture: {
					session: 2,
					lookups: [
						REFERENCE,
						OTHER_REFERENCE,
						OTHER_REFERENCE,
						OTHER_REFERENCE,
					],
				},
			},
		},
	],
};

const staleAnswersDoNotLeak: CheckInWalkthrough = {
	id: "stale-answers-do-not-leak",
	title: "The answer to a lookup of the old session changes nothing",
	options: { hold: [`lookup:${UNKNOWN_REFERENCE}`] },
	steps: [
		{ do: "fill", data: { bookingRef: UNKNOWN_REFERENCE, lastName: "Nobody" } },
		{
			do: "next",
			pending: "lookup",
			expect: { step: "booking", busy: ["lookup", "validate:booking"] },
		},
		{
			do: "reset",
			expect: {
				step: "booking",
				data: initialCheckInData,
				busy: ["lookup", "validate:booking"],
			},
		},
		{ do: "release", gate: `lookup:${UNKNOWN_REFERENCE}` },
		{
			// "Not found" was the answer. The new session has no error, and its
			// step is not marked.
			do: "await",
			pending: "lookup",
			dropped: true,
			expect: {
				step: "booking",
				banner: null,
				errors: [],
				isValid: true,
				statuses: untouched,
				data: initialCheckInData,
				events: ["reset", "enter:booking"],
			},
			knownIssue: supersededReportedAsMoved,
		},
		// The same with validate() on its own.
		{ do: "hold", gate: `lookup:${UNKNOWN_REFERENCE}` },
		{ do: "fill", data: { bookingRef: UNKNOWN_REFERENCE, lastName: "Nobody" } },
		{
			do: "validate",
			pending: "checking",
			expect: {
				step: "booking",
				busy: ["checking", "validate:booking"],
				// Not a navigation: the machine is free.
				isBusy: false,
				loading: { isValidating: true, isNavigating: false },
			},
		},
		{
			do: "reset",
			expect: {
				step: "booking",
				data: initialCheckInData,
				busy: ["checking", "validate:booking"],
				loading: { isValidating: false },
			},
		},
		{ do: "release", gate: `lookup:${UNKNOWN_REFERENCE}` },
		{
			// A superseded validate() resolves, and writes nothing.
			do: "await",
			pending: "checking",
			expect: {
				step: "booking",
				banner: null,
				errors: [],
				isValid: true,
				statuses: untouched,
				fixture: { session: 3 },
			},
		},
	],
};

const expiredSessionLookup: CheckInWalkthrough = {
	id: "expired-session-lookup",
	title: "A lookup that fails because its session is over is not reported",
	options: { rejectStaleRequests: true, hold: [`lookup:${REFERENCE}`] },
	steps: [
		{ do: "fill", data: booking },
		{
			do: "next",
			pending: "lookup",
			expect: { step: "booking", busy: ["lookup", "validate:booking"] },
		},
		{
			do: "reset",
			expect: {
				step: "booking",
				busy: ["lookup", "validate:booking"],
				fixture: { session: 2 },
			},
		},
		{ do: "release", gate: `lookup:${REFERENCE}` },
		{
			// The validator of the abandoned navigation throws. Nobody hears of
			// it: no banner, no error on the step.
			do: "await",
			pending: "lookup",
			dropped: true,
			expect: {
				step: "booking",
				banner: null,
				errors: [],
				isValid: true,
				statuses: untouched,
				events: ["reset", "enter:booking"],
			},
			knownIssue: supersededReportedAsMoved,
		},
		// In a session of its own the same request is answered.
		{ do: "fill", data: booking },
		{ do: "next", expect: { step: "passengers", banner: null } },
	],
};

/**
 * The same as `expired-session-lookup` for every hook of a navigation: the
 * session ends while the hook's request is on its way, and the request
 * fails. The bug shows differently headless and in a runner, so the marked
 * steps carry one marker per environment (see `staleErrorReported`).
 */
function expiredSessionHooks(): CheckInWalkthrough {
	/** A reset during the pending `next`, then the late failure. */
	const timeout = (
		gate: string,
		name: string,
		hook: string,
		// While a step is being entered, headless and a runner disagree on the
		// current step: not asserted then.
		step?: string,
	): CheckInStep[] => [
		{ do: "hold", gate },
		{
			do: "next",
			pending: name,
			expect: step ? { step, busy: [name, hook] } : { busy: [name, hook] },
		},
		{
			do: "reset",
			expect: {
				step: "booking",
				banner: null,
				data: initialCheckInData,
				busy: [name, hook],
			},
		},
		{ do: "release", gate },
		{
			do: "await",
			pending: name,
			dropped: true,
			expect: {
				step: "booking",
				completed: false,
				banner: null,
				errors: [],
				data: initialCheckInData,
				statuses: untouched,
			},
			knownIssue: staleErrorReported,
		},
	];

	return {
		id: "expired-session-hooks",
		title: "A hook that fails because its session is over is not reported",
		options: { rejectStaleRequests: true },
		steps: [
			// onLeave: the travel document is being stored.
			...toPassengers,
			{ do: "fill", data: passport },
			...timeout("documents", "storing", "onLeave:passengers", "passengers"),
			// onEnter: the seat map is being loaded.
			...toPassengers,
			{ do: "fill", data: passport },
			...timeout("seat-map", "opening", "onEnter:seats"),
			// onSubmit: the seat is being held.
			...toSeats,
			{ do: "fill", data: { seat: "12A" } },
			...timeout("seat-hold", "holding", "onSubmit:seats", "seats"),
			// onComplete: the boarding pass is being issued.
			...toBoardingPass,
			...timeout("issue", "issuing", "onComplete", "boarding-pass"),
			{
				// Nothing of the four requests that failed was recorded. The three
				// documents and the seat belong to the sessions that got further.
				expect: {
					step: "booking",
					fixture: {
						session: 5,
						documents: ["533401372", "533401372", "533401372"],
						heldSeats: ["12A"],
						issued: [],
					},
				},
			},
			// A session that is left alone still works.
			...toBoardingPass,
			{
				do: "next",
				expect: {
					completed: true,
					banner: null,
					fixture: { issued: [`${REFERENCE} 12A`] },
				},
			},
		],
	};
}

const resetWhileStoringDocument: CheckInWalkthrough = {
	id: "reset-while-storing-document",
	title: "A reset during onLeave: the step is not left",
	options: { hold: ["documents"] },
	steps: [
		...toPassengers,
		{ do: "fill", data: passport },
		{
			do: "next",
			pending: "storing",
			expect: {
				step: "passengers",
				busy: ["storing", "onLeave:passengers"],
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			do: "goTo",
			step: "booking",
			refused: true,
			expect: {
				step: "passengers",
				banner: null,
				busy: ["storing", "onLeave:passengers"],
			},
		},
		{
			do: "reset",
			expect: {
				step: "booking",
				data: initialCheckInData,
				busy: ["storing", "onLeave:passengers"],
				isBusy: true,
				loading: { isNavigating: false },
			},
		},
		{ do: "release", gate: "documents" },
		{
			do: "await",
			pending: "storing",
			dropped: true,
			expect: {
				step: "booking",
				banner: null,
				errors: [],
				data: initialCheckInData,
				statuses: untouched,
				history: ["booking"],
				// No "leave:passengers", no "enter:seats". The airline has the
				// document all the same: the request was answered.
				events: ["reset", "enter:booking"],
				fixture: { documents: ["533401372"], session: 2 },
				isBusy: false,
			},
			knownIssue: supersededReportedAsMoved,
		},
	],
};

const resetWhileLoadingSeats: CheckInWalkthrough = {
	id: "reset-while-loading-seats",
	title: "A reset during onEnter: the step is not entered",
	options: { hold: ["seat-map"] },
	steps: [
		...toPassengers,
		{ do: "fill", data: passport },
		{
			// No `step` here: the machine is on the seat step already, and a
			// runner is told when the step has been entered.
			do: "next",
			pending: "opening",
			expect: {
				busy: ["opening", "onEnter:seats"],
				fixture: { documents: ["533401372"], waiting: ["seat-map"] },
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			do: "previous",
			refused: true,
			expect: { banner: null, busy: ["opening", "onEnter:seats"] },
		},
		{
			do: "reset",
			expect: {
				step: "booking",
				data: initialCheckInData,
				statuses: untouched,
				busy: ["opening", "onEnter:seats"],
				loading: { isNavigating: false },
			},
		},
		{ do: "release", gate: "seat-map" },
		{
			do: "await",
			pending: "opening",
			dropped: true,
			expect: {
				step: "booking",
				banner: null,
				data: initialCheckInData,
				statuses: untouched,
				history: ["booking"],
				visited: ["booking"],
				// No "enter:seats".
				events: ["reset", "enter:booking"],
				isBusy: false,
			},
			knownIssue: supersededReportedAsMoved,
		},
		// The seat map of the old session was not kept: the new one loads its
		// own when it gets there.
		...toSeats,
	],
};

const resetWhileHoldingSeat: CheckInWalkthrough = {
	id: "reset-while-holding-seat",
	title: "A reset during onSubmit: the step is not submitted",
	options: { hold: ["seat-hold"] },
	steps: [
		...toSeats,
		{ do: "fill", data: { seat: "12A" } },
		{
			do: "next",
			pending: "holding",
			expect: {
				step: "seats",
				busy: ["holding", "onSubmit:seats"],
				fixture: { seatChecks: 1, heldSeats: [] },
				isBusy: true,
				loading: { isNavigating: true, isSubmitting: false },
			},
		},
		{
			do: "previous",
			refused: true,
			expect: {
				step: "seats",
				banner: null,
				busy: ["holding", "onSubmit:seats"],
			},
		},
		{
			do: "reset",
			expect: {
				step: "booking",
				data: initialCheckInData,
				busy: ["holding", "onSubmit:seats"],
			},
		},
		{ do: "release", gate: "seat-hold" },
		{
			do: "await",
			pending: "holding",
			dropped: true,
			expect: {
				step: "booking",
				banner: null,
				data: initialCheckInData,
				statuses: untouched,
				// No "submit:seats". The seat is held for a session that is over:
				// reset() cannot call a request back.
				events: ["reset", "enter:booking"],
				fixture: { heldSeats: ["12A"] },
			},
			knownIssue: supersededReportedAsMoved,
		},
	],
};

const resetWhileIssuing: CheckInWalkthrough = {
	id: "reset-while-issuing",
	title: "A reset during onComplete: the wizard is not completed",
	options: { hold: ["issue"] },
	steps: [
		...toBoardingPass,
		{
			do: "next",
			pending: "issuing",
			expect: {
				step: "boarding-pass",
				completed: false,
				busy: ["issuing", "onComplete"],
				isBusy: true,
				loading: { isSubmitting: true, isNavigating: false },
			},
		},
		{
			do: "reset",
			expect: {
				step: "booking",
				completed: false,
				data: initialCheckInData,
				busy: ["issuing", "onComplete"],
				isBusy: true,
				loading: { isSubmitting: false },
			},
		},
		{ do: "release", gate: "issue" },
		{
			// The boarding pass exists. For the wizard nothing was completed:
			// not completed, no "complete" event.
			do: "await",
			pending: "issuing",
			dropped: true,
			expect: {
				step: "booking",
				completed: false,
				banner: null,
				progress: 0,
				statuses: untouched,
				events: ["reset", "enter:booking"],
				fixture: { issued: [`${REFERENCE} 12A`] },
				isBusy: false,
			},
			knownIssue: supersededReportedAsMoved,
		},
	],
};

const cancelDuringSeatCheck: CheckInWalkthrough = {
	id: "cancel-during-seat-check",
	title: "A cancel during the seat check, answered before the cancel is done",
	options: { hold: ["seat-check", "abandon"] },
	steps: [
		...toSeats,
		{ do: "fill", data: { seat: "12A" } },
		{
			do: "next",
			pending: "confirming",
			expect: {
				step: "seats",
				busy: ["confirming", "validate:seats"],
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			// cancel() supersedes the navigation at once, before its handler
			// has given the seats back.
			do: "cancel",
			pending: "leaving",
			expect: {
				step: "seats",
				data: { seat: "12A" },
				busy: ["confirming", "leaving", "onCancel", "validate:seats"],
				fixture: { releases: 1 },
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{ do: "release", gate: "seat-check" },
		{
			// The seat is free, and the wizard does not move on: no hold.
			do: "await",
			pending: "confirming",
			dropped: true,
			expect: {
				step: "seats",
				banner: null,
				errors: [],
				busy: ["leaving", "onCancel"],
				fixture: { seatChecks: 1, heldSeats: [] },
				events: [],
				isBusy: false,
				// The cancel still holds the flag.
				loading: { isNavigating: true },
			},
			knownIssue: supersededReportedAsMoved,
		},
		{ do: "release", gate: "abandon" },
		{
			do: "await",
			pending: "leaving",
			expect: {
				step: "booking",
				banner: null,
				data: initialCheckInData,
				statuses: untouched,
				history: ["booking"],
				fixture: { releases: 1, heldSeats: [], session: 2 },
				events: ["cancel", "reset", "enter:booking"],
				loading: { isNavigating: false },
			},
		},
	],
};

const cancelOutrunsSeatCheck: CheckInWalkthrough = {
	id: "cancel-outruns-seat-check",
	title: "A cancel during the seat check, done before the check is answered",
	options: { hold: ["seat-check"] },
	steps: [
		...toSeats,
		{ do: "fill", data: { seat: TAKEN_SEAT } },
		{
			do: "next",
			pending: "confirming",
			expect: { step: "seats", busy: ["confirming", "validate:seats"] },
		},
		{
			do: "cancel",
			expect: {
				step: "booking",
				data: initialCheckInData,
				statuses: untouched,
				busy: ["confirming", "validate:seats"],
				fixture: { releases: 1, session: 2 },
				events: ["cancel", "reset", "enter:booking"],
				isBusy: true,
				loading: { isNavigating: false },
			},
		},
		{ do: "release", gate: "seat-check" },
		{
			// "Taken" was the answer, for a seat nobody is asking for any more.
			do: "await",
			pending: "confirming",
			dropped: true,
			expect: {
				step: "booking",
				banner: null,
				errors: [],
				isValid: true,
				statuses: untouched,
				fixture: { seatChecks: 1, heldSeats: [] },
				isBusy: false,
			},
			knownIssue: supersededReportedAsMoved,
		},
	],
};

const cancelWhileHoldingSeat: CheckInWalkthrough = {
	id: "cancel-while-holding-seat",
	title: "A cancel during onSubmit: the seat is held after it was given back",
	options: { hold: ["seat-hold"] },
	steps: [
		...toSeats,
		{ do: "fill", data: { seat: "12A" } },
		{
			do: "next",
			pending: "holding",
			expect: { step: "seats", busy: ["holding", "onSubmit:seats"] },
		},
		{
			do: "cancel",
			expect: {
				step: "booking",
				data: initialCheckInData,
				busy: ["holding", "onSubmit:seats"],
				fixture: { releases: 1, heldSeats: [] },
			},
		},
		{ do: "release", gate: "seat-hold" },
		{
			// The hold was on its way when the cancel handler gave the seats
			// back, and arrives after it. cancel() waits for its own handler,
			// not for the requests of the navigation it supersedes.
			do: "await",
			pending: "holding",
			dropped: true,
			expect: {
				step: "booking",
				banner: null,
				statuses: untouched,
				fixture: { releases: 1, heldSeats: ["12A"] },
				events: ["cancel", "reset", "enter:booking"],
			},
			knownIssue: supersededReportedAsMoved,
		},
	],
};

const cancelGivesSeatBack: CheckInWalkthrough = {
	id: "cancel-gives-seat-back",
	title: "Cancelling a check-in gives the held seat back",
	steps: [
		...toBaggage,
		{ expect: { step: "baggage", fixture: { heldSeats: ["12A"] } } },
		{
			do: "cancel",
			expect: {
				step: "booking",
				completed: false,
				progress: 0,
				data: initialCheckInData,
				statuses: untouched,
				history: ["booking"],
				fixture: { heldSeats: [], releases: 1, session: 2, issued: [] },
				events: ["cancel", "reset", "enter:booking"],
			},
		},
		// The new session loads its own seat map.
		...toSeats,
	],
};

const editDuringLookup: CheckInWalkthrough = {
	id: "edit-during-lookup",
	title: "What is typed while a validator runs is not validated",
	options: { hold: [`lookup:${REFERENCE}`] },
	steps: [
		{ do: "fill", data: booking },
		{
			do: "next",
			pending: "lookup",
			expect: { step: "booking", busy: ["lookup", "validate:booking"] },
		},
		{
			// A runner never disables a control. An application would, while
			// `isNavigating` is on, and this is why.
			do: "fill",
			data: { bookingRef: UNKNOWN_REFERENCE },
			expect: {
				data: { bookingRef: UNKNOWN_REFERENCE },
				busy: ["lookup", "validate:booking"],
			},
		},
		{ do: "release", gate: `lookup:${REFERENCE}` },
		{
			// The validator saw the data of the moment it was called. The wizard
			// moves on with a reference nobody has looked up.
			do: "await",
			pending: "lookup",
			expect: {
				step: "passengers",
				errors: [],
				statuses: { booking: "completed" },
				data: { bookingRef: UNKNOWN_REFERENCE },
				fixture: { lookups: [REFERENCE] },
			},
		},
	],
};

const validateThenBack: CheckInWalkthrough = {
	id: "validate-then-back",
	title: "The answer to a seat check does not follow the user to another step",
	options: { hold: ["seat-check"] },
	steps: [
		...toSeats,
		{ do: "fill", data: { seat: TAKEN_SEAT } },
		{
			do: "validate",
			pending: "checking",
			expect: {
				step: "seats",
				busy: ["checking", "validate:seats"],
				isBusy: false,
				loading: { isValidating: true, isNavigating: false },
			},
		},
		{
			// validate() holds no lock, and Back does not validate.
			do: "previous",
			expect: {
				step: "passengers",
				errors: [],
				isValid: true,
				busy: ["checking", "validate:seats"],
				loading: { isValidating: true },
			},
		},
		{ do: "release", gate: "seat-check" },
		{
			// The seat is taken. That is an error of the seat step, and the
			// wizard is on the passenger step, which has none and is as valid as
			// it was.
			do: "await",
			pending: "checking",
			expect: {
				step: "passengers",
				banner: null,
				isValid: true,
				errors: {},
				statuses: { passengers: "completed", seats: "visited" },
				loading: { isValidating: false },
			},
			knownIssue: validationLandsOnAnotherStep,
		},
		{
			do: "next",
			expect: {
				step: "seats",
				errors: [],
				isValid: true,
				data: { seat: TAKEN_SEAT },
			},
		},
		{
			do: "next",
			refused: true,
			expect: { step: "seats", errors: { seat: SEAT_TAKEN } },
		},
	],
};

export const checkInWalkthroughs: CheckInWalkthrough[] = [
	checkIn,
	bookingNotFound,
	stepValidation,
	lookupTimeout,
	busyDuringLookup,
	sessionTimeoutDuringLookup,
	staleAnswersDoNotLeak,
	expiredSessionLookup,
	expiredSessionHooks(),
	resetWhileStoringDocument,
	resetWhileLoadingSeats,
	resetWhileHoldingSeat,
	resetWhileIssuing,
	cancelDuringSeatCheck,
	cancelOutrunsSeatCheck,
	cancelWhileHoldingSeat,
	cancelGivesSeatBack,
	editDuringLookup,
	validateThenBack,
];
