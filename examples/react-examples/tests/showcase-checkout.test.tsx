import { render, screen, waitFor } from "@testing-library/react";
import { createGates } from "@wizardkit/example-scenarios";
import {
	createOrderService,
	type OrderService,
} from "@wizardkit/example-scenarios/scenarios/branching/checkout/order-service";
import type { CheckoutData } from "@wizardkit/example-scenarios/scenarios/branching/checkout/types";
import { describe, expect, it } from "vitest";
import { CheckoutShowcase } from "../src/showcase/checkout";
import {
	button,
	choose,
	currentStepOf,
	errorOf,
	expectFocusOn,
	fill,
	modes,
	press,
	step,
	stepperTitles,
	tick,
	watchTheConsole,
} from "./showcase-support";

// The hand-written checkout of the Showcase tab, driven the way a customer
// drives it. The wizard underneath is the catalog scenario `checkout`, whose
// walkthroughs cover the machine; these tests cover what the UI adds.

watchTheConsole();

const STEPPER = "Checkout steps";
const heading = (name: string) => () =>
	screen.getByRole("heading", { level: 2, name });

/** An order service that records what it gets and answers at a gate. */
function recordingOrders(hold: string[] = []) {
	const gates = createGates(hold);
	const placed: CheckoutData[] = [];
	const orders: OrderService = {
		async place(order) {
			await gates.pass("place");
			placed.push(order);
		},
	};
	return { gates, placed, orders };
}

async function chooseShipping(method: RegExp): Promise<void> {
	await press("Continue");
	await step("Shipping");
	choose(method);
	await press("Continue");
}

async function fillAddress(): Promise<void> {
	await step("Delivery address");
	fill("Street and house", "12 Analytical St");
	fill("City", "London");
	fill("Postal code", "N1 9GU");
	await press("Continue");
}

async function choosePayment(method: RegExp): Promise<void> {
	await step("Payment");
	choose(method);
	await press("Continue");
}

/** From a fresh checkout to the review step, by courier and wallet. */
async function untilReview(): Promise<void> {
	await chooseShipping(/Courier delivery/);
	await fillAddress();
	await choosePayment(/Wallet/);
	await step("Review");
}

describe.each(modes)("Checkout showcase ($mode)", ({ mount }) => {
	it("places an order by courier and card", async () => {
		const { orders, placed } = recordingOrders();
		mount(<CheckoutShowcase orders={orders} />);

		// Neither fork is decided yet: the stepper shows the common steps.
		await waitFor(() => {
			expect(stepperTitles(STEPPER)).toEqual([
				"Cart",
				"Shipping",
				"Payment",
				"Review",
			]);
		});
		expect(currentStepOf(STEPPER)).toContain("Cart");

		fill("Quantity", "2");
		tick("I have a promo code");
		fill("Promo code", "WELCOME10");
		await press("Continue");

		await step("Shipping");
		await expectFocusOn(heading("Shipping"));
		choose(/Courier delivery/);
		// The branch opens in the stepper as soon as it is chosen.
		await waitFor(() => {
			expect(stepperTitles(STEPPER)).toEqual([
				"Cart",
				"Shipping",
				"Delivery address",
				"Payment",
				"Review",
			]);
		});
		await press("Continue");

		await fillAddress();
		await step("Payment");
		choose(/Bank card/);
		await waitFor(() => {
			expect(stepperTitles(STEPPER)).toContain("Card details");
		});
		expect(stepperTitles(STEPPER)).not.toContain("Invoice details");
		await press("Continue");

		await step("Card details");
		fill("Card number", "4242 4242 4242 4242");
		fill("Expiry", "12/29");
		fill("CVC", "123");
		await press("Continue");

		await step("Review");
		const summary = screen.getByRole("complementary", {
			name: "Order summary",
		});
		expect(summary.textContent).toContain("Field notebook, A5 × 2");
		expect(summary.textContent).toContain("€32.90");
		expect(summary.textContent).toContain("Bank card ending in 4242");
		expect(summary.textContent).toContain("12 Analytical St, N1 9GU, London");

		tick("I accept the terms of sale");
		await press("Place order");

		await step("Thank you, your order is placed");
		await expectFocusOn(heading("Thank you, your order is placed"));
		expect(placed).toHaveLength(1);
		expect(placed[0]).toMatchObject({
			quantity: 2,
			promoCode: "WELCOME10",
			shippingMethod: "delivery",
			paymentMethod: "card",
			acceptTerms: true,
		});
	});
});

