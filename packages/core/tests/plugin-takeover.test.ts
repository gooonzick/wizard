import { describe, expect, it } from "vitest";
import {
	type WizardEvents,
	WizardMachine,
} from "../src/machine/wizard-machine";
import type { WizardPlugin } from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";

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
