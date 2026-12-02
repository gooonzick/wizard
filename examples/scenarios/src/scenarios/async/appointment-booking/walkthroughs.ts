import type { StepStatus } from "@wizardkit/core";
import type {
	Expectation,
	KnownIssue,
	Walkthrough,
	WalkthroughStep,
} from "../../../types";
import { SLOTS_ERROR, takenError } from "./booking-api";
import {
	type BookingData,
	type BookingOptions,
	initialBookingData,
} from "./types";

type BookingWalkthrough = Walkthrough<BookingData, BookingOptions>;
type BookingStep = WalkthroughStep<BookingData>;

// 11 January 2027 is a Monday. Fixed dates: nothing depends on today.
const MONDAY = "2027-01-11";
const TUESDAY = "2027-01-12";
const SATURDAY = "2027-01-16";
const SUNDAY = "2027-01-17";

const MIA_ON_A_WEEKDAY = ["09:00", "10:30", "14:00"];
const ON_A_SATURDAY = ["10:00", "11:30"];

const visitor: Partial<BookingData> = {
	name: "Ada Lovelace",
	phone: "+44 20 7946 0958",
};

/** A haircut with Mia: from the first step to the date step, date typed. */
const untilDateIsTyped: BookingStep[] = [
	{ do: "fill", data: { service: "haircut" } },
	{ do: "next" },
	{ do: "fill", data: { specialist: "mia" } },
	{ do: "next" },
	{ do: "fill", data: { date: TUESDAY } },
];

/** …to the contact step, 10:30 chosen and the details typed. */
const untilContactIsTyped: BookingStep[] = [
	...untilDateIsTyped,
	{ do: "next" },
	{ do: "fill", data: { slot: "10:30" } },
	{ do: "next" },
	{ do: "fill", data: visitor },
];

const HELD = "mia 2027-01-12 10:30";

const appointment = (time: string, date = TUESDAY) => ({
	specialist: "mia",
	date,
	time,
	...visitor,
});

const bookAppointment: BookingWalkthrough = {
	id: "book-appointment",
	title: "Books a haircut with Mia",
	steps: [
		{
			expect: {
				step: "service",
				completed: false,
				isLastStep: false,
				progress: 0,
				// The later steps open when there is something to do on them.
				statuses: {
					service: "active",
					specialist: "pristine",
					date: "pristine",
					slot: "skipped",
					contact: "skipped",
					confirm: "skipped",
				},
				options: { service: ["haircut", "colour", "beard-trim"] },
				fixture: { slotRequests: [], holds: [], appointments: [] },
				navigation: {
					canGoPrevious: false,
					availableSteps: ["service", "specialist", "date"],
				},
			},
		},
		{ do: "fill", data: { service: "haircut" } },
		{
			do: "next",
			expect: {
				step: "specialist",
				progress: 33,
				// Who is offered follows from the service.
				options: { specialist: ["mia", "jonas"] },
				data: { specialist: "" },
			},
		},
		{ do: "fill", data: { specialist: "mia" } },
		{ do: "next", expect: { step: "date", progress: 67 } },
		{
			do: "fill",
			data: { date: TUESDAY },
			// Nothing was asked of the backend yet.
			expect: { fixture: { slotRequests: [] } },
		},
		{
			do: "next",
			expect: {
				step: "slot",
				banner: null,
				// The slot step opened: 3 of 4.
				progress: 75,
				statuses: { date: "completed", slot: "active", contact: "skipped" },
				// Loaded by the step's onEnter, there when the step is shown.
				options: { slot: MIA_ON_A_WEEKDAY },
				data: { slot: "" },
				fixture: { slotRequests: [`mia ${TUESDAY}`] },
				events: ["leave:date", "enter:slot"],
				navigation: {
					availableSteps: ["service", "specialist", "date", "slot"],
				},
			},
		},
		{ do: "fill", data: { slot: "10:30" } },
		{
			do: "next",
			expect: {
				step: "contact",
				progress: 80,
				statuses: { slot: "completed", contact: "active", confirm: "skipped" },
				fixture: { holds: [] },
			},
		},
		{
			do: "fill",
			data: {
				...visitor,
				notes: "The side entrance, please.\nI use a wheelchair.",
			},
		},
		{
			do: "next",
			expect: {
				step: "confirm",
				banner: null,
				progress: 83,
				isLastStep: true,
				// Reserved by the step's onEnter for as long as the summary is shown.
				fixture: { holds: [HELD], released: [], appointments: [] },
				events: ["leave:contact", "enter:confirm"],
				history: [
					"service",
					"specialist",
					"date",
					"slot",
					"contact",
					"confirm",
				],
			},
		},
		{ do: "fill", data: { acceptPolicy: true } },
		{
			do: "next",
			expect: {
				step: "confirm",
				completed: true,
				banner: null,
				progress: 100,
				statuses: {
					service: "completed",
					specialist: "completed",
					date: "completed",
					slot: "completed",
					contact: "completed",
					confirm: "completed",
				},
				// The appointment took the reservation over: nothing was given
				// back, because finishing runs no onLeave.
				fixture: {
					holds: [],
					released: [],
					appointments: [appointment("10:30")],
					slotRequests: [`mia ${TUESDAY}`],
				},
				events: ["complete"],
			},
		},
	],
};

