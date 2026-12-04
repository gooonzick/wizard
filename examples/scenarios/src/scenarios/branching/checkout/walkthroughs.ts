import type { Walkthrough } from "../../../types";
import type { CheckoutData, CheckoutOptions } from "./types";

type CheckoutWalkthrough = Walkthrough<CheckoutData, CheckoutOptions>;

const address: Partial<CheckoutData> = {
	street: "12 Analytical St",
	city: "London",
	postalCode: "N1 9GU",
};

const deliveryByCard: CheckoutWalkthrough = {
	id: "delivery-card",
	title: "Courier delivery paid by card",
	steps: [
		{
			expect: {
				step: "cart",
				completed: false,
				isLastStep: false,
				progress: 0,
				// Both forks are closed until the user makes a choice.
				statuses: {
					cart: "active",
					shipping: "pristine",
					"delivery-address": "skipped",
					"pickup-point": "skipped",
					payment: "pristine",
					"card-details": "skipped",
					"invoice-details": "skipped",
					review: "pristine",
				},
				visibleFields: ["quantity", "hasPromoCode"],
				data: { quantity: 1 },
			},
		},
		{
			do: "fill",
			data: { quantity: 2, hasPromoCode: true },
			expect: { visibleFields: ["quantity", "hasPromoCode", "promoCode"] },
		},
		{ do: "fill", data: { promoCode: "WELCOME10" } },
		{
			do: "next",
			expect: {
				step: "shipping",
				// 1 of 4 reachable steps.
				progress: 25,
				// No method chosen yet, but the catch-all branch keeps a next step.
				isLastStep: false,
				visibleFields: ["shippingMethod"],
			},
		},
		{ do: "fill", data: { shippingMethod: "delivery" } },
		{
			do: "next",
			expect: {
				step: "delivery-address",
				// The delivery branch opened: 2 of 5.
				progress: 40,
				statuses: {
					shipping: "completed",
					"delivery-address": "active",
					"pickup-point": "skipped",
				},
				visibleFields: [
					"street",
					"city",
					"postalCode",
					"deliveryDate",
					"courierNote",
				],
			},
		},
		{
			do: "fill",
			data: {
				...address,
				deliveryDate: "2026-12-24",
				courierNote: "Ring twice.\nLeave with the neighbour if nobody answers.",
			},
		},
		{ do: "next", expect: { step: "payment", progress: 60 } },
		{ do: "fill", data: { paymentMethod: "card" } },
		{
			do: "next",
			expect: {
				step: "card-details",
				// The card branch opened: 4 of 6.
				progress: 67,
				statuses: { "card-details": "active", "invoice-details": "skipped" },
				visibleFields: ["cardNumber", "cardExpiry", "cardCvc"],
			},
		},
		{
			do: "fill",
			data: {
				cardNumber: "4242 4242 4242 4242",
				cardExpiry: "12/29",
				cardCvc: "123",
			},
		},
		{
			do: "next",
			expect: {
				step: "review",
				progress: 83,
				isLastStep: true,
				visibleFields: ["acceptTerms"],
				history: [
					"cart",
					"shipping",
					"delivery-address",
					"payment",
					"card-details",
					"review",
				],
			},
		},
		{ do: "fill", data: { acceptTerms: true } },
		{
			do: "next",
			expect: {
				step: "review",
				completed: true,
				progress: 100,
				banner: null,
				statuses: {
					cart: "completed",
					shipping: "completed",
					"delivery-address": "completed",
					"pickup-point": "skipped",
					payment: "completed",
					"card-details": "completed",
					"invoice-details": "skipped",
					review: "completed",
				},
				data: {
					quantity: 2,
					promoCode: "WELCOME10",
					shippingMethod: "delivery",
					deliveryDate: "2026-12-24",
					paymentMethod: "card",
					cardCvc: "123",
					acceptTerms: true,
				},
				events: ["complete"],
			},
		},
	],
};

