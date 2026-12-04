import { describe, expect, it, vi } from "vitest";
import { WizardValidationError } from "../src/errors";
import {
	type WizardEvents,
	WizardMachine,
	type WizardSerializedState,
} from "../src/machine/wizard-machine";
import type { ErrorContext, WizardPlugin } from "../src/plugins/types";
import type { ValidationResult } from "../src/types/base";
import type { WizardDefinition } from "../src/types/definition";
import type { WizardStepDefinition } from "../src/types/step";
import { createEventSpies } from "./fixtures";
import { tick } from "./operation-fixtures";

/**
 * What a validation may write, and what it answers (FINDING-6, FINDING-7,
 * FINDING-9, FINDING-10, FINDING-25):
 *
 * - the validation state (`isValid`, `validationErrors`, the `"error"` mark a
 *   passing validation clears) belongs to the LATEST validation of the step
 *   the wizard is on. An answer that arrives after a newer validation was
 *   started, or after the wizard moved, is written nowhere;
 * - a validation that a reset(), a cancel(), a restore() or a destroy()
 *   superseded resolves the documented result, whatever its validator says;
 * - a validator that throws is a failed validation: the state says so;
 * - whether a failure was reported already is known per call, so overlapping
 *   validations neither lose a report nor make one twice.
 */

type Data = { username: string; name: string };

const TAKEN = { username: '"ada" is already taken' };
const SUPERSEDED: ValidationResult = {
	valid: false,
	errors: { general: "Validation error occurred" },
};

/** One call of a gated validator, answered by the test. */
interface Check {
	stepId: string;
	data: Data;
	answer(result: ValidationResult): void;
	fail(error: Error): void;
}

interface Setup {
	machine: WizardMachine<Data>;
	events: Required<WizardEvents<Data>>;
	/** Every call of a gated validator, in the order they were made. */
	checks: Check[];
	/** Every plugin `onError`, as `"<phase>: <message>"`. */
	pluginErrors: string[];
	/** Names of the errors `events.onError` received. */
	reported(): string[];
}

/**
 * A wizard `a → b → c` (with `previous` transitions). The steps named in
 * `gated` have a validator that waits for the test; `required` adds a
 * synchronous "name is required" to step `a`.
 */
function setup(
	options: { gated?: string[]; requireNameOnA?: boolean } = {},
): Setup {
	const { gated = ["a"], requireNameOnA = false } = options;
	const checks: Check[] = [];
	const step = (
		id: string,
		next: string | undefined,
		previous: string | undefined,
	): WizardStepDefinition<Data> => {
		const definition: WizardStepDefinition<Data> = { id };
		if (next) {
			definition.next = { type: "static", to: next };
		}
		if (previous) {
			definition.previous = { type: "static", to: previous };
		}
		if (gated.includes(id)) {
			definition.validate = (data) =>
				new Promise<ValidationResult>((resolve, reject) => {
					checks.push({ stepId: id, data, answer: resolve, fail: reject });
				});
		} else if (id === "a" && requireNameOnA) {
			definition.validate = (data) =>
				data.name
					? { valid: true }
					: { valid: false, errors: { name: "name is required" } };
		}
		return definition;
	};
	const definition: WizardDefinition<Data> = {
		id: "validation-coherence",
		initialStepId: "a",
		steps: {
			a: step("a", "b", undefined),
			b: step("b", "c", "a"),
			c: step("c", undefined, "b"),
		},
	};
	const pluginErrors: string[] = [];
	const witness: WizardPlugin<Data> = {
		name: "witness",
		onError: (error: Error, context: ErrorContext<Data>) => {
			pluginErrors.push(`${context.phase}: ${error.message}`);
		},
	};
	const events = createEventSpies<Data>();
	const machine = new WizardMachine<Data>(
		definition,
		{},
		{ username: "", name: "Ada" },
		events,
		[witness],
	);
	return {
		machine,
		events,
		checks,
		pluginErrors,
		reported: () =>
			vi.mocked(events.onError).mock.calls.map(([error]) => error.name),
	};
}

