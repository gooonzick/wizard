import {
	combineValidators,
	createValidator,
	createWizard,
	type Validator,
	type WizardDefinition,
} from "@wizardkit/core";
import {
	digitsOf,
	needsConfirmation,
	PAYMENT_LIMIT,
	type PaymentContext,
} from "./payment-gateway";
import type { PaymentData, PaymentOptions } from "./types";

const gatewayOf = (ctx: unknown) => (ctx as PaymentContext).payments;

/** What the chosen way to pay needs: card details, or an account. */
const methodDetails: Validator<PaymentData> = (data) => {
	const errors: Record<string, string> = {};
	if (data.method === "") {
		errors.method = "Choose how to pay";
	} else if (data.method === "card") {
		if (data.cardNetwork === "") {
			errors.cardNetwork = "Choose the card network";
		}
		if (!/^\d{15,16}$/.test(digitsOf(data.cardNumber))) {
			errors.cardNumber = "Enter the 15 or 16 digits of the card number";
		}
	} else if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(digitsOf(data.iban))) {
		errors.iban = "Enter the IBAN of the account to pay from";
	}
	return Object.keys(errors).length === 0
		? { valid: true }
		: { valid: false, errors };
};

/**
 * amount → method → (confirmation, for card payments the bank wants
 * confirmed) → review, and `onComplete` takes the money.
 *
 * Where the method step leads is decided by a resolver that asks the
 * routing table of the payment provider. The table can have no entry for a
 * card network: then the resolver throws. It throws synchronously. An
 * `async` resolver that rejects is reported by `goNext()` in the same way.
 * The machine also asks the resolver whenever it computes `progress`, and
 * there it does not wait for the answer: a promise that rejects is handled
 * by nobody. A resolver that can fail throws.
 *
 * Three things can keep the wizard from moving, and none of them is a
 * validation failure: the resolver throws, the bank does not accept the
 * confirmation code (`onSubmit`), the capture fails (`onComplete`). Each
 * leaves the wizard on its step with its data, uncompleted, and the next
 * click is the retry.
 */
export function createPaymentDefinition(
	options: PaymentOptions = {},
): WizardDefinition<PaymentData> {
	return createWizard<PaymentData>("payment-confirmation")
		.step("amount", (step) =>
			step
				.title("Amount")
				.next("method")
				.validate(
					combineValidators(
						createValidator(
							(data) => data.amount !== null && data.amount > 0,
							"Enter an amount greater than zero",
							"amount",
						),
						createValidator(
							(data) => data.amount === null || data.amount <= PAYMENT_LIMIT,
							"One payment can be 5,000.00 at most",
							"amount",
						),
					),
				)
				.required("reference", {
					messages: { reference: "Enter what the payment is for" },
				}),
		)
		.step("method", (step) =>
			step
				.title("Payment method")
				.nextResolver(
					options.asyncRouting
						? async (data, ctx) => gatewayOf(ctx).route(data)
						: (data, ctx) => gatewayOf(ctx).route(data),
				)
				.validate(methodDetails)
				// Runs before the resolver is asked where to go.
				.onSubmit(async (data, ctx) => {
					if (data.method === "card") {
						await gatewayOf(ctx).tokenise(data);
					}
				}),
		)
		.step("confirmation", (step) =>
			step
				.title("Confirm with your bank")
				// The resolver sends the payer here; the guard says so to
				// everything that does not ask the resolver: the statuses, the
				// progress, the step list.
				.enabled(needsConfirmation)
				.next("review")
				.validate(
					createValidator(
						(data) => /^\d{6}$/.test(data.confirmationCode),
						"Enter the 6 digits your bank sent you",
						"confirmationCode",
					),
				)
				.onSubmit((data, ctx) => gatewayOf(ctx).confirm(data)),
		)
		.step("review", (step) =>
			step
				.title("Review and pay")
				.validate(
					createValidator(
						(data) => data.authorise,
						"Authorise the payment to continue",
						"authorise",
					),
				),
		)
		.onComplete((data, ctx) => gatewayOf(ctx).capture(data))
		.build();
}
