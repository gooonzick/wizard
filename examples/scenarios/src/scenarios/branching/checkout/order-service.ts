import type { WizardContext } from "@wizardkit/core";
import type { CheckoutData, CheckoutOptions } from "./types";

/** The backend the checkout talks to when the order is placed. */
export interface OrderService {
	place: (order: CheckoutData) => Promise<void>;
}

/** What the checkout expects to find in the wizard context. */
export type CheckoutContext = WizardContext & { orders: OrderService };

/** In-memory order service: instant and reliable unless told otherwise. */
export function createOrderService(
	options: CheckoutOptions = {},
): OrderService {
	const { latencyMs = 0 } = options;
	let failuresLeft = options.failOrderTimes ?? 0;

	return {
		async place() {
			if (latencyMs > 0) {
				await new Promise<void>((resolve) => setTimeout(resolve, latencyMs));
			}
			if (failuresLeft > 0) {
				failuresLeft -= 1;
				throw new Error("The order service is unavailable. Try again.");
			}
		},
	};
}
