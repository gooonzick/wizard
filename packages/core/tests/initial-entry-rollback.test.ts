import { describe, expect, it } from "vitest";
import { WizardMachine } from "../src/machine/wizard-machine";
import type { WizardDefinition } from "../src/types/definition";
import type { WizardStepDefinition } from "../src/types/step";
import { tick } from "./operation-fixtures";

// The entry of the first step across a move that is taken back (review
// round 3, E1 and E2).
//
// A move that leaves the first step while its entry is pending ends that
// entry (FINDING-63); a move that is taken back because its target failed to
// enter gives it back. When the entry settled while the move was pending, it
// is finished at the rollback, as if it had settled in place: `onStepEnter`
// of the first step is announced (or its failure reported), its guards are
// refreshed and `isEntering` goes off (FINDING-70). An entry whose guard
// refresh is still pending when the user leaves the step announces nothing on
// the step the wizard moved to (FINDING-71).

type Data = { name: string };

interface Gate<V = void> {
	promise: Promise<V>;
	open(value: V): void;
	fail(error: Error): void;
}

function gate<V = void>(): Gate<V> {
	let open!: (value: V) => void;
	let fail!: (error: Error) => void;
	const promise = new Promise<V>((resolve, reject) => {
		open = resolve;
		fail = reject;
	});
	return { promise, open, fail };
}

function setup(
	options: {
		lazy?: boolean;
		/** Step `c` has a function guard that says no. */
		guard?: boolean;
	} = {},
) {
	const enterA = gate();
	const enterB = gate();
	const loadA = gate<Partial<WizardStepDefinition<Data>>>();
	const calls: string[] = [];
	const onEnterA = (): Promise<void> => {
		calls.push("onEnter:a");
		return enterA.promise;
	};
	const a: WizardStepDefinition<Data> = options.lazy
		? {
				id: "a",
				next: { type: "static", to: "b" },
				load: () => loadA.promise,
			}
		: { id: "a", next: { type: "static", to: "b" }, onEnter: onEnterA };
	const definition: WizardDefinition<Data> = {
		id: "rollback",
		initialStepId: "a",
		steps: {
			a,
			b: {
				id: "b",
				previous: { type: "static", to: "a" },
				next: { type: "static", to: "c" },
				onEnter: () => {
					calls.push("onEnter:b");
					return enterB.promise;
				},
			},
			c: {
				id: "c",
				enabled: options.guard ? () => false : undefined,
			},
		},
	};
	const entered: string[] = [];
	const errors: string[] = [];
	const changes: Array<{ step: string; entering: boolean }> = [];
	const machine = new WizardMachine<Data>(
		definition,
		{},
		{ name: "" },
		{
			onStepEnter: (stepId) => entered.push(stepId),
			onError: (error) => errors.push(error.message),
			onStateChange: (state) =>
				changes.push({ step: state.currentStepId, entering: state.isEntering }),
		},
	);
	return {
		machine,
		enterA,
		enterB,
		loadA,
		onEnterA,
		calls,
		entered,
		errors,
		changes,
	};
}