const pickupByInvoice: CheckoutWalkthrough = {
	id: "pickup-invoice",
	title: "Pickup paid by invoice",
	steps: [
		{ do: "next", expect: { step: "shipping" } },
		{ do: "fill", data: { shippingMethod: "pickup" } },
		{
			do: "next",
			expect: {
				step: "pickup-point",
				progress: 40,
				statuses: { "delivery-address": "skipped", "pickup-point": "active" },
				visibleFields: ["pickupPoint"],
				data: { pickupPoint: "" },
			},
		},
		{ do: "fill", data: { pickupPoint: "old-town" } },
		{ do: "next", expect: { step: "payment", progress: 60 } },
		{ do: "fill", data: { paymentMethod: "invoice" } },
		{
			do: "next",
			expect: {
				step: "invoice-details",
				progress: 67,
				statuses: { "card-details": "skipped", "invoice-details": "active" },
				visibleFields: ["companyName", "vatId", "billingEmail"],
			},
		},
		{
			do: "fill",
			data: {
				companyName: "Analytical Engines Ltd",
				vatId: "GB123456789",
				billingEmail: "billing@example.com",
			},
		},
		{ do: "next", expect: { step: "review", progress: 83, isLastStep: true } },
		{ do: "fill", data: { acceptTerms: true } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				history: [
					"cart",
					"shipping",
					"pickup-point",
					"payment",
					"invoice-details",
					"review",
				],
			},
		},
	],
};

const deliveryByWallet: CheckoutWalkthrough = {
	id: "delivery-wallet",
	title: "A wallet payment skips the payment details",
	steps: [
		{ do: "next" },
		{ do: "fill", data: { shippingMethod: "delivery" } },
		{ do: "next" },
		{ do: "fill", data: address },
		{ do: "next", expect: { step: "payment" } },
		{ do: "fill", data: { paymentMethod: "wallet" } },
		{
			do: "next",
			expect: {
				step: "review",
				// Neither details step opened: 4 of 5.
				progress: 80,
				isLastStep: true,
				statuses: { "card-details": "skipped", "invoice-details": "skipped" },
				history: ["cart", "shipping", "delivery-address", "payment", "review"],
			},
		},
		{
			// Back from the review returns to the payment step, where the user
			// came from, not to the skipped details steps.
			do: "previous",
			expect: { step: "payment", isLastStep: false },
		},
		{ do: "next", expect: { step: "review" } },
		{ do: "fill", data: { acceptTerms: true } },
		{ do: "next", expect: { completed: true, progress: 100 } },
	],
};

const validationFailures: CheckoutWalkthrough = {
	id: "validation-failures",
	title: "Every step refuses invalid data and names the fields",
	steps: [
		{ do: "fill", data: { quantity: 0 } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "cart",
				errors: { quantity: "Add at least one item" },
				statuses: { cart: "error" },
				banner: null,
			},
		},
		{
			// An emptied number input holds null, which is not a quantity either.
			do: "fill",
			data: { quantity: null, hasPromoCode: true },
		},
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					quantity: "Add at least one item",
					promoCode: "Enter the promo code or untick the box",
				},
			},
		},
		{
			do: "fill",
			data: { quantity: 3, hasPromoCode: false },
			expect: { visibleFields: ["quantity", "hasPromoCode"] },
		},
		{ do: "next", expect: { step: "shipping", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "shipping",
				errors: { shippingMethod: "Choose how to get your order" },
			},
		},
		{ do: "fill", data: { shippingMethod: "delivery" } },
		{ do: "next", expect: { step: "delivery-address" } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					street: "street is required",
					city: "city is required",
					postalCode: "postalCode is required",
				},
				statuses: { "delivery-address": "error" },
			},
		},
		{ do: "fill", data: { street: "12 Analytical St" } },
		{
			do: "next",
			refused: true,
			expect: { step: "delivery-address", errors: ["city", "postalCode"] },
		},
		{ do: "fill", data: { city: "London", postalCode: "N1 9GU" } },
		{ do: "next", expect: { step: "payment", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: { errors: { paymentMethod: "Choose a payment method" } },
		},
		{ do: "fill", data: { paymentMethod: "wallet" } },
		{ do: "next", expect: { step: "review" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				errors: { acceptTerms: "Accept the terms to place the order" },
				statuses: { review: "error" },
			},
		},
		{ do: "fill", data: { acceptTerms: true } },
		{ do: "next", expect: { completed: true, errors: [], progress: 100 } },
	],
};

