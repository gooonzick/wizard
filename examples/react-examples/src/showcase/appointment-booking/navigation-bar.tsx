import { Button } from "@/components/ui/button";
import { BusyButton } from "../shared/step-layout";
import type { BookingNavigation } from "./use-booking-navigation";
import type { BookingWizard } from "./wizard";

const BUSY_LABELS: Record<string, string> = {
	slot: "Loading times…",
	confirm: "Reserving your time…",
};

/**
 * Back and the primary button, which is the submit button of the form.
 *
 * `books` comes from the step id, not from `navigation.isLastStep`: the
 * later steps of this wizard are closed by `enabled` guards until there is
 * an answer for them, and a step whose way forward is closed counts as the
 * last one. On an empty date step the flag is `true`.
 */
export function NavigationBar({
	wizard,
	navigation,
	books,
}: {
	wizard: BookingWizard;
	navigation: BookingNavigation;
	/** The primary button books the appointment instead of moving on. */
	books: boolean;
}) {
	const { isFirstStep, canGoPrevious } = wizard.navigation;
	const { busy, pending, halfEnteredStep } = navigation;
	const working = pending !== null && pending.action !== "back";

	return (
		<div className="flex items-center justify-between gap-3 border-t pt-4">
			{isFirstStep ? (
				<span />
			) : (
				<Button
					type="button"
					variant="outline"
					onClick={navigation.back}
					disabled={busy || !canGoPrevious}
				>
					Back
				</Button>
			)}
			{/* FINDING-21: a step that failed to load has nothing to go on with. */}
			{halfEnteredStep === null && (
				<BusyButton
					type="submit"
					disabled={busy}
					busy={working}
					busyLabel={
						books
							? "Booking…"
							: (BUSY_LABELS[pending?.target ?? ""] ?? "One moment…")
					}
				>
					{books ? "Book appointment" : "Continue"}
				</BusyButton>
			)}
		</div>
	);
}
