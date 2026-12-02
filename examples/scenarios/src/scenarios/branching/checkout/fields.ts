import type { Scenario } from "../../../types";
import type { CheckoutData } from "./types";

export const checkoutFields: Scenario<CheckoutData>["fields"] = {
	cart: [
		{ kind: "number", name: "quantity", label: "Quantity" },
		{ kind: "checkbox", name: "hasPromoCode", label: "I have a promo code" },
		{
			kind: "text",
			name: "promoCode",
			label: "Promo code",
			visibleWhen: (data) => data.hasPromoCode,
		},
	],
	shipping: [
		{
			kind: "radio",
			name: "shippingMethod",
			label: "Shipping method",
			options: [
				{ value: "delivery", label: "Courier delivery" },
				{ value: "pickup", label: "Pick up myself" },
			],
		},
	],
	"delivery-address": [
		{ kind: "text", name: "street", label: "Street and house" },
		{ kind: "text", name: "city", label: "City" },
		{ kind: "text", name: "postalCode", label: "Postal code" },
		{ kind: "date", name: "deliveryDate", label: "Preferred date (optional)" },
		{
			kind: "textarea",
			name: "courierNote",
			label: "Note for the courier (optional)",
		},
	],
	"pickup-point": [
		{
			kind: "select",
			name: "pickupPoint",
			label: "Pickup point",
			options: [
				{ value: "central-station", label: "Central station" },
				{ value: "old-town", label: "Old town" },
				{ value: "airport", label: "Airport" },
			],
		},
	],
	payment: [
		{
			kind: "radio",
			name: "paymentMethod",
			label: "Payment method",
			options: [
				{ value: "card", label: "Bank card" },
				{ value: "invoice", label: "Invoice for a company" },
				{ value: "wallet", label: "Wallet (pay after redirect)" },
			],
		},
	],
	"card-details": [
		{ kind: "text", name: "cardNumber", label: "Card number" },
		{ kind: "text", name: "cardExpiry", label: "Expiry (MM/YY)" },
		{ kind: "password", name: "cardCvc", label: "CVC" },
	],
	"invoice-details": [
		{ kind: "text", name: "companyName", label: "Company name" },
		{ kind: "text", name: "vatId", label: "VAT ID" },
		{ kind: "email", name: "billingEmail", label: "Billing email" },
	],
	review: [
		{
			kind: "checkbox",
			name: "acceptTerms",
			label: "I accept the terms of sale",
		},
	],
};
