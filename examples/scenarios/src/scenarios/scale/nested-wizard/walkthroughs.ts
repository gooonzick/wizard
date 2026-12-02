import type { Walkthrough, WalkthroughStep } from "../../../types";
import { ada, charles, createPresets } from "./presets";
import { MESSAGES } from "./rules";
import { initialTripData, type TripData } from "./types";

type TripWalkthrough = Walkthrough<TripData>;
type Step = WalkthroughStep<TripData>;

const PRESETS = createPresets();
const forTwo = PRESETS["two-travellers"] as TripData;

const extras = {
	contactEmail: "ada@example.com",
	insurance: true,
} satisfies Partial<TripData>;

/** From a booking with both travellers entered to the confirm step. */
const toConfirm: Step[] = [
	{ do: "reset", to: "two-travellers" },
	{ do: "next" },
	{ do: "next" },
	{ do: "fill", data: extras },
	{ do: "next" },
];

const bookedForTwo: TripWalkthrough = {
	id: "booked-for-two",
	title: "Books a trip whose travellers the inner wizard has entered",
	steps: [
		{
			expect: {
				step: "trip",
				data: initialTripData,
				statuses: {
					trip: "active",
					travellers: "pristine",
					extras: "pristine",
					confirm: "pristine",
				},
				fixture: { booked: [] },
			},
		},
		{
			// The state after two runs of the inner wizard.
			do: "reset",
			to: "two-travellers",
			expect: {
				step: "trip",
				progress: 0,
				data: forTwo,
				visibleFields: ["destination", "departureDate", "travellerCount"],
				options: { destination: ["lisbon", "reykjavik", "kyoto"] },
			},
		},
		{
			do: "next",
			expect: {
				step: "travellers",
				progress: 25,
				isLastStep: false,
				// The hosting step: nothing of the outer form is shown on it.
				visibleFields: [],
				data: { travellers: [ada, charles] },
				statuses: { trip: "completed", travellers: "active" },
				history: ["trip", "travellers"],
			},
		},
		{
			// The list fits the trip: the outer wizard moves on.
			do: "next",
			expect: {
				step: "extras",
				progress: 50,
				errors: [],
				visibleFields: ["contactEmail", "insurance"],
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "extras",
				errors: { contactEmail: MESSAGES.contactEmail },
			},
		},
		{ do: "fill", data: extras },
		{
			do: "next",
			expect: { step: "confirm", progress: 75, isLastStep: true },
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "confirm",
				completed: false,
				errors: { acceptTerms: MESSAGES.acceptTerms },
				fixture: { booked: [] },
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
				// The travellers went to the agency with the rest of the booking.
				fixture: { booked: [{ ...forTwo, ...extras, acceptTerms: true }] },
				events: ["complete"],
			},
		},
	],
};

const trip = {
	destination: "lisbon",
	departureDate: "2027-05-14",
	travellerCount: 2,
} satisfies Partial<TripData>;

const travellersMissing: TripWalkthrough = {
	id: "travellers-missing",
	title:
		"The hosting step does not let go until the inner wizard has run for every seat",
	steps: [
		{
			do: "next",
			refused: true,
			expect: {
				step: "trip",
				errors: {
					destination: MESSAGES.destination,
					departureDate: MESSAGES.departureDate,
					travellerCount: MESSAGES.travellerCount,
				},
			},
		},
		{ do: "fill", data: { ...trip, travellerCount: 7 } },
		{
			do: "next",
			refused: true,
			expect: { errors: { travellerCount: MESSAGES.travellerCount } },
		},
		{ do: "fill", data: { travellerCount: 2 } },
		{
			do: "next",
			expect: {
				step: "travellers",
				errors: [],
				data: { travellers: [] },
				visibleFields: [],
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "travellers",
				// Filed under a property that no field of the form writes.
				errors: { travellers: MESSAGES.addTravellers(2) },
				statuses: { travellers: "error", extras: "pristine" },
				progress: 25,
			},
		},
		{
			do: "goTo",
			step: "extras",
			refused: true,
			expect: {
				step: "travellers",
				errors: { travellers: MESSAGES.addTravellers(2) },
			},
		},
		{
			// The step list can skip the check, and nothing guards the steps
			// behind the hosting one.
			do: "goTo",
			step: "extras",
			options: { skipValidation: true },
			expect: {
				step: "extras",
				errors: [],
				statuses: { travellers: "visited", extras: "active" },
			},
		},
		{ do: "fill", data: extras },
		{ do: "next", expect: { step: "confirm" } },
		{ do: "fill", data: { acceptTerms: true } },
		{
			// So the last step looks at the list again.
			do: "next",
			refused: true,
			expect: {
				step: "confirm",
				completed: false,
				errors: { travellers: MESSAGES.addTravellers(2) },
				statuses: { confirm: "error" },
				fixture: { booked: [] },
			},
		},
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["travellers", "confirm"],
					firstInvalidStepId: "travellers",
				},
				statuses: {
					trip: "completed",
					travellers: "error",
					extras: "completed",
					confirm: "error",
				},
			},
		},
		{
			do: "goTo",
			step: "travellers",
			options: { skipValidation: true },
			expect: {
				step: "travellers",
				errors: [],
				statuses: { travellers: "active", confirm: "visited" },
			},
		},
	],
};

