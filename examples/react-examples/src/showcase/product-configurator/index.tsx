import { WizardValidationError } from "@wizardkit/core";
import { clearWhatNoLongerFits } from "@wizardkit/example-scenarios/scenarios/state/product-configurator/catalogue";
import type {
	LaptopContext,
	OrderService,
} from "@wizardkit/example-scenarios/scenarios/state/product-configurator/definition";
import {
	type ChoiceField,
	initialLaptopData,
	type LaptopData,
} from "@wizardkit/example-scenarios/scenarios/state/product-configurator/types";
import { useWizard } from "@wizardkit/react";
import { type FormEvent, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FailureBanner, StepHeading } from "../shared/step-layout";
import { Stepper, type StepperItem } from "../shared/stepper";
import {
	STEP_HEADING,
	useNavigationFocus,
} from "../shared/use-navigation-focus";
import { ConfigurationDetails } from "./configuration-details";
import { NavigationBar } from "./navigation-bar";
import { ReviewStep } from "./review-step";
import {
	AccessoriesStep,
	DeliveryStep,
	ModelStep,
	SpecsStep,
	TradeInStep,
} from "./steps";
import { useConfigurationCheck } from "./use-configuration-check";
import {
	CHOICE_FIELDS,
	CHOICE_LABELS,
	LAPTOP_STEPS,
	laptopDefinition,
	titleOf,
} from "./wizard";

export interface ProductConfiguratorShowcaseProps {
	/** The backend an order is sent to. Default: one that accepts everything. */
	orders?: OrderService;
}

const demoOrders: OrderService = { place: () => {} };

/**
 * Dependent data: a laptop whose chips, memory, chargers and stores depend
 * on earlier answers.
 *
 * One `useWizard()` at the top, passed down as a prop: `onDataChange` needs
 * the wizard's own actions to clear what no longer fits, and only the hook
 * gives both in one place.
 */
