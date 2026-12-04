import type { Scenario } from "../../../types";
import type { QuoteData } from "./types";

// The amounts are shown where the user wants to see them. The generic
// renderer has no read-only control, so they can be typed over: the summary
// step catches an amount that is not the calculated one.
export const quoteFields: Scenario<QuoteData>["fields"] = {
	product: [
		{
			kind: "select",
			name: "product",
			label: "Product",
			options: [
				{ value: "desk", label: "Standing desk (€400)" },
				{ value: "chair", label: "Office chair (€150)" },
				{ value: "lamp", label: "Desk lamp (€40)" },
			],
		},
	],
	options: [
		{ kind: "number", name: "quantity", label: "Quantity" },
		{ kind: "checkbox", name: "assembly", label: "Assembly (€25 per unit)" },
		{
			kind: "radio",
			name: "warranty",
			label: "Warranty",
			options: [
				{ value: "standard", label: "2 years (included)" },
				{ value: "extended", label: "5 years (€30 per unit)" },
			],
		},
		{ kind: "number", name: "subtotal", label: "Subtotal (calculated)" },
	],
	discount: [
		{ kind: "text", name: "discountCode", label: "Discount code (optional)" },
		{
			kind: "select",
			name: "region",
			label: "Ships to",
			options: [
				{ value: "de", label: "Germany (19% VAT)" },
				{ value: "fr", label: "France (20% VAT)" },
				{ value: "ch", label: "Switzerland (8% VAT)" },
			],
		},
		{ kind: "number", name: "total", label: "Total (calculated)" },
	],
	summary: [
		{ kind: "number", name: "total", label: "Total (calculated)" },
		{ kind: "checkbox", name: "accepted", label: "I accept the quote" },
	],
};
