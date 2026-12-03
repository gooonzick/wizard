import { createWizard, type ValidationResult } from "@wizardkit/core";
import { describe, expect, it, vi } from "vitest";
import { createWizardActions } from "../src/actions";
import { createMachineAndManager } from "../src/wiring";

/**
 * What a binding shows of a validation, read the way a binding reads it:
 * through the actions and the validation, state and loading slices of the
 * manager (FINDING-6, FINDING-7, FINDING-8, FINDING-9).
 *
 * A binding's `validate()` resolves nothing, so the validation slice is the
 * only place an application can read a verdict: it must be the verdict of
 * the latest validation of the step the wizard is on, and it must say when a
 * check could not be made.
 */

type Data = { username: string };

const TAKEN = { username: '"ada" is already taken' };

const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

function setup(options: { steps?: 1 | 2 } = {}) {
	const { steps = 2 } = options;
	/** The pending checks of the username service, by name. */
	const waiting = new Map<
		string,
		{ answer(): void; fail(error: Error): void }
	>();
	/** Names that are answered at once. */
	const instant = new Set<string>();
	let down: Error | undefined;
	const completed: string[] = [];

	const validate = async (data: Data): Promise<ValidationResult> => {
		const name = data.username;
		if (down) {
			throw down;
		}
		if (!instant.has(name)) {
			await new Promise<void>((resolve, reject) => {
				waiting.set(name, { answer: resolve, fail: reject });
			});
		}
		return name === "ada" ? { valid: false, errors: TAKEN } : { valid: true };
	};

	const builder = createWizard<Data>("validation-in-a-binding");
	if (steps === 2) {
		builder
			.step("account", (step) => step.next("password").validate(validate))
			.step("password", (step) => step.previous("account"));
	} else {
		builder.step("account", (step) => step.validate(validate));
	}
	const definition = builder
		.onComplete((data) => {
			completed.push(data.username);
		})
		.build();

	const onError = vi.fn();
	const onComplete = vi.fn();
	const { machine, manager } = createMachineAndManager<Data>({
		definition,
		context: {},
		initialData: { username: "" },
		getCallbacks: () => ({ onError, onComplete }),
	});
	const actions = createWizardActions(manager, () => {});

	return {
		machine,
		manager,
		actions,
		onError,
		onComplete,
		completed,
		answer: (name: string) => waiting.get(name)?.answer(),
		answerAtOnce: (name: string) => instant.add(name),
		serviceDown: (error: Error | undefined) => {
			down = error;
		},
		/** What the page shows of the validation. */
		shown: () => ({
			step: manager.getStateSnapshot().currentStepId,
			username: manager.getStateSnapshot().data.username,
			...manager.getValidationSnapshot(),
			status: manager.getStateSnapshot().stepStatuses.account,
		}),
	};
}