const validation = (machine: WizardMachine<Data>) => {
	const { currentStepId, isValid, validationErrors, stepStatuses } =
		machine.snapshot;
	return {
		step: currentStepId,
		isValid,
		errors: validationErrors,
		status: stepStatuses[currentStepId],
	};
};

const outcomeOf = (operation: Promise<unknown>): Promise<string> =>
	operation.then(
		() => "resolved",
		(error: Error) => `rejected: ${error.name}`,
	);

describe("a validation overtaken by a newer one of the same step (FINDING-6)", () => {
	it("two validate() calls answered out of order: the older answer is written nowhere", async () => {
		const { machine, events, checks } = setup();
		await tick();

		machine.updateField("username", "ada");
		const first = machine.validate();
		machine.updateField("username", "grace");
		const second = machine.validate();
		await tick();
		expect(checks.map((check) => check.data.username)).toEqual([
			"ada",
			"grace",
		]);

		checks[1].answer({ valid: true });
		expect(await second).toEqual({ valid: true });
		expect(validation(machine)).toEqual({
			step: "a",
			isValid: true,
			errors: undefined,
			status: "active",
		});

		vi.mocked(events.onValidation).mockClear();
		vi.mocked(events.onStateChange).mockClear();
		checks[0].answer({ valid: false, errors: TAKEN });
		// The caller still gets what its validator said.
		expect(await first).toEqual({ valid: false, errors: TAKEN });
		await tick();
		expect(validation(machine)).toEqual({
			step: "a",
			isValid: true,
			errors: undefined,
			status: "active",
		});
		expect(events.onValidation).not.toHaveBeenCalled();
		expect(events.onStateChange).not.toHaveBeenCalled();
	});

	it('a late "valid" clears neither the error nor the "error" mark of a newer refusal', async () => {
		const { machine, events, checks } = setup();
		await tick();

		machine.updateField("username", "grace");
		const first = machine.validate();
		machine.updateField("username", "ada");
		const refused = outcomeOf(machine.goNext());
		await tick();
		checks[1].answer({ valid: false, errors: TAKEN });
		expect(await refused).toBe("rejected: WizardValidationError");
		const afterRefusal = {
			step: "a",
			isValid: false,
			errors: TAKEN,
			status: "error",
		};
		expect(validation(machine)).toEqual(afterRefusal);

		vi.mocked(events.onValidation).mockClear();
		vi.mocked(events.onStateChange).mockClear();
		checks[0].answer({ valid: true });
		expect(await first).toEqual({ valid: true });
		await tick();
		expect(validation(machine)).toEqual(afterRefusal);
		expect(events.onValidation).not.toHaveBeenCalled();
		expect(events.onStateChange).not.toHaveBeenCalled();
	});

	it("of three validations only the one started last writes, in whatever order they answer", async () => {
		const { machine, events, checks } = setup();
		await tick();

		const calls = [machine.validate(), machine.validate(), machine.validate()];
		await tick();
		checks[2].answer({ valid: false, errors: { username: "third" } });
		checks[0].answer({ valid: false, errors: { username: "first" } });
		checks[1].answer({ valid: true });
		expect(await Promise.all(calls)).toEqual([
			{ valid: false, errors: { username: "first" } },
			{ valid: true },
			{ valid: false, errors: { username: "third" } },
		]);
		expect(machine.snapshot.validationErrors).toEqual({ username: "third" });
		expect(events.onValidation).toHaveBeenCalledTimes(1);
	});

	it("an overtaken validation whose validator throws is reported and written nowhere", async () => {
		const { machine, checks, reported } = setup();
		await tick();

		const first = machine.validate();
		const second = machine.validate();
		await tick();
		checks[1].answer({ valid: true });
		await second;
		checks[0].fail(new Error("The username service is unavailable"));
		expect(await first).toEqual(SUPERSEDED);
		// The failure happened in this session: it is reported. The verdict of
		// the newer validation stays.
		expect(reported()).toEqual(["Error"]);
		expect(validation(machine)).toMatchObject({
			isValid: true,
			errors: undefined,
		});
	});

	it("a move that validated after a pending validate() started is not undone by its answer", async () => {
		// The third variation of the report: the step is left by a goNext()
		// whose own validation started later.
		const { machine, events, checks } = setup();
		await tick();

		machine.updateField("username", "ada");
		const stale = machine.validate();
		machine.updateField("username", "grace");
		const moved = machine.goNext();
		await tick();
		checks[1].answer({ valid: true });
		await moved;
		expect(machine.snapshot.currentStepId).toBe("b");

		vi.mocked(events.onValidation).mockClear();
		vi.mocked(events.onStateChange).mockClear();
		checks[0].answer({ valid: false, errors: TAKEN });
		expect(await stale).toEqual({ valid: false, errors: TAKEN });
		await tick();
		expect(validation(machine)).toEqual({
			step: "b",
			isValid: true,
			errors: undefined,
			status: "active",
		});
		expect(machine.snapshot.stepStatuses.a).toBe("completed");
		expect(events.onValidation).not.toHaveBeenCalled();
		expect(events.onStateChange).not.toHaveBeenCalled();
	});
});

