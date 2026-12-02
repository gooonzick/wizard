import {
	createPersistencePlugin,
	type PersistedWizardSnapshot,
	type PersistencePlugin,
	type ValidationResult,
	type WizardDefinition,
	WizardMachine,
	type WizardMachineReadonly,
	type WizardPersistenceAdapter,
	type WizardPlugin,
} from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import type { ScenarioInstance } from "../src";
import { nestedWizard } from "../src/scenarios/scale/nested-wizard";
import {
	createNestedWizardFixture,
	type NestedWizardFixture,
} from "../src/scenarios/scale/nested-wizard/booking-service";
import {
	MESSAGES,
	needsPassport,
} from "../src/scenarios/scale/nested-wizard/rules";
import {
	createTravellerDefinition,
	TRAVELLER_MESSAGES,
	type TravellerContext,
	toDraft,
	toTraveller,
} from "../src/scenarios/scale/nested-wizard/traveller-wizard";
import {
	blankTraveller,
	type Traveller,
	type TravellerDraft,
	type TripData,
} from "../src/scenarios/scale/nested-wizard/types";
import { expectKnownMismatch } from "../src/testing";

// Dedicated test of the "nested-wizard" scenario: the two machines together.
//
// The library has no sub-wizards (WIZ-011 in docs/ROADMAP.md). The catalog
// scenario is the outer wizard, a group booking; its "travellers" step is
// meant to host a second wizard, "add a traveller", once per seat. This file
// holds the workaround an application writes today, `hostTravellerWizard()`,
// and the tests of what the two machines have to agree on. The same in a
// binding: `examples/react-examples/tests/nested-wizard.test.tsx`.

/** The step of the outer wizard that hosts the inner one. */
const HOST_STEP = "travellers";

/** A key-value store both wizards keep their drafts in, e.g. sessionStorage. */
function createStore() {
	const records = new Map<string, unknown>();
	return {
		keys: (): string[] => [...records.keys()].sort(),
		adapter<T>(key: string): WizardPersistenceAdapter<T> {
			return {
				load: () =>
					(records.get(key) as PersistedWizardSnapshot<T> | undefined) ?? null,
				save: (snapshot) => {
					records.set(key, structuredClone(snapshot));
				},
				clear: () => {
					records.delete(key);
				},
			};
		},
	};
}

type Store = ReturnType<typeof createStore>;

interface TravellerHost {
	/**
	 * Register it on the outer machine. A plugin is how the host hears that
	 * the outer wizard arrived on the hosting step, left it or was reset.
	 */
	plugin: WizardPlugin<TripData>;
	/**
	 * The other half of the wiring. A plugin only gets a read-only view of
	 * its machine, and writing the result of the inner wizard into the outer
	 * data needs `updateData`: the host must be given the machine itself.
	 */
	attach: (outer: WizardMachine<TripData>) => void;
	/** The inner machine, while the outer wizard shows the hosting step. */
	inner: () => WizardMachine<TravellerDraft> | null;
	/** Opens an entry of the list in the inner wizard. */
	edit: (index: number) => void;
	remove: (index: number) => void;
	/** The entry the inner wizard is editing, or `null` for a new traveller. */
	editing: () => number | null;
	/** The inner machines that were taken down, oldest first. */
	closed: WizardMachine<TravellerDraft>[];
}

interface HostOptions {
	/** Where the inner wizard keeps its draft. Default: nowhere. */
	store?: Store;
	/** The inner definition. Default: the scenario's traveller wizard. */
	definition?: WizardDefinition<TravellerDraft>;
}

/**
 * The workaround for a nested wizard: a second `WizardMachine` whose life
 * follows one step of the outer wizard.
 *
 * - The outer wizard arrives on the hosting step: an inner machine is built
 *   (while a seat is free).
 * - The inner wizard completes: its result is written into the outer data,
 *   and it starts over for the next traveller.
 * - The outer wizard leaves the step or is reset: the inner machine is
 *   destroyed. On a reset its stored draft is cleared as well.
 */