const invalidSteps: BookingWalkthrough = {
	id: "refuses-invalid-steps",
	title: "Every step refuses what cannot be booked",
	steps: [
		{
			do: "next",
			refused: true,
			expect: {
				step: "service",
				errors: { service: "Choose a service" },
				statuses: { service: "error" },
				banner: null,
			},
		},
		{ do: "fill", data: { service: "colour" } },
		{
			do: "next",
			expect: { step: "specialist", options: { specialist: ["mia", "aisha"] } },
		},
		{
			do: "next",
			refused: true,
			expect: { errors: { specialist: "Choose who you would like to see" } },
		},
		{ do: "fill", data: { specialist: "aisha" } },
		{ do: "next", expect: { step: "date", errors: [] } },
		{
			// The step list validates the step it leaves, also on the way back:
			// without a date the visitor stays.
			do: "goTo",
			step: "service",
			refused: true,
			expect: {
				step: "date",
				errors: { date: "Choose a date" },
				statuses: { date: "error" },
				banner: null,
			},
		},
		{
			do: "goTo",
			step: "service",
			options: { skipValidation: true },
			expect: {
				step: "service",
				errors: [],
				data: { specialist: "aisha" },
				statuses: { service: "completed", date: "visited" },
			},
		},
		{
			// Aisha does not trim beards: the scenario's `derive` clears the
			// choice.
			do: "fill",
			data: { service: "beard-trim" },
			expect: { data: { service: "beard-trim", specialist: "" } },
		},
		{
			// The step list does not let the visitor past the hole: goTo
			// validates the step it leaves, not the ones it jumps over, so the
			// guard of the slot step is what refuses.
			do: "goTo",
			step: "slot",
			refused: true,
			expect: {
				step: "service",
				banner: 'Step "slot" is not enabled',
				events: ["error:WizardNavigationError"],
			},
		},
		{
			do: "next",
			expect: {
				step: "specialist",
				banner: null,
				options: { specialist: ["jonas"] },
				data: { specialist: "" },
			},
		},
		{ do: "fill", data: { specialist: "jonas" } },
		{ do: "next", expect: { step: "date" } },
		{
			do: "next",
			refused: true,
			expect: { step: "date", errors: { date: "Choose a date" } },
		},
		{ do: "fill", data: { date: SUNDAY } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: { date: "The salon is closed on Sundays" },
				// Refused by the validator: the backend was not asked.
				fixture: { slotRequests: [] },
			},
		},
		{ do: "fill", data: { date: MONDAY } },
		{
			// Jonas has Mondays off: the list arrives, and it is empty.
			do: "next",
			expect: {
				step: "slot",
				options: { slot: [] },
				fixture: { slotRequests: [`jonas ${MONDAY}`] },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "slot",
				errors: { slot: "No times are free on this day. Pick another date." },
			},
		},
		{ do: "previous", expect: { step: "date", errors: [] } },
		{ do: "fill", data: { date: TUESDAY } },
		{
			do: "next",
			expect: { step: "slot", options: { slot: ["12:00", "13:30", "16:00"] } },
		},
		{
			do: "next",
			refused: true,
			expect: {
				errors: { slot: "Choose a time" },
				statuses: { slot: "error" },
			},
		},
		{ do: "fill", data: { slot: "16:00" } },
		{ do: "next", expect: { step: "contact", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					name: "Enter your name",
					phone: "Enter a phone number we can reach you on",
				},
				// Nothing is reserved for a visitor we cannot reach.
				fixture: { holds: [] },
			},
		},
		{ do: "fill", data: visitor },
		{ do: "next", expect: { step: "confirm", isLastStep: true } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "confirm",
				completed: false,
				errors: { acceptPolicy: "Accept the cancellation policy to book" },
				fixture: { holds: [`jonas ${TUESDAY} 16:00`], appointments: [] },
			},
		},
	],
};