describe("the validation of an operation and a newer validate() about the same data (FINDING-39, decision C)", () => {
	/**
	 * "The latest validation writes" decides between standalone `validate()`
	 * calls. The validation a navigation or a submit runs for itself is the
	 * documented exception: it publishes the verdict it acts on whenever the
	 * data is still what it validated, so that a refused move always shows
	 * why it was refused.
	 */
	const STARTERS: Array<
		[string, (machine: WizardMachine<Data>) => Promise<unknown>]
	> = [
		["goNext()", (machine) => machine.goNext()],
		['goTo("c")', (machine) => machine.goTo("c")],
		["submit()", (machine) => machine.submit()],
	];

	for (const [name, start] of STARTERS) {
		it(`${name}: its older "invalid" replaces the "valid" of a validate() that was started after it`, async () => {
			const { machine, events, checks, reported } = setup();
			await tick();
			machine.updateField("username", "ada");

			const refused = outcomeOf(start(machine)); // checks[0]
			const newer = machine.validate(); // checks[1], same data
			await tick();
			checks[1].answer({ valid: true });
			expect(await newer).toEqual({ valid: true });
			expect(validation(machine)).toMatchObject({ isValid: true });

			vi.mocked(events.onValidation).mockClear();
			checks[0].answer({ valid: false, errors: TAKEN });
			expect(await refused).toBe("rejected: WizardValidationError");

			// The refusal is visible: the verdict the operation acted on is in
			// the state, with the mark, and was announced.
			expect(validation(machine)).toEqual({
				step: "a",
				isValid: false,
				errors: TAKEN,
				status: "error",
			});
			expect(events.onValidation).toHaveBeenCalledTimes(1);
			expect(events.onValidation).toHaveBeenCalledWith({
				valid: false,
				errors: TAKEN,
			});
			expect(reported()).toEqual(["WizardValidationError"]);
		});
	}

	it("a validate() that is still pending then, and was started last, writes when it answers", async () => {
		const { machine, checks } = setup();
		await tick();
		machine.updateField("username", "ada");

		const refused = outcomeOf(machine.goNext()); // checks[0]
		const newer = machine.validate(); // checks[1]
		await tick();
		checks[0].answer({ valid: false, errors: TAKEN });
		expect(await refused).toBe("rejected: WizardValidationError");
		expect(validation(machine)).toMatchObject({
			isValid: false,
			status: "error",
		});

		checks[1].answer({ valid: true });
		expect(await newer).toEqual({ valid: true });
		expect(validation(machine)).toEqual({
			step: "a",
			isValid: true,
			errors: undefined,
			status: "active",
		});
	});

	it('its older "valid" moves the wizard although a newer validate() said "invalid": the operation decides its own move', async () => {
		const { machine, checks } = setup();
		await tick();
		machine.updateField("username", "ada");

		const moving = outcomeOf(machine.goNext()); // checks[0]
		const newer = machine.validate(); // checks[1]
		await tick();
		checks[1].answer({ valid: false, errors: TAKEN });
		expect(await newer).toEqual({ valid: false, errors: TAKEN });
		expect(validation(machine)).toMatchObject({
			isValid: false,
			errors: TAKEN,
		});

		checks[0].answer({ valid: true });
		expect(await moving).toBe("resolved");
		expect(validation(machine)).toEqual({
			step: "b",
			isValid: true,
			errors: undefined,
			status: "active",
		});
	});

	it("when the data changed meanwhile the operation publishes nothing: it is dropped", async () => {
		const { machine, events, checks } = setup();
		await tick();
		machine.updateField("username", "ada");

		const dropped = outcomeOf(machine.goNext()); // checks[0]
		await tick();
		machine.updateField("username", "grace");
		vi.mocked(events.onValidation).mockClear();
		checks[0].answer({ valid: false, errors: TAKEN });

		expect(await dropped).toBe("resolved");
		expect(validation(machine)).toEqual({
			step: "a",
			isValid: true,
			errors: undefined,
			status: "active",
		});
		expect(events.onValidation).not.toHaveBeenCalled();
	});
});

