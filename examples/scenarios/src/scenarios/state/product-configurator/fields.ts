import type { Scenario } from "../../../types";
import { optionsOf } from "./catalogue";
import type { LaptopData } from "./types";

export const laptopFields: Scenario<LaptopData>["fields"] = {
	model: [
		{
			kind: "select",
			name: "model",
			label: "Model",
			options: [
				{ value: "air", label: "Air, 13 inch" },
				{ value: "pro", label: "Pro, 14 inch" },
				{ value: "studio", label: "Studio, 16 inch" },
			],
		},
		{ kind: "checkbox", name: "tradeIn", label: "I trade in an old device" },
	],
	specs: [
		// The choices depend on earlier answers: `options` is a function of
		// the data. A value the list does not hold is shown as "nothing chosen".
		{ kind: "select", name: "chip", label: "Chip", options: optionsOf("chip") },
		{
			kind: "select",
			name: "memory",
			label: "Memory",
			options: optionsOf("memory"),
		},
		{
			kind: "radio",
			name: "storage",
			label: "Storage",
			options: optionsOf("storage"),
		},
	],
	accessories: [
		{
			kind: "select",
			name: "charger",
			label: "Charger",
			options: optionsOf("charger"),
		},
		{
			kind: "select",
			name: "sleeve",
			label: "Sleeve (optional)",
			options: optionsOf("sleeve"),
		},
	],
	"trade-in": [
		{
			kind: "text",
			name: "tradeInSerial",
			label: "Serial number of the old device",
		},
	],
	delivery: [
		{
			kind: "radio",
			name: "delivery",
			label: "Delivery",
			options: [
				{ value: "courier", label: "Courier" },
				{ value: "pickup", label: "Pick up in a store" },
			],
		},
		{
			kind: "select",
			name: "store",
			label: "Store",
			options: optionsOf("store"),
			visibleWhen: (data) => data.delivery === "pickup",
		},
	],
	review: [
		{
			kind: "checkbox",
			name: "confirmed",
			label: "The configuration is correct",
		},
	],
};
