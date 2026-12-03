import { defineScenario } from "../../../define-scenario";
import { createPaymentDefinition } from "./definition";
import { paymentFields } from "./fields";
import {
	createPaymentFixture,
	createPaymentGateway,
	type PaymentContext,
	type PaymentFixture,
} from "./payment-gateway";
import {
	initialPaymentData,
	type PaymentData,
	type PaymentOptions,
} from "./types";
import { paymentWalkthroughs } from "./walkthroughs";

export const paymentConfirmation = defineScenario<
	PaymentData,
	PaymentOptions,
	PaymentFixture
>({
	id: "payment-confirmation",
	group: "async",
	title: "Payment with confirmation",
	summary:
		"A resolver that throws, a confirmation the bank refuses and a capture that fails after the last step: every way a payment does not go through, and the retry that does.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"StepBuilder.onSubmit",
		"StepBuilder.nextResolver",
		"StepBuilder.enabled",
		"StepBuilder.required",
		"createValidator",
		"combineValidators",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"WizardMachine.reset",
		"loading.isSubmitting",
		"WizardContext",
		"async resolver",
		"failing resolver or guard",
		"failing submit and retry",
		"after completion",
	],
	createFixture: createPaymentFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (options = {}, fixture = createPaymentFixture(options)) => {
		const context: PaymentContext = {
			payments: createPaymentGateway(options, fixture),
		};
		return {
			definition: createPaymentDefinition(options),
			initialData: { ...initialPaymentData },
			context,
		};
	},
	fields: paymentFields,
	walkthroughs: paymentWalkthroughs,
	dedicatedTests: [
		{
			features: ["async resolver", "failing resolver or guard"],
			file: "scenarios/tests/payment-confirmation.test.ts",
			why: "An async resolver that rejects must not leave an unhandled rejection behind, and no step of a walkthrough can assert that: the harness watches every promise of a definition itself. The test counts the rejections on a bare machine.",
		},
	],
});
