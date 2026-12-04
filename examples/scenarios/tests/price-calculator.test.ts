import { WizardMachine } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import {
	createQuoteDefinition,
	type QuoteContext,
} from "../src/scenarios/state/price-calculator/definition";
import {
	deriveQuote,
	withAmounts,
} from "../src/scenarios/state/price-calculator/pricing";
import {
	initialQuoteData,
	type QuoteData,
} from "../src/scenarios/state/price-calculator/types";

// Dedicated test of the scenario "price-calculator": `watchField`, the
// subscription to one field of the wizard data. It is a method of
// `WizardMachine` that no binding exposes (documented as core-only), so no
// runner can reach it and this file runs headless.

/** Ten chairs for France, with the amounts they add up to. */
const reorder: QuoteData = withAmounts({
	...initialQuoteData,
	product: "chair",
	quantity: 10,
	region: "fr",
});

/**
 * The calculator on a bare machine. Its dependent fields are written from
 * `onDataChange`, the way the guide shows and a runner does.
 */
function mount(initialData: QuoteData = initialQuoteData) {
	const reported: string[] = [];
	const context: QuoteContext = { orders: { place: () => {} } };
	const machine: WizardMachine<QuoteData> = new WizardMachine<QuoteData>(
		createQuoteDefinition(),
		context,
		{ ...initialData },
		{
			onDataChange: (_previous, next, changedFields) => {
				const patch = deriveQuote(next, changedFields) ?? {};
				const changes = Object.entries(patch).filter(
					([field, value]) => !Object.is(next[field as keyof QuoteData], value),
				);
				if (changes.length > 0) {
					machine.updateData((data) => ({
						...data,
						...Object.fromEntries(changes),
					}));
				}
			},
			onError: (error) => reported.push(error.message),
		},
	);
	return { machine, reported };
}

/** Subscribes to a field and collects `[newValue, oldValue]` of every call. */
function watch<K extends keyof QuoteData>(
	machine: WizardMachine<QuoteData>,
	field: K,
) {
	const calls: Array<[QuoteData[K], QuoteData[K]]> = [];
	const stop = machine.watchField(field, (value, previous) => {
		calls.push([value, previous]);
	});
	return { calls, stop };
}