function hostTravellerWizard(options: HostOptions = {}): TravellerHost {
	const definition = options.definition ?? createTravellerDefinition();
	let view: WizardMachineReadonly<TripData> | null = null;
	let outer: WizardMachine<TripData> | null = null;
	let inner: WizardMachine<TravellerDraft> | null = null;
	let persistence: PersistencePlugin<TravellerDraft> | null = null;
	let editing: number | null = null;
	const closed: WizardMachine<TravellerDraft>[] = [];

	const trip = (): TripData =>
		(view as WizardMachineReadonly<TripData>).snapshot.data as TripData;
	const seatsLeft = (): number =>
		(trip().travellerCount ?? 0) - trip().travellers.length;

	const close = (): void => {
		if (inner) {
			closed.push(inner);
			// Flushes the draft the persistence plugin still has to write.
			void inner.destroy();
		}
		inner = null;
		persistence = null;
		editing = null;
	};

	const open = (): void => {
		// The inner wizard sees the trip through its context. A getter keeps it
		// current: the context object is handed over once, when the machine is
		// built.
		const context: TravellerContext = {
			trip: {
				get needsPassport() {
					return needsPassport(trip().destination);
				},
			},
		};
		const draft = options.store
			? createPersistencePlugin<TravellerDraft>({
					name: "traveller-draft",
					adapter: options.store.adapter("traveller-draft"),
					debounceMs: 0,
				})
			: null;
		const machine: WizardMachine<TravellerDraft> = new WizardMachine(
			definition,
			context,
			{ ...blankTraveller },
			{
				onComplete: (data) => finished(machine, data),
				onCancel: () => {
					// The run is abandoned: an entry that was being edited stays as
					// it is. cancel() resets the inner wizard itself.
					editing = null;
				},
			},
			draft ? [draft] : [],
		);
		inner = machine;
		persistence = draft;
	};

	/** One run of the inner wizard is done. */
	const finished = (
		machine: WizardMachine<TravellerDraft>,
		draft: TravellerDraft,
	): void => {
		// destroy() does not stop a machine: one that was submitting when the
		// outer wizard left the step still completes and reports it.
		if (machine !== inner || !outer) {
			return;
		}
		const traveller = toTraveller(draft, needsPassport(trip().destination));
		const index = editing;
		outer.updateData((data) => ({
			...data,
			travellers:
				index === null
					? [...data.travellers, traveller]
					: data.travellers.map((entry, at) =>
							at === index ? traveller : entry,
						),
		}));
		editing = null;
		if (seatsLeft() > 0) {
			// The same machine runs again for the next traveller.
			machine.reset({ ...blankTraveller });
		} else {
			close();
		}
	};

	/** Brings the inner wizard in line with the step the outer one is on. */
	const follow = (stepId: string): void => {
		if (stepId !== HOST_STEP) {
			close();
		} else if (!inner && seatsLeft() > 0) {
			open();
		}
	};

	return {
		plugin: {
			name: "traveller-host",
			// A restored draft can put the outer wizard on the hosting step
			// without any transition, so the step is looked at here too.
			onInit(machine) {
				view = machine;
				follow(machine.snapshot.currentStepId);
			},
			afterTransition: (event) => follow(event.toStepId),
			onReset() {
				const draft = persistence;
				close();
				// The draft of a traveller belongs to the booking that is gone.
				void draft?.clear();
				void options.store?.adapter("traveller-draft").clear();
			},
			destroy: () => close(),
		},
		attach(machine) {
			outer = machine;
		},
		inner: () => inner,
		edit(index) {
			const traveller = trip().travellers[index];
			if (!traveller) {
				throw new Error(`There is no traveller ${index}`);
			}
			if (!inner) {
				open();
			}
			editing = index;
			// reset(data) puts the inner wizard on its first step with the entry.
			inner?.reset(toDraft(traveller));
		},
		remove(index) {
			outer?.updateData((data) => ({
				...data,
				travellers: data.travellers.filter((_entry, at) => at !== index),
			}));
			follow((view as WizardMachineReadonly<TripData>).snapshot.currentStepId);
		},
		editing: () => editing,
		closed,
	};
}

const settled = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

const lisbon = {
	destination: "lisbon" as const,
	departureDate: "2027-05-14",
	travellerCount: 2,
};

const ada: Traveller = {
	firstName: "Ada",
	lastName: "Lovelace",
	dateOfBirth: "1985-12-10",
	passportNumber: "",
	meal: "vegetarian",
};
const charles: Traveller = {
	firstName: "Charles",
	lastName: "Babbage",
	dateOfBirth: "1981-12-26",
	passportNumber: "",
	meal: "standard",
};

interface Booking {
	outer: WizardMachine<TripData>;
	host: TravellerHost;
	fixture: NestedWizardFixture;
	errors: Error[];
	changes: string[][];
}

