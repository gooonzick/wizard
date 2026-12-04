import {
	createPersistencePlugin,
	createWizard,
	type PersistedWizardSnapshot,
	patchData,
	type WizardContext,
	type WizardDefinition,
	type WizardPlugin,
} from "@wizardkit/core";
import { defineScenario } from "../define-scenario";
import { createGates } from "../gates";
import type {
	FieldOption,
	Gates,
	Scenario,
	ScenarioCreateOptions,
	ScenarioFixture,
	Walkthrough,
} from "../types";

// The second runner probe, for everything that takes time. Like the first it
// is a test fixture, not a catalog entry. It holds every runner to the parts
// of the contract a scenario needs when its services answer late:
//
// - gates, and a wizard that is looked at while it works (`expect.busy`);
// - the initial step being entered: gated, failing after a reset, lazy;
// - an action that is started, left pending and collected later;
// - a navigation that a reset supersedes, which a runner reports as not made;
// - a lazy step: `isLoadingStep`, a failed load in the banner, `preload`;
// - `validate`, `validateAll` and its summary;
// - `reset(data)` from a named data set;
// - options of a select and of a radio group that depend on the data, and
//   options that a hook loaded into a service of the context;
// - a dependent field (`derive`);
// - a patch that a lazily loaded `onSubmit` returns, and the dependent field
//   the runner derives from it inside the same write;
// - the binding's loading and navigation slices;
// - a fixture that outlives a `remount` and records what was submitted.

type AsyncProbeData = {
	topic: "" | "repair" | "advice";
	/** Offered times depend on the topic. */
	slot: string;
	/** Offered ways to meet depend on the topic. */
	channel: string;
	/** Offered rooms are loaded when the details step is entered. */
	room: string;
	seats: number | null;
	/** Depends on the seats: ten each. */
	total: number | null;
	notes: string;
};

const initialData: AsyncProbeData = {
	topic: "",
	slot: "",
	channel: "",
	room: "",
	seats: null,
	total: null,
	notes: "",
};

const template: AsyncProbeData = {
	topic: "advice",
	slot: "14:00",
	channel: "call",
	room: "",
	seats: 2,
	total: 20,
	notes: "From the template",
};

interface AsyncProbeOptions extends ScenarioCreateOptions {
	/** The welcome service fails once the wizard has been reset. */
	failWelcomeAfterReset?: boolean;
	/** The details step fails to load this many times. Default 0. */
	failLoadTimes?: number;
	/** The first step is lazy too; its loader waits at the gate `load:intro`. */
	lazyIntro?: boolean;
	/** The draft is kept in the fixture's storage (persistence plugin). */
	persist?: boolean;
	/**
	 * The loaded details step has an `onSubmit`: the booking service reserves
	 * the seats (gate `reserve`) and answers with what it reserved, which the
	 * hook returns as a patch of the wizard data.
	 */
	reserve?: boolean;
}

interface AsyncProbeFixture extends ScenarioFixture {
	// Gates: `welcome` (onEnter of the first step), `check` (its validator),
	// `load:intro` and `load` (the lazy steps), `rooms` (onEnter of the details
	// step), `reserve` (its loaded onSubmit, with `options.reserve`), `submit`
	// (onComplete) and `leave` (onCancel).
	gates: Gates;
	/** What the persistence plugin stored: survives a remount. */
	draft: PersistedWizardSnapshot<AsyncProbeData> | null;
	welcomed: boolean;
	resets: number;
	checks: number;
	loads: number;
	submitted: AsyncProbeData[];
}

const WELCOME_ERROR = "The welcome service is down";
const LOAD_ERROR = "The details step could not be loaded";
const ROOMS = ["blue", "green"];
const SEAT_PRICE = 10;
/** No room is opened for fewer: the service reserves at least this many. */
const MIN_SEATS = 2;

const TIMES: Record<string, string[]> = {
	repair: ["09:00", "10:30"],
	advice: ["10:30", "14:00"],
};
const CHANNELS: Record<string, string[]> = {
	repair: ["visit"],
	advice: ["call", "visit"],
};
const asOptions = (values: string[] = []): FieldOption[] =>
	values.map((value) => ({ value, label: value }));