describe("a validation that ends after the wizard has moved (FINDING-7)", () => {
	/** On step `b`, whose validator is the gated one. */
	async function onStepB(options: { requireNameOnA?: boolean } = {}) {
		const flow = setup({ gated: ["b"], ...options });
		await tick();
		await flow.machine.goNext();
		expect(flow.machine.snapshot.currentStepId).toBe("b");
		return flow;
	}

	const moves: Array<{
		name: string;
		move(machine: WizardMachine<Data>): Promise<unknown>;
		landsOn: string;
	}> = [
		{
			name: "goPrevious()",
			move: (machine) => machine.goPrevious(),
			landsOn: "a",
		},
		{ name: "goBack()", move: (machine) => machine.goBack(), landsOn: "a" },
		{
			name: 'goTo("c", { skipValidation: true })',
			move: (machine) => machine.goTo("c", { skipValidation: true }),
			landsOn: "c",
		},
		{
			name: 'goTo("a", { skipValidation: true, skipLifecycle: true })',
			move: (machine) =>
				machine.goTo("a", { skipValidation: true, skipLifecycle: true }),
			landsOn: "a",
		},
	];

	for (const { name, move, landsOn } of moves) {
		it(`an invalid answer after ${name} is not put on the step the wizard is on`, async () => {
			const { machine, events, checks } = await onStepB();
			const checking = machine.validate();
			await tick();
			await move(machine);
			expect(machine.snapshot.currentStepId).toBe(landsOn);

			vi.mocked(events.onValidation).mockClear();
			vi.mocked(events.onStateChange).mockClear();
			const answer = {
				valid: false,
				errors: { name: "Name is required on step b" },
			};
			checks[0].answer(answer);
			expect(await checking).toEqual(answer);
			await tick();
			expect(validation(machine)).toMatchObject({
				step: landsOn,
				isValid: true,
				errors: undefined,
			});
			expect(events.onValidation).not.toHaveBeenCalled();
			expect(events.onStateChange).not.toHaveBeenCalled();
		});
	}

	it('a late "valid" wipes neither the errors nor the "error" mark of the step the wizard is on', async () => {
		const { machine, events, checks } = await onStepB({
			requireNameOnA: true,
		});
		const checking = machine.validate();
		await tick();
		await machine.goPrevious();
		machine.updateField("name", "");
		await expect(machine.goNext()).rejects.toThrow(WizardValidationError);
		const refusedOnA = {
			step: "a",
			isValid: false,
			errors: { name: "name is required" },
			status: "error",
		};
		expect(validation(machine)).toEqual(refusedOnA);

		vi.mocked(events.onValidation).mockClear();
		vi.mocked(events.onStateChange).mockClear();
		checks[0].answer({ valid: true });
		expect(await checking).toEqual({ valid: true });
		await tick();
		expect(validation(machine)).toEqual(refusedOnA);
		expect(events.onValidation).not.toHaveBeenCalled();
		expect(events.onStateChange).not.toHaveBeenCalled();
	});

	it("an answer for a step the wizard left and came back to is not written either", async () => {
		const { machine, events, checks } = await onStepB();
		const checking = machine.validate();
		await tick();
		await machine.goPrevious();
		await machine.goTo("b", { skipValidation: true });
		expect(validation(machine)).toMatchObject({ step: "b", isValid: true });

		vi.mocked(events.onValidation).mockClear();
		checks[0].answer({
			valid: false,
			errors: { name: "from the first visit" },
		});
		await checking;
		await tick();
		expect(validation(machine)).toMatchObject({
			step: "b",
			isValid: true,
			errors: undefined,
		});
		expect(events.onValidation).not.toHaveBeenCalled();
	});

	it("a validator that throws after the wizard moved is reported, and the step it is on stays valid", async () => {
		const { machine, checks, reported } = await onStepB();
		const checking = machine.validate();
		await tick();
		await machine.goPrevious();
		checks[0].fail(new Error("down"));
		expect(await checking).toEqual(SUPERSEDED);
		expect(reported()).toEqual(["Error"]);
		expect(validation(machine)).toMatchObject({
			step: "a",
			isValid: true,
			errors: undefined,
		});
	});

	it("validate() and goPrevious() waiting for the same lazy chunk: the validation of the step that was left writes nothing", async () => {
		// No slow validator: the composed validator of the chunk is async and
		// answers a few microtasks after Back has committed.
		let arrive!: () => void;
		const definition: WizardDefinition<Data> = {
			id: "leave-while-validating",
			initialStepId: "a",
			steps: {
				a: { id: "a", next: { type: "static", to: "b" } },
				b: {
					id: "b",
					previous: { type: "static", to: "a" },
					load: () =>
						new Promise((resolve) => {
							arrive = () =>
								resolve({
									validate: async (data: Data) => {
										// A few microtasks, as combineValidators takes them.
										await Promise.resolve();
										await Promise.resolve();
										await Promise.resolve();
										return data.username
											? { valid: true }
											: {
													valid: false,
													errors: { username: "username is required" },
												};
									},
								});
						}),
				},
			},
		};
		const events = createEventSpies<Data>();
		const machine = new WizardMachine<Data>(
			definition,
			{},
			{ username: "", name: "" },
			events,
		);
		await tick();
		await machine.goTo("b", { skipLifecycle: true });
		vi.mocked(events.onValidation).mockClear();

		const checking = machine.validate(); // waits for the chunk of "b"
		const leaving = machine.goPrevious(); // waits for the same chunk
		await tick();
		arrive();
		await leaving;
		expect(await checking).toEqual({
			valid: false,
			errors: { username: "username is required" },
		});
		await tick();
		expect(validation(machine)).toMatchObject({
			step: "a",
			isValid: true,
			errors: undefined,
		});
		expect(events.onValidation).not.toHaveBeenCalled();
	});
});

