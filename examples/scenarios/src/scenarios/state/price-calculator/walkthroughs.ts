import type { KnownIssue, Walkthrough } from "../../../types";
import { OUT_OF_DATE } from "./definition";
import { withAmounts } from "./pricing";
import { initialQuoteData, type QuoteData, type QuoteOptions } from "./types";

type QuoteWalkthrough = Walkthrough<QuoteData, QuoteOptions>;

/** The data set behind the "Reset to reorder" button: ten chairs for France. */
const reorder: QuoteData = withAmounts({
	...initialQuoteData,
	product: "chair",
	quantity: 10,
	region: "fr",
});

const noAmounts: Partial<QuoteData> = {
	unitPrice: null,
	subtotal: null,
	discount: null,
	tax: null,
	total: null,
};

const quoteWithDiscount: QuoteWalkthrough = {
	id: "quote-with-discount",
	title: "Every choice recalculates the amounts that depend on it",
	steps: [
		{
			expect: {
				step: "product",
				progress: 0,
				data: { quantity: 1, ...noAmounts },
				fixture: { asked: [], heard: [], orders: [] },
			},
		},
		{
			do: "fill",
			data: { product: "desk" },
			expect: {
				// One desk, no discount code. There is no tax without a region,
				// and no total without the tax.
				data: {
					unitPrice: 400,
					subtotal: 400,
					discount: 0,
					tax: null,
					total: null,
				},
				// The chain, link by link: each write is a change that derive is
				// asked about in turn. The last call finds nothing left to write.
				fixture: {
					asked: [["product"], ["unitPrice"], ["subtotal"], ["discount"]],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "options",
				visibleFields: ["quantity", "assembly", "warranty", "subtotal"],
				data: { quantity: 1, subtotal: 400 },
			},
		},
		{
			do: "fill",
			data: { quantity: 3 },
			expect: {
				data: { subtotal: 1200 },
				fixture: {
					asked: [
						["product"],
						["unitPrice"],
						["subtotal"],
						["discount"],
						["quantity"],
						["subtotal"],
					],
				},
			},
		},
		{
			do: "fill",
			data: { assembly: true, warranty: "extended" },
			expect: { data: { unitPrice: 455, subtotal: 1365, total: null } },
		},
		{
			do: "next",
			expect: {
				step: "discount",
				visibleFields: ["discountCode", "region", "total"],
				data: { total: null },
			},
		},
		{
			do: "fill",
			data: { region: "de" },
			// 19% of 1365 is 259.35.
			expect: { data: { tax: 259, total: 1624 } },
		},
		{
			do: "fill",
			data: { discountCode: "welcome10" },
			// Ten percent off, then the tax on what is left, then the total.
			expect: { data: { discount: 137, tax: 233, total: 1461 } },
		},
		{
			do: "next",
			expect: {
				step: "summary",
				isLastStep: true,
				progress: 75,
				visibleFields: ["total", "accepted"],
				data: { total: 1461 },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "summary",
				errors: { accepted: "Accept the quote to place the order" },
				fixture: { orders: [] },
			},
		},
		{ do: "fill", data: { accepted: true } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				banner: null,
				fixture: {
					orders: [
						{
							product: "desk",
							quantity: 3,
							assembly: true,
							warranty: "extended",
							discountCode: "welcome10",
							region: "de",
							accepted: true,
							unitPrice: 455,
							subtotal: 1365,
							discount: 137,
							tax: 233,
							total: 1461,
						},
					],
				},
			},
		},
	],
};

// FINDING-30. A dependent field is written from `onDataChange`, as the guide
// shows. The machine tells its `onDataChange` first and plugins (and field
// watchers) afterwards, so the write that happens inside the first is
// announced to the plugins before the change that caused it: they hear the
// changes of one edit in reverse order, and the last thing they are handed
// is the data from before the dependent fields were written.
const heardInReverse = (observed: string[]): KnownIssue => ({
	finding:
		"FINDING-30: plugins and field watchers hear the changes of a cascade in reverse order, the last one with stale data",
	observed: { "fixture.heard": observed },
});

