import type { CheckoutData } from "@wizardkit/example-scenarios/scenarios/branching/checkout/types";
import { useWizardData, useWizardNavigation } from "@wizardkit/react";
import { Stepper, type StepperItem } from "../shared/stepper";
import { CHECKOUT_STEPS } from "./wizard";

/**
 * Only the steps of the branch the user has chosen.
 *
 * The path comes from `navigation.availableSteps`, which asks the `enabled`
 * guards after every data change: the delivery step appears as soon as
 * "Courier delivery" is ticked. `progress.enabledStepIds` and the "skipped"
 * status would only follow one Next later, because the machine asks the
 * guards when it navigates. `availableSteps` is empty until the guards have
 * answered for the first time, a microtask after the first render, so the
 * current step is always listed.
 */
export function CheckoutStepper() {
	const { currentStepId, stepStatuses } = useWizardData<CheckoutData>();
	const { availableSteps } = useWizardNavigation();

	const items: StepperItem[] = CHECKOUT_STEPS.filter(
		(step) => step.id === currentStepId || availableSteps.includes(step.id),
	).map((step) => ({
		...step,
		state:
			step.id === currentStepId
				? "current"
				: stepStatuses[step.id] === "completed"
					? "done"
					: "upcoming",
	}));

	return <Stepper label="Checkout steps" items={items} />;
}
