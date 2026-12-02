import { WizardValidationError } from "@wizardkit/core";
import {
	type CheckoutContext,
	createOrderService,
	type OrderService,
} from "@wizardkit/example-scenarios/scenarios/branching/checkout/order-service";
import {
	type CheckoutData,
	initialCheckoutData,
} from "@wizardkit/example-scenarios/scenarios/branching/checkout/types";
import {
	useWizardActions,
	useWizardData,
	useWizardLoading,
	useWizardNavigation,
	WizardProvider,
} from "@wizardkit/react";
import { type FormEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NavigationBar } from "../shared/navigation-bar";
import { FailureBanner, StepHeading } from "../shared/step-layout";
import {
	STEP_HEADING,
	useNavigationFocus,
} from "../shared/use-navigation-focus";
import { CheckoutStepper } from "./checkout-stepper";
import { OrderDetails } from "./order-details";
import { OrderSummary } from "./order-summary";
import { CHECKOUT_STEP_COMPONENTS } from "./steps";
import { checkoutDefinition } from "./wizard";

export interface CheckoutShowcaseProps {
	/**
	 * The backend the order is sent to. Default: the scenario's in-memory
	 * service, slow enough to see the button work.
	 */
	orders?: OrderService;
}

/**
 * Branching: a checkout with two forks (delivery or pickup, then card,
 * invoice or wallet).
 *
 * `WizardProvider` owns the wizard; the components below subscribe to the
 * slice they render with the granular hooks.
 */
export function CheckoutShowcase({ orders }: CheckoutShowcaseProps) {
	// The provider reads `context` and `initialData` once, when it mounts.
	const [context] = useState<CheckoutContext>(() => ({
		orders: orders ?? createOrderService({ latencyMs: 800 }),
	}));
	const [failure, setFailure] = useState<string | null>(null);

	return (
		<WizardProvider<CheckoutData>
			definition={checkoutDefinition}
			initialData={initialCheckoutData}
			context={context}
			onError={(error) => {
				// Validation failures arrive here as well. Their messages are in
				// `validationErrors` and already next to the fields.
				if (!(error instanceof WizardValidationError)) {
					setFailure(error.message);
				}
			}}
		>
			<div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
				<Checkout failure={failure} onAction={() => setFailure(null)} />
				<OrderSummary />
			</div>
		</WizardProvider>
	);
}

function Checkout({
	failure,
	onAction,
}: {
	failure: string | null;
	/** Called when the user starts something new: the last failure is stale. */
	onAction: () => void;
}) {
	const { currentStepId, currentStep, data, isCompleted } =
		useWizardData<CheckoutData>();
	const { goNext, goPrevious, isLastStep } = useWizardNavigation();
	const { submit, reset } = useWizardActions<CheckoutData>();
	const { isNavigating, isSubmitting } = useWizardLoading();
	const container = useRef<HTMLDivElement>(null);
	const focusAfter = useNavigationFocus(container);

	const handleSubmit = async (event: FormEvent) => {
		event.preventDefault();
		if (isNavigating || isSubmitting) {
			return;
		}
		onAction();
		// Both resolve a boolean and never reject: `true` when the wizard moved
		// (or completed), `false` when validation or a failure kept it here.
		focusAfter(isLastStep ? await submit() : await goNext());
	};

	const handleBack = async () => {
		onAction();
		// Back follows the history: from "payment" it returns to the address or
		// to the pickup point, whichever the user came through.
		focusAfter(await goPrevious());
	};

	const handleStartOver = () => {
		onAction();
		reset();
		focusAfter(true);
	};

	const Step = CHECKOUT_STEP_COMPONENTS[currentStepId];

	return (
		<Card ref={container} className="gap-6 p-6">
			{isCompleted ? (
				// FINDING-17: Back still moves a completed wizard and nothing moves
				// it forward again, so a placed order has no navigation at all.
				<section className="space-y-4">
					<h2 {...STEP_HEADING} className="text-xl font-semibold outline-none">
						Thank you, your order is placed
					</h2>
					<OrderDetails data={data} />
					<Button type="button" variant="outline" onClick={handleStartOver}>
						Start a new order
					</Button>
				</section>
			) : (
				<>
					<CheckoutStepper />
					<form
						aria-label="Checkout"
						aria-busy={isNavigating || isSubmitting}
						noValidate
						onSubmit={handleSubmit}
						className="space-y-5"
					>
						<StepHeading title={currentStep.meta?.title ?? currentStepId} />
						<FailureBanner message={failure} />
						<Step />
						<NavigationBar
							onBack={handleBack}
							submitLabel="Place order"
							submittingLabel="Placing order…"
						/>
					</form>
				</>
			)}
		</Card>
	);
}
