import { describe, expect, it, vi } from "vitest";
import { patchData } from "../src/machine/data-patch";
import {
	type WizardEvents,
	WizardMachine,
} from "../src/machine/wizard-machine";
import type { WizardPlugin } from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";
import { tick } from "./operation-fixtures";

// The order in which listeners, field watchers and plugins hear of data
// changes when one of them writes (FINDING-30), and what a write from inside
// an `updateData` updater becomes (FINDING-40).

type Quote = {
	plan: "basic" | "pro";
	seats: number;
	price: number;
	total: number;
};

const PRICES = { basic: 10, pro: 30 } as const;
const initial: Quote = { plan: "basic", seats: 2, price: 10, total: 20 };

const definition: WizardDefinition<Quote> = {
	id: "cascade",
	initialStepId: "a",
	steps: {
		a: { id: "a", next: { type: "static", to: "b" } },
		b: { id: "b" },
	},
};

function open(
	events: WizardEvents<Quote> = {},
	plugins: WizardPlugin<Quote>[] = [],
	steps: WizardDefinition<Quote>["steps"] = definition.steps,
): WizardMachine<Quote> {
	return new WizardMachine<Quote>(
		{ ...definition, steps },
		{},
		{ ...initial },
		events,
		plugins,
	);
}

/** Records what each kind of subscriber is told, in one list. */
function listeners(log: string[]) {
	const plugin: WizardPlugin<Quote> = {
		name: "history",
		onDataChange: (prev, next, changed) =>
			void log.push(
				`plugin ${changed.join(",")} | total ${prev.total} -> ${next.total}`,
			),
	};
	const watch = (machine: WizardMachine<Quote>) => {
		for (const field of ["plan", "price", "total"] as const) {
			machine.watchField(
				field,
				(value, old) => void log.push(`watch ${field} ${old} -> ${value}`),
			);
		}
	};
	return { plugin, watch };
}

describe("a dependent field written from onDataChange (FINDING-30)", () => {
	function cascade() {
		const log: string[] = [];
		const { plugin, watch } = listeners(log);
		const machine: WizardMachine<Quote> = open(
			{
				// The cascade of the guide: a dependent field is written in
				// onDataChange.
				onDataChange: (_prev, next, changed) => {
					log.push(`event ${changed.join(",")} | total ${next.total}`);
					if (changed.includes("plan")) {
						machine.updateField("price", PRICES[next.plan]);
					}
					if (changed.includes("price")) {
						machine.updateField("total", next.price * next.seats);
					}
				},
			},
			[plugin],
		);
		watch(machine);
		return { machine, log };
	}

	it("tells listeners, watchers and plugins of every change in the order of the writes", () => {
		const { machine, log } = cascade();

		machine.updateField("plan", "pro");

		expect(log).toEqual([
			"event plan | total 20",
			"watch plan basic -> pro",
			"plugin plan | total 20 -> 20",
			"event price | total 20",
			"watch price 10 -> 30",
			"plugin price | total 20 -> 20",
			"event total | total 60",
			"watch total 20 -> 60",
			"plugin total | total 20 -> 60",
		]);
		expect(machine.snapshot.data).toEqual({
			plan: "pro",
			seats: 2,
			price: 30,
			total: 60,
		});
	});

	it("hands each recipient the data as of the change it is told about", () => {
		const seen: { changed: string; prev: Quote; next: Quote; live: Quote }[] =
			[];
		const machine: WizardMachine<Quote> = open(
			{
				onDataChange: (_prev, next, changed) => {
					if (changed.includes("plan")) {
						machine.updateField("price", PRICES[next.plan]);
						machine.updateField("total", PRICES[next.plan] * next.seats);
					}
				},
			},
			[
				{
					name: "mirror",
					onDataChange: (prev, next, changed) =>
						void seen.push({
							changed: changed.join(","),
							prev: { ...prev },
							next: { ...next },
							live: { ...machine.snapshot.data },
						}),
				},
			],
		);

		machine.updateField("plan", "pro");

		const settled = { plan: "pro", seats: 2, price: 30, total: 60 };
		expect(seen).toEqual([
			{
				changed: "plan",
				prev: initial,
				next: { ...initial, plan: "pro" },
				// The wizard itself has moved on: the arguments have not.
				live: settled,
			},
			{
				changed: "price",
				prev: { ...initial, plan: "pro" },
				next: { ...initial, plan: "pro", price: 30 },
				live: settled,
			},
			{
				changed: "total",
				prev: { ...initial, plan: "pro", price: 30 },
				next: settled,
				live: settled,
			},
		]);
	});

	it("the last call of a watcher carries the value the data holds", () => {
		const totals: [number, number][] = [];
		const machine: WizardMachine<Quote> = open({
			onDataChange: (_prev, next, changed) => {
				if (changed.includes("seats")) {
					machine.updateField("total", next.price * next.seats);
				}
				if (
					changed.includes("total") &&
					next.total === next.price * next.seats &&
					next.total > 100
				) {
					// A volume discount: the total is written once more.
					machine.updateField("total", next.total - 10);
				}
			},
		});
		machine.watchField("total", (value, old) => void totals.push([value, old]));

		machine.updateField("seats", 20);

		expect(totals).toEqual([
			[200, 20],
			[190, 200],
		]);
		expect(machine.snapshot.data.total).toBe(190);
	});
});