describe("Checkout showcase", () => {
	it("shows the pickup and invoice steps, and Back follows the path taken", async () => {
		render(<CheckoutShowcase orders={recordingOrders().orders} />);

		await chooseShipping(/Pick up myself/);
		await step("Pickup point");
		expect(stepperTitles(STEPPER)).toEqual([
			"Cart",
			"Shipping",
			"Pickup point",
			"Payment",
			"Review",
		]);
		fill("Pickup point", "old-town");
		await press("Continue");

		await choosePayment(/Invoice for a company/);
		await step("Invoice details");
		expect(stepperTitles(STEPPER)).toEqual([
			"Cart",
			"Shipping",
			"Pickup point",
			"Payment",
			"Invoice details",
			"Review",
		]);

		// Back: invoice details -> payment -> pickup point, not the address.
		await press("Back");
		await step("Payment");
		await expectFocusOn(heading("Payment"));
		await press("Back");
		await step("Pickup point");
		expect(screen.getByLabelText<HTMLSelectElement>("Pickup point").value).toBe(
			"old-town",
		);
	});

	it("goes from payment straight to the review for a wallet", async () => {
		render(<CheckoutShowcase orders={recordingOrders().orders} />);

		await untilReview();

		expect(stepperTitles(STEPPER)).toEqual([
			"Cart",
			"Shipping",
			"Delivery address",
			"Payment",
			"Review",
		]);
		expect(
			screen.getByRole("complementary", { name: "Order summary" }).textContent,
		).toContain("Wallet");
	});

	it("swaps the branch in the stepper when the shipping method changes", async () => {
		render(<CheckoutShowcase orders={recordingOrders().orders} />);

		await chooseShipping(/Courier delivery/);
		await step("Delivery address");
		await press("Back");
		await step("Shipping");

		choose(/Pick up myself/);
		await waitFor(() => {
			expect(stepperTitles(STEPPER)).toEqual([
				"Cart",
				"Shipping",
				"Pickup point",
				"Payment",
				"Review",
			]);
		});
		await press("Continue");
		await step("Pickup point");
	});

	it("puts each error next to its field and the focus on the first one", async () => {
		render(<CheckoutShowcase orders={recordingOrders().orders} />);
		await chooseShipping(/Courier delivery/);
		await step("Delivery address");

		fill("City", "London");
		await press("Continue");

		const street = screen.getByLabelText("Street and house");
		await waitFor(() => {
			expect(errorOf(street)).toBe("street is required");
		});
		expect(errorOf(screen.getByLabelText("Postal code"))).toBe(
			"postalCode is required",
		);
		expect(errorOf(screen.getByLabelText("City"))).toBeNull();
		await expectFocusOn(() => street);
		// The wizard has not moved.
		expect(currentStepOf(STEPPER)).toContain("Delivery address");

		// A message goes when its field is edited; the others stay.
		fill("Street and house", "12 Analytical St");
		expect(errorOf(street)).toBeNull();
		expect(errorOf(screen.getByLabelText("Postal code"))).toBe(
			"postalCode is required",
		);

		fill("Postal code", "N1 9GU");
		await press("Continue");
		await step("Payment");
	});

	it("reports an unanswered choice on the group of radio buttons", async () => {
		render(<CheckoutShowcase orders={recordingOrders().orders} />);
		await press("Continue");
		await step("Shipping");

		await press("Continue");

		const group = screen.getByRole("radiogroup", {
			name: "How would you like to get your order?",
		});
		await waitFor(() => {
			expect(errorOf(group)).toBe("Choose how to get your order");
		});
		await expectFocusOn(() =>
			screen.getByRole("radio", { name: /Courier delivery/ }),
		);
	});

	it("locks the form while the order is placed, and places it once", async () => {
		const { orders, placed, gates } = recordingOrders(["place"]);
		render(<CheckoutShowcase orders={orders} />);
		await untilReview();
		tick("I accept the terms of sale");

		await press("Place order");

		const busy = await screen.findByRole("button", { name: "Placing order…" });
		expect(busy.getAttribute("aria-busy")).toBe("true");
		expect((busy as HTMLButtonElement).disabled).toBe(true);
		expect(button("Back").disabled).toBe(true);
		// Nothing can be changed while the order is on its way: a change would
		// make the wizard drop the submit.
		expect(
			screen.getByRole<HTMLInputElement>("checkbox", {
				name: "I accept the terms of sale",
			}).disabled,
		).toBe(true);
		expect(placed).toHaveLength(0);

		gates.release("place");

		await step("Thank you, your order is placed");
		expect(placed).toHaveLength(1);
	});

	it("shows a failed order as a message and lets the same button retry", async () => {
		render(
			<CheckoutShowcase orders={createOrderService({ failOrderTimes: 1 })} />,
		);
		await untilReview();
		tick("I accept the terms of sale");

		await press("Place order");

		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain(
			"The order service is unavailable. Try again.",
		);
		await expectFocusOn(() => alert);
		// Still on the review, with the answers intact.
		expect(currentStepOf(STEPPER)).toContain("Review");
		expect(
			screen.getByRole<HTMLInputElement>("checkbox", {
				name: "I accept the terms of sale",
			}).checked,
		).toBe(true);

		await press("Place order");

		await step("Thank you, your order is placed");
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("leaves no way back once the order is placed, only a new order", async () => {
		render(<CheckoutShowcase orders={recordingOrders().orders} />);
		await untilReview();
		tick("I accept the terms of sale");
		await press("Place order");
		await step("Thank you, your order is placed");

		expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
		expect(screen.queryByRole("button", { name: "Place order" })).toBeNull();

		await press("Start a new order");

		await step("Cart");
		await expectFocusOn(heading("Cart"));
		expect(screen.getByLabelText<HTMLInputElement>("Quantity").value).toBe("1");
		expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
	});
});
