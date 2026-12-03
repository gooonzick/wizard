import { describe, expect, it } from "vitest";
import { WizardMachine, type WizardState } from "../src/machine/wizard-machine";
import type { ValidationResult } from "../src/types/base";
import type { WizardDefinition } from "../src/types/definition";
import type { WizardStepDefinition } from "../src/types/step";
import { tick } from "./operation-fixtures";

/**
 * The "error" marks of `validateAll({ updateStatuses: true })` (FINDING-32).
 *
 * A run marks every invalid step, and takes off the marks an earlier run put
 * on steps that it now finds valid or no longer validates. A step gets back
 * the status the mark replaced, corrected by what the run knows about its
 * guard. A mark that is not validateAll's own stays.
 */

type Laptop = {
	model: string;
	chip: string;
	charger: string;
	tradeIn: boolean;
	serial: string;
};

const required =
	(field: keyof Laptop) =>
	(data: Laptop): ValidationResult => ({
		valid: data[field] !== "",
		errors: data[field] === "" ? { [field]: "Required" } : undefined,
	});

/**
 * `model → specs → accessories → trade-in (when wanted) → review`, each with
 * one required field.
 */
function definition(): WizardDefinition<Laptop> {
	const step = (
		id: string,
		next: string | undefined,
		rest: Partial<WizardStepDefinition<Laptop>>,
	): WizardStepDefinition<Laptop> => ({
		id,
		...(next ? { next: { type: "static", to: next } } : {}),
		...rest,
	});
	return {
		id: "configurator",
		initialStepId: "model",
		steps: {
			model: step("model", "specs", { validate: required("model") }),
			specs: step("specs", "accessories", { validate: required("chip") }),
			accessories: step("accessories", "trade-in", {
				validate: required("charger"),
			}),
			"trade-in": step("trade-in", "review", {
				enabled: (data) => data.tradeIn,
				validate: required("serial"),
			}),
			review: step("review", undefined, {}),
		},
	};
}

const EMPTY: Laptop = {
	model: "",
	chip: "",
	charger: "",
	tradeIn: false,
	serial: "",
};
const FILLED: Laptop = {
	model: "air",
	chip: "m3",
	charger: "35w",
	tradeIn: false,
	serial: "",
};

function build(data: Laptop = EMPTY) {
	const states: WizardState<Laptop>[] = [];
	const machine = new WizardMachine<Laptop>(definition(), {}, data, {
		onStateChange: (state) => states.push(state),
	});
	return { machine, states };
}

const mark = (machine: WizardMachine<Laptop>) =>
	machine.validateAll({ updateStatuses: true });

