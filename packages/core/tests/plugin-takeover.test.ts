import { describe, expect, it, vi } from "vitest";
import {
	type WizardEvents,
	WizardMachine,
} from "../src/machine/wizard-machine";
import type { WizardPlugin } from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";
import { tick } from "./operation-fixtures";

// A plugin object that another wizard registers while it is still attached
// somewhere: the take-over of FINDING-29, in the orders and the re-entrant
// cases its first tests did not cover (FINDING-43, FINDING-44).

type Data = { name: string };

const definition: WizardDefinition<Data> = {
	id: "takeover",
	initialStepId: "a",
	steps: {
		a: { id: "a", next: { type: "static", to: "b" } },
		b: { id: "b" },
	},
};

function open(
	plugins: WizardPlugin<Data>[],
	events: WizardEvents<Data> = {},
): WizardMachine<Data> {
	return new WizardMachine<Data>(definition, {}, { name: "" }, events, plugins);
}

function recorder(name: string, calls: string[]): WizardPlugin<Data> {
	return {
		name,
		onInit: () => void calls.push(`${name}.onInit`),
		onDataChange: (_prev, next) =>
			void calls.push(`${name}.onDataChange ${next.name}`),
		destroy: () => void calls.push(`${name}.destroy`),
	};
}

describe("a take-over tears the plugins down in the order of the wizard that loses them (FINDING-44)", () => {
	it("a reordered subset: the reverse of the first wizard's registration order", () => {
		const calls: string[] = [];
		const [a, b, c] = ["a", "b", "c"].map((name) => recorder(name, calls));
		const first = open([a, b, c]);
		calls.length = 0;

		const second = open([c, a]);

		expect(calls.filter((call) => call.endsWith(".destroy"))).toEqual([
			"c.destroy",
			"a.destroy",
		]);
		// Initialised in the order of the second wizard, after the teardown.
		expect(calls.filter((call) => call.endsWith(".onInit"))).toEqual([
			"c.onInit",
			"a.onInit",
		]);
		expect(calls.indexOf("c.onInit")).toBeGreaterThan(
			calls.indexOf("a.destroy"),
		);

		// `b` stays with the first wizard.
		calls.length = 0;
		first.updateField("name", "one");
		second.updateField("name", "two");
		expect(calls).toEqual([
			"b.onDataChange one",
			"c.onDataChange two",
			"a.onDataChange two",
		]);
	});

	it("plugins of two wizards: each wizard tears down its own in its own reverse order", () => {
		const calls: string[] = [];
		const [a, b, c, d] = ["a", "b", "c", "d"].map((name) =>
			recorder(name, calls),
		);
		open([a, b]);
		open([c, d]);
		calls.length = 0;

		open([a, d, b, c]);

		const destroys = calls.filter((call) => call.endsWith(".destroy"));
		expect(destroys).toHaveLength(4);
		expect(destroys.indexOf("b.destroy")).toBeLessThan(
			destroys.indexOf("a.destroy"),
		);
		expect(destroys.indexOf("d.destroy")).toBeLessThan(
			destroys.indexOf("c.destroy"),
		);
	});
});

describe("a plugin registered again from inside the destroy() of its take-over (FINDING-43)", () => {
	it("has one life at a time, on one wizard: the registration made last", () => {
		const calls: string[] = [];
		let third: WizardMachine<Data> | undefined;
		const base = recorder("p", calls);
		const plugin: WizardPlugin<Data> = {
			...base,
			destroy: () => {
				base.destroy?.();
				// A wizard is built from inside the teardown, with the same object.
				third ??= open([plugin]);
			},
		};
		open([plugin]);
		calls.length = 0;

		const second = open([plugin]);

		// destroy (on the first), onInit (on the third): never two lives.
		expect(calls).toEqual(["p.destroy", "p.onInit"]);

		calls.length = 0;
		second.updateField("name", "second");
		third?.updateField("name", "third");
		expect(calls).toEqual(["p.onDataChange third"]);

		// The second wizard does not have it: its teardown does not end the
		// plugin's life on the third.
		calls.length = 0;
		void second.destroy();
		expect(calls).toEqual([]);
		void third?.destroy();
		expect(calls).toEqual(["p.destroy"]);
	});

	it("a second plugin of the same take-over that is registered elsewhere meanwhile is torn down once, and stays there", () => {
		const calls: string[] = [];
		let third: WizardMachine<Data> | undefined;
		const q = recorder("q", calls);
		const baseP = recorder("p", calls);
		const p: WizardPlugin<Data> = {
			...baseP,
			destroy: () => {
				baseP.destroy?.();
				third ??= open([q]);
			},
		};
		open([q, p]); // torn down in reverse: p first, then q
		calls.length = 0;

		const second = open([q, p]);

		// p's teardown builds the third wizard, which takes q over from the
		// first; the second wizard does not tear q down a second time.
		expect(calls.filter((call) => call === "q.destroy")).toHaveLength(1);
		expect(calls.filter((call) => call === "q.onInit")).toHaveLength(1);
		expect(calls.filter((call) => call === "p.onInit")).toHaveLength(1);

		calls.length = 0;
		second.updateField("name", "second");
		third?.updateField("name", "third");
		expect(calls).toEqual(["p.onDataChange second", "q.onDataChange third"]);
	});

	it("a wizard that is destroyed during its own take-over takes nothing", () => {
		const calls: string[] = [];
		let second: WizardMachine<Data> | undefined;
		const base = recorder("p", calls);
		const plugin: WizardPlugin<Data> = {
			...base,
			destroy: () => {
				base.destroy?.();
				void second?.destroy();
			},
		};
		open([plugin]);
		calls.length = 0;
		// The constructor cannot be reached from the teardown; `use()` can.
		second = open([]);
		second.use(plugin);
		expect(calls).toEqual(["p.destroy"]);
		expect(second.isDestroyed).toBe(true);
	});
});