const pluginHearsEveryChange: QuoteWalkthrough = {
	id: "plugin-hears-every-change",
	title: "A plugin hears each change of a chain, with the fields that changed",
	steps: [
		{
			do: "reset",
			to: "reorder",
			expect: {
				step: "product",
				data: reorder,
				// reset(data) is not a data change: nobody is asked or told.
				fixture: { asked: [], heard: [] },
			},
		},
		{ do: "next", expect: { step: "options", data: { subtotal: 1500 } } },
		{
			do: "fill",
			data: { quantity: 12 },
			expect: {
				data: { subtotal: 1800, discount: 0, tax: 360, total: 2160 },
				fixture: {
					// What the binding's onDataChange reported, in order. The tax
					// and the total are written together, from the old tax; the
					// total is then written once more.
					asked: [["quantity"], ["subtotal"], ["tax", "total"], ["total"]],
					heard: [
						"quantity | total 1800",
						"subtotal | total 1800",
						"tax,total | total 2100",
						"total | total 2160",
					],
				},
			},
			knownIssue: heardInReverse([
				"total | total 2160",
				"tax,total | total 2100",
				"subtotal | total 1800",
				"quantity | total 1800",
			]),
		},
		{
			// Typing the value that is there already changes nothing.
			do: "fill",
			data: { quantity: 12 },
			expect: {
				data: { total: 2160 },
				fixture: {
					asked: [["quantity"], ["subtotal"], ["tax", "total"], ["total"]],
				},
			},
		},
		{ do: "next", expect: { step: "discount" } },
		{ do: "next", expect: { step: "summary", data: { total: 2160 } } },
		{
			// A field nothing depends on: one call, one field.
			do: "fill",
			data: { accepted: true },
			expect: {
				fixture: {
					asked: [
						["quantity"],
						["subtotal"],
						["tax", "total"],
						["total"],
						["accepted"],
					],
					heard: [
						"quantity | total 1800",
						"subtotal | total 1800",
						"tax,total | total 2100",
						"total | total 2160",
						"accepted | total 2160",
					],
				},
			},
			knownIssue: heardInReverse([
				"total | total 2160",
				"tax,total | total 2100",
				"subtotal | total 1800",
				"quantity | total 1800",
				"accepted | total 2160",
			]),
		},
	],
};

const invalidEntries: QuoteWalkthrough = {
	id: "invalid-entries",
	title: "Each step refuses what cannot be ordered",
	steps: [
		{
			do: "next",
			refused: true,
			expect: { step: "product", errors: { product: "Choose a product" } },
		},
		{ do: "fill", data: { product: "lamp" } },
		{ do: "next", expect: { step: "options", data: { subtotal: 40 } } },
		{
			// An emptied quantity: nothing can be calculated.
			do: "fill",
			data: { quantity: null },
			expect: { data: { unitPrice: 40, subtotal: null, discount: null } },
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "options",
				errors: { quantity: "Order at least one whole unit" },
			},
		},
		{
			do: "fill",
			data: { quantity: 0 },
			expect: { data: { subtotal: 0, discount: 0 } },
		},
		{
			do: "next",
			refused: true,
			expect: { errors: { quantity: "Order at least one whole unit" } },
		},
		{
			do: "fill",
			data: { quantity: 2.5 },
			expect: { data: { subtotal: 100 } },
		},
		{ do: "next", refused: true, expect: { errors: ["quantity"] } },
		{ do: "fill", data: { quantity: 2 }, expect: { data: { subtotal: 80 } } },
		{ do: "next", expect: { step: "discount", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: { errors: { region: "Choose where the order ships" } },
		},
		{ do: "fill", data: { discountCode: "SPRING" } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					discountCode: "This discount code is not valid",
					region: "Choose where the order ships",
				},
				// An unknown code takes nothing off.
				data: { discount: 0 },
			},
		},
		{
			do: "fill",
			data: { discountCode: "BULK50", region: "ch" },
			// 8% of 80 is 6.4.
			expect: { data: { discount: 0, tax: 6, total: 86 } },
		},
		{
			// The validator reads a dependent field: the subtotal.
			do: "next",
			refused: true,
			expect: {
				step: "discount",
				errors: { discountCode: "BULK50 needs an order of €500 or more" },
				statuses: { discount: "error" },
			},
		},
		{ do: "fill", data: { discountCode: "" } },
		{ do: "next", expect: { step: "summary", data: { total: 86 } } },
	],
};