describe("a first-step entry that settles while a move is pending, and the move is taken back (FINDING-70)", () => {
	it("eager: the entry is finished at the rollback: onStepEnter(a), isEntering off", async () => {
		const { machine, enterA, enterB, entered, errors, changes } = setup();
		expect(machine.snapshot.isEntering).toBe(true);
		const move = machine.goNext();
		await tick();
		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.snapshot.isEntering).toBe(false);

		enterA.open();
		await tick();
		// Nothing is announced while the move may still be kept.
		expect(entered).toEqual([]);

		enterB.fail(new Error("b cannot be entered"));
		await expect(move).rejects.toThrow("b cannot be entered");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.snapshot.isEntering).toBe(false);
		expect(entered).toEqual(["a"]);
		expect(errors).toEqual(["b cannot be entered"]);
		// The last state change ends the entry.
		expect(changes.at(-1)).toEqual({ step: "a", entering: false });
	});

	it("eager: an entry that failed while the move was pending is reported at the rollback", async () => {
		const { machine, enterA, enterB, entered, errors, changes } = setup();
		const move = machine.goNext();
		await tick();

		enterA.fail(new Error("a failed to enter"));
		await tick();
		expect(errors).toEqual([]);

		enterB.fail(new Error("b cannot be entered"));
		await expect(move).rejects.toThrow("b cannot be entered");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.snapshot.isEntering).toBe(false);
		expect(entered).toEqual([]);
		expect(errors).toEqual(
			expect.arrayContaining(["b cannot be entered", "a failed to enter"]),
		);
		expect(errors).toHaveLength(2);
		expect(changes.at(-1)).toEqual({ step: "a", entering: false });
	});

	it("eager: the move is kept (b entered): the entry the user left announces nothing", async () => {
		const { machine, enterA, enterB, entered, errors } = setup();
		const move = machine.goNext();
		await tick();
		enterA.open();
		await tick();
		enterB.open();
		await expect(move).resolves.toBe("done");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.snapshot.isEntering).toBe(false);
		expect(entered).toEqual(["b"]);
		expect(errors).toEqual([]);
	});

	it("eager: a reset while the move is pending: the old entry announces nothing", async () => {
		const { machine, enterA, enterB, entered, calls } = setup();
		const move = machine.goNext();
		await tick();
		enterA.open();
		await tick();

		machine.reset();
		// The new session's entry of a waits for the same (settled) gate.
		await tick();
		enterB.fail(new Error("b cannot be entered"));
		await expect(move).resolves.toBe("superseded");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("a");
		expect(calls).toEqual(["onEnter:a", "onEnter:b", "onEnter:a"]);
		// Only the entry of the new session is announced.
		expect(entered).toEqual(["a"]);
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("eager: a restore while the move is pending: the old entry announces nothing", async () => {
		const { machine, enterA, enterB, entered } = setup();
		const saved = machine.serialize();
		const move = machine.goNext();
		await tick();
		enterA.open();
		await tick();

		machine.restore(saved);
		enterB.fail(new Error("b cannot be entered"));
		await expect(move).resolves.toBe("superseded");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("a");
		expect(entered).toEqual([]);
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("eager: destroyed while the move is pending: the old entry announces nothing", async () => {
		const { machine, enterA, enterB, entered, errors } = setup();
		const move = machine.goNext();
		await tick();
		enterA.open();
		await tick();

		void machine.destroy();
		enterB.fail(new Error("b cannot be entered"));
		await move.catch(() => undefined);
		await tick();

		expect(entered).toEqual([]);
		expect(errors).toEqual([]);
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("eager: goTo taken back the same way: the entry is finished on a", async () => {
		const { machine, enterA, enterB, entered } = setup();
		const move = machine.goTo("b");
		await tick();
		enterA.open();
		await tick();
		enterB.fail(new Error("b cannot be entered"));
		await expect(move).rejects.toThrow("b cannot be entered");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.snapshot.isEntering).toBe(false);
		expect(entered).toEqual(["a"]);
	});

	it("with a function guard: the guards are refreshed when the entry is finished", async () => {
		const { machine, enterA, enterB, entered } = setup({ guard: true });
		expect(machine.snapshot.stepStatuses.c).toBe("pristine");
		const move = machine.goNext();
		await tick();
		enterA.open();
		await tick();

		enterB.fail(new Error("b cannot be entered"));
		await expect(move).rejects.toThrow("b cannot be entered");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.snapshot.isEntering).toBe(false);
		expect(entered).toEqual(["a"]);
		expect(machine.snapshot.stepStatuses.c).toBe("skipped");
	});

	it("lazy: the first load settles while the move is pending: a is entered at the rollback", async () => {
		const { machine, loadA, onEnterA, enterA, enterB, calls, entered } = setup({
			lazy: true,
		});
		expect(machine.snapshot.isEntering).toBe(true);
		const move = machine.goTo("b", { skipValidation: true });
		await tick();
		expect(machine.snapshot.currentStepId).toBe("b");

		loadA.open({ onEnter: onEnterA });
		await tick();
		expect(calls).toEqual(["onEnter:b"]);

		enterB.fail(new Error("b cannot be entered"));
		await expect(move).rejects.toThrow("b cannot be entered");
		await tick();
		// The entry goes on as if the load had settled in place.
		expect(calls).toEqual(["onEnter:b", "onEnter:a"]);
		expect(machine.snapshot.isEntering).toBe(true);

		enterA.open();
		await tick();
		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.snapshot.isEntering).toBe(false);
		expect(entered).toEqual(["a"]);
	});

	it("lazy: the first load fails while the move is pending: the load is tried again at the rollback", async () => {
		const { machine, loadA, enterB, entered, errors } = setup({ lazy: true });
		const move = machine.goTo("b", { skipValidation: true });
		await tick();

		loadA.fail(new Error("offline"));
		await tick();
		// Not reported while the wizard is not on the step.
		expect(errors).toEqual([]);

		enterB.fail(new Error("b cannot be entered"));
		await expect(move).rejects.toThrow("b cannot be entered");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.snapshot.isEntering).toBe(false);
		expect(entered).toEqual([]);
		expect(errors).toContain("b cannot be entered");
		expect(errors.some((message) => message.includes("offline"))).toBe(true);
	});

	it("lazy: onEnter settles while the move is pending: finished at the rollback", async () => {
		const { machine, loadA, onEnterA, enterA, enterB, calls, entered } = setup({
			lazy: true,
		});
		loadA.open({ onEnter: onEnterA });
		await tick();
		expect(calls).toEqual(["onEnter:a"]);
		const move = machine.goNext();
		await tick();
		expect(machine.snapshot.currentStepId).toBe("b");

		enterA.open();
		await tick();
		enterB.fail(new Error("b cannot be entered"));
		await expect(move).rejects.toThrow("b cannot be entered");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.snapshot.isEntering).toBe(false);
		expect(calls).toEqual(["onEnter:a", "onEnter:b"]);
		expect(entered).toEqual(["a"]);
	});
});