describe("a validation superseded by reset(), cancel(), restore() or destroy() (FINDING-25)", () => {
	const restorable: WizardSerializedState<Data> = {
		version: 1,
		currentStepId: "b",
		data: { username: "restored", name: "Ada" },
		isValid: true,
		isCompleted: false,
		stepStatuses: { a: "completed", b: "active", c: "pristine" },
		visitedSteps: ["a", "b"],
		history: ["a", "b"],
	};

	const superseders: Array<{
		name: string;
		supersede(machine: WizardMachine<Data>): Promise<void> | void;
	}> = [
		{ name: "reset()", supersede: (machine) => machine.reset() },
		{ name: "cancel()", supersede: (machine) => machine.cancel() },
		// Step b has no validator here, so the validation restore() starts on
		// its own does not reach the gated one.
		{
			name: "restore()",
			supersede: (machine) => machine.restore(restorable),
		},
		{ name: "destroy()", supersede: (machine) => machine.destroy() },
	];

	const answers: Array<{ name: string; settle(check: Check): void }> = [
		{ name: "valid", settle: (check) => check.answer({ valid: true }) },
		{
			name: "invalid",
			settle: (check) => check.answer({ valid: false, errors: TAKEN }),
		},
		{
			name: "an exception",
			settle: (check) => check.fail(new Error("down")),
		},
	];

	for (const { name, supersede } of superseders) {
		for (const answer of answers) {
			it(`validate() superseded by ${name} resolves the documented result when its validator answers ${answer.name}`, async () => {
				const { machine, events, checks, pluginErrors } = setup();
				await tick();
				const checking = machine.validate();
				await tick();
				expect(checks).toHaveLength(1);

				await supersede(machine);
				await tick();
				const before = machine.snapshot;
				vi.mocked(events.onStateChange).mockClear();
				vi.mocked(events.onValidation).mockClear();

				answer.settle(checks[0]);
				expect(await checking).toEqual(SUPERSEDED);
				await tick();
				// Nothing is written, announced or reported in the new session.
				expect(machine.snapshot).toEqual(before);
				expect(events.onStateChange).not.toHaveBeenCalled();
				expect(events.onValidation).not.toHaveBeenCalled();
				expect(events.onError).not.toHaveBeenCalled();
				expect(pluginErrors).toEqual([]);
			});
		}
	}

	it("each superseded call gets a result object of its own", async () => {
		const { machine, checks } = setup();
		await tick();
		const first = machine.validate();
		const second = machine.validate();
		await tick();
		machine.reset();
		checks[0].answer({ valid: true });
		checks[1].answer({ valid: true });
		const [a, b] = await Promise.all([first, second]);
		expect(a).toEqual(SUPERSEDED);
		expect(b).toEqual(SUPERSEDED);
		expect(a).not.toBe(b);
		expect(a.errors).not.toBe(b.errors);
	});
});