const switchShippingBranch: CheckoutWalkthrough = {
	id: "switch-shipping-branch",
	title: "Starts with delivery, goes back and switches to pickup",
	steps: [
		{ do: "next" },
		{ do: "fill", data: { shippingMethod: "delivery" } },
		{
			do: "next",
			expect: {
				step: "delivery-address",
				progress: 40,
				history: ["cart", "shipping", "delivery-address"],
			},
		},
		{ do: "fill", data: { street: "12 Analytical St" } },
		{
			do: "previous",
			expect: {
				step: "shipping",
				statuses: {
					shipping: "completed",
					"delivery-address": "visited",
					"pickup-point": "skipped",
				},
				progress: 40,
				history: ["cart", "shipping"],
			},
		},
		{
			// Function guards are re-evaluated when the wizard navigates, not on
			// every keystroke: the statuses still describe the delivery branch.
			do: "fill",
			data: { shippingMethod: "pickup" },
			expect: {
				statuses: { "delivery-address": "visited", "pickup-point": "skipped" },
				progress: 40,
			},
		},
		{
			do: "next",
			expect: {
				step: "pickup-point",
				// The delivery branch closed and the pickup branch opened.
				statuses: { "delivery-address": "skipped", "pickup-point": "active" },
				progress: 40,
				history: ["cart", "shipping", "pickup-point"],
				visited: ["cart", "shipping", "delivery-address", "pickup-point"],
			},
		},
		{ do: "fill", data: { pickupPoint: "airport" } },
		{ do: "next", expect: { step: "payment", progress: 60 } },
		{
			// Back follows the path actually taken: pickup, not delivery.
			do: "previous",
			expect: {
				step: "pickup-point",
				statuses: { "pickup-point": "completed", payment: "visited" },
			},
		},
		{ do: "previous", expect: { step: "shipping" } },
		{ do: "previous", expect: { step: "cart", history: ["cart"] } },
		{ do: "next", expect: { step: "shipping" } },
		{ do: "next", expect: { step: "pickup-point" } },
		{ do: "next", expect: { step: "payment" } },
		{ do: "fill", data: { paymentMethod: "card" } },
		{
			do: "next",
			expect: { step: "card-details", progress: 67 },
		},
		{ do: "previous", expect: { step: "payment" } },
		{ do: "fill", data: { paymentMethod: "wallet" } },
		{
			do: "next",
			expect: {
				step: "review",
				// The card branch closed again: 4 of 5.
				statuses: { "card-details": "skipped", "invoice-details": "skipped" },
				progress: 80,
				// Data of an abandoned branch is kept.
				data: { street: "12 Analytical St", pickupPoint: "airport" },
				history: ["cart", "shipping", "pickup-point", "payment", "review"],
			},
		},
		{ do: "fill", data: { acceptTerms: true } },
		{ do: "next", expect: { completed: true, progress: 100 } },
	],
};

const orderRejected: CheckoutWalkthrough = {
	id: "order-rejected",
	title: "The order service fails once, the second attempt goes through",
	options: { failOrderTimes: 1 },
	steps: [
		{ do: "next" },
		{ do: "fill", data: { shippingMethod: "pickup" } },
		{ do: "next" },
		{ do: "fill", data: { pickupPoint: "central-station" } },
		{ do: "next" },
		{ do: "fill", data: { paymentMethod: "wallet" } },
		{ do: "next", expect: { step: "review" } },
		{ do: "fill", data: { acceptTerms: true } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				errors: [],
				banner: "The order service is unavailable. Try again.",
				progress: 80,
				events: ["error:Error"],
			},
		},
		{
			do: "next",
			expect: {
				completed: true,
				banner: null,
				progress: 100,
				events: ["complete"],
			},
		},
	],
};

export const checkoutWalkthroughs: CheckoutWalkthrough[] = [
	deliveryByCard,
	pickupByInvoice,
	deliveryByWallet,
	validationFailures,
	switchShippingBranch,
	orderRejected,
];