/** Builds the outer wizard with its host, as a page load does. */
async function load(
	options: HostOptions & { fixture?: NestedWizardFixture } = {},
): Promise<Booking> {
	const fixture = options.fixture ?? createNestedWizardFixture();
	const instance = nestedWizard.create(
		undefined,
		fixture,
	) as unknown as ScenarioInstance<TripData>;
	const host = hostTravellerWizard(options);
	const errors: Error[] = [];
	const changes: string[][] = [];
	const plugins: WizardPlugin<TripData>[] = [];
	if (options.store) {
		plugins.push(
			createPersistencePlugin<TripData>({
				name: "booking-draft",
				adapter: options.store.adapter("booking"),
				debounceMs: 0,
			}),
		);
	}
	// After the persistence plugin: its onInit restores a stored booking, and
	// the host's onInit then finds the outer wizard on the restored step.
	plugins.push(host.plugin);
	const outer = new WizardMachine<TripData>(
		instance.definition,
		instance.context ?? {},
		instance.initialData,
		{
			onError: (error) => errors.push(error),
			onDataChange: (_previous, _next, changed) =>
				changes.push(changed.map(String)),
		},
		plugins,
	);
	host.attach(outer);
	await settled();
	return { outer, host, fixture, errors, changes };
}

/** The outer wizard on the hosting step of a trip to `destination`. */
async function onTravellers(
	options: HostOptions & {
		destination?: TripData["destination"];
		fixture?: NestedWizardFixture;
	} = {},
): Promise<Booking> {
	const booking = await load(options);
	booking.outer.updateData((data) => ({
		...data,
		...lisbon,
		destination: options.destination ?? "lisbon",
	}));
	await booking.outer.goNext();
	expect(booking.outer.snapshot.currentStepId).toBe(HOST_STEP);
	booking.changes.length = 0;
	return booking;
}

/** The inner machine, which must be open. */
function innerOf(host: TravellerHost): WizardMachine<TravellerDraft> {
	const inner = host.inner();
	if (!inner) {
		throw new Error("the inner wizard is not open");
	}
	return inner;
}

/** Plays one run of the inner wizard to the end. */
async function enter(
	inner: WizardMachine<TravellerDraft>,
	traveller: Traveller,
): Promise<void> {
	inner.updateData((data) => ({
		...data,
		firstName: traveller.firstName,
		lastName: traveller.lastName,
		dateOfBirth: traveller.dateOfBirth,
	}));
	await inner.goNext();
	if (inner.snapshot.currentStepId === "passport") {
		inner.updateField("passportNumber", traveller.passportNumber);
		await inner.goNext();
	}
	expect(inner.snapshot.currentStepId).toBe("meal");
	inner.updateField("meal", traveller.meal);
	await inner.submit();
}