describe("a validator that throws (FINDING-9)", () => {
	const DOWN = new Error("The username service is unavailable");
	const FAILED = {
		isValid: false,
		errors: { general: "Validation error occurred" },
	};

	it("validate() writes the failed verdict it resolves, and the exception goes to onError", async () => {
		const { machine, events, checks, pluginErrors } = setup();
		await tick();
		const checking = machine.validate();
		await tick();
		vi.mocked(events.onStateChange).mockClear();

		checks[0].fail(DOWN);
		expect(await checking).toEqual(SUPERSEDED);
		// The step is not marked: nobody was refused.
		expect(validation(machine)).toEqual({
			step: "a",
			...FAILED,
			status: "active",
		});
		expect(events.onError).toHaveBeenCalledTimes(1);
		expect(events.onError).toHaveBeenCalledWith(DOWN);
		expect(pluginErrors).toEqual([`validation: ${DOWN.message}`]);
		// What is written to the state is announced like any other verdict.
		expect(events.onValidation).toHaveBeenCalledTimes(1);
		expect(events.onValidation).toHaveBeenCalledWith(SUPERSEDED);
		expect(events.onStateChange).toHaveBeenCalledTimes(1);
	});

	it("a validator that throws synchronously is the same failure", async () => {
		const events = createEventSpies<Data>();
		const machine = new WizardMachine<Data>(
			{
				id: "sync-throw",
				initialStepId: "a",
				steps: {
					a: {
						id: "a",
						validate: () => {
							throw DOWN;
						},
					},
				},
			},
			{},
			{ username: "", name: "" },
			events,
		);
		await tick();
		expect(await machine.validate()).toEqual(SUPERSEDED);
		expect(validation(machine)).toMatchObject(FAILED);
		expect(events.onError).toHaveBeenCalledTimes(1);
		expect(events.onError).toHaveBeenCalledWith(DOWN);
	});

	const refusals: Array<{
		name: string;
		start(machine: WizardMachine<Data>): Promise<unknown>;
	}> = [
		{ name: "goNext()", start: (machine) => machine.goNext() },
		{ name: 'goTo("c")', start: (machine) => machine.goTo("c") },
		{ name: "submit()", start: (machine) => machine.submit() },
	];

	for (const { name, start } of refusals) {
		it(`${name} refused by a validator that throws leaves the failed verdict next to the "error" mark`, async () => {
			const { machine, events, checks, reported } = setup();
			await tick();
			const refused = start(machine).catch((error: unknown) => error);
			await tick();
			checks[0].fail(DOWN);
			const error = await refused;
			expect(error).toBeInstanceOf(WizardValidationError);
			expect((error as WizardValidationError).errors).toEqual(FAILED.errors);
			expect(validation(machine)).toEqual({
				step: "a",
				...FAILED,
				status: "error",
			});
			// Reported once, as the error it is, not as a validation failure.
			expect(reported()).toEqual(["Error"]);
			expect(events.onError).toHaveBeenCalledWith(DOWN);
			expect(machine.isBusy).toBe(false);
		});
	}

	it("a failed check replaces the verdict of the check before it, and the next check replaces it in turn", async () => {
		const { machine, checks } = setup();
		await tick();

		machine.updateField("username", "ada");
		const invalid = machine.validate();
		await tick();
		checks[0].answer({ valid: false, errors: TAKEN });
		await invalid;
		expect(validation(machine)).toMatchObject({
			isValid: false,
			errors: TAKEN,
		});

		machine.updateField("username", "grace");
		const failed = machine.validate();
		await tick();
		checks[1].fail(DOWN);
		await failed;
		// Not "ada is already taken" next to a field that holds "grace".
		expect(validation(machine)).toMatchObject(FAILED);

		const passed = machine.validate();
		await tick();
		checks[2].answer({ valid: true });
		await passed;
		expect(validation(machine)).toMatchObject({
			isValid: true,
			errors: undefined,
		});
	});

	it("a move that is retried after the failure goes through and clears it", async () => {
		const { machine, checks } = setup();
		await tick();
		const refused = outcomeOf(machine.goNext());
		await tick();
		checks[0].fail(DOWN);
		expect(await refused).toBe("rejected: WizardValidationError");

		const retried = machine.goNext();
		await tick();
		checks[1].answer({ valid: true });
		await retried;
		expect(validation(machine)).toEqual({
			step: "b",
			isValid: true,
			errors: undefined,
			status: "active",
		});
		expect(machine.snapshot.stepStatuses.a).toBe("completed");
	});

	it("an onValidation listener that throws is reported, and the verdict stands", async () => {
		// Before, the listener's exception was taken for a validator's: the
		// call resolved "invalid" over a state that said "valid", and a
		// navigation was refused for it.
		const broken = new Error("listener");
		const onError = vi.fn();
		const onStateChange = vi.fn();
		const machine = new WizardMachine<Data>(
			{
				id: "throwing-listener",
				initialStepId: "a",
				steps: {
					a: { id: "a", next: { type: "static", to: "b" } },
					b: { id: "b" },
				},
			},
			{},
			{ username: "", name: "" },
			{
				onError,
				onStateChange,
				onValidation: () => {
					throw broken;
				},
			},
		);
		await tick();
		onStateChange.mockClear();

		expect(await machine.validate()).toEqual({ valid: true });
		expect(machine.snapshot.isValid).toBe(true);
		expect(onError).toHaveBeenCalledTimes(1);
		expect(onError).toHaveBeenCalledWith(broken);
		expect(onStateChange).toHaveBeenCalledTimes(1);

		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("b");
	});

	it("validate() on a lazy step whose load fails writes the result it resolves as well", async () => {
		const events = createEventSpies<Data>();
		const machine = new WizardMachine<Data>(
			{
				id: "failed-load",
				initialStepId: "a",
				steps: {
					a: { id: "a", next: { type: "static", to: "b" } },
					b: { id: "b", load: () => Promise.reject(new Error("offline")) },
				},
			},
			{},
			{ username: "", name: "" },
			events,
		);
		await tick();
		await machine.goTo("b", { skipValidation: true, skipLifecycle: true });

		const failed = { valid: false, errors: { general: "Failed to load step" } };
		expect(await machine.validate()).toEqual(failed);
		expect(validation(machine)).toMatchObject({
			step: "b",
			isValid: false,
			errors: failed.errors,
		});
		expect(events.onError).toHaveBeenCalledTimes(1);
		expect(events.onValidation).toHaveBeenCalledWith(failed);
	});
});