function createAsyncProbeFixture(
	options: AsyncProbeOptions = {},
): AsyncProbeFixture {
	const fixture: AsyncProbeFixture = {
		gates: createGates(options.hold),
		draft: null,
		welcomed: false,
		resets: 0,
		checks: 0,
		loads: 0,
		submitted: [],
		observe: () => ({
			welcomed: fixture.welcomed,
			checks: fixture.checks,
			loads: fixture.loads,
			submitted: fixture.submitted,
			savedStep: fixture.draft?.state.currentStepId ?? null,
			waiting: fixture.gates.waiting(),
		}),
	};
	return fixture;
}

/**
 * What the wizard gets as its context: a place for what a hook has loaded,
 * where the options of a field can find it.
 */
type AsyncProbeContext = WizardContext & { rooms: { loaded: string[] } };

/** The services the definition calls: everything goes through a gate. */
function createServices(
	options: AsyncProbeOptions,
	fixture: AsyncProbeFixture,
	context: AsyncProbeContext,
) {
	const { gates } = fixture;
	const latency = async (): Promise<void> => {
		if ((options.latencyMs ?? 0) > 0) {
			await new Promise<void>((resolve) =>
				setTimeout(resolve, options.latencyMs),
			);
		}
	};
	let loadFailuresLeft = options.failLoadTimes ?? 0;

	const services = {
		async welcome(): Promise<void> {
			await gates.pass("welcome");
			await latency();
			if (options.failWelcomeAfterReset && fixture.resets > 0) {
				throw new Error(WELCOME_ERROR);
			}
			fixture.welcomed = true;
		},
		async check(): Promise<void> {
			fixture.checks += 1;
			await gates.pass("check");
		},
		async loadRooms(): Promise<void> {
			await gates.pass("rooms");
			context.rooms.loaded = [...ROOMS];
		},
		async loadDetails() {
			fixture.loads += 1;
			await gates.pass("load");
			if (loadFailuresLeft > 0) {
				loadFailuresLeft -= 1;
				throw new Error(LOAD_ERROR);
			}
			return {
				validate: (data: AsyncProbeData) =>
					data.seats !== null && data.seats >= 1
						? { valid: true }
						: { valid: false, errors: { seats: "Add at least one seat" } },
				// What the reservation produced is returned, not written: the
				// wizard applies it as the move's own write.
				...(options.reserve
					? {
							onSubmit: async (data: AsyncProbeData) =>
								patchData(await services.reserve(data)),
						}
					: {}),
			};
		},
		/** Reserves the seats and answers with what was reserved. */
		async reserve(data: AsyncProbeData): Promise<Partial<AsyncProbeData>> {
			await gates.pass("reserve");
			return {
				seats: Math.max(data.seats ?? 0, MIN_SEATS),
				room: data.room || ROOMS[0],
			};
		},
		async submit(data: AsyncProbeData): Promise<void> {
			await gates.pass("submit");
			fixture.submitted.push({ ...data });
		},
		leave: () => gates.pass("leave"),
	};
	return services;
}

type Services = ReturnType<typeof createServices>;

function createAsyncProbeDefinition(
	options: AsyncProbeOptions,
	services: Services,
	gates: Gates,
): WizardDefinition<AsyncProbeData> {
	return createWizard<AsyncProbeData>("runner-probe-async")
		.step("intro", (step) => {
			step
				.title("Intro")
				.next("details")
				.onEnter(() => services.welcome())
				.validate(async (data) => {
					await services.check();
					const errors: Record<string, string> = {};
					if (data.topic === "") {
						errors.topic = "Choose a topic";
					} else if (!(TIMES[data.topic] ?? []).includes(data.slot)) {
						errors.slot = "Choose one of the offered times";
					}
					return Object.keys(errors).length === 0
						? { valid: true }
						: { valid: false, errors };
				});
			if (options.lazyIntro) {
				step.lazy(async () => {
					await gates.pass("load:intro");
					return {};
				});
			}
		})
		.step("details", (step) =>
			step
				.title("Details")
				.next("confirm")
				// Stays on the step itself: the validator is what is loaded.
				.onEnter(() => services.loadRooms())
				.lazy(() => services.loadDetails()),
		)
		.step("confirm", (step) => step.title("Confirm"))
		.onComplete((data) => services.submit(data))
		.onCancel(() => services.leave())
		.build();
}