describe("nested-wizard: the inner wizard and the outer data", () => {
	it("opens the inner wizard when the outer one arrives on the hosting step, not before", async () => {
		const { outer, host } = await load();
		expect(host.inner()).toBeNull();

		outer.updateData((data) => ({ ...data, ...lisbon }));
		await outer.goNext();

		const inner = innerOf(host);
		expect(inner.snapshot.currentStepId).toBe("identity");
		expect(inner.snapshot.data).toEqual(blankTraveller);
		// Two machines, two busy locks: neither knows the other.
		expect(outer.isBusy).toBe(false);
		expect(inner.isBusy).toBe(false);
		await outer.destroy();
	});

	it("writes each finished run into the outer data and starts the next one", async () => {
		const { outer, host, changes, errors } = await onTravellers();
		const inner = innerOf(host);

		await enter(inner, ada);

		expect(outer.snapshot.data.travellers).toEqual([ada]);
		expect(changes).toEqual([["travellers"]]);
		// The same inner machine, ready for the second traveller.
		expect(host.inner()).toBe(inner);
		expect(inner.snapshot).toMatchObject({
			currentStepId: "identity",
			isCompleted: false,
			data: blankTraveller,
		});
		// The outer wizard is still on the hosting step, and stays: its own
		// validator counts the travellers.
		expect(outer.snapshot.currentStepId).toBe(HOST_STEP);
		await expect(outer.goNext()).rejects.toThrow("Validation failed");
		expect(outer.snapshot.validationErrors).toEqual({
			travellers: MESSAGES.addTravellers(1),
		});

		await enter(inner, charles);

		expect(outer.snapshot.data.travellers).toEqual([ada, charles]);
		// Every seat is taken: the inner wizard is gone.
		expect(host.inner()).toBeNull();
		expect(inner.isDestroyed).toBe(true);
		await outer.goNext();
		expect(outer.snapshot.currentStepId).toBe("extras");
		expect(errors.map((error) => error.name)).toEqual([
			"WizardValidationError",
		]);
		await outer.destroy();
	});

	it("lets the inner wizard read the trip of the outer one through its context", async () => {
		const { outer, host } = await onTravellers({ destination: "kyoto" });
		const inner = innerOf(host);
		await settled();
		// Kyoto needs a passport: the step is in.
		expect(inner.getStepStatus("passport")).toBe("pristine");

		inner.updateData((data) => ({
			...data,
			firstName: "Ada",
			lastName: "Lovelace",
			dateOfBirth: "1985-12-10",
		}));
		await inner.goNext();
		expect(inner.snapshot.currentStepId).toBe("passport");
		await expect(inner.goNext()).rejects.toThrow("Validation failed");
		expect(inner.snapshot.validationErrors).toEqual({
			passportNumber: TRAVELLER_MESSAGES.passportNumber,
		});
		inner.updateField("passportNumber", "X1234567");
		await inner.goNext();
		inner.updateField("meal", "vegan");
		await inner.submit();

		expect(outer.snapshot.data.travellers).toEqual([
			{ ...ada, passportNumber: "X1234567", meal: "vegan" },
		]);
		await outer.destroy();
	});

	it("skips the passport step of the inner wizard for a trip that needs none", async () => {
		const { outer, host } = await onTravellers({ destination: "reykjavik" });
		const inner = innerOf(host);
		await settled();

		expect(inner.getStepStatus("passport")).toBe("skipped");
		expect(inner.snapshot.progress.enabledStepIds).toEqual([
			"identity",
			"meal",
		]);
		await outer.destroy();
	});

	it("opens an entry of the list in the inner wizard and replaces it", async () => {
		const { outer, host } = await onTravellers();
		await enter(innerOf(host), ada);
		await enter(innerOf(host), charles);
		expect(host.inner()).toBeNull();

		host.edit(0);
		const inner = innerOf(host);
		await settled();
		// reset(data): the first step, with the entry.
		expect(inner.snapshot.currentStepId).toBe("identity");
		expect(inner.snapshot.data).toEqual(toDraft(ada));
		inner.updateField("firstName", "Augusta Ada");
		await inner.goNext();
		await inner.submit();

		expect(outer.snapshot.data.travellers).toEqual([
			{ ...ada, firstName: "Augusta Ada" },
			charles,
		]);
		expect(host.inner()).toBeNull();
		await outer.destroy();
	});

	it("frees a seat when a traveller is removed, and the inner wizard is back", async () => {
		const { outer, host } = await onTravellers();
		await enter(innerOf(host), ada);
		await enter(innerOf(host), charles);

		host.remove(0);

		expect(outer.snapshot.data.travellers).toEqual([charles]);
		expect(innerOf(host).snapshot.currentStepId).toBe("identity");
		await expect(outer.goNext()).rejects.toThrow("Validation failed");
		await outer.destroy();
	});

	it("books the trip with the travellers the inner wizard entered", async () => {
		const { outer, host, fixture } = await onTravellers();
		await enter(innerOf(host), ada);
		await enter(innerOf(host), charles);
		await outer.goNext();
		outer.updateField("contactEmail", "ada@example.com");
		await outer.goNext();
		outer.updateField("acceptTerms", true);
		await outer.submit();

		expect(outer.snapshot.isCompleted).toBe(true);
		expect(fixture.booked).toHaveLength(1);
		expect(fixture.booked[0]?.travellers).toEqual([ada, charles]);
		expect(host.inner()).toBeNull();
		await outer.destroy();
	});
});

