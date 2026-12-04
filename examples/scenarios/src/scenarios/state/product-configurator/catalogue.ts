import type { FieldOption } from "../../../types";
import type { ChoiceField, LaptopData } from "./types";

// What the shop sells. Every list below depends on an earlier answer.

const CHIPS: Record<string, string[]> = {
	air: ["m3", "m3-plus"],
	pro: ["m3-plus", "m3-max"],
	studio: ["m3-max", "m3-ultra"],
};
const MEMORY: Record<string, string[]> = {
	m3: ["8gb", "16gb"],
	"m3-plus": ["16gb", "32gb"],
	"m3-max": ["32gb", "64gb"],
	"m3-ultra": ["64gb", "128gb"],
};
const STORAGE: Record<string, string[]> = {
	air: ["256gb", "512gb"],
	pro: ["512gb", "1tb"],
	studio: ["1tb", "2tb"],
};
const CHARGERS: Record<string, string[]> = {
	m3: ["35w", "70w"],
	"m3-plus": ["70w", "96w"],
	"m3-max": ["140w"],
	"m3-ultra": ["140w"],
};
const SLEEVES: Record<string, string[]> = {
	air: ["sleeve-13"],
	pro: ["sleeve-14"],
	studio: ["sleeve-16"],
};
/** The stores that have a model in stock. */
const STORES: Record<string, string[]> = {
	air: ["berlin", "munich", "hamburg"],
	pro: ["berlin", "munich"],
	studio: ["berlin"],
};

/**
 * What each choice field offers for the data as it is. One place for the
 * three things that must agree: the options the form shows, the validators,
 * and the reset of a choice that no longer fits.
 */
export const offered: Record<ChoiceField, (data: LaptopData) => string[]> = {
	chip: (data) => CHIPS[data.model] ?? [],
	memory: (data) => MEMORY[data.chip] ?? [],
	storage: (data) => STORAGE[data.model] ?? [],
	charger: (data) => CHARGERS[data.chip] ?? [],
	sleeve: (data) => SLEEVES[data.model] ?? [],
	// A store is only chosen for a pickup.
	store: (data) =>
		data.delivery === "pickup" ? (STORES[data.model] ?? []) : [],
};

const LABELS: Record<string, string> = {
	m3: "M3",
	"m3-plus": "M3 Plus",
	"m3-max": "M3 Max",
	"m3-ultra": "M3 Ultra",
	"8gb": "8 GB",
	"16gb": "16 GB",
	"32gb": "32 GB",
	"64gb": "64 GB",
	"128gb": "128 GB",
	"256gb": "256 GB",
	"512gb": "512 GB",
	"1tb": "1 TB",
	"2tb": "2 TB",
	"35w": "35 W",
	"70w": "70 W",
	"96w": "96 W",
	"140w": "140 W",
	"sleeve-13": "Sleeve, 13 inch",
	"sleeve-14": "Sleeve, 14 inch",
	"sleeve-16": "Sleeve, 16 inch",
	berlin: "Berlin",
	munich: "Munich",
	hamburg: "Hamburg",
};

/** The options of a choice field, for the form. */
export const optionsOf =
	(field: ChoiceField) =>
	(data: LaptopData): FieldOption[] =>
		offered[field](data).map((value) => ({
			value,
			label: LABELS[value] ?? value,
		}));

/** Which choice fields are offered from which other field. */
const DEPENDS_ON: Record<ChoiceField, ReadonlyArray<keyof LaptopData>> = {
	chip: ["model"],
	memory: ["chip"],
	storage: ["model"],
	charger: ["chip"],
	sleeve: ["model"],
	store: ["model", "delivery"],
};

/**
 * The cascading reset: `ScenarioInstance.derive`, which a runner calls from
 * the binding's `onDataChange` and writes with `updateData`.
 *
 * When a field changes, every choice that is offered from it and is no
 * longer on offer is cleared. A choice that still fits is kept. Clearing the
 * chip is a change itself, so the next call clears the memory and the
 * charger that went with it: a new model can empty three steps.
 */
export function clearWhatNoLongerFits(
	data: LaptopData,
	changedFields: ReadonlyArray<keyof LaptopData>,
): Partial<LaptopData> | undefined {
	const patch: Partial<LaptopData> = {};
	let cleared = false;
	for (const field of Object.keys(DEPENDS_ON) as ChoiceField[]) {
		const affected = DEPENDS_ON[field].some((source) =>
			changedFields.includes(source),
		);
		if (
			affected &&
			data[field] !== "" &&
			!offered[field](data).includes(data[field])
		) {
			patch[field] = "";
			cleared = true;
		}
	}
	return cleared ? patch : undefined;
}