const fields: Scenario<AsyncProbeData>["fields"] = {
	intro: [
		{
			kind: "select",
			name: "topic",
			label: "Topic",
			options: asOptions(["repair", "advice"]),
		},
		{
			kind: "select",
			name: "slot",
			label: "Time",
			options: (data) => asOptions(TIMES[data.topic]),
		},
		{
			kind: "radio",
			name: "channel",
			label: "How to meet",
			options: (data) => asOptions(CHANNELS[data.topic]),
		},
	],
	details: [
		{
			kind: "select",
			name: "room",
			label: "Room",
			// Not in the data: loaded by the step's onEnter into the context.
			options: (_data, context) =>
				asOptions((context as AsyncProbeContext).rooms.loaded),
		},
		{ kind: "number", name: "seats", label: "Seats" },
		{ kind: "number", name: "total", label: "Total" },
		{ kind: "textarea", name: "notes", label: "Notes" },
	],
};

type AsyncProbeWalkthrough = Walkthrough<AsyncProbeData, AsyncProbeOptions>;

const booked: Partial<AsyncProbeData> = { topic: "repair", slot: "09:00" };

const gatedEntry: AsyncProbeWalkthrough = {
	id: "gated-entry",
	title: "The first step is being entered while its onEnter waits",
	options: { hold: ["welcome"] },
	steps: [
		{
			// The wizard says that it is still entering its first step:
			// `isEntering` is on, headless and in every runner (FINDING-4). It is
			// a flag, not a lock: `isBusy` is off, and so are the flags of the
			// operations.
			expect: {
				step: "intro",
				banner: null,
				busy: ["onEnter:intro"],
				fixture: { welcomed: false, waiting: ["welcome"] },
				events: [],
				isBusy: false,
				isEntering: true,
				loading: {
					isValidating: false,
					isSubmitting: false,
					isNavigating: false,
					isLoadingStep: false,
					isEntering: true,
				},
			},
		},
		{
			// The state change that ends the entry turns the flag off.
			do: "release",
			gate: "welcome",
			expect: {
				step: "intro",
				banner: null,
				fixture: { welcomed: true, waiting: [] },
				events: ["enter:intro"],
				isEntering: false,
				loading: { isEntering: false },
			},
		},
	],
};

const entryFailsAfterReset: AsyncProbeWalkthrough = {
	id: "entry-fails-after-reset",
	title: "An error of the entry after a reset arrives late and is shown",
	options: { failWelcomeAfterReset: true },
	steps: [
		{ expect: { step: "intro", banner: null, fixture: { welcomed: true } } },
		{ do: "hold", gate: "welcome" },
		{
			// reset() has returned, the wizard has not finished entering, and
			// says so.
			do: "reset",
			expect: {
				step: "intro",
				banner: null,
				busy: ["onEnter:intro"],
				events: ["reset"],
				isEntering: true,
			},
		},
		{
			// An entry that fails has ended as well.
			do: "release",
			gate: "welcome",
			expect: {
				step: "intro",
				banner: WELCOME_ERROR,
				events: ["reset", "error:Error"],
				isEntering: false,
			},
		},
	],
};

const lazyEntry: AsyncProbeWalkthrough = {
	id: "lazy-entry",
	title: "A lazy first step is loaded, then entered",
	options: { lazyIntro: true, hold: ["load:intro"] },
	steps: [
		{
			expect: {
				step: "intro",
				isLoadingStep: true,
				// The load is part of the entry.
				isEntering: true,
				busy: ["load:intro"],
				fixture: { welcomed: false },
				events: [],
			},
		},
		{
			do: "release",
			gate: "load:intro",
			expect: {
				step: "intro",
				isLoadingStep: false,
				isEntering: false,
				banner: null,
				fixture: { welcomed: true },
				events: ["enter:intro"],
			},
		},
	],
};

