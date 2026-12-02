import {
	type WizardData,
	WizardMachine,
	WizardRestoreError,
	type WizardSerializedState,
	type WizardState,
} from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { serverDraft } from "../src/scenarios/state/server-draft";
import {
	createServerDraftFixture,
	type ServerDraftFixture,
} from "../src/scenarios/state/server-draft/fixture";
import { initialListingData } from "../src/scenarios/state/server-draft/types";
import { expectKnownMismatch } from "../src/testing";

// Dedicated tests of the scenario "server-draft": `serialize()` and
// `restore()` called by hand, which is what an app does when it keeps the
// draft itself instead of leaving it to the persistence plugin. The generic
// runner has no control for either.

const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

type Serialized = WizardSerializedState<WizardData>;

interface Wizard {
	fixture: ServerDraftFixture;
	machine: WizardMachine<WizardData>;
	/** Every `onStateChange` since the machine was built. */
	changes: WizardState<WizardData>[];
	errors: Error[];
}

/** The listing wizard of the scenario on a bare machine, without plugins. */
function createWizard(fixture = createServerDraftFixture()): Wizard {
	const instance = serverDraft.create({}, fixture);
	const changes: WizardState<WizardData>[] = [];
	const errors: Error[] = [];
	const machine = new WizardMachine<WizardData>(
		instance.definition,
		instance.context ?? {},
		instance.initialData,
		{
			onStateChange: (state) => changes.push(state),
			onError: (error) => errors.push(error),
		},
	);
	return { fixture, machine, changes, errors };
}

/** A wizard that the user took to the details step and filled in there. */
async function wizardOnDetails(): Promise<Wizard> {
	const wizard = createWizard();
	wizard.machine.updateField("title", "Sunny flat by the park");
	wizard.machine.updateField("propertyType", "flat");
	await wizard.machine.goNext();
	wizard.machine.updateField("bedrooms", 2);
	wizard.machine.updateField("monthlyRent", 1450);
	return wizard;
}

/** What a snapshot looks like after a trip to a server and back. */
const overTheWire = (state: Serialized): Serialized =>
	JSON.parse(JSON.stringify(state));

describe("server-draft: serialize()", () => {
	it("returns the whole runtime state as plain JSON", async () => {
		const { machine } = await wizardOnDetails();

		const state = machine.serialize();

		expect(state).toEqual({
			version: 1,
			currentStepId: "details",
			data: {
				...initialListingData,
				title: "Sunny flat by the park",
				propertyType: "flat",
				bedrooms: 2,
				monthlyRent: 1450,
			},
			isValid: true,
			isCompleted: false,
			validationErrors: undefined,
			stepStatuses: {
				basics: "completed",
				details: "active",
				availability: "pristine",
				publish: "pristine",
			},
			visitedSteps: ["basics", "details"],
			history: ["basics", "details"],
		});
		// Nothing is lost on the way to a server.
		expect(overTheWire(state)).toEqual(state);
	});

	it("hands out a copy: changing it does not change the wizard", async () => {
		const { machine } = await wizardOnDetails();

		const state = machine.serialize();
		state.data.title = "Changed outside";
		state.history.push("publish");
		state.stepStatuses.details = "error";

		expect(machine.snapshot.data.title).toBe("Sunny flat by the park");
		expect(machine.history).toEqual(["basics", "details"]);
		expect(machine.snapshot.stepStatuses.details).toBe("active");
	});
});