describe("price-calculator: watchField", () => {
	it("calls the watcher with the new and the old value, whoever wrote the field", () => {
		const { machine } = mount();
		const { calls } = watch(machine, "quantity");

		machine.updateField("quantity", 3);
		machine.updateData((data) => ({ ...data, quantity: 5 }));
		machine.setData({ ...machine.snapshot.data, quantity: null });

		expect(calls).toEqual([
			[3, 1],
			[5, 3],
			[null, 5],
		]);
	});

	it("does not call it while the value stays the same", () => {
		const { machine } = mount();
		const { calls } = watch(machine, "quantity");

		// The value it has already.
		machine.updateField("quantity", 1);
		// Another field, and a whole chain of dependent fields behind it.
		machine.updateField("product", "desk");
		machine.updateData((data) => ({ ...data, assembly: true }));
		machine.setData({ ...machine.snapshot.data, region: "de" });

		expect(calls).toEqual([]);
		expect(machine.snapshot.data).toMatchObject({ quantity: 1, total: 506 });
	});

	it("is called for a dependent field when the application writes it", () => {
		const { machine } = mount();
		const { calls } = watch(machine, "subtotal");

		machine.updateField("product", "desk");
		machine.updateField("quantity", 3);

		expect(calls).toEqual([
			[400, null],
			[1200, 400],
		]);
	});

	it("stops calling after the unsubscribe function ran, and only that watcher", () => {
		const { machine } = mount();
		const first = watch(machine, "quantity");
		const second = watch(machine, "quantity");

		machine.updateField("quantity", 2);
		first.stop();
		machine.updateField("quantity", 3);
		// Unsubscribing twice is harmless.
		first.stop();
		machine.updateField("quantity", 4);

		expect(first.calls).toEqual([[2, 1]]);
		expect(second.calls).toEqual([
			[2, 1],
			[3, 2],
			[4, 3],
		]);
	});

	it("lets a watcher unsubscribe itself while it is being called", () => {
		const { machine } = mount();
		const once: number[] = [];
		const stop = machine.watchField("quantity", (value) => {
			once.push(value as number);
			stop();
		});
		const other = watch(machine, "quantity");

		machine.updateField("quantity", 2);
		machine.updateField("quantity", 3);

		expect(once).toEqual([2]);
		// The watcher subscribed after it did not lose a call to the removal.
		expect(other.calls).toEqual([
			[2, 1],
			[3, 2],
		]);
	});

	it("is not called by reset(), reset(data) or restore(), and stays subscribed across them", () => {
		const { machine } = mount();
		const quantity = watch(machine, "quantity");
		const total = watch(machine, "total");
		machine.updateField("product", "desk");
		machine.updateField("quantity", 3);
		const draft = machine.serialize();
		quantity.calls.length = 0;

		// Each of these changes the quantity, and the total with it.
		machine.reset();
		expect(machine.snapshot.data.quantity).toBe(1);
		machine.reset({ ...reorder });
		expect(machine.snapshot.data).toMatchObject({ quantity: 10, total: 1800 });
		machine.restore(draft);
		expect(machine.snapshot.data.quantity).toBe(3);

		expect(quantity.calls).toEqual([]);
		expect(total.calls).toEqual([]);

		// The subscription is still there, and "old" is what the restore left.
		machine.updateField("quantity", 7);
		expect(quantity.calls).toEqual([[7, 3]]);
	});

	it("is not called when the wizard moves", async () => {
		const { machine } = mount();
		machine.updateField("product", "desk");
		const product = watch(machine, "product");
		const subtotal = watch(machine, "subtotal");

		await machine.goNext();
		await machine.goPrevious();

		expect(machine.history).toEqual(["product"]);
		expect(product.calls).toEqual([]);
		expect(subtotal.calls).toEqual([]);
	});

	it("survives a watcher that throws: the change stays, the others are called, onError hears it", () => {
		const { machine, reported } = mount();
		machine.watchField("quantity", () => {
			throw new Error("The price ticker is offline");
		});
		const other = watch(machine, "quantity");
		const subtotal = watch(machine, "subtotal");
		machine.updateField("product", "desk");
		subtotal.calls.length = 0;

		expect(() => machine.updateField("quantity", 2)).not.toThrow();

		expect(machine.snapshot.data).toMatchObject({ quantity: 2, subtotal: 800 });
		expect(other.calls).toEqual([[2, 1]]);
		expect(subtotal.calls).toEqual([[800, 400]]);
		expect(reported).toEqual(["The price ticker is offline"]);
	});

	// One edit of the quantity writes the subtotal, then the tax and the
	// total, then the total once more: the chain of dependent fields. Every
	// write the chain makes inside `onDataChange` is a change of its own and
	// reaches the watchers after the change that caused it (FINDING-30).
	it("tells the watchers of the writes of one edit in the order they were made", () => {
		const { machine } = mount(reorder);
		const order: string[] = [];
		for (const field of ["quantity", "subtotal", "tax", "total"] as const) {
			machine.watchField(field, () => {
				order.push(field);
			});
		}

		machine.updateField("quantity", 12);

		// The chain itself ran to its end.
		expect(machine.snapshot.data).toMatchObject({ quantity: 12, total: 2160 });
		expect(order).toEqual(["quantity", "subtotal", "tax", "total", "total"]);
	});

	it("the last call of a watcher carries the value the data holds", () => {
		const { machine } = mount(reorder);
		const { calls } = watch(machine, "total");

		machine.updateField("quantity", 12);

		// A subscriber that keeps the last value it was given shows what the
		// data says.
		expect(machine.snapshot.data.total).toBe(2160);
		expect(calls).toEqual([
			[2100, 1800],
			[2160, 2100],
		]);
	});

	it("tells a watcher of the value before and after each write, while the wizard already holds the last one", () => {
		const { machine } = mount(reorder);
		const seen: { told: number; holds: number | null }[] = [];
		machine.watchField("total", (value) => {
			seen.push({ told: value as number, holds: machine.snapshot.data.total });
		});

		machine.updateField("quantity", 12);

		// Every write is made at once and announced in turn: by the time the
		// first write of the total is announced, the second has been made.
		expect(seen).toEqual([
			{ told: 2100, holds: 2160 },
			{ told: 2160, holds: 2160 },
		]);
	});
});