const overlappingClicks: AsyncProbeWalkthrough = {
	id: "overlapping-clicks",
	title: "A second click while the first is validating is refused",
	options: { hold: ["check"] },
	steps: [
		{ do: "fill", data: booked },
		{
			do: "next",
			pending: "first",
			expect: {
				step: "intro",
				busy: ["first", "validate:intro"],
				fixture: { checks: 1, waiting: ["check"] },
				isBusy: true,
				loading: { isNavigating: true, isSubmitting: false },
			},
		},
		{
			// The double click: refused at once, and it tells nobody why.
			do: "next",
			refused: true,
			expect: {
				step: "intro",
				banner: null,
				busy: ["first", "validate:intro"],
				fixture: { checks: 1 },
			},
		},
		{ do: "release", gate: "check" },
		{
			do: "await",
			pending: "first",
			expect: {
				step: "details",
				banner: null,
				fixture: { checks: 1, loads: 1 },
				loading: { isNavigating: false },
			},
		},
	],
};

const supersededNavigation: AsyncProbeWalkthrough = {
	id: "superseded-navigation",
	title: "A reset during a pending validation drops the navigation",
	options: { hold: ["check"] },
	steps: [
		{ do: "fill", data: booked },
		{
			do: "next",
			pending: "moving",
			expect: { step: "intro", busy: ["moving", "validate:intro"] },
		},
		{
			do: "reset",
			expect: {
				step: "intro",
				banner: null,
				data: initialData,
				// The validator still runs; the binding's flag was forced off.
				busy: ["moving", "validate:intro"],
				loading: { isNavigating: false },
			},
		},
		{ do: "release", gate: "check" },
		{
			do: "await",
			pending: "moving",
			dropped: true,
			expect: {
				step: "intro",
				completed: false,
				banner: null,
				data: initialData,
				statuses: { intro: "active", details: "pristine" },
			},
		},
	],
};

const lazyStep: AsyncProbeWalkthrough = {
	id: "lazy-step",
	title: "A lazy step: loading, a failed load, a preload",
	options: { hold: ["load"], failLoadTimes: 1 },
	steps: [
		{ do: "fill", data: { topic: "advice", slot: "14:00" } },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "intro",
				isLoadingStep: true,
				busy: ["go", "load:details"],
				fixture: { loads: 1 },
				loading: { isNavigating: true, isLoadingStep: true },
			},
		},
		{ do: "release", gate: "load" },
		{
			do: "await",
			pending: "go",
			refused: true,
			expect: {
				step: "intro",
				isLoadingStep: false,
				banner: `Failed to load step "details": ${LOAD_ERROR}`,
				events: ["error:WizardStepLoadError"],
			},
		},
		{
			// The second attempt, ahead of the navigation that needs the step.
			do: "preload",
			step: "details",
			expect: {
				step: "intro",
				banner: null,
				isLoadingStep: false,
				fixture: { loads: 2 },
			},
		},
		{
			// Nothing is left to load.
			do: "next",
			expect: { step: "details", fixture: { loads: 2 } },
		},
		{
			// The validator came with the loaded step.
			do: "next",
			refused: true,
			expect: { step: "details", errors: { seats: "Add at least one seat" } },
		},
	],
};

const loadedOptions: AsyncProbeWalkthrough = {
	id: "loaded-options",
	title: "Options a hook loaded, and a field that depends on another",
	options: { hold: ["rooms"] },
	steps: [
		{ do: "fill", data: booked },
		{
			// No `step` here: the machine has moved on already, and a runner is
			// told when the step has been entered.
			do: "next",
			pending: "go",
			expect: {
				busy: ["go", "onEnter:details"],
				fixture: { waiting: ["rooms"] },
			},
		},
		{ do: "release", gate: "rooms" },
		{
			do: "await",
			pending: "go",
			expect: {
				step: "details",
				options: { room: ROOMS },
				visibleFields: ["room", "seats", "total", "notes"],
				data: { room: "", total: null },
			},
		},
		{
			do: "fill",
			data: { room: "green", seats: 3 },
			// Ten a seat, written by the scenario's `derive`.
			expect: { data: { room: "green", seats: 3, total: 3 * SEAT_PRICE } },
		},
		{ do: "fill", data: { seats: null }, expect: { data: { total: null } } },
		{
			// A dependent field is a field: the user may overrule it…
			do: "fill",
			data: { total: 5 },
			expect: { data: { seats: null, total: 5 } },
		},
		{
			// …until what it depends on changes again.
			do: "fill",
			data: { seats: 1 },
			expect: { data: { total: SEAT_PRICE } },
		},
		// Back and forth: the rooms are loaded again and are there on entry.
		{ do: "previous", expect: { step: "intro" } },
		{
			do: "next",
			expect: {
				step: "details",
				options: { room: ROOMS },
				data: { room: "green" },
			},
		},
	],
};

