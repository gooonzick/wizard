import { useState } from "react";
import type { BookingWizard } from "./wizard";

type Move = () => Promise<boolean>;

/** What the user asked for and the wizard has not answered yet. */
export interface PendingAction {
	action: "next" | "back" | "book";
	/**
	 * The step the wizard is heading for, if the action goes through. The
	 * binding shows a step once its `onEnter` has ended, and `isNavigating`
	 * does not say where the wizard is going, so the UI remembers it to show
	 * that step's loading state meanwhile.
	 */
	target: string | null;
}

export interface BookingNavigation {
	pending: PendingAction | null;
	/** Something is in flight: nothing may be pressed or typed. */
	busy: boolean;
	next: () => void;
	back: () => void;
	book: () => void;
}

/**
 * The navigation of the booking form: Next, Back and Book. A step that fails
 * to load (its `onEnter` asks the salon) is not entered: the wizard stays on
 * the step before, and the same button tries again.
 *
 * `stepOrder` is the definition's steps in order. The wizard is linear, and
 * the binding has no "which step is next" to ask.
 */
export function useBookingNavigation(
	wizard: BookingWizard,
	stepOrder: string[],
	callbacks: {
		/** An action starts: what the last one reported is stale. */
		onStart: () => void;
		/** An action ended; `moved` is what the wizard answered. */
		onSettled: (moved: boolean) => void;
	},
): BookingNavigation {
	const { navigation, actions, loading, state } = wizard;
	const [pending, setPending] = useState<PendingAction | null>(null);
	const busy = pending !== null || loading.isNavigating || loading.isSubmitting;

	const run = async (action: PendingAction, move: Move) => {
		if (busy) {
			return;
		}
		callbacks.onStart();
		setPending(action);
		// Navigation resolves a boolean and never rejects.
		const moved = await move();
		setPending(null);
		callbacks.onSettled(moved);
	};

	const following = stepOrder[stepOrder.indexOf(state.currentStepId) + 1];

	return {
		pending,
		busy,
		next: () =>
			run({ action: "next", target: following ?? null }, navigation.goNext),
		back: () =>
			run(
				// Back follows the history; its last entry is the current step.
				{ action: "back", target: navigation.stepHistory.at(-2) ?? null },
				navigation.goPrevious,
			),
		book: () => run({ action: "book", target: null }, actions.submit),
	};
}