describe("validateAll({ updateStatuses: true }) takes its marks off again (FINDING-32)", () => {
	it("gives every step it now finds valid the status the mark replaced", async () => {
		const { machine, states } = build();
		await tick();
		expect((await mark(machine)).invalidStepIds).toEqual([
			"model",
			"specs",
			"accessories",
		]);
		expect(machine.snapshot.stepStatuses).toEqual({
			model: "error",
			specs: "error",
			accessories: "error",
			"trade-in": "skipped",
			review: "pristine",
		});

		machine.updateField("model", "air");
		machine.updateField("chip", "m3");
		states.length = 0;
		const summary = await mark(machine);

		expect(summary.invalidStepIds).toEqual(["accessories"]);
		expect(machine.snapshot.stepStatuses).toEqual({
			// The current step.
			model: "active",
			// Nobody has been there.
			specs: "pristine",
			// Still invalid.
			accessories: "error",
			"trade-in": "skipped",
			review: "pristine",
		});
		// One state change for the whole run.
		expect(states).toHaveLength(1);

		machine.updateField("charger", "35w");
		states.length = 0;
		expect((await mark(machine)).valid).toBe(true);
		expect(machine.snapshot.stepStatuses.accessories).toBe("pristine");
		expect(states).toHaveLength(1);

		// Nothing to mark and nothing to take off: no write, no state change.
		states.length = 0;
		expect((await mark(machine)).valid).toBe(true);
		expect(states).toEqual([]);
	});

	it("gives a completed step its completion back, and the progress with it", async () => {
		const { machine } = build(FILLED);
		await tick();
		await machine.goNext();
		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("accessories");
		expect(machine.snapshot.progress.completedSteps).toBe(2);

		// An edit on a later step breaks an earlier one.
		machine.updateField("model", "");
		await mark(machine);
		expect(machine.snapshot.stepStatuses.model).toBe("error");
		expect(machine.snapshot.progress.completedSteps).toBe(1);

		machine.updateField("model", "pro");
		await mark(machine);

		expect(machine.snapshot.stepStatuses).toEqual({
			model: "completed",
			specs: "completed",
			accessories: "active",
			"trade-in": "skipped",
			review: "pristine",
		});
		expect(machine.snapshot.progress.completedSteps).toBe(2);
		expect(machine.snapshot.progress.percentage).toBe(50);
	});

	it('gives a step that was left with Back its "visited" back', async () => {
		const { machine } = build(FILLED);
		await tick();
		await machine.goNext();
		await machine.goPrevious();
		expect(machine.snapshot.stepStatuses.specs).toBe("visited");

		machine.updateField("chip", "");
		await mark(machine);
		expect(machine.snapshot.stepStatuses.specs).toBe("error");
		machine.updateField("chip", "m3");
		await mark(machine);

		expect(machine.snapshot.stepStatuses.specs).toBe("visited");
	});

	it('gives the current step back what it had: "active", or "completed" when the user is back on a completed step', async () => {
		const { machine } = build(FILLED);
		await tick();
		await machine.goNext();
		await machine.goPrevious();
		// Back on a step that was completed.
		expect(machine.snapshot.stepStatuses.model).toBe("completed");

		machine.updateField("model", "");
		await mark(machine);
		expect(machine.snapshot.stepStatuses.model).toBe("error");
		machine.updateField("model", "pro");
		await mark(machine);

		expect(machine.snapshot.stepStatuses.model).toBe("completed");
	});

	it("keeps a mark, and what it replaced, while the step stays invalid", async () => {
		const { machine, states } = build(FILLED);
		await tick();
		await machine.goNext();
		machine.updateField("model", "");
		await mark(machine);
		states.length = 0;

		// A second and a third run: still invalid.
		await mark(machine);
		await mark(machine);
		expect(machine.snapshot.stepStatuses.model).toBe("error");
		// As before: a run with an invalid step announces itself.
		expect(states).toHaveLength(2);

		machine.updateField("model", "pro");
		await mark(machine);
		// Not "error" taken for the status underneath.
		expect(machine.snapshot.stepStatuses.model).toBe("completed");
	});

	it("never takes a mark off in a dry run", async () => {
		const { machine, states } = build();
		await tick();
		await mark(machine);
		machine.setData(FILLED);
		states.length = 0;

		expect((await machine.validateAll()).valid).toBe(true);

		expect(machine.snapshot.stepStatuses.model).toBe("error");
		expect(machine.snapshot.stepStatuses.specs).toBe("error");
		expect(states).toEqual([]);
	});

	it("writes neither isValid nor validationErrors", async () => {
		const { machine } = build();
		await tick();
		await mark(machine);
		machine.setData(FILLED);
		await mark(machine);

		expect(machine.snapshot.isValid).toBe(true);
		expect(machine.snapshot.validationErrors).toBeUndefined();
	});
});

