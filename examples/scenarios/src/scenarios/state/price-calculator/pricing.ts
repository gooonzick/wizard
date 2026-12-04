import type { QuoteData } from "./types";

// The price list, in whole euros.
const PRICES: Record<Exclude<QuoteData["product"], "">, number> = {
	desk: 400,
	chair: 150,
	lamp: 40,
};
const ASSEMBLY_PER_UNIT = 25;
const EXTENDED_WARRANTY_PER_UNIT = 30;
/** VAT in percent. */
const TAX_RATES: Record<Exclude<QuoteData["region"], "">, number> = {
	de: 19,
	fr: 20,
	ch: 8,
};
export const BULK_THRESHOLD = 500;

/** How a discount code is typed does not matter. */
export const normaliseCode = (code: string): string =>
	code.trim().toUpperCase();

export const DISCOUNT_CODES = ["WELCOME10", "BULK50"];

/** The names of the dependent fields. */
export type Amount = "unitPrice" | "subtotal" | "discount" | "tax" | "total";

/**
 * The quote as a small spreadsheet: every amount names the fields it is
 * calculated from. An amount may depend on another amount, in any order.
 */
const formulas: ReadonlyArray<{
	amount: Amount;
	inputs: ReadonlyArray<keyof QuoteData>;
	calculate: (data: QuoteData) => number | null;
}> = [
	{
		amount: "unitPrice",
		inputs: ["product", "assembly", "warranty"],
		calculate: (data) =>
			data.product === ""
				? null
				: PRICES[data.product] +
					(data.assembly ? ASSEMBLY_PER_UNIT : 0) +
					(data.warranty === "extended" ? EXTENDED_WARRANTY_PER_UNIT : 0),
	},
	{
		amount: "subtotal",
		inputs: ["unitPrice", "quantity"],
		calculate: (data) =>
			data.unitPrice === null || data.quantity === null
				? null
				: data.unitPrice * data.quantity,
	},
	{
		amount: "discount",
		inputs: ["subtotal", "discountCode"],
		calculate: (data) => {
			if (data.subtotal === null) {
				return null;
			}
			switch (normaliseCode(data.discountCode)) {
				case "WELCOME10":
					return Math.round(data.subtotal / 10);
				case "BULK50":
					return data.subtotal >= BULK_THRESHOLD ? 50 : 0;
				default:
					return 0;
			}
		},
	},
	{
		amount: "tax",
		inputs: ["subtotal", "discount", "region"],
		calculate: (data) =>
			data.subtotal === null || data.discount === null || data.region === ""
				? null
				: Math.round(
						((data.subtotal - data.discount) * TAX_RATES[data.region]) / 100,
					),
	},
	{
		amount: "total",
		inputs: ["subtotal", "discount", "tax"],
		calculate: (data) =>
			data.subtotal === null || data.discount === null || data.tax === null
				? null
				: data.subtotal - data.discount + data.tax,
	},
];

/**
 * The dependent fields of the quote: `ScenarioInstance.derive`, which a
 * runner calls from the binding's `onDataChange` and writes with
 * `updateData`.
 *
 * It recalculates every amount that has a changed field among its inputs,
 * from the data as it is. What it writes is a change again, so the amounts
 * that depend on those are recalculated by the next call: changing the
 * product writes the unit price, that writes the subtotal, that writes the
 * discount, and so on down the chain. The chain ends because an amount that
 * is calculated from the same data comes out the same, and a value the data
 * already holds is not written.
 */
export function deriveQuote(
	data: QuoteData,
	changedFields: ReadonlyArray<keyof QuoteData>,
): Partial<QuoteData> | undefined {
	const patch: Partial<QuoteData> = {};
	let touched = false;
	for (const { amount, inputs, calculate } of formulas) {
		if (inputs.some((input) => changedFields.includes(input))) {
			patch[amount] = calculate(data);
			touched = true;
		}
	}
	return touched ? patch : undefined;
}

/**
 * Every amount of the quote calculated in one go from what the user chose:
 * what the chain of `deriveQuote` arrives at. Used to fill in a data set
 * that is given to `reset(data)`, and by the summary step to check that the
 * amounts it is about to charge are the ones the choices add up to.
 */
export function withAmounts(data: QuoteData): QuoteData {
	const quote = { ...data };
	// The formulas are listed in dependency order.
	for (const { amount, calculate } of formulas) {
		quote[amount] = calculate(quote);
	}
	return quote;
}

export const AMOUNTS: ReadonlyArray<Amount> = formulas.map(
	(formula) => formula.amount,
);
