import { describe, expect, it } from "vitest";
import { WizardMachine, type WizardState } from "../src/machine/wizard-machine";
import type { WizardPlugin } from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";
import type { WizardStepDefinition } from "../src/types/step";
import { tick } from "./operation-fixtures";

/**
 * When the wizard is ready (FINDING-4, decision 16).
 *
 * The first step is entered in the background, after the constructor, after
 * `reset()` and after the reset that ends a `cancel()`. `snapshot.isEntering`
 * says so: it is on until that entry has ended, and the state change that
 * ends the entry says `false`. It is a flag, not a lock: nothing is refused
 * while it is on. A `restore()` during the entry drops the entry, and its one
 * state change says `false`.
 */

type Data = { name: string };

interface Gate {
	open(): void;
	fail(error: Error): void;
}

function setup(
	options: {
		/** Overrides of the first step. */
		intro?: Partial<WizardStepDefinition<Data>>;
		plugins?: WizardPlugin<Data>[];
	} = {},
) {
	const gates: Gate[] = [];
	const calls: string[] = [];
	const definition: WizardDefinition<Data> = {
		id: "entering",
		initialStepId: "intro",
		steps: {
			intro: {
				id: "intro",
				next: { type: "static", to: "details" },
				onEnter: () => {
					calls.push("onEnter:intro");
					return new Promise<void>((resolve, reject) => {
						gates.push({ open: resolve, fail: reject });
					});
				},
				...options.intro,
			},
			details: {
				id: "details",
				previous: { type: "static", to: "intro" },
				onEnter: () => {
					calls.push("onEnter:details");
				},
			},
		},
	};
	/** `isEntering` of every state change, in order. */
	const entering: boolean[] = [];
	const events: string[] = [];
	const errors: string[] = [];
	const machine = new WizardMachine<Data>(
		definition,
		{},
		{ name: "" },
		{
			onStateChange: (state: WizardState<Data>) => {
				entering.push(state.isEntering);
			},
			onStepEnter: (stepId) => events.push(`enter:${stepId}`),
			onReset: () => events.push("reset"),
			onError: (error) => errors.push(error.message),
		},
		options.plugins,
	);
	/** Opens the gate of the latest `onEnter` of the first step. */
	const open = () => gates[gates.length - 1].open();
	const fail = (error: Error) => gates[gates.length - 1].fail(error);
	return { machine, entering, events, errors, calls, gates, open, fail };
}

