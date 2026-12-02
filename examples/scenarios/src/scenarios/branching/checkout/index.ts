import { defineScenario } from "../../../define-scenario";
import { createCheckoutDefinition } from "./definition";
import { checkoutFields } from "./fields";
import { type CheckoutContext, createOrderService } from "./order-service";
import {
	type CheckoutData,
	type CheckoutOptions,
	initialCheckoutData,
} from "./types";
import { checkoutWalkthroughs } from "./walkthroughs";

export const checkout = defineScenario<CheckoutData, CheckoutOptions>({
	id: "checkout",
	group: "branching",
	title: "Checkout",
	summary:
		"Two forks: delivery or pickup, then card, invoice or wallet. Back follows the path the user actually took.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"StepBuilder.nextWhen",
		"StepBuilder.enabled",
		"StepBuilder.required",
		"createValidator",
		"combineValidators",
		"WizardMachine.goPrevious",
		"WizardContext",
	],
	create: (options) => {
		const context: CheckoutContext = { orders: createOrderService(options) };
		return {
			definition: createCheckoutDefinition(),
			initialData: { ...initialCheckoutData },
			context,
		};
	},
	fields: checkoutFields,
	walkthroughs: checkoutWalkthroughs,
});
