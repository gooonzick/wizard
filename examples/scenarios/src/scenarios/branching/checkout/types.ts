import type { ScenarioCreateOptions } from "../../../types";

export type CheckoutData = {
	// cart
	quantity: number | null;
	hasPromoCode: boolean;
	promoCode: string;
	// shipping
	shippingMethod: "" | "delivery" | "pickup";
	// delivery-address
	street: string;
	city: string;
	postalCode: string;
	deliveryDate: string;
	courierNote: string;
	// pickup-point
	pickupPoint: string;
	// payment
	paymentMethod: "" | "card" | "invoice" | "wallet";
	// card-details
	cardNumber: string;
	cardExpiry: string;
	cardCvc: string;
	// invoice-details
	companyName: string;
	vatId: string;
	billingEmail: string;
	// review
	acceptTerms: boolean;
};

export const initialCheckoutData: CheckoutData = {
	quantity: 1,
	hasPromoCode: false,
	promoCode: "",
	shippingMethod: "",
	street: "",
	city: "",
	postalCode: "",
	deliveryDate: "",
	courierNote: "",
	pickupPoint: "",
	paymentMethod: "",
	cardNumber: "",
	cardExpiry: "",
	cardCvc: "",
	companyName: "",
	vatId: "",
	billingEmail: "",
	acceptTerms: false,
};

export interface CheckoutOptions extends ScenarioCreateOptions {
	/** The order service rejects this many times before it accepts. Default 0. */
	failOrderTimes?: number;
}