describe("snapshot.isEntering", () => {
	it("is on while the first step's onEnter runs after construction, and the state change that ends the entry says off", async () => {
		const { machine, entering, events, open } = setup();
		await tick();
		expect(machine.snapshot.isEntering).toBe(true);
		expect(machine.isBusy).toBe(false);
		expect(events).toEqual([]);

		open();
		await tick();

		expect(machine.snapshot.isEntering).toBe(false);
		expect(events).toEqual(["enter:intro"]);
		expect(entering).toEqual([false]);
	});

	it("is on again after reset(), already in the reset's state change", async () => {
		const { machine, entering, events, open } = setup();
		open();
		await tick();
		entering.length = 0;
		events.length = 0;

		machine.reset();
		expect(machine.snapshot.isEntering).toBe(true);
		await tick();
		expect(machine.snapshot.isEntering).toBe(true);

		open();
		await tick();
		expect(machine.snapshot.isEntering).toBe(false);
		expect(entering).toEqual([true, false]);
		expect(events).toEqual(["reset", "enter:intro"]);
	});

	it("is on again after the reset a cancel() ends with", async () => {
		const { machine, open } = setup();
		open();
		await tick();

		await machine.cancel();

		expect(machine.snapshot.isEntering).toBe(true);
		open();
		await tick();
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("is off with a state change of its own when the entry fails, before the error is reported", async () => {
		const order: string[] = [];
		const { machine, fail } = setup();
		// A plugin hears the error after the state change has been emitted.
		await tick();
		machine.use({
			name: "witness",
			onError: () => {
				order.push(`onError, isEntering ${machine.snapshot.isEntering}`);
			},
		});

		fail(new Error("Welcome service is down"));
		await tick();

		expect(machine.snapshot.isEntering).toBe(false);
		expect(order).toEqual(["onError, isEntering false"]);
	});

	it("reports the failed entry to onError as before", async () => {
		const { machine, entering, events, errors, fail } = setup();
		await tick();

		fail(new Error("Welcome service is down"));
		await tick();

		expect(machine.snapshot.isEntering).toBe(false);
		expect(entering).toEqual([false]);
		expect(events).toEqual([]);
		expect(errors).toEqual(["Welcome service is down"]);
	});

	it("is off at once for a first step without onEnter", () => {
		const { machine, entering } = setup({ intro: { onEnter: undefined } });
		expect(machine.snapshot.isEntering).toBe(false);
		expect(entering).toEqual([false]);
	});

	it("is a flag, not a lock: a navigation right after construction moves, and the flag is off on the next step", async () => {
		const { machine, events, calls, open } = setup();

		await expect(machine.goNext()).resolves.toBe("done");

		expect(machine.snapshot.currentStepId).toBe("details");
		expect(machine.snapshot.isEntering).toBe(false);
		expect(calls).toEqual(["onEnter:intro", "onEnter:details"]);
		// The move ended the first step's entry (FINDING-63): its hook runs to
		// its end, and nothing is announced for it.
		open();
		await tick();
		expect(events).toEqual(["enter:details"]);
		expect(machine.snapshot.isEntering).toBe(false);

		// Back on the first step: a navigation enters it, which is no entry of
		// a session.
		const back = machine.goPrevious();
		await tick();
		expect(machine.snapshot.isEntering).toBe(false);
		open();
		await expect(back).resolves.toBe("done");
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("is off on a destroyed machine", async () => {
		const { machine } = setup();
		await tick();
		expect(machine.snapshot.isEntering).toBe(true);

		await machine.destroy();

		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("covers the load of a lazy first step, and its failure", async () => {
		for (const outcome of ["loads", "fails"] as const) {
			let finish: { resolve(): void; reject(error: Error): void } | undefined;
			const { machine, events, errors } = setup({
				intro: {
					onEnter: undefined,
					load: () =>
						new Promise((resolve, reject) => {
							finish = {
								resolve: () => resolve({}),
								reject,
							};
						}),
				},
			});
			await tick();
			expect(machine.snapshot.isEntering).toBe(true);

			if (outcome === "loads") {
				finish?.resolve();
			} else {
				finish?.reject(new Error("chunk missing"));
			}
			await tick();

			expect(machine.snapshot.isEntering).toBe(false);
			expect(events).toEqual(outcome === "loads" ? ["enter:intro"] : []);
			expect(errors).toEqual(
				outcome === "loads" ? [] : [expect.stringContaining("chunk missing")],
			);
		}
	});

	it("covers the guard refresh that follows the entry", async () => {
		// The refresh and the progress calculation each ask the guard.
		const answers: ((value: boolean) => void)[] = [];
		const definition: WizardDefinition<Data> = {
			id: "guarded",
			initialStepId: "intro",
			steps: {
				intro: { id: "intro", next: { type: "static", to: "details" } },
				details: {
					id: "details",
					enabled: () =>
						new Promise<boolean>((resolve) => {
							answers.push(resolve);
						}),
				},
			},
		};
		const machine = new WizardMachine<Data>(definition, {}, { name: "" });
		await tick();
		expect(machine.snapshot.isEntering).toBe(true);

		for (const answer of answers) {
			answer(false);
		}
		await tick();

		expect(machine.snapshot.isEntering).toBe(false);
		expect(machine.snapshot.stepStatuses.details).toBe("skipped");
	});

	it("is not serialized", async () => {
		const { machine } = setup();
		await tick();
		expect(machine.snapshot.isEntering).toBe(true);
		expect(machine.serialize()).not.toHaveProperty("isEntering");
	});
});

describe("a restore() while the first step is being entered", () => {
	it("drops the entry: one state change that says isEntering false, no onStepEnter, and the restored step is not entered", async () => {
		const { machine, entering, events, calls, open } = setup();
		await tick();
		const stored = {
			...machine.serialize(),
			currentStepId: "details",
			stepStatuses: { intro: "completed" as const, details: "active" as const },
			visitedSteps: ["intro", "details"],
			history: ["intro", "details"],
			data: { name: "Ada" },
		};

		machine.restore(stored);

		expect(entering).toEqual([false]);
		expect(machine.snapshot.isEntering).toBe(false);
		open();
		await tick();
		expect(events).toEqual([]);
		expect(calls).toEqual(["onEnter:intro"]);
		expect(entering).toEqual([false]);
		expect(machine.snapshot.currentStepId).toBe("details");
	});

	it("drops it also when the draft is on the first step: the flag is off and stays off", async () => {
		const { machine, entering, events, open } = setup();
		await tick();

		machine.restore({ ...machine.serialize(), data: { name: "Ada" } });

		expect(machine.snapshot.currentStepId).toBe("intro");
		expect(machine.snapshot.isEntering).toBe(false);
		open();
		await tick();
		expect(machine.snapshot.isEntering).toBe(false);
		expect(events).toEqual([]);
		expect(entering).toEqual([false]);
	});

	it("does not report a failure the dropped entry ends with", async () => {
		const { machine, errors, fail } = setup();
		await tick();

		machine.restore({ ...machine.serialize(), data: { name: "Ada" } });
		fail(new Error("Welcome service is down"));
		await tick();

		expect(errors).toEqual([]);
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("is what the persistence pattern does in onInit: the plugin's onRestore sees isEntering false", async () => {
		const seen: boolean[] = [];
		let stored: ReturnType<WizardMachine<Data>["serialize"]> | undefined;
		let facade: Parameters<NonNullable<WizardPlugin<Data>["onInit"]>>[0];
		const plugin: WizardPlugin<Data> = {
			name: "draft",
			onInit: (machine) => {
				facade = machine;
				if (stored) {
					machine.restore?.(stored);
				}
			},
			onRestore: () => {
				seen.push(facade.snapshot.isEntering);
			},
		};
		const first = setup();
		await tick();
		stored = { ...first.machine.serialize(), data: { name: "Ada" } };

		const { machine, events, open } = setup({ plugins: [plugin] });

		expect(machine.snapshot.isEntering).toBe(false);
		expect(machine.snapshot.data).toEqual({ name: "Ada" });
		expect(seen).toEqual([false]);
		open();
		await tick();
		expect(events).toEqual([]);
	});

	it("leaves a reset afterwards to enter the first step again", async () => {
		const { machine, events, open } = setup();
		await tick();
		machine.restore({ ...machine.serialize(), data: { name: "Ada" } });

		machine.reset();

		expect(machine.snapshot.isEntering).toBe(true);
		open();
		await tick();
		expect(machine.snapshot.isEntering).toBe(false);
		expect(events).toEqual(["reset", "enter:intro"]);
	});
});

describe("a reset() while the first step is being entered", () => {
	it("starts a new entry: the old one ends without a word, the new one ends the flag", async () => {
		const { machine, entering, events, gates, open } = setup();
		await tick();
		const firstGate = gates[0];

		machine.reset();
		expect(gates).toHaveLength(2);
		// The first entry ends now: it belongs to a session that is over.
		firstGate.open();
		await tick();
		expect(machine.snapshot.isEntering).toBe(true);
		expect(events).toEqual(["reset"]);

		open();
		await tick();
		expect(machine.snapshot.isEntering).toBe(false);
		expect(events).toEqual(["reset", "enter:intro"]);
		expect(entering).toEqual([true, false]);
	});
});

describe("isEntering and the rest of the snapshot", () => {
	it("is read fresh, like isLoadingStep, and does not change the cached progress", async () => {
		const { machine, open } = setup();
		const progress = machine.snapshot.progress;
		expect(machine.snapshot.isEntering).toBe(true);
		open();
		await tick();
		expect(machine.snapshot.progress).toEqual(progress);
	});

	it("is the same through the read-only facade a plugin gets", async () => {
		const reads: boolean[] = [];
		const plugin: WizardPlugin<Data> = {
			name: "reader",
			onInit: (machine) => {
				reads.push(machine.snapshot.isEntering);
			},
		};
		const { open } = setup({ plugins: [plugin] });
		expect(reads).toEqual([true]);
		open();
		await tick();
	});
});