describe("a plugin registered again during the initialisation of a batch (FINDING-55)", () => {
	it("an earlier plugin's onInit that removes and registers a later one: that one is initialised once", () => {
		const calls: string[] = [];
		const machine = open([]);
		const b = recorder("b", calls);
		const a: WizardPlugin<Data> = {
			name: "a",
			onInit: (view) => {
				calls.push("a.onInit");
				expect(view.snapshot.currentStepId).toBe("a");
				void machine.removePlugin("b");
				machine.use(b);
			},
		};

		machine.use(a, b);

		expect(calls).toEqual(["a.onInit", "b.destroy", "b.onInit"]);
		// The registration that was initialised is the one that hears the wizard.
		machine.updateField("name", "Ada");
		expect(calls.at(-1)).toBe("b.onDataChange Ada");
		expect(calls.filter((call) => call === "b.onDataChange Ada")).toHaveLength(
			1,
		);
	});

	it("an earlier plugin's onInit that only removes a later one: that one is not initialised", () => {
		const calls: string[] = [];
		const machine = open([]);
		const b = recorder("b", calls);
		const a: WizardPlugin<Data> = {
			name: "a",
			onInit: () => {
				calls.push("a.onInit");
				void machine.removePlugin("b");
			},
		};

		machine.use(a, b);

		expect(calls).toEqual(["a.onInit", "b.destroy"]);
	});
});

describe("a plugin that left while its beforeTransition was pending has no say (FINDING-56)", () => {
	function gatedPlugin(calls: string[]) {
		let answer!: (value: boolean | Error) => void;
		const plugin: WizardPlugin<Data> = {
			name: "gate",
			beforeTransition: () =>
				new Promise<boolean>((resolve, reject) => {
					calls.push("gate.beforeTransition");
					answer = (value) =>
						value instanceof Error ? reject(value) : resolve(value);
				}),
			destroy: () => void calls.push("gate.destroy"),
		};
		return { plugin, answer: (value: boolean | Error) => answer(value) };
	}

	it("taken over by another wizard: its veto is ignored, the move is made", async () => {
		const calls: string[] = [];
		const { plugin, answer } = gatedPlugin(calls);
		const onError = vi.fn();
		const first = open([plugin], { onError });
		const move = first.goNext();
		await tick();
		expect(calls).toEqual(["gate.beforeTransition"]);

		const second = open([plugin]);
		expect(calls).toEqual(["gate.beforeTransition", "gate.destroy"]);
		answer(false);

		await expect(move).resolves.toBe("done");
		expect(first.snapshot.currentStepId).toBe("b");
		expect(second.snapshot.currentStepId).toBe("a");
		expect(onError).not.toHaveBeenCalled();
	});

	it("taken over: its rejection is not reported against the old wizard", async () => {
		const calls: string[] = [];
		const { plugin, answer } = gatedPlugin(calls);
		const onError = vi.fn();
		const first = open([plugin], { onError });
		const move = first.goNext();
		await tick();
		open([plugin]);
		answer(new Error("licence server down"));

		await expect(move).resolves.toBe("done");
		expect(first.snapshot.currentStepId).toBe("b");
		expect(onError).not.toHaveBeenCalled();
	});

	it("removed from the wizard: the same", async () => {
		const calls: string[] = [];
		const { plugin, answer } = gatedPlugin(calls);
		const onError = vi.fn();
		const first = open([plugin], { onError });
		const move = first.goNext();
		await tick();
		await first.removePlugin("gate");
		answer(false);

		await expect(move).resolves.toBe("done");
		expect(first.snapshot.currentStepId).toBe("b");
	});

	it("removed and registered again on the same wizard: the answer of the old life is void", async () => {
		const calls: string[] = [];
		const { plugin, answer } = gatedPlugin(calls);
		const first = open([plugin]);
		const move = first.goNext();
		await tick();
		await first.removePlugin("gate");
		first.use(plugin);
		answer(false);

		await expect(move).resolves.toBe("done");
		expect(first.snapshot.currentStepId).toBe("b");
	});

	it("a plugin that is still there: its veto and its rejection count as before", async () => {
		const calls: string[] = [];
		const vetoing = gatedPlugin(calls);
		const first = open([vetoing.plugin]);
		const vetoed = first.goNext();
		await tick();
		vetoing.answer(false);
		await expect(vetoed).resolves.toBe("vetoed");

		const failing = first.goNext();
		await tick();
		vetoing.answer(new Error("licence server down"));
		await expect(failing).rejects.toThrow("licence server down");
		expect(first.snapshot.currentStepId).toBe("a");
	});
});
