import { describe, expect, it } from "vitest";
import { WizardMachine } from "../src/machine/wizard-machine";
import type { WizardDefinition } from "../src/types/definition";
import type { WizardStepDefinition } from "../src/types/step";
import { tick } from "./operation-fixtures";

// The entry of the first step ends when the user leaves the step before its
// `onEnter` (or its lazy load) has settled (FINDING-63, reviewer D3): the
// hook runs to its end, but `onStepEnter` is not fired for it, a failure it
// ends with is not reported, and `isEntering` goes off with the move. Eager
// and lazy first steps alike; also when the user comes back to the first
// step before the hook has settled (that return is an entry of its own).

type Data = { name: string };

interface Gate {
	open(): void;
	fail(error: Error): void;
}

function setup(
	options: {
		lazy?: boolean;
		/** `b.onEnter` fails, so a move to `b` is taken back. */
		failB?: boolean;
	} = {},
) {
	const gates: Gate[] = [];
	const loads: Array<() => void> = [];
	const calls: string[] = [];
	const enterA = (): Promise<void> => {
		calls.push("onEnter:a");
		// Only the first entry waits; a later one ends at once.
		if (calls.filter((c) => c === "onEnter:a").length > 1) {
			return Promise.resolve();
		}
		return new Promise<void>((resolve, reject) => {
			gates.push({ open: resolve, fail: reject });
		});
	};
	const a: WizardStepDefinition<Data> = options.lazy
		? {
				id: "a",
				next: { type: "static", to: "b" },
				load: () =>
					new Promise((resolve) => {
						loads.push(() => resolve({ onEnter: enterA }));
					}),
			}
		: { id: "a", next: { type: "static", to: "b" }, onEnter: enterA };
	const definition: WizardDefinition<Data> = {
		id: "left",
		initialStepId: "a",
		steps: {
			a,
			b: {
				id: "b",
				previous: { type: "static", to: "a" },
				onEnter: options.failB
					? () => {
							throw new Error("b cannot be entered");
						}
					: undefined,
			},
		},
	};
	const entered: string[] = [];
	const errors: string[] = [];
	const entering: boolean[] = [];
	const machine = new WizardMachine<Data>(
		definition,
		{},
		{ name: "" },
		{
			onStepEnter: (stepId) => entered.push(stepId),
			onError: (error) => errors.push(error.message),
			onStateChange: (state) => entering.push(state.isEntering),
		},
	);
	return { machine, gates, loads, calls, entered, errors, entering };
}

describe("leaving the first step while it is being entered (FINDING-63)", () => {
	it("eager: the entry the user left announces nothing", async () => {
		const { machine, gates, entered, errors } = setup();
		expect(machine.snapshot.isEntering).toBe(true);

		await expect(machine.goNext()).resolves.toBe("done");
		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.snapshot.isEntering).toBe(false);

		gates[0].open();
		await tick();

		expect(entered).toEqual(["b"]);
		expect(errors).toEqual([]);
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("eager: a failure the left entry ends with is not reported", async () => {
		const { machine, gates, entered, errors } = setup();
		await machine.goNext();

		gates[0].fail(new Error("late onEnter failure"));
		await tick();

		expect(entered).toEqual(["b"]);
		expect(errors).toEqual([]);
	});

	it("eager: leave and come back before the hook settles: the return is the only entry of a", async () => {
		const { machine, gates, calls, entered, errors } = setup();
		await machine.goNext();
		await expect(machine.goPrevious()).resolves.toBe("done");
		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.snapshot.isEntering).toBe(false);

		gates[0].open();
		await tick();

		expect(calls).toEqual(["onEnter:a", "onEnter:a"]);
		expect(entered).toEqual(["b", "a"]);
		expect(errors).toEqual([]);
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("eager: a move taken back (the target fails to enter) leaves the entry pending", async () => {
		const { machine, gates, entered } = setup({ failB: true });
		await expect(machine.goNext()).rejects.toThrow("b cannot be entered");
		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.snapshot.isEntering).toBe(true);

		gates[0].open();
		await tick();

		expect(entered).toEqual(["a"]);
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("lazy: leave and come back while the first load is pending: one entry of a", async () => {
		const { machine, loads, gates, calls, entered, errors } = setup({
			lazy: true,
		});
		expect(machine.snapshot.isEntering).toBe(true);
		// Without validation: Next would wait for the load (the validator of a
		// may be in it).
		await machine.goTo("b", { skipValidation: true });
		expect(machine.snapshot.isEntering).toBe(false);
		const back = machine.goPrevious();
		await tick();
		// The return waits for the same load, then enters a itself.
		for (const load of loads) load();
		await tick();
		for (const gate of gates) gate.open();
		await expect(back).resolves.toBe("done");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("a");
		expect(calls).toEqual(["onEnter:a"]);
		expect(entered).toEqual(["b", "a"]);
		expect(errors).toEqual([]);
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("lazy: leave and come back while onEnter is pending: the return is the only entry of a", async () => {
		const { machine, loads, gates, calls, entered } = setup({ lazy: true });
		for (const load of loads) load();
		await tick();
		expect(calls).toEqual(["onEnter:a"]);
		await machine.goNext();
		await machine.goPrevious();

		gates[0].open();
		await tick();

		expect(calls).toEqual(["onEnter:a", "onEnter:a"]);
		expect(entered).toEqual(["b", "a"]);
		expect(machine.snapshot.isEntering).toBe(false);
	});
});
