import { createCheckoutDefinition } from "@wizardkit/example-scenarios/scenarios/branching/checkout/definition";
import type { CheckoutData } from "@wizardkit/example-scenarios/scenarios/branching/checkout/types";
import { type FieldBinding, useField } from "../shared/use-field";

// The wizard itself (steps, branches, validators, onComplete) is the catalog
// scenario `checkout`: see examples/scenarios/src/scenarios/branching/checkout.
// A definition holds no state, so one instance serves every mount.
export const checkoutDefinition = createCheckoutDefinition();

/** Every step of the definition, in order, with the title of its `meta`. */
export const CHECKOUT_STEPS = Object.entries(checkoutDefinition.steps).map(
	([id, step]) => ({ id, title: step.meta?.title ?? id }),
);

export const useCheckoutField = <K extends keyof CheckoutData & string>(
	name: K,
): FieldBinding<CheckoutData[K]> => useField<CheckoutData, K>(name);

// What the shop shows next to the wizard's data. Presentation only: the
// wizard knows nothing about prices.
export const PRODUCT = { name: "Field notebook, A5", unitPrice: 14 };
const DELIVERY_FEE = 4.9;

export const SHIPPING_METHODS = [
	{ value: "delivery", label: "Courier delivery", detail: "2–3 days, €4.90" },
	{ value: "pickup", label: "Pick up myself", detail: "Ready tomorrow, free" },
] as const;

export const PICKUP_POINTS = [
	{ value: "central-station", label: "Central station" },
	{ value: "old-town", label: "Old town" },
	{ value: "airport", label: "Airport" },
];

export const PAYMENT_METHODS = [
	{ value: "card", label: "Bank card" },
	{ value: "invoice", label: "Invoice for a company" },
	{ value: "wallet", label: "Wallet", detail: "You pay after a redirect" },
] as const;

export const labelOf = (
	options: ReadonlyArray<{ value: string; label: string }>,
	value: string,
): string | undefined =>
	options.find((option) => option.value === value)?.label;

const euro = new Intl.NumberFormat("en-IE", {
	style: "currency",
	currency: "EUR",
});
export const formatPrice = (amount: number): string => euro.format(amount);

export function priceOf(data: CheckoutData): {
	items: number;
	shipping: number | null;
	total: number;
} {
	const items = (data.quantity ?? 0) * PRODUCT.unitPrice;
	const shipping =
		data.shippingMethod === ""
			? null
			: data.shippingMethod === "delivery"
				? DELIVERY_FEE
				: 0;
	return { items, shipping, total: items + (shipping ?? 0) };
}