describe("a first-step entry whose guard refresh is pending when the user leaves (FINDING-71)", () => {
	function guarded(options: { enterB?: boolean } = {}) {
		const answers: Array<Gate<boolean>> = [];
		const enterB = gate();
		const definition: WizardDefinition<Data> = {
			id: "refresh",
			initialStepId: "a",
			steps: {
				a: { id: "a", next: { type: "static", to: "b" } },
				b: {
					id: "b",
					next: { type: "static", to: "c" },
					onEnter: options.enterB ? () => enterB.promise : undefined,
				},
				c: {
					id: "c",
					// The first answer (the entry's refresh) is held; the later
					// ones (the move's refresh) answer at once.
					enabled: () => {
						if (answers.length > 0) {
							return Promise.resolve(false);
						}
						const answer = gate<boolean>();
						answers.push(answer);
						return answer.promise;
					},
				},
			},
		};
		const steps: string[] = [];
		const errors: string[] = [];
		const machine = new WizardMachine<Data>(
			definition,
			{},
			{ name: "" },
			{
				onStateChange: (state) => steps.push(state.currentStepId),
				onError: (error) => errors.push(error.message),
			},
		);
		return { machine, answers, enterB, steps, errors };
	}

	it("the late answer emits no state change on the step the wizard moved to", async () => {
		const { machine, answers, steps, errors } = guarded();
		expect(machine.snapshot.isEntering).toBe(true);
		await expect(machine.goNext()).resolves.toBe("done");
		await tick();
		const before = [...steps];
		expect(before.at(-1)).toBe("b");

		answers[0].open(false);
		await tick();

		expect(steps).toEqual(before);
		expect(errors).toEqual([]);
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("a late failure of the guard is not reported", async () => {
		const { machine, answers, steps, errors } = guarded();
		await machine.goNext();
		await tick();
		const before = [...steps];

		answers[0].fail(new Error("guard failed late"));
		await tick();

		expect(steps).toEqual(before);
		expect(errors).toEqual([]);
	});

	it("the answer arrives while the target is being entered: nothing until the move is decided", async () => {
		const { machine, answers, enterB, steps, errors } = guarded({
			enterB: true,
		});
		const move = machine.goNext();
		await tick();
		expect(machine.snapshot.currentStepId).toBe("b");
		const before = [...steps];

		answers[0].open(false);
		await tick();
		expect(steps).toEqual(before);

		enterB.open();
		await expect(move).resolves.toBe("done");
		await tick();
		expect(steps.filter((step) => step === "a")).toEqual(
			before.filter((step) => step === "a"),
		);
		expect(errors).toEqual([]);
		expect(machine.snapshot.stepStatuses.c).toBe("skipped");
	});

	it("the answer arrives while the target is being entered, and the move is taken back: the entry is finished on a", async () => {
		const { machine, answers, enterB, errors } = guarded({ enterB: true });
		const move = machine.goNext();
		await tick();

		answers[0].open(false);
		await tick();
		enterB.fail(new Error("b cannot be entered"));
		await expect(move).rejects.toThrow("b cannot be entered");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.snapshot.isEntering).toBe(false);
		expect(machine.snapshot.stepStatuses.c).toBe("skipped");
		expect(errors).toEqual(["b cannot be entered"]);
	});
});