const validateStep: AsyncProbeWalkthrough = {
	id: "validate-step",
	title: "validate() checks the current step without moving",
	options: { hold: ["check"] },
	steps: [
		{ expect: { step: "intro", isValid: true, errors: [] } },
		{
			do: "validate",
			pending: "checking",
			expect: {
				step: "intro",
				busy: ["checking", "validate:intro"],
				// Not a navigation: the machine is free.
				isBusy: false,
				loading: { isValidating: true, isNavigating: false },
			},
		},
		{ do: "release", gate: "check" },
		{
			do: "await",
			pending: "checking",
			expect: {
				step: "intro",
				isValid: false,
				errors: { topic: "Choose a topic" },
				banner: null,
				// validate() does not mark the step.
				statuses: { intro: "active" },
				loading: { isValidating: false },
			},
		},
		{ do: "fill", data: booked },
		{
			do: "validate",
			expect: {
				step: "intro",
				isValid: true,
				errors: [],
				fixture: { checks: 2 },
			},
		},
	],
};

const validateEveryStep: AsyncProbeWalkthrough = {
	id: "validate-all",
	title: "validateAll reports every invalid step and can mark them",
	steps: [
		{ expect: { step: "intro", summary: null } },
		{
			do: "validateAll",
			expect: {
				step: "intro",
				summary: {
					valid: false,
					invalidStepIds: ["intro", "details"],
					firstInvalidStepId: "intro",
				},
				// A dry run: nothing is shown and nothing is marked.
				errors: [],
				statuses: { intro: "active", details: "pristine" },
				loading: { isValidating: false },
			},
		},
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: { valid: false },
				statuses: { intro: "error", details: "error", confirm: "pristine" },
			},
		},
		{ do: "fill", data: { ...booked } },
		{
			do: "validateAll",
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["details"],
					firstInvalidStepId: "details",
				},
			},
		},
	],
};

const resetToData: AsyncProbeWalkthrough = {
	id: "reset-to-data",
	title: "reset(data) starts over with other data and makes it the baseline",
	steps: [
		{ do: "fill", data: booked },
		{
			do: "reset",
			to: "template",
			expect: {
				step: "intro",
				data: template,
				options: { slot: ["10:30", "14:00"], channel: ["call", "visit"] },
			},
		},
		{ do: "fill", data: { slot: "10:30" } },
		// The data of the last reset(data) is what reset() now returns to.
		{ do: "reset", expect: { step: "intro", data: template } },
		{ do: "next", expect: { step: "details", data: { seats: 2, total: 20 } } },
		{ do: "cancel", expect: { step: "intro", data: template } },
	],
};

const dependentOptions: AsyncProbeWalkthrough = {
	id: "dependent-options",
	title: "Options that depend on the data follow it",
	steps: [
		{
			expect: {
				step: "intro",
				options: { topic: ["repair", "advice"], slot: [], channel: [] },
				data: { slot: "", channel: "" },
			},
		},
		{
			do: "fill",
			data: { topic: "advice" },
			expect: {
				options: { slot: ["10:30", "14:00"], channel: ["call", "visit"] },
			},
		},
		{ do: "fill", data: { slot: "10:30", channel: "visit" } },
		{
			// The other topic offers both again: the choices stay selected.
			do: "fill",
			data: { topic: "repair" },
			expect: {
				options: { slot: ["09:00", "10:30"], channel: ["visit"] },
				data: { slot: "10:30", channel: "visit" },
			},
		},
		{ do: "fill", data: { topic: "advice" } },
		{ do: "fill", data: { slot: "14:00", channel: "call" } },
		{
			// Now it does not. The data keeps what was chosen, the select shows
			// its placeholder and no radio is checked.
			do: "fill",
			data: { topic: "repair" },
			expect: {
				options: { slot: ["09:00", "10:30"], channel: ["visit"] },
				data: { slot: "14:00", channel: "call" },
			},
		},
		{
			do: "next",
			refused: true,
			expect: { errors: { slot: "Choose one of the offered times" } },
		},
	],
};

