import {
	combineValidators,
	createValidator,
	createWizard,
	type StepGuard,
	type WizardDefinition,
} from "@wizardkit/core";
import type { CheckoutContext } from "./order-service";
import type { CheckoutData } from "./types";

const ships: StepGuard<CheckoutData> = (data) =>
	data.shippingMethod === "delivery";
const picksUp: StepGuard<CheckoutData> = (data) =>
	data.shippingMethod === "pickup";
const paysByCard: StepGuard<CheckoutData> = (data) =>
	data.paymentMethod === "card";
const paysByInvoice: StepGuard<CheckoutData> = (data) =>
	data.paymentMethod === "invoice";
const otherwise: StepGuard<CheckoutData> = () => true;

/**
 * cart → shipping → (delivery-address | pickup-point) → payment →
 * (card-details | invoice-details | nothing for a wallet) → review.
 *
 * Each fork is modelled twice, on purpose:
 * - `nextWhen` routes the user to the right branch;
 * - a function `enabled` guard on every branch step marks the branch that
 *   was not taken as "skipped", so progress only counts reachable steps.
 *
 * Both `nextWhen` lists end with a catch-all branch. Without one, a step
 * whose branches all evaluate to false has no next step, so
 * `progress.isLastStep` is true and the primary button reads "Finish" until
 * the user picks an option.
 *
 * Back needs no `previous` transitions: `goPrevious()` follows the history.
 */
export function createCheckoutDefinition(): WizardDefinition<CheckoutData> {
	return createWizard<CheckoutData>("checkout")
		.step("cart", (step) =>
			step
				.title("Cart")
				.next("shipping")
				.validate(
					combineValidators(
						createValidator(
							(data) => data.quantity !== null && data.quantity >= 1,
							"Add at least one item",
							"quantity",
						),
						createValidator(
							(data) => !data.hasPromoCode || data.promoCode.trim() !== "",
							"Enter the promo code or untick the box",
							"promoCode",
						),
					),
				),
		)
		.step("shipping", (step) =>
			step
				.title("Shipping")
				.nextWhen([
					{ when: ships, to: "delivery-address" },
					{ when: otherwise, to: "pickup-point" },
				])
				.required("shippingMethod", {
					messages: { shippingMethod: "Choose how to get your order" },
				}),
		)
		.step("delivery-address", (step) =>
			step
				.title("Delivery address")
				.enabled(ships)
				.next("payment")
				.required("street", "city", "postalCode"),
		)
		.step("pickup-point", (step) =>
			step
				.title("Pickup point")
				.enabled(picksUp)
				.next("payment")
				.required("pickupPoint", {
					messages: { pickupPoint: "Choose a pickup point" },
				}),
		)
		.step("payment", (step) =>
			step
				.title("Payment")
				.nextWhen([
					{ when: paysByCard, to: "card-details" },
					{ when: paysByInvoice, to: "invoice-details" },
					// A wallet needs no details: straight to the review.
					{ when: otherwise, to: "review" },
				])
				.required("paymentMethod", {
					messages: { paymentMethod: "Choose a payment method" },
				}),
		)
		.step("card-details", (step) =>
			step
				.title("Card details")
				.enabled(paysByCard)
				.next("review")
				.required("cardNumber", "cardExpiry", "cardCvc"),
		)
		.step("invoice-details", (step) =>
			step
				.title("Invoice details")
				.enabled(paysByInvoice)
				.next("review")
				.required("companyName", "vatId", "billingEmail"),
		)
		.step("review", (step) =>
			step
				.title("Review")
				.validate(
					createValidator(
						(data) => data.acceptTerms,
						"Accept the terms to place the order",
						"acceptTerms",
					),
				),
		)
		.onComplete(async (data, ctx) => {
			await (ctx as CheckoutContext).orders.place(data);
		})
		.build();
}