describe("overlapping validations and what is reported (FINDING-10)", () => {
	const DOWN = new Error("The username service is unavailable");

	const refusals: Array<{
		name: string;
		start(machine: WizardMachine<Data>): Promise<unknown>;
	}> = [
		{ name: "goNext()", start: (machine) => machine.goNext() },
		{ name: 'goTo("c")', start: (machine) => machine.goTo("c") },
		{ name: "submit()", start: (machine) => machine.submit() },
	];

	for (const { name, start } of refusals) {
		it(`a refused ${name} is reported although a validate() threw while it was validating`, async () => {
			const { machine, checks, reported, pluginErrors } = setup();
			await tick();
			const refused = outcomeOf(start(machine));
			await tick();

			const failing = machine.validate();
			await tick();
			checks[1].fail(DOWN);
			await failing;
			expect(reported()).toEqual(["Error"]);

			checks[0].answer({ valid: false, errors: TAKEN });
			expect(await refused).toBe("rejected: WizardValidationError");
			// The failed check, then the refusal of the move.
			expect(reported()).toEqual(["Error", "WizardValidationError"]);
			expect(pluginErrors).toEqual([
				`validation: ${DOWN.message}`,
				"validation: Validation failed",
			]);
			// The refusal is what the state shows: it is the verdict the move
			// acted on.
			expect(validation(machine)).toEqual({
				step: "a",
				isValid: false,
				errors: TAKEN,
				status: "error",
			});
		});

		for (const microtasks of [0, 1, 2, 3, 4, 5]) {
			it(`a validator that throws under ${name} is reported once, also when a validate() starts ${microtasks} microtask(s) later`, async () => {
				const { machine, checks, reported, pluginErrors } = setup();
				await tick();
				const refused = outcomeOf(start(machine));
				await tick();

				checks[0].fail(DOWN);
				for (let i = 0; i < microtasks; i++) {
					await Promise.resolve();
				}
				// Stays pending: only its start matters here.
				void machine.validate();

				expect(await refused).toBe("rejected: WizardValidationError");
				await tick();
				expect(reported()).toEqual(["Error"]);
				expect(pluginErrors).toEqual([`validation: ${DOWN.message}`]);
			});
		}
	}

	it("two navigations in a row each report their own refusal", async () => {
		const { machine, checks, reported } = setup();
		await tick();
		for (const index of [0, 1]) {
			const refused = outcomeOf(machine.goNext());
			await tick();
			checks[index].answer({ valid: false, errors: TAKEN });
			expect(await refused).toBe("rejected: WizardValidationError");
		}
		expect(reported()).toEqual([
			"WizardValidationError",
			"WizardValidationError",
		]);
	});
});
