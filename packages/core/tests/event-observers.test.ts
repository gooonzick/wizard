import { afterEach, describe, expect, it, vi } from "vitest";
import {
	type WizardEvents,
	WizardMachine,
} from "../src/machine/wizard-machine";
import type { ErrorContext, WizardPlugin } from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";
import { tick } from "./operation-fixtures";

// An `events.*` listener is an observer (review round 1, FINDING-53,
// FINDING-54, FINDING-59): its throw or rejection is reported through
// `onError` and changes nothing else. The operation goes on to its
// documented end: the state change that announces it, the plugins'
// `afterTransition`, the entry of the first step, the flags it clears, and
// the outcome it reached.

type Data = { name: string; plan?: string };

interface Recorded {
	machine: WizardMachine<Data>;
	calls: string[];
	errors: Array<{ message: string; phase: ErrorContext<Data>["phase"] }>;
	states: Array<{ step: string; isEntering: boolean; isCompleted: boolean }>;
}

const boom = (what: string) => {
	throw new Error(`${what} failed`);
};

function wizard(
	events: WizardEvents<Data>,
	options: {
		/** `a` has an `onEnter` that waits a task. */
		enterA?: boolean;
		/** `extra` is open only for the "pro" plan (a function guard). */
		guard?: boolean;
	} = {},
): Recorded {
	const calls: string[] = [];
	const errors: Recorded["errors"] = [];
	const states: Recorded["states"] = [];
	const definition: WizardDefinition<Data> = {
		id: "observers",
		initialStepId: "a",
		steps: {
			a: {
				id: "a",
				next: { type: "static", to: "b" },
				onEnter: options.enterA
					? async () => {
							calls.push("onEnter:a");
							await tick();
						}
					: undefined,
				onSubmit: () => void calls.push("onSubmit:a"),
			},
			b: {
				id: "b",
				next: { type: "static", to: "c" },
				previous: { type: "static", to: "a" },
				onEnter: () => void calls.push("onEnter:b"),
			},
			c: {
				id: "c",
				previous: { type: "static", to: "b" },
				onSubmit: () => void calls.push("onSubmit:c"),
			},
			...(options.guard
				? {
						extra: {
							id: "extra",
							enabled: (data: Data) => data.plan === "pro",
						},
					}
				: {}),
		},
	};
	const plugin: WizardPlugin<Data> = {
		name: "recorder",
		afterTransition: (e) =>
			void calls.push(`afterTransition:${e.fromStepId}>${e.toStepId}`),
		onReset: () => void calls.push("plugin.onReset"),
		onComplete: () => void calls.push("plugin.onComplete"),
		onError: (error, ctx) =>
			void errors.push({ message: error.message, phase: ctx.phase }),
	};
	const machine = new WizardMachine<Data>(
		definition,
		{},
		{ name: "" },
		{
			...events,
			onStateChange: (state) => {
				states.push({
					step: state.currentStepId,
					isEntering: state.isEntering,
					isCompleted: state.isCompleted,
				});
				events.onStateChange?.(state);
			},
		},
		[plugin],
	);
	return { machine, calls, errors, states };
}

afterEach(() => {
	vi.restoreAllMocks();
});

describe("a throwing onStepEnter does not strand a move (FINDING-53)", () => {
	it("goNext() is done: the move is announced, afterTransition runs, the error is reported once", async () => {
		const onError = vi.fn();
		const { machine, calls, errors, states } = wizard({
			onStepEnter: (stepId) => {
				if (stepId === "b") boom("onStepEnter");
			},
			onError,
		});
		await tick();
		states.length = 0;

		await expect(machine.goNext()).resolves.toBe("done");

		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.history).toEqual(["a", "b"]);
		expect(states.at(-1)?.step).toBe("b");
		expect(calls).toContain("afterTransition:a>b");
		expect(onError).toHaveBeenCalledTimes(1);
		expect(onError.mock.calls[0][0].message).toBe("onStepEnter failed");
		expect(errors).toEqual([
			{ message: "onStepEnter failed", phase: "transition" },
		]);
		expect(machine.isBusy).toBe(false);
		// The wizard goes on from there.
		await expect(machine.goNext()).resolves.toBe("done");
		expect(machine.snapshot.currentStepId).toBe("c");
	});

	it("goPrevious() and goTo() as well", async () => {
		const { machine, errors } = wizard({
			onStepEnter: (stepId) => {
				if (stepId !== "c") boom(`onStepEnter ${stepId}`);
			},
		});
		await tick();
		await machine.goNext();
		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("c");
		errors.length = 0;

		await expect(machine.goPrevious()).resolves.toBe("done");
		expect(machine.snapshot.currentStepId).toBe("b");
		await expect(machine.goTo("a")).resolves.toBe("done");
		expect(machine.snapshot.currentStepId).toBe("a");
		expect(errors).toEqual([
			{ message: "onStepEnter b failed", phase: "transition" },
			{ message: "onStepEnter a failed", phase: "transition" },
		]);
	});

	it("a listener that resets and then throws: the move is superseded, and nothing is reported", async () => {
		let machineRef!: WizardMachine<Data>;
		const onError = vi.fn();
		const { machine, errors } = wizard({
			onStepEnter: (stepId) => {
				if (stepId === "b") {
					machineRef.reset();
					boom("onStepEnter");
				}
			},
			onError,
		});
		machineRef = machine;
		await tick();

		await expect(machine.goNext()).resolves.toBe("superseded");
		expect(machine.snapshot.currentStepId).toBe("a");
		expect(onError).not.toHaveBeenCalled();
		expect(errors).toEqual([]);
	});
});