describe("a marked step whose guard has changed its mind", () => {
	it('is "skipped" when the run no longer validates it', async () => {
		const { machine } = build({ ...FILLED, tradeIn: true });
		await tick();
		expect(machine.snapshot.stepStatuses["trade-in"]).toBe("pristine");
		expect((await mark(machine)).invalidStepIds).toEqual(["trade-in"]);
		expect(machine.snapshot.stepStatuses["trade-in"]).toBe("error");
		expect(machine.snapshot.progress.enabledSteps).toBe(5);

		// The user does not trade a device in after all.
		machine.updateField("tradeIn", false);
		const summary = await mark(machine);

		expect(summary.valid).toBe(true);
		expect(summary.steps.map((step) => step.stepId)).not.toContain("trade-in");
		// Off the path, and out of the progress, without a navigation.
		expect(machine.snapshot.stepStatuses["trade-in"]).toBe("skipped");
		expect(machine.snapshot.progress.enabledStepIds).toEqual([
			"model",
			"specs",
			"accessories",
			"review",
		]);
	});

	it('is "pristine" when the mark was put on a step whose status still said "skipped"', async () => {
		const { machine } = build(FILLED);
		await tick();
		expect(machine.snapshot.stepStatuses["trade-in"]).toBe("skipped");
		// The guard says yes now; the status follows at the next navigation.
		machine.updateField("tradeIn", true);
		await mark(machine);
		expect(machine.snapshot.stepStatuses["trade-in"]).toBe("error");

		machine.updateField("serial", "C02XK0AAJGH5");
		await mark(machine);

		expect(machine.snapshot.stepStatuses["trade-in"]).toBe("pristine");
	});

	it('is "skipped" again when the guard closed the step it had opened', async () => {
		const { machine } = build(FILLED);
		await tick();
		machine.updateField("tradeIn", true);
		await mark(machine);
		expect(machine.snapshot.stepStatuses["trade-in"]).toBe("error");

		machine.updateField("tradeIn", false);
		await mark(machine);

		expect(machine.snapshot.stepStatuses["trade-in"]).toBe("skipped");
	});

	it("keeps what it had when it is the current step: the current step is never skipped", async () => {
		const { machine } = build({ ...FILLED, tradeIn: true });
		await tick();
		await machine.goTo("trade-in", { skipValidation: true });
		await mark(machine);
		expect(machine.snapshot.stepStatuses["trade-in"]).toBe("error");

		machine.updateField("tradeIn", false);
		await mark(machine);

		expect(machine.snapshot.currentStepId).toBe("trade-in");
		expect(machine.snapshot.stepStatuses["trade-in"]).toBe("active");
	});
});

describe("a mark that is not validateAll's own stays", () => {
	it("one that setStepStatus() put on a step", async () => {
		const { machine } = build(FILLED);
		await tick();
		machine.setStepStatus("specs", "error");

		expect((await mark(machine)).valid).toBe(true);

		expect(machine.snapshot.stepStatuses.specs).toBe("error");
	});

	it("one that setStepStatus() renewed", async () => {
		const { machine } = build();
		await tick();
		await mark(machine);
		// The application has a reason of its own for the mark.
		machine.setStepStatus("specs", "error");
		machine.setData(FILLED);

		await mark(machine);

		expect(machine.snapshot.stepStatuses.specs).toBe("error");
		expect(machine.snapshot.stepStatuses.accessories).toBe("pristine");
	});

	it("one that a refused goNext() put on the current step, or renewed there", async () => {
		const { machine } = build();
		await tick();
		await expect(machine.goNext()).rejects.toThrow();
		expect(machine.snapshot.stepStatuses.model).toBe("error");
		machine.setData(FILLED);

		await mark(machine);
		// validate() is what takes this one off.
		expect(machine.snapshot.stepStatuses.model).toBe("error");
		await machine.validate();
		expect(machine.snapshot.stepStatuses.model).toBe("active");

		// Renewed: marked by validateAll first, then by the refused move.
		machine.setData(EMPTY);
		await mark(machine);
		await expect(machine.goNext()).rejects.toThrow();
		machine.setData(FILLED);
		await mark(machine);
		expect(machine.snapshot.stepStatuses.model).toBe("error");
		expect(machine.snapshot.stepStatuses.specs).toBe("pristine");
	});

	it("one on a step the wizard has entered since: the entry took the mark, and a later one is the navigation's", async () => {
		const { machine } = build({ ...FILLED, chip: "" });
		await tick();
		await mark(machine);
		expect(machine.snapshot.stepStatuses.specs).toBe("error");

		await machine.goNext();
		// Entering a marked step makes it "active".
		expect(machine.snapshot.stepStatuses.specs).toBe("active");
		await expect(machine.goNext()).rejects.toThrow();
		expect(machine.snapshot.stepStatuses.specs).toBe("error");
		machine.updateField("chip", "m3");

		await mark(machine);

		// Not "pristine", which is what the first mark had replaced.
		expect(machine.snapshot.stepStatuses.specs).toBe("error");
	});

	it("one that came with a restored state", async () => {
		const { machine } = build();
		await tick();
		await mark(machine);
		const saved = machine.serialize();

		const { machine: reloaded } = build();
		await tick();
		reloaded.restore(saved);
		await tick();
		reloaded.setData(FILLED);
		await mark(reloaded);

		// The statuses of a restored state are its own.
		expect(reloaded.snapshot.stepStatuses.specs).toBe("error");
		// Following the mark to the step takes it off, as before.
		await reloaded.goTo("specs", { skipValidation: true });
		expect(reloaded.snapshot.stepStatuses.specs).toBe("active");
	});
});