describe("a write from inside another kind of notification (FINDING-30)", () => {
	it("a field watcher that writes: its write is announced after the change it answers has reached everyone", () => {
		const log: string[] = [];
		const { plugin } = listeners(log);
		const machine = open(
			{
				onDataChange: (_prev, _next, changed) =>
					void log.push(`event ${changed}`),
			},
			[plugin],
		);
		machine.watchField("plan", (plan) => {
			log.push(`watch plan -> ${plan}`);
			machine.updateField("price", PRICES[plan]);
		});
		machine.watchField(
			"price",
			(price) => void log.push(`watch price -> ${price}`),
		);

		machine.updateField("plan", "pro");

		expect(log).toEqual([
			"event plan",
			"watch plan -> pro",
			"plugin plan | total 20 -> 20",
			"event price",
			"watch price -> 30",
			"plugin price | total 20 -> 20",
		]);
	});

	it("a plugin that writes: every plugin hears the change it answers first", () => {
		const log: string[] = [];
		let machine: WizardMachine<Quote> | undefined;
		const pricing: WizardPlugin<Quote> = {
			name: "pricing",
			onDataChange: (_prev, next, changed) => {
				log.push(`pricing ${changed.join(",")}`);
				if (changed.includes("plan")) {
					machine?.updateField("price", PRICES[next.plan]);
				}
			},
		};
		const mirror: WizardPlugin<Quote> = {
			name: "mirror",
			onDataChange: (_prev, next, changed) =>
				void log.push(`mirror ${changed.join(",")} | price ${next.price}`),
		};
		machine = open({}, [pricing, mirror]);

		machine.updateField("plan", "pro");

		expect(log).toEqual([
			"pricing plan",
			"mirror plan | price 10",
			"pricing price",
			"mirror price | price 30",
		]);
	});

	it("an onStateChange listener that writes: the write it answers is announced first", () => {
		const log: string[] = [];
		const { plugin, watch } = listeners(log);
		const machine: WizardMachine<Quote> = open(
			{
				onStateChange: (state) => {
					// Keeps the total in step with the seats, from the state.
					const total = state.data.price * state.data.seats;
					if (state.data.total !== total) {
						machine?.updateField("total", total);
					}
				},
				onDataChange: (_prev, next, changed) =>
					void log.push(`event ${changed.join(",")} | total ${next.total}`),
			},
			[plugin],
		);
		watch(machine);

		machine.updateField("seats", 5);

		expect(log).toEqual([
			"event seats | total 20",
			"plugin seats | total 20 -> 20",
			"event total | total 50",
			"watch total 20 -> 50",
			"plugin total | total 20 -> 50",
		]);
	});

	it("setData() and updateData() from a listener are queued like updateField()", () => {
		const changes: string[] = [];
		const machine: WizardMachine<Quote> = open({
			onDataChange: (_prev, next, changed) => {
				changes.push(changed.join(","));
				if (changed.includes("plan")) {
					machine.updateData((data) => ({ ...data, price: PRICES[data.plan] }));
					machine.setData({ ...machine.snapshot.data, seats: 3 });
				}
				if (changed.includes("seats")) {
					machine.updateField("total", next.price * next.seats);
				}
			},
		});
		const prices: number[] = [];
		machine.watchField("price", (price) => void prices.push(price));

		machine.updateField("plan", "pro");

		expect(changes).toEqual(["plan", "price", "seats", "total"]);
		expect(prices).toEqual([30]);
		expect(machine.snapshot.data).toEqual({
			plan: "pro",
			seats: 3,
			price: 30,
			total: 90,
		});
	});

	it("a listener that throws does not hold the queue up", () => {
		const errors: string[] = [];
		const heard: string[] = [];
		const machine: WizardMachine<Quote> = open(
			{
				onDataChange: (_prev, next, changed) => {
					if (changed.includes("plan")) {
						machine.updateField("price", PRICES[next.plan]);
						throw new Error("listener failed");
					}
				},
				onError: (error) => void errors.push(error.message),
			},
			[
				{
					name: "mirror",
					onDataChange: (_prev, _next, changed) =>
						void heard.push(changed.join(",")),
				},
			],
		);

		machine.updateField("plan", "pro");

		expect(errors).toEqual(["listener failed"]);
		expect(heard).toEqual(["plan", "price"]);
	});
});