const oneOfTwo: TripWalkthrough = {
	id: "one-of-two",
	title: "One run of the inner wizard is not enough for two seats",
	steps: [
		{
			do: "reset",
			to: "one-of-two",
			expect: { step: "trip", data: { travellerCount: 2, travellers: [ada] } },
		},
		{ do: "next", expect: { step: "travellers" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "travellers",
				errors: { travellers: MESSAGES.addTravellers(1) },
				data: { travellers: [ada] },
			},
		},
		{
			// reset() returns to the booking the wizard was last reset to: the
			// traveller that was entered is part of it.
			do: "reset",
			expect: {
				step: "trip",
				errors: [],
				data: { travellerCount: 2, travellers: [ada] },
				statuses: { trip: "active", travellers: "pristine" },
				history: ["trip"],
			},
		},
		{ do: "next", expect: { step: "travellers" } },
		{
			do: "cancel",
			expect: { step: "trip", data: { travellers: [ada] }, banner: null },
		},
	],
};

const seatsChanged: TripWalkthrough = {
	id: "seats-changed",
	title:
		"A change of the number of seats breaks a list of travellers that was complete",
	steps: [
		...toConfirm,
		{
			expect: {
				step: "confirm",
				statuses: {
					trip: "completed",
					travellers: "completed",
					extras: "completed",
					confirm: "active",
				},
			},
		},
		{
			// The confirm step is not ticked: leave it without validating it.
			do: "goTo",
			step: "trip",
			options: { skipValidation: true },
			expect: { step: "trip", data: { travellerCount: 2 } },
		},
		{
			do: "fill",
			data: { travellerCount: 3 },
			// The step that hosted the inner wizard still says "completed".
			expect: { statuses: { travellers: "completed" }, progress: 75 },
		},
		{
			// Nothing stops the jump back: the trip step itself is fine.
			do: "goTo",
			step: "confirm",
			expect: { step: "confirm", errors: [] },
		},
		{ do: "fill", data: { acceptTerms: true } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "confirm",
				completed: false,
				errors: { travellers: MESSAGES.addTravellers(1) },
				fixture: { booked: [] },
			},
		},
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["travellers", "confirm"],
					firstInvalidStepId: "travellers",
				},
				statuses: { travellers: "error", confirm: "error" },
			},
		},
		{ do: "goTo", step: "trip", options: { skipValidation: true } },
		{ do: "fill", data: { travellerCount: 1 } },
		{ do: "goTo", step: "confirm", expect: { step: "confirm" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "confirm",
				errors: { travellers: MESSAGES.removeTravellers(1) },
			},
		},
		{ do: "goTo", step: "trip", options: { skipValidation: true } },
		{ do: "fill", data: { travellerCount: 2 } },
		{ do: "goTo", step: "confirm", expect: { step: "confirm" } },
		{
			do: "next",
			expect: {
				completed: true,
				fixture: { booked: [{ ...forTwo, ...extras, acceptTerms: true }] },
			},
		},
	],
};

const destinationChanged: TripWalkthrough = {
	id: "destination-changed",
	title:
		"A destination that needs passports sends the user back to the travellers",
	steps: [
		...toConfirm,
		{
			do: "goTo",
			step: "trip",
			options: { skipValidation: true },
			expect: { step: "trip" },
		},
		{ do: "fill", data: { destination: "kyoto" } },
		{
			do: "goTo",
			step: "travellers",
			expect: {
				step: "travellers",
				errors: [],
				statuses: { trip: "completed", travellers: "completed" },
			},
		},
		{
			// The travellers were entered for Lisbon, without passports.
			do: "next",
			refused: true,
			expect: {
				step: "travellers",
				errors: { travellers: MESSAGES.passportMissing(ada) },
				statuses: { travellers: "error" },
			},
		},
		{
			// Back, although the step is invalid: Back does not validate.
			do: "previous",
			expect: {
				step: "trip",
				errors: [],
				history: ["trip", "travellers", "extras", "confirm", "trip"],
			},
		},
		{ do: "fill", data: { destination: "reykjavik" } },
		{
			do: "next",
			expect: {
				step: "travellers",
				// Entering the step takes its error status away.
				statuses: { trip: "completed", travellers: "active" },
			},
		},
		{ do: "next", expect: { step: "extras", errors: [] } },
	],
};

export const nestedWizardWalkthroughs: TripWalkthrough[] = [
	bookedForTwo,
	travellersMissing,
	oneOfTwo,
	seatsChanged,
	destinationChanged,
];
