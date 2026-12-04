import type { CheckoutData } from "@wizardkit/example-scenarios/scenarios/branching/checkout/types";
import { useWizardData } from "@wizardkit/react";
import type { ComponentType } from "react";
import {
	CheckboxField,
	ChoiceField,
	NumberField,
	SelectField,
	TextAreaField,
	TextField,
} from "../shared/form-controls";
import { OrderDetails } from "./order-details";
import {
	PAYMENT_METHODS,
	PICKUP_POINTS,
	SHIPPING_METHODS,
	useCheckoutField,
} from "./wizard";

// One component per step. A step binds its fields with `useCheckoutField`
// and renders nothing else: the heading, the errors that are not about a
// field and the buttons belong to the form around it.

function CartStep() {
	const quantity = useCheckoutField("quantity");
	const hasPromoCode = useCheckoutField("hasPromoCode");
	const promoCode = useCheckoutField("promoCode");
	return (
		<>
			<NumberField label="Quantity" min={1} {...quantity} />
			<CheckboxField label="I have a promo code" {...hasPromoCode} />
			{hasPromoCode.value && (
				<TextField label="Promo code" autoComplete="off" {...promoCode} />
			)}
		</>
	);
}

function ShippingStep() {
	const shippingMethod = useCheckoutField("shippingMethod");
	return (
		<ChoiceField
			label="How would you like to get your order?"
			options={SHIPPING_METHODS}
			{...shippingMethod}
		/>
	);
}

function DeliveryAddressStep() {
	const street = useCheckoutField("street");
	const city = useCheckoutField("city");
	const postalCode = useCheckoutField("postalCode");
	const deliveryDate = useCheckoutField("deliveryDate");
	const courierNote = useCheckoutField("courierNote");
	return (
		<>
			<TextField
				label="Street and house"
				autoComplete="street-address"
				{...street}
			/>
			<div className="grid gap-4 sm:grid-cols-2">
				<TextField label="City" autoComplete="address-level2" {...city} />
				<TextField
					label="Postal code"
					autoComplete="postal-code"
					{...postalCode}
				/>
			</div>
			<TextField
				label="Preferred date"
				hint="Optional"
				type="date"
				{...deliveryDate}
			/>
			<TextAreaField
				label="Note for the courier"
				hint="Optional"
				{...courierNote}
			/>
		</>
	);
}

function PickupPointStep() {
	const pickupPoint = useCheckoutField("pickupPoint");
	return (
		<SelectField
			label="Pickup point"
			placeholder="Choose a pickup point…"
			options={PICKUP_POINTS}
			{...pickupPoint}
		/>
	);
}

function PaymentStep() {
	const paymentMethod = useCheckoutField("paymentMethod");
	return (
		<ChoiceField
			label="How would you like to pay?"
			options={PAYMENT_METHODS}
			{...paymentMethod}
		/>
	);
}

function CardDetailsStep() {
	const cardNumber = useCheckoutField("cardNumber");
	const cardExpiry = useCheckoutField("cardExpiry");
	const cardCvc = useCheckoutField("cardCvc");
	return (
		<>
			<TextField
				label="Card number"
				autoComplete="cc-number"
				inputMode="numeric"
				{...cardNumber}
			/>
			<div className="grid gap-4 sm:grid-cols-2">
				<TextField
					label="Expiry"
					hint="MM/YY"
					autoComplete="cc-exp"
					{...cardExpiry}
				/>
				<TextField
					label="CVC"
					type="password"
					autoComplete="cc-csc"
					inputMode="numeric"
					{...cardCvc}
				/>
			</div>
		</>
	);
}

function InvoiceDetailsStep() {
	const companyName = useCheckoutField("companyName");
	const vatId = useCheckoutField("vatId");
	const billingEmail = useCheckoutField("billingEmail");
	return (
		<>
			<TextField
				label="Company name"
				autoComplete="organization"
				{...companyName}
			/>
			<TextField label="VAT ID" autoComplete="off" {...vatId} />
			<TextField
				label="Billing email"
				type="email"
				autoComplete="email"
				{...billingEmail}
			/>
		</>
	);
}

function ReviewStep() {
	const { data } = useWizardData<CheckoutData>();
	const acceptTerms = useCheckoutField("acceptTerms");
	return (
		<>
			<OrderDetails data={data} />
			<CheckboxField label="I accept the terms of sale" {...acceptTerms} />
		</>
	);
}

/** The component of every step of the definition, by step id. */
export const CHECKOUT_STEP_COMPONENTS: Record<string, ComponentType> = {
	cart: CartStep,
	shipping: ShippingStep,
	"delivery-address": DeliveryAddressStep,
	"pickup-point": PickupPointStep,
	payment: PaymentStep,
	"card-details": CardDetailsStep,
	"invoice-details": InvoiceDetailsStep,
	review: ReviewStep,
};