const doubleClickNext: BookingWalkthrough = {
	id: "double-click-next",
	title: "A second click while the times are loading is refused",
	options: { hold: ["slots"] },
	steps: [
		...untilDateIsTyped,
		{
			// No `step` here: the machine is on the slot step already, a runner
			// shows it when its onEnter has ended.
			do: "next",
			pending: "first",
			expect: {
				busy: ["first", "onEnter:slot"],
				fixture: { slotRequests: [`mia ${TUESDAY}`], waiting: ["slots"] },
				isBusy: true,
				loading: {
					isNavigating: true,
					isSubmitting: false,
					isValidating: false,
				},
			},
		},
		{
			// The double click. It is answered at once, so it is not among what
			// is still running.
			do: "next",
			pending: "second",
			expect: {
				busy: ["first", "onEnter:slot"],
				banner: null,
				loading: { isNavigating: true },
			},
		},
		{
			// Refused, and it tells nobody why: the banner stays empty.
			do: "await",
			pending: "second",
			refused: true,
			expect: {
				busy: ["first", "onEnter:slot"],
				banner: null,
				// One request, not two.
				fixture: { slotRequests: [`mia ${TUESDAY}`] },
				events: [],
				isBusy: true,
			},
		},
		{
			// Back is not available either while the wizard is on its way.
			do: "previous",
			refused: true,
			expect: {
				busy: ["first", "onEnter:slot"],
				banner: null,
				loading: { isNavigating: true },
			},
		},
		{ do: "release", gate: "slots" },
		{
			do: "await",
			pending: "first",
			expect: {
				step: "slot",
				banner: null,
				options: { slot: MIA_ON_A_WEEKDAY },
				statuses: { date: "completed", slot: "active" },
				fixture: { slotRequests: [`mia ${TUESDAY}`], waiting: [] },
				history: ["service", "specialist", "date", "slot"],
				isBusy: false,
				loading: { isNavigating: false },
				navigation: { canGoPrevious: true },
			},
		},
	],
};