const quantityChangeInvalidatesDiscount: QuoteWalkthrough = {
	id: "quantity-change-invalidates-discount",
	title: "A lower quantity takes the discount away after its step was done",
	steps: [
		{ do: "fill", data: { product: "desk" } },
		{ do: "next" },
		{ do: "fill", data: { quantity: 2 }, expect: { data: { subtotal: 800 } } },
		{ do: "next", expect: { step: "discount" } },
		{
			do: "fill",
			data: { discountCode: "BULK50", region: "fr" },
			expect: { data: { discount: 50, tax: 150, total: 900 } },
		},
		{
			do: "next",
			expect: {
				step: "summary",
				progress: 75,
				statuses: { discount: "completed" },
			},
		},
		{ do: "previous", expect: { step: "discount" } },
		{ do: "previous", expect: { step: "options" } },
		{
			do: "fill",
			data: { quantity: 1 },
			expect: {
				// Below the threshold: the code is worth nothing now.
				data: { subtotal: 400, discount: 0, tax: 80, total: 480 },
				// Nobody validated the discount step again.
				statuses: { discount: "completed" },
				fixture: {
					asked: [
						["product"],
						["unitPrice"],
						["subtotal"],
						["discount"],
						["quantity"],
						["subtotal"],
						["discountCode"],
						["discount"],
						["region"],
						["tax"],
						["total"],
						// The amounts pass through values that are wrong: the tax on
						// the old discount, the total with the old tax.
						["quantity"],
						["subtotal"],
						["discount", "tax", "total"],
						["tax", "total"],
						["total"],
					],
				},
			},
		},
		{
			// The step list jumps over the discount step and validates only the
			// step it leaves.
			do: "goTo",
			step: "summary",
			expect: {
				step: "summary",
				statuses: { options: "completed", discount: "completed" },
				data: { total: 480 },
			},
		},
		{ do: "fill", data: { accepted: true } },
		{
			// The summary validates every step again, so the stale code is found.
			do: "next",
			refused: true,
			expect: {
				step: "summary",
				completed: false,
				errors: { discountCode: "BULK50 needs an order of €500 or more" },
				statuses: { summary: "error" },
				fixture: { orders: [] },
			},
		},
		{
			do: "goTo",
			step: "discount",
			options: { skipValidation: true },
			expect: {
				step: "discount",
				errors: [],
				data: { discountCode: "BULK50" },
			},
		},
		{
			do: "fill",
			data: { discountCode: "" },
			expect: { data: { total: 480 } },
		},
		{ do: "next", expect: { step: "summary" } },
		{
			do: "next",
			expect: {
				completed: true,
				fixture: {
					orders: [
						{
							...initialQuoteData,
							product: "desk",
							quantity: 1,
							region: "fr",
							accepted: true,
							unitPrice: 400,
							subtotal: 400,
							discount: 0,
							tax: 80,
							total: 480,
						},
					],
				},
			},
		},
	],
};

const overruledAmount: QuoteWalkthrough = {
	id: "overruled-amount",
	title: "An amount that was typed over is caught on the summary",
	steps: [
		{ do: "fill", data: { product: "lamp" } },
		{ do: "next" },
		{ do: "fill", data: { quantity: 10 }, expect: { data: { subtotal: 400 } } },
		{
			// A dependent field is a field: the control takes what is typed.
			do: "fill",
			data: { subtotal: 1 },
			expect: { data: { quantity: 10, unitPrice: 40, subtotal: 1 } },
		},
		{ do: "next", expect: { step: "discount" } },
		{
			// What depends on the typed amount is calculated from it.
			do: "fill",
			data: { region: "ch" },
			expect: { data: { tax: 0, total: 1 } },
		},
		{ do: "next", expect: { step: "summary", data: { total: 1 } } },
		{ do: "fill", data: { accepted: true } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "summary",
				completed: false,
				errors: { total: OUT_OF_DATE },
				fixture: { orders: [] },
			},
		},
		{ do: "previous", expect: { step: "discount" } },
		{ do: "previous", expect: { step: "options", data: { subtotal: 1 } } },
		{
			// Until what it depends on changes again.
			do: "fill",
			data: { quantity: 11 },
			expect: { data: { subtotal: 440, tax: 35, total: 475 } },
		},
		{ do: "goTo", step: "summary", expect: { step: "summary" } },
		{
			do: "next",
			expect: { completed: true, errors: [], progress: 100 },
		},
	],
};

const resetKeepsAmounts: QuoteWalkthrough = {
	id: "reset-keeps-amounts",
	title: "reset() and reset(data) put back amounts, they do not calculate them",
	steps: [
		{ do: "fill", data: { product: "desk" } },
		{ do: "next" },
		{ do: "fill", data: { quantity: 2 }, expect: { data: { subtotal: 800 } } },
		{
			do: "reset",
			expect: {
				step: "product",
				data: initialQuoteData,
				// The amounts went back to "not calculated" with the reset itself:
				// it is not a data change, and derive was not asked.
				fixture: {
					asked: [
						["product"],
						["unitPrice"],
						["subtotal"],
						["discount"],
						["quantity"],
						["subtotal"],
					],
				},
				events: ["reset", "enter:product"],
			},
		},
		{
			do: "reset",
			to: "reorder",
			expect: {
				step: "product",
				// The data set carries its amounts.
				data: {
					product: "chair",
					quantity: 10,
					region: "fr",
					unitPrice: 150,
					subtotal: 1500,
					discount: 0,
					tax: 300,
					total: 1800,
				},
			},
		},
		{ do: "next", expect: { step: "options", data: { subtotal: 1500 } } },
		{
			do: "fill",
			data: { quantity: 12, warranty: "extended" },
			expect: {
				data: { unitPrice: 180, subtotal: 2160, tax: 432, total: 2592 },
			},
		},
		{
			// The data set of the last reset(data) is what reset() returns to.
			do: "reset",
			expect: { step: "product", data: reorder },
		},
		{ do: "next" },
		{ do: "fill", data: { assembly: true }, expect: { data: { total: 2100 } } },
		{ do: "cancel", expect: { step: "product", data: reorder } },
	],
};