describe("the write itself is immediate (FINDING-30)", () => {
	it("the data and onStateChange are those of the write before its data change is announced", () => {
		const log: string[] = [];
		const machine: WizardMachine<Quote> = open({
			onStateChange: (state) =>
				void log.push(
					`state price ${state.data.price} total ${state.data.total}`,
				),
			onDataChange: (_prev, next, changed) => {
				log.push(`event ${changed.join(",")}`);
				if (changed.includes("plan")) {
					machine.updateField("price", PRICES[next.plan]);
					// Committed at once: the listener reads its own write.
					log.push(`read price ${machine.snapshot.data.price}`);
				}
			},
		});
		log.length = 0;

		machine.updateField("plan", "pro");

		expect(log).toEqual([
			"state price 10 total 20",
			"event plan",
			"state price 30 total 20",
			"read price 30",
			"event price",
		]);
	});

	it("a dependent field written by a listener is part of the write for a navigation that is deciding", async () => {
		// The move validates { plan: "pro" } and patches the price from its
		// onSubmit; the listener derives the total from that patch. Both
		// writes belong to the operation: it is not dropped as outdated.
		const order: string[] = [];
		const machine: WizardMachine<Quote> = open(
			{
				onDataChange: (_prev, next, changed) => {
					order.push(`event ${changed.join(",")}`);
					if (changed.includes("price")) {
						machine.updateField("total", next.price * next.seats);
					}
				},
				onStepEnter: (stepId) => void order.push(`enter ${stepId}`),
			},
			[],
			{
				a: {
					id: "a",
					next: { type: "static", to: "b" },
					onSubmit: async (data) => patchData({ price: PRICES[data.plan] }),
				},
				b: { id: "b" },
			},
		);
		await tick();
		machine.updateField("plan", "pro");
		order.length = 0;

		await machine.goNext();

		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.snapshot.data).toMatchObject({ price: 30, total: 60 });
		expect(order).toEqual(["event price", "event total", "enter b"]);
	});

	it("a write made later, not from a listener, still drops the move", async () => {
		let release: (() => void) | undefined;
		const machine = open({}, [], {
			a: {
				id: "a",
				next: { type: "static", to: "b" },
				onSubmit: () =>
					new Promise<void>((resolve) => {
						release = resolve;
					}),
			},
			b: { id: "b" },
		});
		await tick();

		const moving = machine.goNext();
		await tick();
		machine.updateField("seats", 9);
		release?.();
		await moving;

		expect(machine.snapshot.currentStepId).toBe("a");
	});
});

