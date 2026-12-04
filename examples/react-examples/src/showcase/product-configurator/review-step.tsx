import type { StepValidationSummary } from "@wizardkit/core";
import { CircleAlert } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { CheckboxField } from "../shared/form-controls";
import { useFieldOf } from "../shared/use-field";
import { ConfigurationDetails } from "./configuration-details";
import { type LaptopWizard, titleOf } from "./wizard";

/**
 * The review: what `validateAll()` found in the steps before, the whole
 * configuration with a way back to every step, and the confirmation.
 *
 * `problems` are the invalid steps of the summary, in step order. A step
 * can be invalid here although the user completed it: a model chosen later
 * may have cleared its choices, and nobody has been back since.
 */
export function ReviewStep({
	wizard,
	problems,
	checking,
	onEdit,
}: {
	wizard: LaptopWizard;
	problems: StepValidationSummary[];
	checking: boolean;
	/** Opens a step again, from the review. */
	onEdit: (stepId: string) => void;
}) {
	const confirmed = useFieldOf(wizard, "confirmed");
	const [first] = problems;

	return (
		<>
			<div aria-busy={checking}>
				{first ? (
					// Focusable from script: a refused "Place order" moves the focus
					// here when the checkbox is not what is wrong.
					<Alert variant="destructive" tabIndex={-1} className="outline-none">
						<CircleAlert />
						<AlertTitle>
							{problems.length === 1
								? "1 step needs another look"
								: `${problems.length} steps need another look`}
						</AlertTitle>
						<AlertDescription>
							<ul className="list-disc pl-4">
								{problems.map((problem) => (
									<li key={problem.stepId}>
										{titleOf(problem.stepId)}:{" "}
										{Object.values(problem.errors ?? {}).join(", ")}
									</li>
								))}
							</ul>
							<Button
								type="button"
								size="sm"
								disabled={confirmed.disabled}
								onClick={() => onEdit(first.stepId)}
							>
								Go to {titleOf(first.stepId)}
							</Button>
						</AlertDescription>
					</Alert>
				) : (
					<p role="status" className="text-sm text-muted-foreground">
						Everything fits together. Check it once more and place your order.
					</p>
				)}
			</div>
			<ConfigurationDetails
				data={wizard.state.data}
				onEdit={onEdit}
				disabled={confirmed.disabled}
			/>
			<CheckboxField label="The configuration is correct" {...confirmed} />
		</>
	);
}
