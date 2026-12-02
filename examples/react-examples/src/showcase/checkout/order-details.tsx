import type { CheckoutData } from "@wizardkit/example-scenarios/scenarios/branching/checkout/types";
import { labelOf, PAYMENT_METHODS, PICKUP_POINTS } from "./wizard";

function shippingLine(data: CheckoutData): string {
	switch (data.shippingMethod) {
		case "delivery":
			return [data.street, data.postalCode, data.city]
				.filter(Boolean)
				.join(", ");
		case "pickup":
			return `Pickup at ${labelOf(PICKUP_POINTS, data.pickupPoint) ?? "a pickup point"}`;
		default:
			return "Not chosen yet";
	}
}

function paymentLine(data: CheckoutData): string {
	switch (data.paymentMethod) {
		case "card":
			return data.cardNumber === ""
				? "Bank card"
				: `Bank card ending in ${data.cardNumber.slice(-4)}`;
		case "invoice":
			return data.companyName === ""
				? "Invoice for a company"
				: `Invoice to ${data.companyName}`;
		default:
			return labelOf(PAYMENT_METHODS, data.paymentMethod) ?? "Not chosen yet";
	}
}

/** Where the order goes and how it is paid, read from the wizard data. */
export function OrderDetails({ data }: { data: CheckoutData }) {
	return (
		<dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-[auto_1fr]">
			<dt className="text-muted-foreground">Shipping</dt>
			<dd>{shippingLine(data)}</dd>
			<dt className="text-muted-foreground">Payment</dt>
			<dd>{paymentLine(data)}</dd>
			{data.hasPromoCode && data.promoCode !== "" && (
				<>
					<dt className="text-muted-foreground">Promo code</dt>
					<dd>{data.promoCode}</dd>
				</>
			)}
		</dl>
	);
}