const newDateNewTimes: BookingWalkthrough = {
	id: "new-date-new-times",
	title: "Goes back for another date: the times are loaded again",
	steps: [
		...untilContactIsTyped,
		{
			// Back on the slot step: entered again, loaded again. The chosen
			// time is still free and still chosen.
			do: "previous",
			expect: {
				step: "slot",
				options: { slot: MIA_ON_A_WEEKDAY },
				data: { slot: "10:30" },
				statuses: { slot: "completed", contact: "visited" },
				fixture: { slotRequests: [`mia ${TUESDAY}`, `mia ${TUESDAY}`] },
				events: ["leave:contact", "enter:slot"],
			},
		},
		{ do: "previous", expect: { step: "date", data: { date: TUESDAY } } },
		{
			// A time belongs to its date: `derive` clears it. The guards of the
			// later steps are evaluated when the wizard navigates, so the
			// statuses still describe the old booking…
			do: "fill",
			data: { date: SATURDAY },
			expect: {
				data: { date: SATURDAY, slot: "" },
				statuses: {
					slot: "completed",
					contact: "visited",
					confirm: "pristine",
				},
				// …while a binding already knows which steps can be reached.
				navigation: {
					availableSteps: ["service", "specialist", "date", "slot"],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "slot",
				// Saturday's times, and none of them chosen.
				options: { slot: ON_A_SATURDAY },
				data: { slot: "" },
				fixture: {
					slotRequests: [`mia ${TUESDAY}`, `mia ${TUESDAY}`, `mia ${SATURDAY}`],
				},
				// The contact step closed again. The slot step keeps the
				// "completed" it earned on the first pass, so every open step
				// counts as done although no time is chosen.
				statuses: { slot: "completed", contact: "skipped", confirm: "skipped" },
				progress: 100,
				completed: false,
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "slot",
				errors: { slot: "Choose a time" },
				statuses: { slot: "error" },
				progress: 75,
			},
		},
		{ do: "fill", data: { slot: "11:30" } },
		{
			// The details typed earlier are still there, so the confirm step
			// opens together with the contact step: 4 of 6.
			do: "next",
			expect: {
				step: "contact",
				data: visitor,
				statuses: { slot: "completed", contact: "active", confirm: "pristine" },
				progress: 67,
			},
		},
		{
			do: "next",
			expect: {
				step: "confirm",
				fixture: { holds: [`mia ${SATURDAY} 11:30`], released: [] },
			},
		},
		{ do: "fill", data: { acceptPolicy: true } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: { appointments: [appointment("11:30", SATURDAY)], holds: [] },
			},
		},
	],
};

// FINDING-21. A navigation whose target step fails in its onEnter is
// reported as a move that was not made: the machine rejects and a binding
// resolves false. The wizard has moved all the same. `stayed` is what a
// refused move must leave behind, `knownIssue` what is found instead.
const refusedInOnEnter = (
	from: string,
	to: string,
): { stayed: Expectation<BookingData>; knownIssue: KnownIssue } => {
	const statuses: Record<string, StepStatus> = {
		[from]: "active",
		[to]: "skipped",
	};
	return {
		stayed: { step: from, statuses },
		knownIssue: {
			finding:
				"FINDING-21: a navigation that fails in the onEnter of its target is refused, and the wizard is on the target step all the same",
			observed: {
				step: to,
				[`statuses.${from}`]: "completed",
				[`statuses.${to}`]: "active",
			},
		},
	};
};
const timesFailed = refusedInOnEnter("date", "slot");
const reservationFailed = refusedInOnEnter("contact", "confirm");

const slotLoadFails: BookingWalkthrough = {
	id: "times-fail-to-load",
	title: "The times fail to load once; the second attempt gets them",
	options: { failSlotLoads: 1 },
	steps: [
		...untilDateIsTyped,
		{
			do: "next",
			refused: true,
			expect: {
				...timesFailed.stayed,
				banner: SLOTS_ERROR,
				fixture: { slotRequests: [`mia ${TUESDAY}`] },
				// The date step was left, and no step was entered.
				events: ["leave:date", "error:Error"],
				isBusy: false,
				loading: { isNavigating: false },
			},
			knownIssue: timesFailed.knownIssue,
		},
		{
			// "Go back and try again." Written so that it holds wherever the
			// wizard is: a jump to the step it may already be on is a no-op.
			do: "goTo",
			step: "date",
			options: { skipValidation: true },
			expect: { step: "date", banner: null, data: { date: TUESDAY } },
		},
		{
			do: "next",
			expect: {
				step: "slot",
				banner: null,
				options: { slot: MIA_ON_A_WEEKDAY },
				statuses: { date: "completed", slot: "active" },
				fixture: { slotRequests: [`mia ${TUESDAY}`, `mia ${TUESDAY}`] },
			},
		},
		{ do: "fill", data: { slot: "09:00" } },
		{ do: "next", expect: { step: "contact" } },
	],
};