describe("nested-wizard: cancel in the inner wizard", () => {
	it("discards the run and writes nothing", async () => {
		const { outer, host, changes } = await onTravellers();
		const inner = innerOf(host);
		inner.updateData((data) => ({ ...data, ...toDraft(ada) }));
		await inner.goNext();
		expect(inner.snapshot.currentStepId).toBe("meal");

		await inner.cancel();

		expect(inner.snapshot.currentStepId).toBe("identity");
		expect(inner.snapshot.data).toEqual(blankTraveller);
		expect(outer.snapshot.data.travellers).toEqual([]);
		expect(changes).toEqual([]);
		// The outer wizard did not notice anything.
		expect(outer.snapshot.currentStepId).toBe(HOST_STEP);
		expect(host.inner()).toBe(inner);
		await outer.destroy();
	});

	it("leaves the entry that was being edited as it is", async () => {
		const { outer, host } = await onTravellers();
		await enter(innerOf(host), ada);
		host.edit(0);
		const inner = innerOf(host);
		inner.updateField("firstName", "Somebody else");
		await inner.goNext();

		await inner.cancel();

		expect(outer.snapshot.data.travellers).toEqual([ada]);
		expect(host.editing()).toBeNull();
		// cancel() returned the inner wizard to the data of its last
		// reset(data): the entry, not a blank form. The host has to reset it
		// once more before the next traveller is entered.
		expect(inner.snapshot.data).toEqual(toDraft(ada));
		inner.reset({ ...blankTraveller });
		await enter(inner, charles);
		expect(outer.snapshot.data.travellers).toEqual([ada, charles]);
		await outer.destroy();
	});
});

describe("nested-wizard: the outer wizard moves while the inner one is in the middle", () => {
	it("Back in the outer wizard takes the inner one down; without a stored draft it starts over", async () => {
		const { outer, host } = await onTravellers();
		const first = innerOf(host);
		first.updateData((data) => ({ ...data, ...toDraft(ada) }));
		await first.goNext();
		expect(first.snapshot.currentStepId).toBe("meal");

		// Nothing in the inner wizard can hold the outer one back.
		await outer.goPrevious();

		expect(outer.snapshot.currentStepId).toBe("trip");
		expect(host.inner()).toBeNull();
		expect(first.isDestroyed).toBe(true);
		expect(outer.snapshot.data.travellers).toEqual([]);

		await outer.goNext();
		const second = innerOf(host);
		expect(second).not.toBe(first);
		expect(second.snapshot.currentStepId).toBe("identity");
		expect(second.snapshot.data).toEqual(blankTraveller);
		await outer.destroy();
	});

	it("Back and forth keeps the half-entered traveller when the inner wizard stores its draft", async () => {
		const store = createStore();
		const { outer, host } = await onTravellers({ store });
		const first = innerOf(host);
		first.updateData((data) => ({ ...data, ...toDraft(ada), meal: "" }));
		await first.goNext();
		await settled();
		expect(store.keys()).toEqual(["booking", "traveller-draft"]);

		await outer.goPrevious();
		await settled();
		expect(host.inner()).toBeNull();
		// Destroying a machine does not clear what it stored.
		expect(store.keys()).toEqual(["booking", "traveller-draft"]);

		await outer.goNext();
		const second = innerOf(host);
		await settled();

		expect(second).not.toBe(first);
		expect(second.snapshot.currentStepId).toBe("meal");
		expect(second.snapshot.data).toEqual({ ...toDraft(ada), meal: "" });
		second.updateField("meal", ada.meal);
		await second.submit();
		expect(outer.snapshot.data.travellers).toEqual([ada]);
		await outer.destroy();
	});

	it("a jump from the step list leaves the hosting step like Back does", async () => {
		const { outer, host } = await onTravellers();
		const inner = innerOf(host);

		// The hosting step is invalid (no travellers yet), so the jump has to
		// skip its validation.
		await outer.goTo("extras", { skipValidation: true });

		expect(host.inner()).toBeNull();
		expect(inner.isDestroyed).toBe(true);
		await outer.goTo(HOST_STEP, { skipValidation: true });
		expect(innerOf(host)).not.toBe(inner);
		await outer.destroy();
	});

	it("a destroyed inner machine still finishes what it was doing: the host must ignore it", async () => {
		// The last step of the inner wizard asks a server, which takes time.
		let answer: (result: ValidationResult) => void = () => {};
		const base = createTravellerDefinition();
		const definition: WizardDefinition<TravellerDraft> = {
			...base,
			steps: {
				...base.steps,
				meal: {
					...(base.steps.meal as (typeof base.steps)[string]),
					validate: () =>
						new Promise<ValidationResult>((resolve) => {
							answer = resolve;
						}),
				},
			},
		};
		const { outer, host } = await onTravellers({ definition });
		const inner = innerOf(host);
		inner.updateData((data) => ({ ...data, ...toDraft(ada) }));
		await inner.goNext();
		const submitting = inner.submit();
		await settled();
		expect(inner.isBusy).toBe(true);

		// The user presses Back in the outer wizard meanwhile.
		await outer.goPrevious();
		expect(inner.isDestroyed).toBe(true);
		answer({ valid: true });
		await submitting;

		// Only the host's own check keeps the traveller out of a step the user
		// has left: the machine went on after destroy(), completed and fired
		// onComplete (FINDING-34).
		expect(outer.snapshot.data.travellers).toEqual([]);
		expect(outer.snapshot.currentStepId).toBe("trip");
		expectKnownMismatch(
			"FINDING-34: destroy() does not stop a wizard that is validating or submitting",
			{
				expected: { completed: false },
				observed: { completed: true },
				actual: { completed: inner.snapshot.isCompleted },
			},
		);
		await outer.destroy();
	});
});

