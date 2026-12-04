import { optionsOf } from "@wizardkit/example-scenarios/scenarios/state/product-configurator/catalogue";
import { createLaptopDefinition } from "@wizardkit/example-scenarios/scenarios/state/product-configurator/definition";
import type {
	ChoiceField,
	LaptopData,
} from "@wizardkit/example-scenarios/scenarios/state/product-configurator/types";
import type { UseWizardReturn } from "@wizardkit/react";

// The wizard itself (steps, validators, what the shop offers for which
// model and chip) is the catalog scenario `product-configurator`:
// examples/scenarios/src/scenarios/state/product-configurator.
// A definition holds no state, so one instance serves every mount.
export const laptopDefinition = createLaptopDefinition();

export type LaptopWizard = UseWizardReturn<LaptopData>;

/** Every step of the definition, in order, with the title of its `meta`. */
export const LAPTOP_STEPS = Object.entries(laptopDefinition.steps).map(
	([id, step]) => ({ id, title: step.meta?.title ?? id }),
);

export const titleOf = (stepId: string): string =>
	LAPTOP_STEPS.find((step) => step.id === stepId)?.title ?? stepId;

export const MODELS = [
	{ value: "air", label: "Air", detail: "13 inch" },
	{ value: "pro", label: "Pro", detail: "14 inch" },
	{ value: "studio", label: "Studio", detail: "16 inch" },
] as const;

export const DELIVERIES = [
	{ value: "courier", label: "Courier" },
	{ value: "pickup", label: "Pick up in a store" },
];

/** The choices that depend on an earlier answer, as the form names them. */
export const CHOICE_LABELS: Record<ChoiceField, string> = {
	chip: "Chip",
	memory: "Memory",
	storage: "Storage",
	charger: "Charger",
	sleeve: "Sleeve",
	store: "Store",
};

export const CHOICE_FIELDS = Object.keys(CHOICE_LABELS) as ChoiceField[];

/** The label of what is chosen for a dependent field, if it is on offer. */
export const chosenLabel = (
	field: ChoiceField,
	data: LaptopData,
): string | undefined =>
	optionsOf(field)(data).find((option) => option.value === data[field])?.label;
