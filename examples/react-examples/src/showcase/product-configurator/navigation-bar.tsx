import { Button } from "@/components/ui/button";
import { BusyButton } from "../shared/step-layout";
import type { LaptopWizard } from "./wizard";

/**
 * Back, the primary button (the submit button of the form) and, once the
 * user has been to the review, a shortcut back to it.
 */
export function NavigationBar({
	wizard,
	onBack,
	onReview,
}: {
	wizard: LaptopWizard;
	onBack: () => void;
	/** Jumps to the review step. */
	onReview: () => void;
}) {
	const { canGoPrevious, isFirstStep, isLastStep, visitedSteps } =
		wizard.navigation;
	const { isNavigating, isSubmitting } = wizard.loading;
	const busy = isNavigating || isSubmitting;

	return (
		<div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
			{isFirstStep ? (
				<span />
			) : (
				<Button
					type="button"
					variant="outline"
					onClick={onBack}
					disabled={busy || !canGoPrevious}
				>
					Back
				</Button>
			)}
			<div className="flex flex-wrap gap-2">
				{!isLastStep && visitedSteps.includes("review") && (
					<Button
						type="button"
						variant="outline"
						onClick={onReview}
						disabled={busy}
					>
						Back to review
					</Button>
				)}
				<BusyButton
					type="submit"
					disabled={busy}
					busy={isSubmitting}
					busyLabel="Placing order…"
				>
					{isLastStep ? "Place order" : "Continue"}
				</BusyButton>
			</div>
		</div>
	);
}
