import { describe, expect, it, vi } from "vitest";
import { createWizard } from "../src/builders/create-wizard";
import { WizardValidationError } from "../src/errors";
import {
	type WizardEvents,
	WizardMachine,
	type WizardSerializedState,
	type WizardState,
} from "../src/machine/wizard-machine";
import type { WizardPlugin } from "../src/plugins/types";
import { tick } from "./operation-fixtures";

// What `restore()` does to the validation state (FINDING-27, decision 9): it
// puts back `isValid` and `validationErrors` as they were serialized, runs no
// validator, emits exactly one `onStateChange`, and serialize → restore →
// serialize is a round trip. The protection "FIX 11" was after (a stale
// `isValid: true` on data that is not valid) is kept by the operations
// themselves: a navigation, `submit()` and `canSubmit()` validate the step
// before they act, whatever `isValid` says.

type Data = { name: string; title: string };

function job(validateTitle = vi.fn()) {
	return createWizard<Data>("job")
		.step("personal", (step) => step.next("experience").required("name"))
		.step("experience", (step) =>
			step.next("review").validate((data) => {
				validateTitle(data);
				return data.title
					? { valid: true }
					: { valid: false, errors: { title: "title is required" } };
			}),
		)
		.step("review", (step) => step)
		.build();
}

const overTheWire = <T>(value: T): T => JSON.parse(JSON.stringify(value));

/** The user filled the first step and arrived on the second one. */
async function savedOnExperience(): Promise<WizardSerializedState<Data>> {
	const source = new WizardMachine<Data>(job(), {}, { name: "", title: "" });
	source.updateField("name", "Ada");
	await source.goNext();
	await tick();
	return overTheWire(source.serialize());
}

function target(events: WizardEvents<Data> = {}, validateTitle = vi.fn()) {
	const changes: WizardState<Data>[] = [];
	const machine = new WizardMachine<Data>(
		job(validateTitle),
		{},
		{ name: "", title: "" },
		{
			...events,
			onStateChange: (state) => {
				changes.push(state);
				events.onStateChange?.(state);
			},
		},
	);
	return { machine, changes, validateTitle };
}