describe("what ends a mark of validateAll", () => {
	it("validate() on the current step gives back what the mark replaced", async () => {
		const { machine } = build(FILLED);
		await tick();
		await machine.goNext();
		await machine.goPrevious();
		machine.updateField("model", "");
		await mark(machine);
		expect(machine.snapshot.stepStatuses.model).toBe("error");
		machine.updateField("model", "pro");

		await machine.validate();

		// It was completed before the review marked it.
		expect(machine.snapshot.stepStatuses.model).toBe("completed");
		expect(machine.snapshot.progress.completedSteps).toBe(1);
	});

	it("restore() on the same machine: the marks of the restored state are its own", async () => {
		const { machine } = build();
		await tick();
		await mark(machine);
		const saved = machine.serialize();
		expect(saved.stepStatuses.specs).toBe("error");

		machine.restore(saved);
		await tick();
		machine.setData(FILLED);
		await mark(machine);

		expect(machine.snapshot.stepStatuses.specs).toBe("error");
		expect(machine.snapshot.stepStatuses.accessories).toBe("error");
	});

	it("reset() and clearHistory() take the marks away with the statuses", async () => {
		const { machine } = build();
		await tick();
		await mark(machine);
		machine.clearHistory();
		expect(machine.snapshot.stepStatuses).toEqual({
			model: "active",
			specs: "pristine",
			accessories: "pristine",
			"trade-in": "skipped",
			review: "pristine",
		});

		await mark(machine);
		machine.reset();
		await tick();
		expect(machine.snapshot.stepStatuses.specs).toBe("pristine");
		// A new run marks and unmarks as on a new machine.
		await mark(machine);
		machine.setData(FILLED);
		await mark(machine);
		expect(machine.snapshot.stepStatuses).toEqual({
			model: "active",
			specs: "pristine",
			accessories: "pristine",
			"trade-in": "skipped",
			review: "pristine",
		});
	});

	it("a guard refresh that skips the step: the next run has nothing to give back", async () => {
		const { machine } = build({ ...FILLED, tradeIn: true });
		await tick();
		await mark(machine);
		expect(machine.snapshot.stepStatuses["trade-in"]).toBe("error");
		machine.updateField("tradeIn", false);

		await machine.goNext();
		expect(machine.snapshot.stepStatuses["trade-in"]).toBe("skipped");
		machine.updateField("tradeIn", true);
		machine.updateField("serial", "C02XK0AAJGH5");
		await mark(machine);

		// Valid and enabled, but no mark of this method is on it: untouched
		// until the next navigation asks the guards.
		expect(machine.snapshot.stepStatuses["trade-in"]).toBe("skipped");
	});

	it("a run that a reset() superseded writes nothing", async () => {
		let release: (() => void) | undefined;
		const slow = definition();
		slow.steps.specs.validate = (data) =>
			new Promise<ValidationResult>((resolve) => {
				release = () => resolve(required("chip")(data));
			});
		const states: WizardState<Laptop>[] = [];
		const machine = new WizardMachine<Laptop>(slow, {}, EMPTY, {
			onStateChange: (state) => states.push(state),
		});
		await tick();
		const first = mark(machine);
		await tick();
		release?.();
		await first;
		expect(machine.snapshot.stepStatuses.model).toBe("error");

		machine.setData(FILLED);
		const second = mark(machine);
		await tick();
		machine.reset();
		await tick();
		states.length = 0;
		release?.();
		const summary = await second;

		// The run ended with the session: there is no summary (FINDING-39.3),
		// and the statuses belong to the new session.
		expect(summary).toEqual({
			valid: false,
			steps: [],
			firstInvalidStepId: null,
			invalidStepIds: [],
		});
		expect(states).toEqual([]);
		expect(machine.snapshot.stepStatuses.model).toBe("active");
	});
});