// FINDING-34 without a race and without a host: `destroy()` destroys the
// plugins of a machine and nothing else. Every method goes on working.
describe("nested-wizard: the inner machine after destroy()", () => {
	/** A traveller wizard on its last step, filled in, then destroyed. */
	async function destroyedOnTheLastStep() {
		const calls: string[] = [];
		const machine = new WizardMachine<TravellerDraft>(
			createTravellerDefinition(),
			{ trip: { needsPassport: false } } satisfies TravellerContext,
			{ ...blankTraveller },
			{
				onStepEnter: (stepId) => calls.push(`enter:${stepId}`),
				onStepLeave: (stepId) => calls.push(`leave:${stepId}`),
				onDataChange: (_before, _after, fields) =>
					calls.push(`data:${fields.join(",")}`),
				onComplete: (data) => calls.push(`complete:${data.firstName}`),
				onReset: () => calls.push("reset"),
			},
			[{ name: "witness", onComplete: () => void calls.push("plugin") }],
		);
		await enterUpTo(machine, ada);
		expect(machine.snapshot.currentStepId).toBe("meal");

		await machine.destroy();
		expect(machine.isDestroyed).toBe(true);
		calls.length = 0;
		return { machine, calls };
	}

	/** Like `enter()`, without the submit. */
	async function enterUpTo(
		machine: WizardMachine<TravellerDraft>,
		traveller: Traveller,
	): Promise<void> {
		machine.updateData((data) => ({
			...data,
			firstName: traveller.firstName,
			lastName: traveller.lastName,
			dateOfBirth: traveller.dateOfBirth,
			meal: traveller.meal,
		}));
		await machine.goNext();
	}

	it("FINDING-34: submit() on a destroyed machine completes it and calls onComplete", async () => {
		const { machine, calls } = await destroyedOnTheLastStep();

		// Whether the call itself resolves or rejects is for the fix to say.
		const outcome = await machine.submit().then(
			() => "resolved",
			() => "rejected",
		);
		await settled();

		expect(machine.isDestroyed).toBe(true);
		expectKnownMismatch(
			"FINDING-34: destroy() does not stop a wizard: a destroyed machine still submits",
			{
				expected: { completed: false, calls: [] },
				// The plugins are gone ("plugin" is missing); the wizard is not.
				observed: { completed: true, calls: ["complete:Ada"] },
				actual: { completed: machine.snapshot.isCompleted, calls },
			},
		);
		// As it is today the call resolves: this line changes with the fix if
		// a destroyed machine is to reject.
		expect(outcome).toBe("resolved");
	});

	it("FINDING-34: a destroyed machine still navigates, takes data and resets", async () => {
		const { machine, calls } = await destroyedOnTheLastStep();

		await machine.goPrevious().catch(() => {});
		machine.updateField("firstName", "Grace");
		const afterTheMove = {
			step: machine.snapshot.currentStepId,
			firstName: machine.snapshot.data.firstName,
		};
		machine.reset();
		await settled();

		expectKnownMismatch(
			"FINDING-34: destroy() does not stop a wizard: every method of a destroyed machine goes on working",
			{
				expected: {
					afterTheMove: { step: "meal", firstName: "Ada" },
					afterTheReset: { step: "meal", firstName: "Ada" },
					calls: [],
				},
				observed: {
					afterTheMove: { step: "identity", firstName: "Grace" },
					afterTheReset: { step: "identity", firstName: "" },
					calls: [
						"leave:meal",
						"enter:identity",
						"data:firstName",
						"reset",
						"enter:identity",
					],
				},
				actual: {
					afterTheMove,
					afterTheReset: {
						step: machine.snapshot.currentStepId,
						firstName: machine.snapshot.data.firstName,
					},
					calls,
				},
			},
		);
	});
});

