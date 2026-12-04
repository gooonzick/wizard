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
		/** The skeleton of a lazy `a` has an `onEnter` of its own. */
		skeletonEnter?: () => Promise<void>;
		/** Called after the test's own recording of each state change. */
		onStateChange?: (state: { currentStepId: string }) => void;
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
				onEnter: options.skeletonEnter,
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
	/** `onStepEnter` with the step the wizard was on when it fired. */
	const announced: string[] = [];
	const errors: string[] = [];
	const changes: Array<{ step: string; entering: boolean }> = [];
	let current: () => string = () => "a";
	const machine = new WizardMachine<Data>(
		definition,
		{},
		{ name: "" },
		{
			onStepEnter: (stepId) => {
				entered.push(stepId);
				announced.push(`${stepId}@${current()}`);
			},
			onError: (error) => errors.push(error.message),
			onStateChange: (state) => {
				changes.push({ step: state.currentStepId, entering: state.isEntering });
				options.onStateChange?.(state);
			},
		},
	);
	current = () => machine.snapshot.currentStepId;
	return {
		machine,
		enterA,
		enterB,
		loadA,
		onEnterA,
		calls,
		entered,
		announced,
		errors,
		changes,
		current: () => machine.snapshot.currentStepId,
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

// Review round 4 (G1 to G3): every wait of the entry goes through one gate,
// which looks at the session, the entry's identity and the move that took it
// away right before the entry runs user code or announces anything; a gate
// that waits for a move is let go when the session ends.

/** A snapshot of the `setup()` wizard on `b` (a restore target). */
function snapshotOnB(machine: WizardMachine<Data>) {
	const saved = machine.serialize();
	return {
		...saved,
		currentStepId: "b",
		history: ["a", "b"],
		visitedSteps: ["a", "b"],
		stepStatuses: { ...saved.stepStatuses, a: "completed", b: "active" },
	} as typeof saved;
}

describe("the entry goes on only while it is the entry of the state the wizard is in (FINDING-76 to FINDING-78)", () => {
	it("eager: a restore queued by a listener of the rollback: onStepEnter(a) never fires on b (FINDING-76)", async () => {
		let armed = false;
		let onRollback = (): void => undefined;
		const { machine, enterA, enterB, announced } = setup({
			onStateChange: (state) => {
				if (armed && state.currentStepId === "a") {
					armed = false;
					queueMicrotask(onRollback);
				}
			},
		});
		const saved = snapshotOnB(machine);
		onRollback = () => machine.restore(saved);

		const move = machine.goNext();
		await tick();
		enterA.open();
		await tick();

		armed = true;
		enterB.fail(new Error("b cannot be entered"));
		// The restore ends the session the move belonged to.
		await expect(move).resolves.toBe("superseded");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.snapshot.isEntering).toBe(false);
		// Announced on the step it was given back to, before the restore, or
		// not at all; never on the step the restore put the wizard on.
		expect(announced.filter((entry) => entry !== "a@a")).toEqual([]);
	});

	it("lazy: a restore queued by a listener of the rollback: the loaded onEnter of a never starts on b (FINDING-76)", async () => {
		let armed = false;
		let onRollback = (): void => undefined;
		const { machine, loadA, enterA, enterB, announced, current } = setup({
			lazy: true,
			onStateChange: (state) => {
				if (armed && state.currentStepId === "a") {
					armed = false;
					queueMicrotask(onRollback);
				}
			},
		});
		const saved = snapshotOnB(machine);
		onRollback = () => machine.restore(saved);
		const started: string[] = [];

		const move = machine.goTo("b", { skipValidation: true });
		await tick();
		loadA.open({
			onEnter: () => {
				started.push(`a@${current()}`);
				return enterA.promise;
			},
		});
		await tick();
		expect(started).toEqual([]);

		armed = true;
		enterB.fail(new Error("b cannot be entered"));
		// The restore ends the session the move belonged to.
		await expect(move).resolves.toBe("superseded");
		await tick();
		enterA.open();
		await tick();

		expect(machine.snapshot.currentStepId).toBe("b");
		expect(started.filter((entry) => entry !== "a@a")).toEqual([]);
		expect(announced.filter((entry) => entry !== "a@a")).toEqual([]);
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("lazy: the loaded part of a composed onEnter waits for the move; a move that is kept never runs it (FINDING-77)", async () => {
		const skeleton = gate();
		const { machine, loadA, enterB, entered, current } = setup({
			lazy: true,
			skeletonEnter: () => skeleton.promise,
		});
		const started: string[] = [];
		loadA.open({
			onEnter: async () => {
				started.push(`loaded@${current()}`);
			},
		});
		await tick();
		const move = machine.goNext();
		await tick();
		expect(machine.snapshot.currentStepId).toBe("b");

		skeleton.open();
		await tick();
		expect(started).toEqual([]);

		enterB.open();
		await expect(move).resolves.toBe("done");
		await tick();
		expect(started).toEqual([]);
		expect(entered).toEqual(["b"]);
	});

	it("lazy: the loaded part of a composed onEnter runs on a when the move is taken back (FINDING-77)", async () => {
		const skeleton = gate();
		const { machine, loadA, enterB, announced, current } = setup({
			lazy: true,
			skeletonEnter: () => skeleton.promise,
		});
		const started: string[] = [];
		loadA.open({
			onEnter: async () => {
				started.push(`loaded@${current()}`);
			},
		});
		await tick();
		const move = machine.goNext();
		await tick();

		skeleton.open();
		await tick();
		expect(started).toEqual([]);

		enterB.fail(new Error("b cannot be entered"));
		await expect(move).rejects.toThrow("b cannot be entered");
		await tick();
		expect(started).toEqual(["loaded@a"]);
		expect(announced).toEqual(["a@a"]);
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("guards: an answer during the move, a restore queued by a listener of the rollback: nothing of the old entry on b", async () => {
		const answer = gate<boolean>();
		let asked = 0;
		const enterB = gate();
		let armed = false;
		let onRollback = (): void => undefined;
		const steps: string[] = [];
		const errors: string[] = [];
		const machine = new WizardMachine<Data>(
			{
				id: "guarded",
				initialStepId: "a",
				steps: {
					a: { id: "a", next: { type: "static", to: "b" } },
					b: {
						id: "b",
						next: { type: "static", to: "c" },
						onEnter: () => enterB.promise,
					},
					c: {
						id: "c",
						// The entry's first question is held; every later one is
						// answered at once.
						enabled: () => {
							asked++;
							return asked === 1 ? answer.promise : false;
						},
					},
				},
			},
			{},
			{ name: "" },
			{
				onStateChange: (state) => {
					steps.push(`${state.currentStepId}:${state.isEntering}`);
					if (armed && state.currentStepId === "a") {
						armed = false;
						queueMicrotask(onRollback);
					}
				},
				onError: (error) => errors.push(error.message),
			},
		);
		const saved = snapshotOnB(machine);
		onRollback = () => machine.restore(saved);

		const move = machine.goNext();
		await tick();
		answer.open(true);
		await tick();

		armed = true;
		enterB.fail(new Error("b cannot be entered"));
		await expect(move).resolves.toBe("superseded");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.snapshot.isEntering).toBe(false);
		// Only the restore's own state change after the rollback is on b; the
		// entry ended on a, or not at all.
		const afterRollback = steps.slice(steps.lastIndexOf("a:true"));
		expect(afterRollback.filter((step) => step.startsWith("b"))).toEqual([
			"b:false",
		]);
		expect(errors).toEqual([]);
	});

	it("lazy: a reset while the composed onEnter waits for the move: the old entry runs no loaded part", async () => {
		const skeleton = gate();
		const { machine, loadA, enterB, current } = setup({
			lazy: true,
			skeletonEnter: () => skeleton.promise,
		});
		const started: string[] = [];
		loadA.open({
			onEnter: async () => {
				started.push(`loaded@${current()}`);
			},
		});
		await tick();
		const move = machine.goNext();
		await tick();
		skeleton.open();
		await tick();
		expect(started).toEqual([]);

		machine.reset();
		await tick();
		// The new session's entry runs both parts (the skeleton's gate is open).
		expect(started).toEqual(["loaded@a"]);
		enterB.fail(new Error("b cannot be entered"));
		await expect(move).resolves.toBe("superseded");
		await tick();
		expect(started).toEqual(["loaded@a"]);
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("a restore while a cancel is pending ends the waiting entry as well; nothing of it comes later", async () => {
		const { machine, enterA, enterB, entered, errors } = setup();
		const saved = machine.serialize();
		const move = machine.goNext();
		await tick();
		enterA.fail(new Error("a failed to enter"));
		await tick();

		void machine.cancel();
		machine.restore(saved);
		enterB.fail(new Error("b cannot be entered"));
		await expect(move).resolves.toBe("superseded");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("a");
		expect(entered).toEqual([]);
		expect(errors).toEqual([]);
		expect(machine.snapshot.isEntering).toBe(false);
	});
});

describe("user code of the entry that fails synchronously passes the gate too (review round 5, FINDING-82)", () => {
	/**
	 * `a` -> `b`. `a`'s `onEnter` runs `act` (once armed) and then throws
	 * synchronously; a lazy `a` does the same in its loaded `onEnter`.
	 */
	function syncFailure(options: { lazy?: boolean } = {}) {
		let act: (() => void) | undefined;
		const onEnterA = (): void => {
			const run = act;
			if (run === undefined) {
				return;
			}
			act = undefined;
			run();
			throw new Error("a failed to enter");
		};
		const loadA = gate<Partial<WizardStepDefinition<Data>>>();
		const changes: string[] = [];
		const errors: string[] = [];
		const entered: string[] = [];
		const machine = new WizardMachine<Data>(
			{
				id: "sync-failure",
				initialStepId: "a",
				steps: {
					a: options.lazy
						? {
								id: "a",
								next: { type: "static", to: "b" },
								load: () => loadA.promise,
							}
						: { id: "a", next: { type: "static", to: "b" }, onEnter: onEnterA },
					b: { id: "b" },
				},
			},
			{},
			{ name: "" },
			{
				onStateChange: (state) =>
					changes.push(`${state.currentStepId}:${state.isEntering}`),
				onError: (error) => errors.push(error.message),
				onStepEnter: (stepId) => entered.push(stepId),
			},
		);
		return {
			machine,
			loadA,
			onEnterA,
			changes,
			errors,
			entered,
			arm: (run: () => void) => {
				act = run;
			},
		};
	}

	it("eager: onEnter restores the wizard during reset() and throws: only the restore's state change, nothing reported", async () => {
		const { machine, changes, errors, entered, arm } = syncFailure();
		await tick();
		const saved = snapshotOnB(machine);
		arm(() => machine.restore(saved));
		changes.length = 0;
		entered.length = 0;

		machine.reset();
		await tick();

		// The reset's own state change on a, then the restore's on b; the
		// entry the restore ended adds nothing.
		expect(changes).toEqual(["a:true", "b:false"]);
		expect(errors).toEqual([]);
		expect(entered).toEqual([]);
		expect(machine.snapshot.currentStepId).toBe("b");
	});

	it("eager: onEnter resets the wizard during reset() and throws: the old entry adds no state change", async () => {
		const { machine, changes, errors, entered, arm } = syncFailure();
		await tick();
		arm(() => machine.reset());
		changes.length = 0;
		entered.length = 0;

		machine.reset();
		await tick();

		// The outer reset, the inner reset, the end of the inner entry.
		expect(changes).toEqual(["a:true", "a:true", "a:false"]);
		expect(errors).toEqual([]);
		expect(entered).toEqual(["a"]);
	});

	it("eager: onEnter destroys the wizard and throws: nothing more", async () => {
		const { machine, changes, errors, entered, arm } = syncFailure();
		await tick();
		arm(() => machine.destroy());
		changes.length = 0;
		entered.length = 0;

		machine.reset();
		await tick();

		expect(changes).toEqual(["a:true"]);
		expect(errors).toEqual([]);
	});

	it("eager: a synchronous failure on its own still ends the entry and is reported", async () => {
		const { machine, changes, errors, entered, arm } = syncFailure();
		await tick();
		arm(() => undefined);
		changes.length = 0;
		entered.length = 0;

		machine.reset();
		// A synchronous failure ends the entry in the call that started it.
		expect(changes).toEqual(["a:true", "a:false"]);
		await tick();

		expect(changes).toEqual(["a:true", "a:false"]);
		expect(errors).toEqual(["a failed to enter"]);
		expect(entered).toEqual([]);
	});

	it("lazy: the loaded onEnter restores the wizard and throws: only the restore's state change, nothing reported", async () => {
		const { machine, loadA, onEnterA, changes, errors, entered, arm } =
			syncFailure({ lazy: true });
		const saved = snapshotOnB(machine);
		arm(() => machine.restore(saved));
		loadA.open({ onEnter: onEnterA });
		await tick();

		expect(changes.filter((change) => change.startsWith("b"))).toEqual([
			"b:false",
		]);
		expect(changes.at(-1)).toBe("b:false");
		expect(errors).toEqual([]);
		expect(entered).toEqual([]);
	});
});

describe("a cancel that is still pending lets go of an entry that waits for the move (review round 5, H5)", () => {
	// Replaces a test that waited for garbage collection with explicit
	// `gc()` calls and a `WeakRef`. `v8.queryObjects()` (Node 22+) is made for
	// leak regression tests: it counts the objects of a class that are still
	// reachable, after a full collection of its own, synchronously. The
	// failure is an instance of a class of this test, so nothing else counts.
	class EntryFailure extends Error {}

	async function liveFailures(): Promise<number> {
		const specifier = "node:v8";
		const v8: {
			queryObjects(
				ctor: abstract new (...args: never[]) => unknown,
				options: { format: "count" },
			): number;
		} = await import(/* @vite-ignore */ specifier);
		return v8.queryObjects(EntryFailure, { format: "count" });
	}

	it("the failure the waiting entry held is no longer reachable (FINDING-78)", async () => {
		const enterB = gate();
		let failA: (() => void) | undefined;
		const machine = new WizardMachine<Data>(
			{
				id: "waiter",
				initialStepId: "a",
				// A cancel whose handler never settles: its reset never comes.
				onCancel: () => new Promise<void>(() => undefined),
				steps: {
					a: {
						id: "a",
						next: { type: "static", to: "b" },
						onEnter: () =>
							new Promise<void>((_resolve, reject) => {
								failA = () => reject(new EntryFailure("a failed to enter"));
							}),
					},
					b: { id: "b", onEnter: () => enterB.promise },
				},
			},
			{},
			{ name: "" },
		);
		const move = machine.goNext();
		await tick();
		expect(machine.snapshot.currentStepId).toBe("b");
		// The entry of a fails while the move is undecided: it waits for the
		// move, holding on to its failure.
		failA?.();
		failA = undefined;
		await tick();
		expect(await liveFailures()).toBe(1);

		void machine.cancel();
		await tick();
		enterB.open();
		await expect(move).resolves.toBe("superseded");
		await tick();

		// The session the entry belonged to is over: nothing waits any more,
		// and nothing holds on to what the entry carried.
		expect(await liveFailures()).toBe(0);
		expect(machine.snapshot.isEntering).toBe(false);
	});
});