describe("telling one's own write from somebody else's (FINDING-30)", () => {
	it("nextData is the object the wizard committed for that change: the one an updater returned", () => {
		// A listener's own write comes back to it as a change of its own,
		// after updateData() has returned: a flag around the write cannot
		// mark it, the object that was written can.
		const own = new Set<Quote>();
		const seen: string[] = [];
		const machine: WizardMachine<Quote> = open({
			onDataChange: (_prev, next, changed) => {
				seen.push(`${changed.join(",")}${own.has(next) ? " (own)" : ""}`);
				if (changed.includes("plan")) {
					machine.updateData((data) => {
						const written = { ...data, price: PRICES[data.plan] };
						own.add(written);
						return written;
					});
				}
			},
		});

		machine.updateField("plan", "pro");

		expect(seen).toEqual(["plan", "price (own)"]);
	});
});

describe("sessions and the queue (FINDING-30)", () => {
	it("a listener that resets is the last one told, and the changes that were queued are dropped", () => {
		const heard: string[] = [];
		const machine: WizardMachine<Quote> = open(
			{
				onDataChange: (_prev, next, changed) => {
					heard.push(`event ${changed.join(",")}`);
					if (changed.includes("plan")) {
						machine.updateField("price", PRICES[next.plan]);
						machine.reset();
					}
				},
			},
			[
				{
					name: "mirror",
					onDataChange: (_prev, _next, changed) =>
						void heard.push(`plugin ${changed.join(",")}`),
				},
			],
		);
		machine.watchField("price", () => void heard.push("watch price"));

		machine.updateField("plan", "pro");

		expect(heard).toEqual(["event plan"]);
		expect(machine.snapshot.data).toEqual(initial);
	});

	it("a write of the session that a listener began is announced in that session", () => {
		const heard: string[] = [];
		let resets = 0;
		const machine: WizardMachine<Quote> = open({
			onDataChange: (_prev, _next, changed) => {
				heard.push(`event ${changed.join(",")}`);
				if (changed.includes("plan") && resets++ === 0) {
					machine.updateField("seats", 7); // of the old session
					machine.reset();
					machine.updateField("seats", 4); // of the new one
				}
			},
		});

		machine.updateField("plan", "pro");

		expect(heard).toEqual(["event plan", "event seats"]);
		expect(machine.snapshot.data).toEqual({ ...initial, seats: 4 });
	});

	it("destroy() from a listener drops what was queued", () => {
		const heard: string[] = [];
		const machine: WizardMachine<Quote> = open({
			onDataChange: (_prev, next, changed) => {
				heard.push(`event ${changed.join(",")}`);
				machine.updateField("price", PRICES[next.plan]);
				void machine.destroy();
			},
		});

		machine.updateField("plan", "pro");

		expect(heard).toEqual(["event plan"]);
	});

	it("gives up on listeners that answer every change with another one, and says so", () => {
		const errors: string[] = [];
		let told = 0;
		const machine: WizardMachine<Quote> = open({
			onDataChange: (_prev, next) => {
				told++;
				machine.updateField("seats", next.seats + 1);
			},
			onError: (error) => void errors.push(error.message),
		});

		machine.updateField("seats", 3);

		// A chain of 100 writes, each in response to the one before: the
		// 101st is refused (FINDING-42).
		expect(told).toBe(100);
		expect(machine.snapshot.data.seats).toBe(102);
		expect(errors).toHaveLength(1);
		expect(errors[0]).toMatch(/More than 100 data changes/);

		// The wizard still works, and the next write is announced.
		told = 0;
		machine.updateField("plan", "pro");
		expect(told).toBeGreaterThan(0);
	});
});

