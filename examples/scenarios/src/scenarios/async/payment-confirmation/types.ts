import type { ScenarioCreateOptions } from "../../../types";

export type CardNetwork = "visa" | "mastercard" | "amex";

export type PaymentData = {
	// amount
	amount: number | null;
	reference: string;
	// method
	method: "" | "card" | "bank-transfer";
	cardNetwork: "" | CardNetwork;
	cardNumber: string;
	iban: string;
	// confirmation: only for card payments the bank wants confirmed
	confirmationCode: string;
	// review
	authorise: boolean;
};

export const initialPaymentData: PaymentData = {
	amount: null,
	reference: "",
	method: "",
	cardNetwork: "",
	cardNumber: "",
	iban: "",
	confirmationCode: "",
	authorise: false,
};

export interface PaymentOptions extends ScenarioCreateOptions {
	/**
	 * Card networks the merchant account has no acquirer for. Routing a
	 * payment of such a card throws. Default: every network is routed.
	 */
	unroutedNetworks?: CardNetwork[];
	/** The bank declines the capture this many times. Default 0. */
	failCaptures?: number;
	/**
	 * The routing rules are looked up asynchronously: the resolver of the
	 * method step returns a promise, and rejects where it would throw.
	 * Default false.
	 */
	asyncRouting?: boolean;
}