describe("the other events of a navigation are observers too", () => {
	it("a throwing onStepLeave: the step is left, the target entered and announced", async () => {
		const onStepEnter = vi.fn();
		const { machine, calls, errors } = wizard({
			onStepLeave: () => boom("onStepLeave"),
			onStepEnter,
		});
		await tick();
		onStepEnter.mockClear();

		await expect(machine.goNext()).resolves.toBe("done");

		expect(machine.snapshot.currentStepId).toBe("b");
		expect(calls).toEqual(["onSubmit:a", "onEnter:b", "afterTransition:a>b"]);
		expect(onStepEnter).toHaveBeenCalledWith("b", expect.anything());
		expect(errors).toEqual([
			{ message: "onStepLeave failed", phase: "transition" },
		]);
	});

	it("a throwing onSubmit event in goNext(): the move is made", async () => {
		const { machine, errors } = wizard({ onSubmit: () => boom("onSubmit") });
		await tick();

		await expect(machine.goNext()).resolves.toBe("done");
		expect(machine.snapshot.currentStepId).toBe("b");
		expect(errors).toEqual([
			{ message: "onSubmit failed", phase: "transition" },
		]);
	});

	it("a throwing onSubmit event in submit(): the wizard completes", async () => {
		const onComplete = vi.fn();
		const { machine, errors } = wizard({
			onSubmit: (stepId) => {
				if (stepId === "c") boom("onSubmit");
			},
			onComplete,
		});
		await tick();
		await machine.goTo("c");

		await expect(machine.submit()).resolves.toBe("done");
		expect(machine.snapshot.isCompleted).toBe(true);
		expect(onComplete).toHaveBeenCalledTimes(1);
		expect(errors).toEqual([{ message: "onSubmit failed", phase: "submit" }]);
	});
});

describe("an announced completion stays done (FINDING-54)", () => {
	it("a throwing onComplete: submit() is done, and the error is reported once", async () => {
		const onError = vi.fn();
		const { machine, calls, errors } = wizard({
			onComplete: () => boom("onComplete"),
			onError,
		});
		await tick();
		await machine.goTo("c");

		await expect(machine.submit()).resolves.toBe("done");
		expect(machine.snapshot.isCompleted).toBe(true);
		expect(calls).toContain("plugin.onComplete");
		expect(onError).toHaveBeenCalledTimes(1);
		expect(errors).toEqual([{ message: "onComplete failed", phase: "submit" }]);
	});

	it("an onComplete that resets and then throws: done, and nothing is reported into the new session", async () => {
		let machineRef!: WizardMachine<Data>;
		const onError = vi.fn();
		const { machine, errors } = wizard({
			onComplete: () => {
				machineRef.reset();
				boom("onComplete");
			},
			onError,
		});
		machineRef = machine;
		await tick();
		await machine.goTo("c");

		await expect(machine.submit()).resolves.toBe("done");
		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.snapshot.isCompleted).toBe(false);
		expect(onError).not.toHaveBeenCalled();
		expect(errors).toEqual([]);
	});

	it("an onComplete that destroys the wizard and then throws: done", async () => {
		let machineRef!: WizardMachine<Data>;
		const onError = vi.fn();
		const { machine } = wizard({
			onComplete: () => {
				void machineRef.destroy();
				boom("onComplete");
			},
			onError,
		});
		machineRef = machine;
		await tick();
		await machine.goTo("c");

		await expect(machine.submit()).resolves.toBe("done");
		expect(onError).not.toHaveBeenCalled();
	});

	it("goNext() into the completion, from the last step: the same", async () => {
		const { machine, errors } = wizard({
			onComplete: () => boom("onComplete"),
		});
		await tick();
		await machine.goTo("c");

		await expect(machine.goNext()).resolves.toBe("done");
		expect(machine.snapshot.isCompleted).toBe(true);
		expect(errors).toEqual([
			{ message: "onComplete failed", phase: "transition" },
		]);
	});
});