describe("how far a cascade may go (FINDING-42)", () => {
	it("announces every one of many writes that one listener makes in response to one change", () => {
		let announced = 0;
		let last = -1;
		const machine: WizardMachine<Quote> = open({
			onDataChange: (_prev, next, changed) => {
				announced++;
				last = next.seats;
				if (changed.includes("plan")) {
					// 1500 writes side by side, each a reply to the change of the plan.
					for (let seats = 1; seats <= 1500; seats++) {
						machine.updateField("seats", seats);
					}
				}
			},
			onError: (error) => {
				throw error;
			},
		});

		machine.updateField("plan", "pro");

		expect(machine.snapshot.data.seats).toBe(1500);
		expect(announced).toBe(1 + 1500);
		expect(last).toBe(1500);
	});

	it("refuses the write that goes too deep, before it is made, and says so: every write that was made is announced", () => {
		const errors: string[] = [];
		const announced: number[] = [];
		const machine: WizardMachine<Quote> = open({
			onDataChange: (_prev, next) => {
				announced.push(next.seats);
				machine.updateField("seats", next.seats + 1);
			},
			onError: (error) => void errors.push(error.message),
		});

		machine.updateField("seats", 3);

		expect(errors).toHaveLength(1);
		expect(errors[0]).toMatch(
			/data changes were made in response to one another/,
		);
		// Every write that was made has been announced, the last one included.
		expect(announced.at(-1)).toBe(machine.snapshot.data.seats);
		expect(announced).toHaveLength(machine.snapshot.data.seats - 2);

		// The wizard still works, and the next write is announced.
		announced.length = 0;
		errors.length = 0;
		machine.updateField("plan", "pro");
		expect(announced.length).toBeGreaterThan(0);
		expect(errors).toHaveLength(1);
	});

	it("an onStateChange that writes on every call does not exhaust the stack", () => {
		const errors: string[] = [];
		const states: number[] = [];
		let writing = false;
		const machine: WizardMachine<Quote> = open({
			onStateChange: (state) => {
				states.push(state.data.seats);
				if (writing) {
					machine.updateField("seats", state.data.seats + 1);
				}
			},
			onError: (error) => void errors.push(error.message),
		});
		states.length = 0;
		writing = true;

		expect(() => machine.updateField("seats", 3)).not.toThrow();

		expect(errors).toHaveLength(1);
		expect(errors[0]).toMatch(
			/data changes were made in response to one another/,
		);
		expect(states.at(-1)).toBe(machine.snapshot.data.seats);
	});

	it("a dependent field of a dependent field is written and announced, as before", () => {
		const heard: string[] = [];
		const machine: WizardMachine<Quote> = open({
			onDataChange: (_prev, next, changed) => {
				heard.push(changed.join(","));
				if (changed.includes("plan")) {
					machine.updateField("price", PRICES[next.plan]);
				}
				if (changed.includes("price") || changed.includes("seats")) {
					machine.updateField("total", next.price * next.seats);
				}
			},
		});

		machine.updateField("plan", "pro");

		expect(heard).toEqual(["plan", "price", "total"]);
		expect(machine.snapshot.data.total).toBe(60);
	});
});