const patchFromALazyOnSubmit: AsyncProbeWalkthrough = {
	id: "patch-from-a-lazy-onsubmit",
	title:
		"The patch a lazily loaded onSubmit returns, and the field derived from it, are in the data on the next step",
	options: { reserve: true, hold: ["reserve"] },
	steps: [
		{ do: "fill", data: booked },
		{ do: "next", expect: { step: "details" } },
		{
			do: "fill",
			data: { seats: 1 },
			expect: { data: { seats: 1, total: 10, room: "" } },
		},
		{
			do: "next",
			pending: "go",
			expect: {
				step: "details",
				// The reservation is on its way: nothing has been written.
				data: { seats: 1, total: 10, room: "" },
				busy: ["go", "onSubmit:details"],
				fixture: { waiting: ["reserve"] },
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{ do: "release", gate: "reserve" },
		{
			// The service reserved two seats in the blue room, and the hook
			// returned that. The runner derives the total from the seats
			// (`derive`, an `onDataChange` listener that writes) while the patch
			// is announced: that write belongs to the patch, and the move goes
			// on with all three.
			do: "await",
			pending: "go",
			expect: {
				step: "confirm",
				banner: null,
				data: { seats: MIN_SEATS, total: MIN_SEATS * SEAT_PRICE, room: "blue" },
				isBusy: false,
				loading: { isNavigating: false },
			},
		},
		{
			do: "next",
			expect: {
				completed: true,
				fixture: {
					submitted: [
						{
							...initialData,
							...booked,
							seats: MIN_SEATS,
							total: MIN_SEATS * SEAT_PRICE,
							room: "blue",
						},
					],
				},
			},
		},
	],
};

const navigationSlice: AsyncProbeWalkthrough = {
	id: "navigation-slice",
	title: "The binding's navigation slice follows the wizard",
	steps: [
		{
			expect: {
				step: "intro",
				isLastStep: false,
				navigation: {
					canGoNext: true,
					canGoPrevious: false,
					isFirstStep: true,
					isLastStep: false,
					availableSteps: ["intro", "details", "confirm"],
				},
			},
		},
		{ do: "fill", data: booked },
		{ do: "next", expect: { step: "details" } },
		{ do: "fill", data: { seats: 1 } },
		{
			do: "next",
			expect: {
				step: "confirm",
				isLastStep: true,
				navigation: {
					canGoNext: false,
					canGoPrevious: true,
					isFirstStep: false,
					isLastStep: true,
				},
			},
		},
	],
};

const leaveConfirmation: AsyncProbeWalkthrough = {
	id: "leave-confirmation",
	title: "cancel() waits for the cancel handler, then resets",
	options: { hold: ["leave"] },
	steps: [
		{ do: "fill", data: { topic: "repair" } },
		{
			do: "cancel",
			pending: "leaving",
			expect: {
				step: "intro",
				data: { topic: "repair" },
				busy: ["leaving", "onCancel"],
				loading: { isNavigating: true },
			},
		},
		{ do: "release", gate: "leave" },
		{
			do: "await",
			pending: "leaving",
			expect: { step: "intro", data: initialData, banner: null },
		},
	],
};

const remountKeepsDraft: AsyncProbeWalkthrough = {
	id: "remount-keeps-draft",
	title: "A reload restores the draft; a finished wizard leaves none",
	options: { persist: true },
	steps: [
		{ do: "fill", data: booked },
		{
			do: "next",
			expect: { step: "details", fixture: { savedStep: "details" } },
		},
		{ do: "fill", data: { seats: 3 } },
		{
			do: "remount",
			expect: {
				step: "details",
				data: { ...booked, seats: 3, total: 30 },
				statuses: { intro: "completed", details: "active" },
				visibleFields: ["room", "seats", "total", "notes"],
				history: ["intro", "details"],
			},
		},
		{ do: "next", expect: { step: "confirm" } },
		{
			do: "next",
			expect: {
				completed: true,
				fixture: {
					submitted: [{ ...initialData, ...booked, seats: 3, total: 30 }],
					savedStep: null,
				},
			},
		},
		{
			// Nothing is stored any more: the reload starts a new wizard, and the
			// one order that was sent stays the only one.
			do: "remount",
			expect: {
				step: "intro",
				completed: false,
				data: initialData,
				fixture: {
					submitted: [{ ...initialData, ...booked, seats: 3, total: 30 }],
				},
			},
		},
	],
};

/**
 * A walkthrough that must FAIL, and how. The welcome service fails a moment
 * after the reset, so "first step, no banner" is true when `reset()` has
 * returned and false when the wizard has come to rest. A runner that shows
 * an idle wizard too early, or the banner too late, lets it pass.
 */
export const lateEntryError: AsyncProbeWalkthrough & { problems: string[] } = {
	id: "late-entry-error",
	title: "The error of an entry that is still running is not missed",
	options: { failWelcomeAfterReset: true, latencyMs: 20 },
	steps: [
		{ expect: { step: "intro", banner: null } },
		{ do: "reset", expect: { step: "intro", banner: null } },
	],
	problems: [`banner: expected null, got "${WELCOME_ERROR}"`],
};

/**
 * The asynchronous runner probe. Run it with the first one:
 * `probeCases(environment)` returns the walkthroughs of both.
 */
export const asyncProbeScenario = defineScenario<
	AsyncProbeData,
	AsyncProbeOptions,
	AsyncProbeFixture
>({
	id: "runner-probe-async",
	group: "async",
	title: "Runner probe, asynchronous",
	summary:
		"Test fixture: gated services, overlapping actions, lazy steps, validateAll, reset(data), dependent options, a patch from onSubmit and a remount.",
	features: [
		"WizardBuilder.onCancel",
		"StepBuilder.onEnter",
		"StepBuilder.lazy",
		"WizardMachine.validate",
		"WizardMachine.validateAll",
		"WizardMachine.preloadStep",
		"WizardEvents.onDataChange",
		"createPersistencePlugin",
		"reset with data",
		"data patch from onSubmit",
	],
	createFixture: createAsyncProbeFixture,
	create: (options = {}, fixture = createAsyncProbeFixture(options)) => {
		const context: AsyncProbeContext = { rooms: { loaded: [] } };
		const services = createServices(options, fixture, context);
		const plugins: WizardPlugin<AsyncProbeData>[] = [
			{
				name: "probe-reset-counter",
				onReset: () => {
					fixture.resets += 1;
				},
			},
		];
		if (options.persist) {
			plugins.push(
				createPersistencePlugin<AsyncProbeData>({
					// 0: a change is saved in the next microtask.
					debounceMs: 0,
					adapter: {
						load: () => fixture.draft,
						save: (snapshot) => {
							fixture.draft = structuredClone(snapshot);
						},
						clear: () => {
							fixture.draft = null;
						},
					},
				}),
			);
		}
		return {
			definition: createAsyncProbeDefinition(options, services, fixture.gates),
			initialData: { ...initialData },
			context,
			plugins,
			resets: { template: { ...template } },
			derive: (data, changedFields) =>
				changedFields.includes("seats")
					? { total: data.seats === null ? null : data.seats * SEAT_PRICE }
					: undefined,
		};
	},
	fields,
	walkthroughs: [
		gatedEntry,
		entryFailsAfterReset,
		lazyEntry,
		overlappingClicks,
		supersededNavigation,
		lazyStep,
		loadedOptions,
		validateStep,
		validateEveryStep,
		resetToData,
		dependentOptions,
		patchFromALazyOnSubmit,
		navigationSlice,
		leaveConfirmation,
		remountKeepsDraft,
	],
});