describe("restore() and the validation state (FINDING-27)", () => {
	it("puts back isValid: true and no errors, with one state change and no validator", async () => {
		const saved = await savedOnExperience();
		expect(saved).toMatchObject({ currentStepId: "experience", isValid: true });
		expect(saved.validationErrors).toBeUndefined();
		const onValidation = vi.fn();
		const { machine, changes, validateTitle } = target({ onValidation });
		await tick();
		changes.length = 0;

		machine.restore(saved);
		await tick();

		expect(changes).toHaveLength(1);
		expect(changes[0]).toMatchObject({
			currentStepId: "experience",
			isValid: true,
			validationErrors: undefined,
		});
		expect(machine.snapshot.isValid).toBe(true);
		expect(machine.snapshot.validationErrors).toBeUndefined();
		expect(validateTitle).not.toHaveBeenCalled();
		expect(onValidation).not.toHaveBeenCalled();
	});

	it("is a round trip: serialize() returns what was restored", async () => {
		const saved = await savedOnExperience();
		const { machine } = target();

		machine.restore(saved);
		await tick();

		expect(overTheWire(machine.serialize())).toEqual(saved);
	});

	it("puts back a refused step as it was: isValid false, its errors, its error status", async () => {
		const source = new WizardMachine<Data>(job(), {}, { name: "", title: "" });
		source.updateField("name", "Ada");
		await source.goNext();
		// Refused: no title.
		await expect(source.goNext()).rejects.toBeInstanceOf(WizardValidationError);
		const saved = overTheWire(source.serialize());
		expect(saved).toMatchObject({
			isValid: false,
			validationErrors: { title: "title is required" },
			stepStatuses: { experience: "error" },
		});
		const { machine, changes, validateTitle } = target();
		await tick();
		changes.length = 0;

		machine.restore(saved);
		await tick();

		expect(changes).toHaveLength(1);
		expect(machine.snapshot.isValid).toBe(false);
		expect(machine.snapshot.validationErrors).toEqual({
			title: "title is required",
		});
		expect(machine.getStepStatus("experience")).toBe("error");
		expect(validateTitle).not.toHaveBeenCalled();
		expect(overTheWire(machine.serialize())).toEqual(saved);
	});

	it("lets nothing through on a stale isValid: true: Next validates the step itself", async () => {
		const saved = await savedOnExperience();
		const onError = vi.fn();
		const { machine } = target({ onError });
		machine.restore(saved);

		await expect(machine.goNext()).rejects.toBeInstanceOf(
			WizardValidationError,
		);

		expect(machine.snapshot.currentStepId).toBe("experience");
		expect(machine.snapshot.isValid).toBe(false);
		expect(machine.snapshot.validationErrors).toEqual({
			title: "title is required",
		});
		expect(machine.getStepStatus("experience")).toBe("error");
	});

	it("lets nothing through on a stale isValid: true: goTo, canSubmit and submit validate too", async () => {
		const saved = await savedOnExperience();
		const onSubmit = vi.fn();
		const { machine } = target();
		machine.restore(saved);

		await expect(machine.goTo("review")).rejects.toBeInstanceOf(
			WizardValidationError,
		);
		expect(machine.snapshot.currentStepId).toBe("experience");
		await expect(machine.canSubmit()).resolves.toBe(false);

		const submitting = new WizardMachine<Data>(
			createWizard<Data>("one")
				.step("only", (step) => step.required("title").onSubmit(onSubmit))
				.build(),
			{},
			{ name: "", title: "" },
		);
		submitting.restore({
			...overTheWire(submitting.serialize()),
			isValid: true,
		});
		await expect(submitting.submit()).rejects.toBeInstanceOf(
			WizardValidationError,
		);
		expect(onSubmit).not.toHaveBeenCalled();
		expect(submitting.snapshot.isCompleted).toBe(false);
		expect(submitting.snapshot.isValid).toBe(false);
	});

	it("publishes the verdict for the restored data when the application asks with validate()", async () => {
		const saved = await savedOnExperience();
		const { machine, changes } = target();
		machine.restore(saved);
		changes.length = 0;

		await expect(machine.validate()).resolves.toEqual({
			valid: false,
			errors: { title: "title is required" },
		});

		expect(machine.snapshot.isValid).toBe(false);
		expect(changes.at(-1)?.validationErrors).toEqual({
			title: "title is required",
		});
	});

	it("still supersedes a validate() in flight, which then writes nothing", async () => {
		let release!: () => void;
		const slow = createWizard<Data>("slow")
			.step("a", (step) =>
				step.next("b").validate(
					() =>
						new Promise((resolve) => {
							release = () =>
								resolve({ valid: false, errors: { name: "late" } });
						}),
				),
			)
			.step("b", (step) => step)
			.build();
		const machine = new WizardMachine<Data>(slow, {}, { name: "", title: "" });
		const saved = overTheWire(machine.serialize());
		const validating = machine.validate();
		await tick();

		machine.restore(saved);
		release();

		await expect(validating).resolves.toEqual({
			valid: false,
			errors: { general: "Validation error occurred" },
		});
		expect(machine.snapshot.isValid).toBe(true);
		expect(machine.snapshot.validationErrors).toBeUndefined();
	});

	it("emits nothing more when a listener of its state change resets the wizard", async () => {
		const saved = await savedOnExperience();
		const onRestore = vi.fn();
		let resetOnce = true;
		const plugin: WizardPlugin<Data> = { name: "spy", onRestore };
		const machine = new WizardMachine<Data>(
			job(),
			{},
			{ name: "", title: "" },
			{
				onStateChange: (state) => {
					if (resetOnce && state.currentStepId === "experience") {
						resetOnce = false;
						machine.reset();
					}
				},
			},
			[plugin],
		);
		await tick();

		machine.restore(saved);
		await tick();

		expect(machine.snapshot.currentStepId).toBe("personal");
		expect(onRestore).not.toHaveBeenCalled();
	});
});