export function ProductConfiguratorShowcase({
	orders = demoOrders,
}: ProductConfiguratorShowcaseProps) {
	// `useWizard` reads the context once.
	const [context] = useState<LaptopContext>(() => ({ orders }));
	const [failure, setFailure] = useState<string | null>(null);
	// What the last change of the user cleared, to tell them.
	const [cleared, setCleared] = useState<ChoiceField[]>([]);
	// The data this component wrote itself, to know its own change when it
	// is announced.
	const ownWrite = useRef<LaptopData | null>(null);

	const wizard = useWizard<LaptopData>({
		definition: laptopDefinition,
		initialData: initialLaptopData,
		context,
		onError: (error) => {
			// Validation failures arrive here as well. Their messages are in
			// `validationErrors` and already next to the fields.
			if (!(error instanceof WizardValidationError)) {
				setFailure(error.message);
			}
		},
		// The cascading reset. The scenario says which choices are not on offer
		// any more; writing them is a data change of its own, which calls this
		// again: a new model clears the chip, and the cleared chip clears the
		// memory and the charger.
		//
		// That second call comes after `updateData` has returned: a write made
		// from inside `onDataChange` is announced once the change it answers
		// has reached every listener. So a flag around the write cannot tell
		// the two apart; the data that was written can.
		onDataChange: (_previous, next, changedFields) => {
			if (next !== ownWrite.current) {
				// A change of the user: what the last one cleared is history.
				setCleared([]);
			}
			const patch = clearWhatNoLongerFits(next, changedFields);
			if (!patch) {
				return;
			}
			setCleared((fields) => [
				...fields,
				...(Object.keys(patch) as ChoiceField[]),
			]);
			wizard.actions.updateData((data) => {
				const written = { ...data, ...patch };
				ownWrite.current = written;
				return written;
			});
		},
	});
	const { state, navigation, actions, loading } = wizard;
	const { summary, checking } = useConfigurationCheck(wizard);

	const container = useRef<HTMLDivElement>(null);
	const focusAfter = useNavigationFocus(container);
	const summaryTitleId = useId();

	// The steps that do not validate for the data as it is. The review step
	// is left out: its validator is the whole configuration once more.
	const problems = (summary?.steps ?? []).filter(
		(step) => !step.valid && step.stepId !== "review",
	);

	const handleSubmit = async (event: FormEvent) => {
		event.preventDefault();
		if (loading.isNavigating || loading.isSubmitting) {
			return;
		}
		setFailure(null);
		// Both resolve a boolean and never reject.
		focusAfter(
			navigation.isLastStep
				? await actions.submit()
				: await navigation.goNext(),
		);
	};

	const handleBack = async () => {
		setFailure(null);
		focusAfter(await navigation.goPrevious());
	};

	/** From the review to a step, to change it. */
	const handleEdit = async (stepId: string) => {
		setFailure(null);
		// The review step has a validator of its own, the whole configuration
		// and the checkbox, and a `goTo()` validates the step it leaves. Without
		// `skipValidation` the user could not go and fix what the review found.
		focusAfter(await navigation.goTo(stepId, { skipValidation: true }));
	};

	/** Back to the review. The step that is left is validated, as by Next. */
	const handleReview = async () => {
		setFailure(null);
		focusAfter(await navigation.goTo("review"));
	};

	const handleStartOver = () => {
		setFailure(null);
		setCleared([]);
		actions.reset();
		focusAfter(true);
	};

	const stepState = (stepId: string): StepperItem["state"] => {
		if (stepId === state.currentStepId) {
			return "current";
		}
		// The marks are drawn from the summary of the dry run, not from the
		// statuses. `validateAll({ updateStatuses: true })` would write them
		// into `stepStatuses` (and take them off again once a step is fixed),
		// but here a step is fixed by jumping to it from the review and back,
		// and entering a step that is marked "error" makes it "active": a
		// completed step would come back from its repair as "visited", and
		// the stepper would call it "not started". A dry run changes nothing
		// the wizard has recorded, so it can run after every change. A step
		// the user has not been to yet is not held against them.
		if (
			problems.some((problem) => problem.stepId === stepId) &&
			state.stepStatuses[stepId] !== "pristine"
		) {
			return "attention";
		}
		return state.stepStatuses[stepId] === "completed" ? "done" : "upcoming";
	};

	// `availableSteps` follows the data: the trade-in step is listed as soon
	// as its box is ticked. It is empty until the guards have answered for the
	// first time, so the current step is always listed.
	const items: StepperItem[] = LAPTOP_STEPS.filter(
		(step) =>
			step.id === state.currentStepId ||
			navigation.availableSteps.includes(step.id),
	).map((step) => ({ ...step, state: stepState(step.id) }));

	return (
		<div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
			<Card ref={container} className="gap-6 p-6">
				{state.isCompleted ? (
					// FINDING-17: Back still moves a completed wizard and nothing
					// moves it forward again, so a placed order has no navigation.
					<section className="space-y-4">
						<h2
							{...STEP_HEADING}
							className="text-xl font-semibold outline-none"
						>
							Your laptop is ordered
						</h2>
						<Button type="button" variant="outline" onClick={handleStartOver}>
							Configure another laptop
						</Button>
					</section>
				) : (
					<>
						<Stepper label="Configuration steps" items={items} />
						<form
							aria-label="Configure a laptop"
							aria-busy={loading.isNavigating || loading.isSubmitting}
							noValidate
							onSubmit={handleSubmit}
							className="space-y-5"
						>
							<StepHeading title={titleOf(state.currentStepId)} />
							<FailureBanner message={failure} />
							{cleared.length > 0 && (
								<p role="status" className="rounded-lg bg-muted p-3 text-sm">
									No longer available with what you chose, and cleared:{" "}
									{CHOICE_FIELDS.filter((field) => cleared.includes(field))
										.map((field) => CHOICE_LABELS[field])
										.join(", ")}
									.
								</p>
							)}
							{state.currentStepId === "model" && <ModelStep wizard={wizard} />}
							{state.currentStepId === "specs" && <SpecsStep wizard={wizard} />}
							{state.currentStepId === "accessories" && (
								<AccessoriesStep wizard={wizard} />
							)}
							{state.currentStepId === "trade-in" && (
								<TradeInStep wizard={wizard} />
							)}
							{state.currentStepId === "delivery" && (
								<DeliveryStep wizard={wizard} />
							)}
							{state.currentStepId === "review" && (
								<ReviewStep
									wizard={wizard}
									problems={problems}
									checking={checking}
									onEdit={handleEdit}
								/>
							)}
							<NavigationBar
								wizard={wizard}
								onBack={handleBack}
								onReview={handleReview}
							/>
						</form>
					</>
				)}
			</Card>
			<Card className="gap-4 p-6">
				<aside aria-labelledby={summaryTitleId} className="space-y-4">
					<h2 id={summaryTitleId} className="text-base font-semibold">
						Your laptop
					</h2>
					<ConfigurationDetails data={state.data} />
				</aside>
			</Card>
		</div>
	);
}