const timeTakenMeanwhile: BookingWalkthrough = {
	id: "time-taken-meanwhile",
	title: "Somebody else books the time before it can be reserved",
	options: { contestedSlots: ["10:30"] },
	steps: [
		...untilContactIsTyped,
		{
			do: "next",
			refused: true,
			expect: {
				...reservationFailed.stayed,
				banner: takenError("10:30"),
				fixture: { holds: [], appointments: [] },
				events: ["leave:contact", "error:Error"],
			},
			knownIssue: reservationFailed.knownIssue,
		},
		{
			// Back to the times, wherever the wizard is. The list is loaded
			// again and no longer offers 10:30. The data still holds it, and the
			// select shows that nothing is chosen.
			do: "goTo",
			step: "slot",
			options: { skipValidation: true },
			expect: {
				step: "slot",
				banner: null,
				options: { slot: ["09:00", "14:00"] },
				data: { slot: "10:30" },
				fixture: {
					slotRequests: [`mia ${TUESDAY}`, `mia ${TUESDAY}`],
					// There was nothing to give back.
					released: [],
				},
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "slot",
				errors: { slot: "Choose one of the offered times" },
			},
		},
		{ do: "fill", data: { slot: "14:00" } },
		{ do: "next", expect: { step: "contact", data: visitor } },
		{
			do: "next",
			expect: {
				step: "confirm",
				banner: null,
				fixture: { holds: [`mia ${TUESDAY} 14:00`] },
				events: ["leave:contact", "enter:confirm"],
			},
		},
		{ do: "fill", data: { acceptPolicy: true } },
		{
			do: "next",
			expect: {
				completed: true,
				fixture: { appointments: [appointment("14:00")], holds: [] },
			},
		},
	],
};

const backFromConfirm: BookingWalkthrough = {
	id: "back-gives-the-time-back",
	title: "Leaving the confirm step releases the reservation",
	steps: [
		...untilContactIsTyped,
		{ do: "next", expect: { step: "confirm", fixture: { holds: [HELD] } } },
		{
			do: "previous",
			expect: {
				step: "contact",
				fixture: { holds: [], released: [HELD] },
				events: ["leave:confirm", "enter:contact"],
				statuses: { contact: "completed", confirm: "visited" },
			},
		},
		{
			// Forward again: reserved again.
			do: "next",
			expect: {
				step: "confirm",
				fixture: { holds: [HELD], released: [HELD] },
			},
		},
		{
			// The step list validates the step it leaves, which Back does not:
			// the policy is not accepted, so the visitor stays and so does the
			// reservation.
			do: "goTo",
			step: "date",
			refused: true,
			expect: {
				step: "confirm",
				errors: { acceptPolicy: "Accept the cancellation policy to book" },
				fixture: { holds: [HELD], released: [HELD] },
			},
		},
		{
			// A jump that goes through leaves the step like Back does.
			do: "goTo",
			step: "date",
			options: { skipValidation: true },
			expect: {
				step: "date",
				fixture: { holds: [], released: [HELD, HELD] },
				events: ["leave:confirm", "enter:date"],
			},
		},
		{ do: "fill", data: { date: SATURDAY }, expect: { data: { slot: "" } } },
		{
			// Without a time there is nothing to confirm: the guard refuses the
			// jump back, and no reservation is asked for.
			do: "goTo",
			step: "confirm",
			refused: true,
			expect: {
				step: "date",
				banner: 'Step "confirm" is not enabled',
				fixture: { holds: [], released: [HELD, HELD] },
			},
		},
		{
			// The slot step is open, and entering it this way loads the times
			// like any other entry.
			do: "goTo",
			step: "slot",
			expect: {
				step: "slot",
				banner: null,
				options: { slot: ON_A_SATURDAY },
				statuses: { contact: "skipped", confirm: "skipped" },
			},
		},
		{ do: "fill", data: { slot: "10:00" } },
		{ do: "next", expect: { step: "contact" } },
		{
			do: "next",
			expect: {
				step: "confirm",
				fixture: { holds: [`mia ${SATURDAY} 10:00`], released: [HELD, HELD] },
			},
		},
		{ do: "fill", data: { acceptPolicy: true } },
		{
			do: "next",
			expect: {
				completed: true,
				fixture: {
					appointments: [appointment("10:00", SATURDAY)],
					holds: [],
					released: [HELD, HELD],
				},
			},
		},
	],
};