describe("the validation slice under overlapping validations", () => {
	it("FINDING-6: two validate() calls answered out of order show the verdict of the newer one", async () => {
		const { actions, answer, shown, manager } = setup();
		await tick();

		actions.updateField("username", "ada");
		const first = actions.validate();
		actions.updateField("username", "grace");
		const second = actions.validate();
		await tick();
		expect(manager.getLoadingSnapshot().isValidating).toBe(true);

		answer("grace");
		await second;
		const newer = {
			step: "account",
			username: "grace",
			isValid: true,
			validationErrors: undefined,
			status: "active",
		};
		expect(shown()).toEqual(newer);

		answer("ada");
		await first;
		await tick();
		// Not "ada is already taken" next to a field that holds "grace".
		expect(shown()).toEqual(newer);
		expect(manager.getLoadingSnapshot().isValidating).toBe(false);
	});

	it('FINDING-6: a late "valid" for another name keeps the error and the mark of a refused goNext()', async () => {
		const { actions, answer, shown } = setup();
		await tick();

		actions.updateField("username", "grace");
		const first = actions.validate();
		actions.updateField("username", "ada");
		const refused = actions.goNext();
		await tick();
		answer("ada");
		expect(await refused).toBe(false);
		const afterRefusal = {
			step: "account",
			username: "ada",
			isValid: false,
			validationErrors: TAKEN,
			status: "error",
		};
		expect(shown()).toEqual(afterRefusal);

		answer("grace");
		await first;
		await tick();
		expect(shown()).toEqual(afterRefusal);
	});

	it("FINDING-7: a check answered after the step was left shows nothing on the next step", async () => {
		const { actions, answer, answerAtOnce, shown } = setup();
		await tick();

		actions.updateField("username", "ada");
		const stale = actions.validate();
		actions.updateField("username", "grace");
		answerAtOnce("grace");
		expect(await actions.goNext()).toBe(true);
		const onPassword = {
			step: "password",
			username: "grace",
			isValid: true,
			validationErrors: undefined,
			status: "completed",
		};
		expect(shown()).toEqual(onPassword);

		answer("ada");
		await stale;
		await tick();
		expect(shown()).toEqual(onPassword);
	});

	it("FINDING-7: the same after Back, which does not validate", async () => {
		let answerSeatCheck!: (result: ValidationResult) => void;
		const definition = createWizard<Data>("validate-then-back")
			.step("passengers", (step) => step.next("seats"))
			.step("seats", (step) =>
				step.previous("passengers").validate(
					() =>
						new Promise<ValidationResult>((resolve) => {
							answerSeatCheck = resolve;
						}),
				),
			)
			.build();
		const { manager } = createMachineAndManager<Data>({
			definition,
			context: {},
			initialData: { username: "" },
			getCallbacks: () => ({}),
		});
		const actions = createWizardActions(manager, () => {});
		await tick();
		expect(await actions.goNext()).toBe(true);

		const checking = actions.validate(); // the seat check is on its way
		await tick();
		expect(await actions.goPrevious()).toBe(true);
		expect(manager.getLoadingSnapshot().isValidating).toBe(true);

		answerSeatCheck({ valid: false, errors: { seat: "Seat 14C is taken" } });
		await checking;
		await tick();
		// An error of the seat step, and the wizard is on the passenger step.
		expect(manager.getStateSnapshot().currentStepId).toBe("passengers");
		expect(manager.getValidationSnapshot()).toEqual({
			isValid: true,
			validationErrors: undefined,
		});
		expect(manager.getLoadingSnapshot().isValidating).toBe(false);
	});
});

describe("FINDING-9: the validation slice after a check that failed with an exception", () => {
	const DOWN = new Error("The username service is unavailable");
	const FAILED = { general: "Validation error occurred" };

	it("validate() shows the failure, and so does the refused goNext() after it", async () => {
		const { actions, answerAtOnce, serviceDown, shown, onError } = setup();
		await tick();
		answerAtOnce("grace");
		actions.updateField("username", "grace");

		serviceDown(DOWN);
		await actions.validate();
		// `await actions.validate(); if (validation.isValid) …` must not take a
		// failed check for a passed one.
		expect(shown()).toMatchObject({
			isValid: false,
			validationErrors: FAILED,
			status: "active",
		});

		expect(await actions.goNext()).toBe(false);
		expect(shown()).toMatchObject({
			step: "account",
			isValid: false,
			validationErrors: FAILED,
			status: "error",
		});
		// One report per failed check, each with the service's own error.
		expect(onError.mock.calls.map(([error]) => error)).toEqual([DOWN, DOWN]);

		serviceDown(undefined);
		expect(await actions.goNext()).toBe(true);
		expect(shown()).toMatchObject({
			step: "password",
			isValid: true,
			validationErrors: undefined,
		});
	});

	it("a failed check takes the verdict of the check before it off the page", async () => {
		const { actions, answerAtOnce, serviceDown, shown } = setup();
		await tick();
		answerAtOnce("ada");
		actions.updateField("username", "ada");
		await actions.validate();
		expect(shown()).toMatchObject({ isValid: false, validationErrors: TAKEN });

		actions.updateField("username", "grace");
		serviceDown(DOWN);
		await actions.validate();
		expect(shown()).toMatchObject({
			username: "grace",
			isValid: false,
			validationErrors: FAILED,
		});
	});
});