describe("a throwing onReset does not leave the entry hanging (FINDING-59)", () => {
	it("reset() does not throw: the plugins hear of it, the first step is entered, isEntering goes off", async () => {
		const onStepEnter = vi.fn();
		const { machine, calls, errors, states } = wizard(
			{ onReset: () => boom("onReset"), onStepEnter },
			{ enterA: true },
		);
		await tick();
		await tick();
		await machine.goNext();
		calls.length = 0;
		onStepEnter.mockClear();
		states.length = 0;

		expect(() => machine.reset()).not.toThrow();
		expect(machine.snapshot.isEntering).toBe(true);
		await tick();
		await tick();

		expect(machine.snapshot.isEntering).toBe(false);
		expect(states.at(-1)).toEqual({
			step: "a",
			isEntering: false,
			isCompleted: false,
		});
		expect(calls).toEqual(["plugin.onReset", "onEnter:a"]);
		expect(onStepEnter).toHaveBeenCalledWith("a", expect.anything());
		expect(errors).toEqual([{ message: "onReset failed", phase: "lifecycle" }]);
	});

	it("the reset of a cancel(): the same, and the cancel resolves", async () => {
		const { machine, calls, errors } = wizard(
			{ onReset: () => boom("onReset") },
			{ enterA: true },
		);
		await tick();
		await tick();
		await machine.goNext();
		calls.length = 0;

		await expect(machine.cancel()).resolves.toBeUndefined();
		await tick();
		await tick();
		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.snapshot.isEntering).toBe(false);
		expect(calls).toEqual(["plugin.onReset", "onEnter:a"]);
		expect(errors).toEqual([{ message: "onReset failed", phase: "lifecycle" }]);
	});
});

describe("the entry of the first step and its onStepEnter", () => {
	it("a throwing onStepEnter of the first step: the entry ends, the guards are asked, the error is reported", async () => {
		const { machine, errors, states } = wizard(
			{
				onStepEnter: (stepId) => {
					if (stepId === "a") boom("onStepEnter");
				},
			},
			{ enterA: true, guard: true },
		);
		expect(machine.snapshot.isEntering).toBe(true);
		await tick();
		await tick();

		expect(machine.snapshot.isEntering).toBe(false);
		expect(states.at(-1)?.isEntering).toBe(false);
		// The refresh of the guards that follows the entry has run.
		expect(machine.snapshot.stepStatuses.extra).toBe("skipped");
		expect(errors).toEqual([
			{ message: "onStepEnter failed", phase: "lifecycle" },
		]);
	});

	it("the replayed entry of a lazy first step whose load failed: validate() is not affected", async () => {
		let failLoad = true;
		const errors: string[] = [];
		const definition: WizardDefinition<Data> = {
			id: "lazy-first",
			initialStepId: "a",
			steps: {
				a: {
					id: "a",
					next: { type: "static", to: "b" },
					load: async () => {
						if (failLoad) {
							failLoad = false;
							throw new Error("offline");
						}
						return { onEnter: () => undefined };
					},
				},
				b: { id: "b" },
			},
		};
		const machine = new WizardMachine<Data>(
			definition,
			{},
			{ name: "" },
			{
				onStepEnter: () => boom("onStepEnter"),
				onError: (error) => void errors.push(error.message),
			},
		);
		await tick();
		errors.length = 0;

		await expect(machine.validate()).resolves.toEqual({ valid: true });
		expect(errors).toEqual(["onStepEnter failed"]);
		await expect(machine.goNext()).resolves.toBe("done");
	});
});