describe("nested-wizard: reset and cancel of the outer wizard", () => {
	it("reset destroys the inner wizard and clears the drafts of both", async () => {
		const store = createStore();
		const { outer, host } = await onTravellers({ store });
		const inner = innerOf(host);
		await enter(inner, ada);
		inner.updateField("firstName", "Charles");
		await settled();
		expect(store.keys()).toEqual(["booking", "traveller-draft"]);

		outer.reset();
		await settled();

		expect(outer.snapshot.currentStepId).toBe("trip");
		expect(outer.snapshot.data.travellers).toEqual([]);
		expect(host.inner()).toBeNull();
		expect(inner.isDestroyed).toBe(true);
		// The outer plugin cleared its own record. The inner record is the
		// host's job: destroy() leaves it, and the next booking would find the
		// half-entered traveller of this one.
		expect(store.keys()).toEqual([]);

		outer.updateData((data) => ({ ...data, ...lisbon }));
		await outer.goNext();
		await settled();
		expect(innerOf(host).snapshot.data).toEqual(blankTraveller);
		await outer.destroy();
	});

	it("cancel does the same", async () => {
		const store = createStore();
		const { outer, host } = await onTravellers({ store });
		const inner = innerOf(host);
		inner.updateField("firstName", "Ada");
		await settled();

		await outer.cancel();
		await settled();

		expect(outer.snapshot.currentStepId).toBe("trip");
		expect(host.inner()).toBeNull();
		expect(inner.isDestroyed).toBe(true);
		expect(store.keys()).toEqual([]);
		await outer.destroy();
	});

	it("destroying the outer machine takes the inner one with it", async () => {
		const { outer, host } = await onTravellers();
		const inner = innerOf(host);

		await outer.destroy();

		expect(host.inner()).toBeNull();
		expect(inner.isDestroyed).toBe(true);
	});
});

describe("nested-wizard: both wizards survive a reload", () => {
	it("restores the booking on the hosting step and the traveller that was being entered", async () => {
		const store = createStore();
		const fixture = createNestedWizardFixture();
		const before = await onTravellers({ store, fixture });
		await enter(innerOf(before.host), ada);
		const half = innerOf(before.host);
		half.updateData((data) => ({ ...data, ...toDraft(charles), meal: "" }));
		await half.goNext();
		await settled();
		expect(store.keys()).toEqual(["booking", "traveller-draft"]);

		// The page is reloaded: both machines are gone, the store is not.
		await before.outer.destroy();
		const { outer, host } = await load({ store, fixture });

		// No transition happened, and the host still found its step.
		expect(outer.snapshot.currentStepId).toBe(HOST_STEP);
		expect(outer.snapshot.data.travellers).toEqual([ada]);
		expect(outer.history).toEqual(["trip", HOST_STEP]);
		const inner = innerOf(host);
		expect(inner).not.toBe(half);
		expect(inner.snapshot.currentStepId).toBe("meal");
		expect(inner.snapshot.data).toEqual({ ...toDraft(charles), meal: "" });

		inner.updateField("meal", charles.meal);
		await inner.submit();
		await settled();

		expect(outer.snapshot.data.travellers).toEqual([ada, charles]);
		expect(host.inner()).toBeNull();
		// The inner record went with the finished run; the booking is stored
		// with both travellers.
		expect(store.keys()).toEqual(["booking"]);
		const again = await load({ store, fixture });
		expect(again.outer.snapshot.data.travellers).toEqual([ada, charles]);
		expect(again.host.inner()).toBeNull();
		await outer.destroy();
		await again.outer.destroy();
	});

	it("a finished booking leaves nothing behind", async () => {
		const store = createStore();
		const { outer, host } = await onTravellers({ store });
		await enter(innerOf(host), ada);
		await enter(innerOf(host), charles);
		await outer.goNext();
		outer.updateField("contactEmail", "ada@example.com");
		await outer.goNext();
		outer.updateField("acceptTerms", true);
		await outer.submit();
		await settled();

		expect(outer.snapshot.isCompleted).toBe(true);
		expect(store.keys()).toEqual([]);
		await outer.destroy();
	});
});