describe("server-draft: restore()", () => {
	it("brings a wizard back to where another one was", async () => {
		const source = await wizardOnDetails();
		const saved = overTheWire(source.machine.serialize());
		const target = createWizard();
		await tick();

		target.machine.restore(saved);
		await tick();

		expect(target.machine.snapshot).toMatchObject({
			currentStepId: "details",
			data: saved.data,
			isCompleted: false,
			canGoBack: true,
			stepStatuses: saved.stepStatuses,
		});
		expect(target.machine.snapshot.progress.percentage).toBe(25);
		expect(target.machine.history).toEqual(["basics", "details"]);
		expect(target.machine.visited).toEqual(["basics", "details"]);
		expect(target.errors).toEqual([]);
		// A valid step: what goes in comes out again.
		expect(overTheWire(target.machine.serialize())).toEqual(saved);

		// The history is real: Back and Next work from here.
		await target.machine.goPrevious();
		expect(target.machine.snapshot.currentStepId).toBe("basics");
		await target.machine.goNext();
		await target.machine.goNext();
		expect(target.machine.snapshot.currentStepId).toBe("availability");
	});

	it("keeps its own copy of the snapshot", async () => {
		const source = await wizardOnDetails();
		const saved = source.machine.serialize();
		const target = createWizard();

		target.machine.restore(saved);
		saved.data.title = "Changed outside";
		saved.history.push("publish");

		expect(target.machine.snapshot.data.title).toBe("Sunny flat by the park");
		expect(target.machine.history).toEqual(["basics", "details"]);
	});

	it("does not run the hooks of a step and reports no data change", async () => {
		const source = await wizardOnDetails();
		const saved = overTheWire(source.machine.serialize());
		const fixture = createServerDraftFixture();
		const instance = serverDraft.create({}, fixture);
		const events: string[] = [];
		const machine = new WizardMachine<WizardData>(
			instance.definition,
			instance.context ?? {},
			instance.initialData,
			{
				onStepEnter: (stepId) => events.push(`enter:${stepId}`),
				onStepLeave: (stepId) => events.push(`leave:${stepId}`),
				onDataChange: () => events.push("data"),
			},
		);
		await tick();
		expect(events).toEqual(["enter:basics"]);

		machine.restore(saved);
		await tick();

		// Neither left nor entered, although the step and the data changed.
		expect(events).toEqual(["enter:basics"]);
		expect(machine.snapshot.currentStepId).toBe("details");
	});

	it("supersedes a submit that is still running", async () => {
		const fixture = createServerDraftFixture({ hold: ["publish"] });
		const { machine } = createWizard(fixture);
		machine.setData({
			title: "Sunny flat by the park",
			propertyType: "flat",
			bedrooms: 2,
			monthlyRent: 1450,
			description: "",
			availableFrom: "2027-02-01",
			contactEmail: "ada@example.com",
			acceptTerms: true,
		});
		await machine.goNext();
		const onDetails = machine.serialize();
		await machine.goNext();
		await machine.goNext();
		const publishing = machine.submit();
		await tick();
		expect(fixture.gates.waiting()).toEqual(["publish"]);

		machine.restore(onDetails);
		fixture.gates.release("publish");
		await publishing;

		// The listing service was called and answered; the wizard was put
		// somewhere else meanwhile and is not completed over the restored state.
		expect(fixture.published).toHaveLength(1);
		expect(machine.snapshot.isCompleted).toBe(false);
		expect(machine.snapshot.currentStepId).toBe("details");
	});

	// FINDING-27: restore() validates the restored step right away and
	// publishes the result. The API reference says it "emits one
	// onStateChange event"; the snapshot said the step was valid and had no
	// errors.
	it("FINDING-27: restore() validates the restored step and publishes the verdict", async () => {
		const source = createWizard();
		source.machine.updateField("title", "Sunny flat by the park");
		source.machine.updateField("propertyType", "flat");
		// Just arrived on the details step: nothing typed, nothing refused.
		await source.machine.goNext();
		const saved = overTheWire(source.machine.serialize());
		expect(saved).toMatchObject({ currentStepId: "details", isValid: true });
		expect(saved.validationErrors).toBeUndefined();
		const target = createWizard();
		await tick();
		target.changes.length = 0;

		target.machine.restore(saved);
		await tick();

		// The restore itself took: the step and the data are the stored ones.
		expect(target.machine.snapshot.currentStepId).toBe("details");
		expect(target.machine.snapshot.data).toEqual(saved.data);
		const restored = overTheWire(target.machine.serialize());
		expectKnownMismatch(
			"FINDING-27: restore() validates the restored step and shows its errors",
			{
				// The API reference: "emits one onStateChange event". The stored
				// snapshot said the step was valid and had no errors.
				expected: {
					stateChanges: 1,
					isValid: true,
					validationErrors: undefined,
					roundTrip: true,
				},
				observed: {
					stateChanges: 2,
					isValid: false,
					validationErrors: {
						bedrooms: "Enter the number of bedrooms",
						monthlyRent: "Enter the monthly rent",
					},
					roundTrip: false,
				},
				actual: {
					stateChanges: target.changes.length,
					isValid: target.machine.snapshot.isValid,
					validationErrors: target.machine.snapshot.validationErrors,
					roundTrip: JSON.stringify(restored) === JSON.stringify(saved),
				},
			},
		);
	});
});

