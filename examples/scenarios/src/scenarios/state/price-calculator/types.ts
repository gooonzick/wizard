import type { ScenarioCreateOptions } from "../../../types";

export type QuoteData = {
	// product
	product: "" | "desk" | "chair" | "lamp";
	// options
	quantity: number | null;
	assembly: boolean;
	warranty: "standard" | "extended";
	// discount
	discountCode: string;
	region: "" | "de" | "fr" | "ch";
	// summary
	accepted: boolean;
	// Dependent fields, in whole euros: written by `deriveQuote`, never by a
	// step. `null` means "cannot be calculated yet".
	unitPrice: number | null;
	subtotal: number | null;
	discount: number | null;
	tax: number | null;
	total: number | null;
};

export const initialQuoteData: QuoteData = {
	product: "",
	quantity: 1,
	assembly: false,
	warranty: "standard",
	discountCode: "",
	region: "",
	accepted: false,
	unitPrice: null,
	subtotal: null,
	discount: null,
	tax: null,
	total: null,
};

export interface QuoteOptions extends ScenarioCreateOptions {
	/** Keeps the draft in the fixture's storage (persistence plugin). */
	persist?: boolean;
}