const cancelAndReset: BookingWalkthrough = {
	id: "leaving-gives-the-time-back",
	title: "Cancel and Reset on the confirm step release the reservation",
	steps: [
		...untilContactIsTyped,
		{ do: "next", expect: { step: "confirm", fixture: { holds: [HELD] } } },
		{
			// onCancel of the definition, awaited before the wizard starts over.
			do: "cancel",
			expect: {
				step: "service",
				data: initialBookingData,
				banner: null,
				statuses: { service: "active", slot: "skipped", confirm: "skipped" },
				fixture: { holds: [], released: [HELD], appointments: [] },
				events: ["cancel", "reset", "enter:service"],
				history: ["service"],
			},
		},
		...untilContactIsTyped,
		{
			// The time is free again, so it can be reserved again.
			do: "next",
			expect: { step: "confirm", fixture: { holds: [HELD], released: [HELD] } },
		},
		{
			// reset() runs no hook of the definition: the scenario's plugin
			// gives the reservation back from its onReset.
			do: "reset",
			expect: {
				step: "service",
				data: initialBookingData,
				progress: 0,
				fixture: { holds: [], released: [HELD, HELD], appointments: [] },
				events: ["reset", "enter:service"],
			},
		},
	],
};

const cancelWhileReserving: BookingWalkthrough = {
	id: "cancel-while-reserving",
	title: "Cancels while the reservation is on its way",
	options: { hold: ["hold"] },
	steps: [
		...untilContactIsTyped,
		{
			do: "next",
			pending: "toConfirm",
			expect: {
				busy: ["toConfirm", "onEnter:confirm"],
				fixture: { holds: [], waiting: ["hold"] },
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			// The wizard starts over at once. The request it abandoned is still
			// out: no hook is interrupted, and none is told.
			do: "cancel",
			expect: {
				step: "service",
				data: initialBookingData,
				banner: null,
				busy: ["toConfirm", "onEnter:confirm"],
				fixture: { holds: [], released: [], waiting: ["hold"] },
				loading: { isNavigating: false },
			},
		},
		{ do: "release", gate: "hold" },
		{
			// The reservation arrives for a visit that is over, and the hook
			// gives it back. The navigation it belonged to moved nothing.
			do: "await",
			pending: "toConfirm",
			dropped: true,
			expect: {
				step: "service",
				completed: false,
				banner: null,
				data: initialBookingData,
				statuses: { service: "active", contact: "skipped", confirm: "skipped" },
				fixture: { holds: [], released: [HELD], appointments: [] },
			},
			knownIssue: {
				finding:
					"FINDING-3: a binding's navigation resolves true after a reset superseded it",
				environments: ["dom"],
				observed: { result: "ok" },
			},
		},
		// The wizard works again.
		{ do: "fill", data: { service: "haircut" } },
		{ do: "next", expect: { step: "specialist", banner: null } },
	],
};

const doubleClickBook: BookingWalkthrough = {
	id: "double-click-book",
	title: "Two clicks on Finish book one appointment",
	options: { hold: ["book"] },
	steps: [
		...untilContactIsTyped,
		{ do: "next", expect: { step: "confirm", isLastStep: true } },
		{ do: "fill", data: { acceptPolicy: true } },
		{
			do: "next",
			pending: "booking",
			expect: {
				step: "confirm",
				completed: false,
				busy: ["booking", "onComplete"],
				fixture: { holds: [HELD], appointments: [], waiting: ["book"] },
				isBusy: true,
				// The last step is submitted, not navigated from.
				loading: { isSubmitting: true, isNavigating: false },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "confirm",
				completed: false,
				banner: null,
				busy: ["booking", "onComplete"],
				fixture: { waiting: ["book"] },
			},
		},
		{ do: "release", gate: "book" },
		{
			do: "await",
			pending: "booking",
			expect: {
				completed: true,
				banner: null,
				fixture: { appointments: [appointment("10:30")], holds: [] },
				loading: { isSubmitting: false },
				isBusy: false,
			},
		},
	],
};

export const bookingWalkthroughs: BookingWalkthrough[] = [
	bookAppointment,
	invalidSteps,
	doubleClickNext,
	newDateNewTimes,
	slotLoadFails,
	timeTakenMeanwhile,
	backFromConfirm,
	cancelAndReset,
	cancelWhileReserving,
	doubleClickBook,
];