describe("server-draft: a snapshot of an older definition", () => {
	/** A draft of the release that asked for the price on a step of its own. */
	async function olderSnapshot(
		change: (state: Serialized) => void,
	): Promise<Serialized> {
		const source = await wizardOnDetails();
		const state = overTheWire(source.machine.serialize());
		change(state);
		return state;
	}

	it.each<[string, (state: Serialized) => void, string]>([
		[
			"stands on a step that no longer exists",
			(state) => {
				state.currentStepId = "pricing";
				state.history = ["basics", "pricing"];
			},
			'Serialized current step "pricing" does not exist',
		],
		[
			"went through a step that no longer exists",
			(state) => {
				state.history = ["basics", "pricing", "details"];
			},
			'Serialized step "pricing" does not exist',
		],
		[
			"visited a step that no longer exists",
			(state) => {
				state.visitedSteps = ["basics", "pricing", "details"];
			},
			'Serialized step "pricing" does not exist',
		],
		[
			"has a status for a step that no longer exists",
			(state) => {
				state.stepStatuses.pricing = "completed";
			},
			'Serialized step status references unknown step "pricing"',
		],
	])("is refused when it %s", async (_case, change, message) => {
		const saved = await olderSnapshot(change);
		const target = createWizard();
		target.machine.updateField("title", "Loft near the station");
		await tick();
		target.changes.length = 0;

		expect(() => target.machine.restore(saved)).toThrow(WizardRestoreError);
		expect(() => target.machine.restore(saved)).toThrow(message);

		// Refused before anything was touched: the wizard is as it was, and
		// the caller got the error, not `onError`.
		await tick();
		expect(target.machine.snapshot.currentStepId).toBe("basics");
		expect(target.machine.snapshot.data.title).toBe("Loft near the station");
		expect(target.machine.history).toEqual(["basics"]);
		expect(target.changes).toEqual([]);
		expect(target.errors).toEqual([]);
		// And it still works.
		target.machine.updateField("propertyType", "room");
		await target.machine.goNext();
		expect(target.machine.snapshot.currentStepId).toBe("details");
	});

	it("is accepted when a step was added since: the new step starts pristine", async () => {
		// Saved before the availability step existed.
		const saved = await olderSnapshot((state) => {
			delete state.stepStatuses.availability;
		});
		const target = createWizard();

		target.machine.restore(saved);

		expect(target.machine.snapshot.stepStatuses).toEqual({
			basics: "completed",
			details: "active",
			availability: "pristine",
			publish: "pristine",
		});
	});

	it("is accepted when a field was added since, and the field is then missing", async () => {
		// Saved before the listing had an email for enquiries.
		const saved = await olderSnapshot((state) => {
			delete state.data.contactEmail;
		});
		const target = createWizard();

		target.machine.restore(saved);

		// restore() replaces the data. It does not merge with the initial
		// data, so the wizard now holds no value at all for the new field…
		expect(target.machine.snapshot.data).not.toHaveProperty("contactEmail");

		// …and migrating an old draft is the application's job.
		target.machine.restore({
			...saved,
			data: { ...initialListingData, ...saved.data },
		});
		expect(target.machine.snapshot.data.contactEmail).toBe("");
		expect(target.machine.snapshot.data.title).toBe("Sunny flat by the park");
	});
});

describe("server-draft: WizardRestoreError", () => {
	it.each<[string, (state: Serialized) => unknown, string]>([
		["is not an object", () => null, "Serialized state must be an object"],
		[
			"has another format version",
			(state) => ({ ...state, version: 2 }),
			"Unsupported serialized wizard state version: 2",
		],
		[
			"has no data",
			(state) => ({ ...state, data: undefined }),
			"Serialized state is missing required `data`",
		],
		[
			"has a history that is not a list",
			(state) => ({ ...state, history: "basics" }),
			"Serialized history must be an array",
		],
		[
			"has an empty history",
			(state) => ({ ...state, history: [] }),
			"Serialized history must not be empty",
		],
		[
			"has a history that ends somewhere else",
			(state) => ({ ...state, history: ["details", "basics"] }),
			"Serialized history must end with the current step",
		],
		[
			"has no visited steps",
			(state) => ({ ...state, visitedSteps: undefined }),
			"Serialized visitedSteps must be an array",
		],
		[
			"has no step statuses",
			(state) => ({ ...state, stepStatuses: undefined }),
			"Serialized stepStatuses must be an object",
		],
		[
			"has a status that does not exist",
			(state) => ({
				...state,
				stepStatuses: { ...state.stepStatuses, details: "done" },
			}),
			'Serialized step "details" has invalid status "done"',
		],
	])("is thrown for a snapshot that %s", async (_case, corrupt, message) => {
		const source = await wizardOnDetails();
		const broken = corrupt(overTheWire(source.machine.serialize()));
		const target = createWizard();
		await tick();
		const before = target.machine.serialize();

		let thrown: unknown;
		try {
			target.machine.restore(broken as Serialized);
		} catch (error) {
			thrown = error;
		}

		expect(thrown).toBeInstanceOf(WizardRestoreError);
		expect((thrown as Error).name).toBe("WizardRestoreError");
		expect((thrown as Error).message).toBe(message);
		expect(target.machine.serialize()).toEqual(before);
	});
});