const importedQuote: QuoteWalkthrough = {
	id: "imported-quote",
	title: "A data set without amounts stays without them until a choice changes",
	steps: [
		{
			do: "reset",
			to: "imported",
			expect: {
				step: "product",
				// The choices are there. Nothing calculated what they add up to:
				// reset(data) fires no onDataChange.
				data: { product: "chair", quantity: 10, region: "fr", ...noAmounts },
				fixture: { asked: [] },
			},
		},
		{ do: "next", expect: { step: "options", data: { subtotal: null } } },
		{
			// The subtotal needs the unit price, and nobody calculated that
			// either: changing the quantity is not enough.
			do: "fill",
			data: { quantity: 11 },
			expect: {
				data: { quantity: 11, ...noAmounts },
				fixture: { asked: [["quantity"]] },
			},
		},
		{ do: "next", expect: { step: "discount" } },
		{ do: "next", expect: { step: "summary", data: { total: null } } },
		{ do: "fill", data: { accepted: true } },
		{
			do: "next",
			refused: true,
			expect: { step: "summary", errors: { total: OUT_OF_DATE } },
		},
		{
			do: "goTo",
			step: "product",
			options: { skipValidation: true },
			expect: { step: "product" },
		},
		{
			// Choosing the product again starts the whole chain.
			do: "fill",
			data: { product: "desk" },
			expect: {
				data: {
					unitPrice: 400,
					subtotal: 4400,
					discount: 0,
					tax: 880,
					total: 5280,
				},
			},
		},
		{
			do: "fill",
			data: { product: "chair" },
			expect: {
				data: {
					unitPrice: 150,
					subtotal: 1650,
					discount: 0,
					tax: 330,
					total: 1980,
				},
			},
		},
		{ do: "goTo", step: "summary", expect: { step: "summary" } },
		{
			do: "next",
			expect: { completed: true, errors: [], data: { total: 1980 } },
		},
	],
};

const remountKeepsQuote: QuoteWalkthrough = {
	id: "remount-keeps-quote",
	title: "A reload restores the amounts and goes on calculating",
	options: { persist: true },
	steps: [
		{ do: "fill", data: { product: "desk" } },
		{
			do: "next",
			expect: { step: "options", fixture: { savedStep: "options" } },
		},
		{ do: "fill", data: { quantity: 3 }, expect: { data: { subtotal: 1200 } } },
		{
			do: "remount",
			expect: {
				step: "options",
				// Restored, not recalculated: restore() fires no onDataChange.
				data: {
					product: "desk",
					quantity: 3,
					unitPrice: 400,
					subtotal: 1200,
					discount: 0,
					tax: null,
					total: null,
				},
				statuses: { product: "completed", options: "active" },
				fixture: {
					asked: [
						["product"],
						["unitPrice"],
						["subtotal"],
						["discount"],
						["quantity"],
						["subtotal"],
					],
				},
				history: ["product", "options"],
			},
		},
		{
			// The new wizard calculates like the old one.
			do: "fill",
			data: { quantity: 4 },
			expect: { data: { subtotal: 1600 } },
		},
		{ do: "next", expect: { step: "discount" } },
		{
			do: "fill",
			data: { region: "de" },
			expect: { data: { tax: 304, total: 1904 } },
		},
		{
			do: "remount",
			expect: { step: "discount", data: { region: "de", total: 1904 } },
		},
		{ do: "next", expect: { step: "summary", data: { total: 1904 } } },
		{ do: "fill", data: { accepted: true } },
		{
			do: "next",
			expect: {
				completed: true,
				fixture: {
					orders: [
						{
							...initialQuoteData,
							product: "desk",
							quantity: 4,
							region: "de",
							accepted: true,
							unitPrice: 400,
							subtotal: 1600,
							discount: 0,
							tax: 304,
							total: 1904,
						},
					],
					savedStep: null,
				},
			},
		},
		{
			do: "remount",
			expect: { step: "product", completed: false, data: initialQuoteData },
		},
	],
};

export const quoteWalkthroughs: QuoteWalkthrough[] = [
	quoteWithDiscount,
	pluginHearsEveryChange,
	invalidEntries,
	quantityChangeInvalidatesDiscount,
	overruledAmount,
	resetKeepsAmounts,
	importedQuote,
	remountKeepsQuote,
];