describe("a cancel whose onCancel event fails", () => {
	it("resolves: the wizard is reset, and the error is reported once (phase lifecycle)", async () => {
		const onError = vi.fn();
		const { machine, errors } = wizard({
			onCancel: async () => {
				await tick();
				throw new Error("onCancel failed");
			},
			onError,
		});
		await tick();
		await machine.goNext();

		await expect(machine.cancel()).resolves.toBeUndefined();
		expect(machine.snapshot.currentStepId).toBe("a");
		expect(onError).toHaveBeenCalledTimes(1);
		expect(errors).toEqual([
			{ message: "onCancel failed", phase: "lifecycle" },
		]);
	});

	it("a synchronous throw: the same", async () => {
		const { machine, errors } = wizard({
			onCancel: () => boom("onCancel"),
		});
		await tick();
		await machine.goNext();

		await expect(machine.cancel()).resolves.toBeUndefined();
		expect(machine.snapshot.currentStepId).toBe("a");
		expect(errors).toEqual([
			{ message: "onCancel failed", phase: "lifecycle" },
		]);
	});

	it("a failing definition.onCancel is a handler, not an observer: the cancel still rejects", async () => {
		const definition: WizardDefinition<Data> = {
			id: "cancel-handler",
			initialStepId: "a",
			onCancel: () => boom("definition.onCancel"),
			steps: { a: { id: "a" } },
		};
		const onError = vi.fn();
		const machine = new WizardMachine<Data>(
			definition,
			{},
			{ name: "" },
			{ onError },
		);
		await expect(machine.cancel()).rejects.toThrow(
			"definition.onCancel failed",
		);
		expect(onError).toHaveBeenCalledTimes(1);
	});
});

describe("a throwing onError", () => {
	it("is logged, the plugins still hear of the error, and the operation is not affected", async () => {
		const consoleError = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		const { machine, errors } = wizard({
			onStepEnter: (stepId) => {
				if (stepId === "b") boom("onStepEnter");
			},
			onError: () => boom("onError"),
		});
		await tick();

		await expect(machine.goNext()).resolves.toBe("done");
		expect(machine.snapshot.currentStepId).toBe("b");
		expect(errors).toEqual([
			{ message: "onStepEnter failed", phase: "transition" },
		]);
		expect(consoleError).toHaveBeenCalledTimes(1);
		expect(String(consoleError.mock.calls[0][0])).toContain("onError");
	});

	it("while a throwing onStateChange is reported: the move is still done", async () => {
		vi.spyOn(console, "error").mockImplementation(() => undefined);
		let armed = false;
		const { machine } = wizard({
			onStateChange: () => {
				if (armed) boom("onStateChange");
			},
			onError: () => boom("onError"),
		});
		await tick();
		armed = true;

		await expect(machine.goNext()).resolves.toBe("done");
		expect(machine.snapshot.currentStepId).toBe("b");
	});
});

describe("an onStateChange that ended the session and then threw (FINDING-67)", () => {
	it("a reset from the listener: nothing is reported into the new session", async () => {
		const onError = vi.fn();
		let armed = false;
		const recorded = wizard({
			onStateChange: () => {
				if (!armed) return;
				armed = false;
				recorded.machine.reset();
				boom("onStateChange");
			},
			onError,
		});
		await tick();
		armed = true;

		recorded.machine.updateField("name", "typed");
		await tick();

		expect(onError).not.toHaveBeenCalled();
		expect(recorded.errors).toEqual([]);
		expect(recorded.machine.snapshot.data.name).toBe("");
	});

	it("a restore or a destroy from the listener: nothing is reported either", async () => {
		for (const end of ["restore", "destroy"] as const) {
			const onError = vi.fn();
			let armed = false;
			const recorded = wizard({
				onStateChange: () => {
					if (!armed) return;
					armed = false;
					if (end === "restore") {
						recorded.machine.restore(saved);
					} else {
						void recorded.machine.destroy();
					}
					boom("onStateChange");
				},
				onError,
			});
			const saved = recorded.machine.serialize();
			await tick();
			armed = true;

			await recorded.machine.goNext();
			await tick();

			expect(onError).not.toHaveBeenCalled();
			expect(recorded.errors).toEqual([]);
		}
	});

	it("a listener that throws without ending the session is still reported", async () => {
		const onError = vi.fn();
		let armed = false;
		const { machine } = wizard({
			onStateChange: () => {
				if (armed) {
					armed = false;
					boom("onStateChange");
				}
			},
			onError,
		});
		await tick();
		armed = true;
		machine.updateField("name", "typed");
		expect(onError).toHaveBeenCalledTimes(1);
		expect(onError.mock.calls[0][0].message).toBe("onStateChange failed");
	});

	it("a failing onCancel event is not reported when a listener of the cancel's reset reset again", async () => {
		const onError = vi.fn();
		let resets = 0;
		const recorded = wizard({
			onCancel: () => boom("onCancel"),
			onReset: () => {
				resets++;
				if (resets === 1) recorded.machine.reset();
			},
			onError,
		});
		await tick();
		await recorded.machine.goNext();

		await expect(recorded.machine.cancel()).resolves.toBeUndefined();
		expect(resets).toBe(2);
		expect(onError).not.toHaveBeenCalled();
	});
});