describe("FINDING-8: data that changes while Next or Finish is working", () => {
	// What the action resolves for a dropped move is not asserted here: a
	// binding has no way to tell a dropped move from one that was made until
	// the machine reports the outcome (FINDING-3).

	it("goNext(): the wizard does not leave a step whose data changed while it was validated", async () => {
		const { actions, answer, answerAtOnce, shown, manager, onError } = setup();
		await tick();

		actions.updateField("username", "grace");
		const moving = actions.goNext(); // validates "grace"
		await tick();
		expect(manager.getLoadingSnapshot().isNavigating).toBe(true);
		actions.updateField("username", "ada"); // taken, and never validated
		answer("grace");
		await moving;
		await tick();

		expect(shown()).toEqual({
			step: "account",
			username: "ada",
			isValid: true,
			validationErrors: undefined,
			status: "active",
		});
		expect(manager.getLoadingSnapshot().isNavigating).toBe(false);
		expect(onError).not.toHaveBeenCalled();

		// The second press validates the name on screen.
		answerAtOnce("ada");
		expect(await actions.goNext()).toBe(false);
		expect(shown()).toMatchObject({
			step: "account",
			isValid: false,
			validationErrors: TAKEN,
			status: "error",
		});
	});

	it("submit(): onComplete never receives a value no validator saw", async () => {
		const { actions, answer, answerAtOnce, manager, completed, onComplete } =
			setup({ steps: 1 });
		await tick();

		actions.updateField("username", "grace");
		const submitting = actions.submit();
		await tick();
		expect(manager.getLoadingSnapshot().isSubmitting).toBe(true);
		actions.updateField("username", "ada");
		answer("grace");
		await submitting;
		await tick();

		expect(manager.getStateSnapshot().isCompleted).toBe(false);
		expect(completed).toEqual([]);
		expect(onComplete).not.toHaveBeenCalled();
		expect(manager.getLoadingSnapshot().isSubmitting).toBe(false);

		// Corrected and submitted again: completed with what was validated.
		actions.updateField("username", "hopper");
		answerAtOnce("hopper");
		expect(await actions.submit()).toBe(true);
		expect(manager.getStateSnapshot().isCompleted).toBe(true);
		expect(completed).toEqual(["hopper"]);
		expect(onComplete).toHaveBeenCalledTimes(1);
		expect(onComplete).toHaveBeenCalledWith({ username: "hopper" });
	});

	it("a dependent field written from the binding's onDataChange does not drop the move that follows", async () => {
		type Order = { quantity: number; total: number };
		const definition = createWizard<Order>("dependent-field")
			.step("cart", (step) =>
				step.next("review").validate(async (data) => {
					await Promise.resolve();
					return data.total === data.quantity * 10
						? { valid: true }
						: { valid: false, errors: { total: "out of date" } };
				}),
			)
			.step("review", (step) => step)
			.build();
		const { manager } = createMachineAndManager<Order>({
			definition,
			context: {},
			initialData: { quantity: 1, total: 10 },
			getCallbacks: () => ({
				onDataChange: (_previous, next, changed) => {
					if (changed.includes("quantity")) {
						actions.updateField("total", next.quantity * 10);
					}
				},
			}),
		});
		const actions = createWizardActions(manager, () => {});
		await tick();

		actions.updateField("quantity", 3);
		expect(await actions.goNext()).toBe(true);
		expect(manager.getStateSnapshot()).toMatchObject({
			currentStepId: "review",
			data: { quantity: 3, total: 30 },
		});
	});
});
