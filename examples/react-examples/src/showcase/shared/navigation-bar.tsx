import { useWizardLoading, useWizardNavigation } from "@wizardkit/react";
import { Button } from "@/components/ui/button";
import { BusyButton } from "./step-layout";

/**
 * Back and the primary button of a wizard under `<WizardProvider>`. The
 * primary button is the submit button of the form around it, so Enter in a
 * field does the same as a click.
 *
 * Everything is disabled while the wizard works: `isNavigating` during
 * `goNext()` / `goPrevious()`, `isSubmitting` during `submit()`. The machine
 * would refuse a second click anyway; the flags are what tells the user.
 */
export function NavigationBar({
	onBack,
	nextLabel = "Continue",
	submitLabel,
	submittingLabel,
}: {
	onBack: () => void;
	nextLabel?: string;
	/** The primary button on the last step, and while it is working. */
	submitLabel: string;
	submittingLabel: string;
}) {
	const { canGoPrevious, isFirstStep, isLastStep } = useWizardNavigation();
	const { isNavigating, isSubmitting } = useWizardLoading();
	const busy = isNavigating || isSubmitting;

	return (
		<div className="flex items-center justify-between gap-3 border-t pt-4">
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
			<BusyButton
				type="submit"
				disabled={busy}
				busy={isSubmitting}
				busyLabel={submittingLabel}
			>
				{isLastStep ? submitLabel : nextLabel}
			</BusyButton>
		</div>
	);
}
