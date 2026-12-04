import type { WizardContext } from "@wizardkit/core";
import { createGates } from "../../../gates";
import type { Gates, ScenarioFixture } from "../../../types";
import type { CardNetwork, PaymentData, PaymentOptions } from "./types";

/** Card payments from this amount on are confirmed with the bank. */
const CONFIRMATION_FROM = 30;
export const PAYMENT_LIMIT = 5000;
/** The one code the mock bank does not accept. */
export const WRONG_CODE = "000000";

const NETWORK_NAMES: Record<CardNetwork, string> = {
	visa: "Visa",
	mastercard: "Mastercard",
	amex: "American Express",
};

export const noAcquirerError = (network: CardNetwork): string =>
	`No acquirer is configured for ${NETWORK_NAMES[network]} cards. Pay another way.`;
export const WRONG_CODE_ERROR =
	"The bank did not accept the code. Check the message it sent you.";
export const NOT_CONFIRMED_ERROR =
	"The bank has not confirmed this card payment. Confirm it first.";
export const DECLINED_ERROR =
	"The bank declined the payment. You have not been charged. Try again.";

/** Whether the bank wants a card payment confirmed. Pure: also a guard. */
export function needsConfirmation(data: PaymentData): boolean {
	return data.method === "card" && (data.amount ?? 0) >= CONFIRMATION_FROM;
}

export const digitsOf = (text: string): string => text.replace(/\s/g, "");

export interface Captured {
	amount: number | null;
	reference: string;
	method: PaymentData["method"];
}

export interface PaymentGateway {
	/**
	 * The step that follows the method step. Synchronous: the routing table
	 * is part of the merchant's configuration. Throws when the table has no
	 * acquirer for the chosen card network.
	 */
	route: (data: PaymentData) => "confirmation" | "review";
	/** Stores the card with the vault. */
	tokenise: (data: PaymentData) => Promise<void>;
	/** Has the bank confirm the payment with the code it sent the payer. */
	confirm: (data: PaymentData) => Promise<void>;
	/** Takes the money. */
	capture: (data: PaymentData) => Promise<void>;
}

/** What the payment wizard expects to find in its context. */
export type PaymentContext = WizardContext & { payments: PaymentGateway };

/**
 * What one walkthrough run owns: the payment provider. It records what it
 * was asked, which is the only way to tell one charge from two.
 */
export interface PaymentFixture extends ScenarioFixture {
	// Gates: `tokenise` (onSubmit of the method step), `confirm` (onSubmit of
	// the confirmation step) and `capture` (onComplete).
	gates: Gates;
	/** One entry per card that was sent to the vault: "visa •••• 4242". */
	tokenised: string[];
	/** The amounts the bank has confirmed, in order. */
	confirmed: number[];
	/** How often a capture was requested, successful or not. */
	captureAttempts: number;
	captureFailuresLeft: number;
	/** The payments that were taken. */
	captured: Captured[];
}

export function createPaymentFixture(
	options: PaymentOptions = {},
): PaymentFixture {
	const fixture: PaymentFixture = {
		gates: createGates(options.hold),
		tokenised: [],
		confirmed: [],
		captureAttempts: 0,
		captureFailuresLeft: options.failCaptures ?? 0,
		captured: [],
		observe: () => ({
			tokenised: fixture.tokenised,
			confirmed: fixture.confirmed,
			captureAttempts: fixture.captureAttempts,
			captured: fixture.captured,
			waiting: fixture.gates.waiting(),
		}),
	};
	return fixture;
}

/**
 * The payment provider. In memory, instant and reliable unless the options
 * or a held gate say otherwise.
 */
export function createPaymentGateway(
	options: PaymentOptions,
	fixture: PaymentFixture,
): PaymentGateway {
	const { gates } = fixture;
	const unrouted = new Set<string>(options.unroutedNetworks ?? []);

	const gateway: PaymentGateway = {
		route(data) {
			if (data.method !== "card") {
				return "review";
			}
			// Called while the payer is still choosing, too: an unanswered
			// question is not an error.
			if (data.cardNetwork !== "" && unrouted.has(data.cardNetwork)) {
				throw new Error(noAcquirerError(data.cardNetwork));
			}
			return needsConfirmation(data) ? "confirmation" : "review";
		},
		async tokenise(data) {
			await gates.pass("tokenise");
			fixture.tokenised.push(
				`${data.cardNetwork} •••• ${digitsOf(data.cardNumber).slice(-4)}`,
			);
		},
		async confirm(data) {
			await gates.pass("confirm");
			if (data.confirmationCode === WRONG_CODE) {
				throw new Error(WRONG_CODE_ERROR);
			}
			fixture.confirmed.push(data.amount ?? 0);
		},
		async capture(data) {
			fixture.captureAttempts += 1;
			await gates.pass("capture");
			// The provider routes the payment itself, whatever the form did.
			gateway.route(data);
			if (needsConfirmation(data) && fixture.confirmed.at(-1) !== data.amount) {
				throw new Error(NOT_CONFIRMED_ERROR);
			}
			if (fixture.captureFailuresLeft > 0) {
				fixture.captureFailuresLeft -= 1;
				throw new Error(DECLINED_ERROR);
			}
			fixture.captured.push({
				amount: data.amount,
				reference: data.reference,
				method: data.method,
			});
		},
	};
	return gateway;
}