describe("a write from inside an updateData() updater (FINDING-40)", () => {
	type Pair = { x: number; y: number };

	function pair() {
		const heard: unknown[] = [];
		const machine = new WizardMachine<Pair>(
			{ id: "pair", initialStepId: "a", steps: { a: { id: "a" } } },
			{},
			{ x: 0, y: 0 },
			{
				onDataChange: (prev, next, changed) =>
					void heard.push({
						changed: [...changed].sort(),
						prev: { ...prev },
						next: { ...next },
					}),
			},
		);
		machine.watchField(
			"y",
			(next, prev) => void heard.push({ watch: "y", from: prev, to: next }),
		);
		return { machine, heard };
	}

	it("is announced first; what the updater returns is then announced against it, with every field it takes back", () => {
		const { machine, heard } = pair();

		machine.updateData((data) => {
			machine.updateField("y", 1); // a write from inside the updater
			return { ...data, x: 2 }; // computed from the data it was handed
		});

		expect(machine.snapshot.data).toEqual({ x: 2, y: 0 });
		expect(heard).toEqual([
			{ changed: ["y"], prev: { x: 0, y: 0 }, next: { x: 0, y: 1 } },
			{ watch: "y", from: 0, to: 1 },
			// `prev` is what the listeners were last told, and `y` is among
			// the changed fields: nobody is left with a value the data no
			// longer holds.
			{ changed: ["x", "y"], prev: { x: 0, y: 1 }, next: { x: 2, y: 0 } },
			{ watch: "y", from: 1, to: 0 },
		]);
	});

	it("keeps both writes when the updater returns the field it wrote", () => {
		const { machine, heard } = pair();

		machine.updateData((data) => {
			machine.updateField("y", 1);
			return { ...data, x: 2, y: 1 };
		});

		expect(machine.snapshot.data).toEqual({ x: 2, y: 1 });
		expect(heard).toEqual([
			{ changed: ["y"], prev: { x: 0, y: 0 }, next: { x: 0, y: 1 } },
			{ watch: "y", from: 0, to: 1 },
			{ changed: ["x"], prev: { x: 0, y: 1 }, next: { x: 2, y: 1 } },
		]);
	});

	it("an updater that changes the data in place and writes as well is announced the same way", () => {
		const { machine, heard } = pair();

		machine.updateData((data) => {
			machine.updateField("y", 1);
			data.x = 2; // the object it was handed, which no longer is the data
			return data;
		});

		expect(machine.snapshot.data).toEqual({ x: 2, y: 0 });
		expect(heard).toEqual([
			{ changed: ["y"], prev: { x: 0, y: 0 }, next: { x: 0, y: 1 } },
			{ watch: "y", from: 0, to: 1 },
			{ changed: ["x", "y"], prev: { x: 0, y: 1 }, next: { x: 2, y: 0 } },
			{ watch: "y", from: 1, to: 0 },
		]);
	});

	it("an updater that returns the data as its own write left it changes nothing more", () => {
		const { machine, heard } = pair();
		const onStateChange = vi.fn();
		machine.watchField("x", onStateChange);

		machine.updateData(() => {
			machine.updateField("y", 1);
			return machine.snapshot.data;
		});

		expect(machine.snapshot.data).toEqual({ x: 0, y: 1 });
		expect(heard).toEqual([
			{ changed: ["y"], prev: { x: 0, y: 0 }, next: { x: 0, y: 1 } },
			{ watch: "y", from: 0, to: 1 },
		]);
		expect(onStateChange).not.toHaveBeenCalled();
	});

	it("an updater inside a listener: its own write and its result are queued in that order", () => {
		const changes: string[] = [];
		const machine = new WizardMachine<Pair & { z: number }>(
			{ id: "nested", initialStepId: "a", steps: { a: { id: "a" } } },
			{},
			{ x: 0, y: 0, z: 0 },
			{
				onDataChange: (prev, next, changed) => {
					changes.push(
						`${[...changed].sort().join(",")} | y ${prev.y} -> ${next.y}`,
					);
					if (changed.includes("z")) {
						machine.updateData((data) => {
							machine.updateField("y", 1);
							return { ...data, x: 2 };
						});
					}
				},
			},
		);

		machine.updateField("z", 1);

		expect(changes).toEqual(["z | y 0 -> 0", "y | y 0 -> 1", "x,y | y 1 -> 0"]);
		expect(machine.snapshot.data).toEqual({ x: 2, y: 0, z: 1 });
	});
});
