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
	/**
	 * FINDING-21: the step the wizard is on although its `onEnter` failed.
	 * What the hook was to load is not there, and only leaving and coming
	 * back runs it again.
	 */
	halfEnteredStep: string | null;
	next: () => void;
	back: () => void;
	book: () => void;
	/** Runs the `onEnter` of the time step again. */
	reloadTimes: () => void;
	/** From a reservation that failed back to the list of free times. */
	chooseAnotherTime: () => void;
}

/**
 * The navigation of the booking form: Next, Back and Book, plus the two ways
 * out of a step that failed to load.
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
	const [halfEnteredStep, setHalfEnteredStep] = useState<string | null>(null);
	const busy = pending !== null || loading.isNavigating || loading.isSubmitting;

	// The step the machine is on right now. `state.currentStepId` is the step
	// of the last render, which an `await` in a handler outlives.
	const stepNow = (): string => actions.serialize().currentStepId;

	/** Runs the moves one after another and stops at the first refusal. */
	const run = async (action: PendingAction, ...moves: Move[]) => {
		if (busy) {
			return;
		}
		callbacks.onStart();
		setPending(action);
		setHalfEnteredStep(null);

		let moved = true;
		let from = stepNow();
		for (const move of moves) {
			from = stepNow();
			// Navigation resolves a boolean and never rejects.
			moved = await move();
			if (!moved) {
				break;
			}
		}

		// FINDING-21: a move that failed in the `onEnter` of its target is
		// answered with `false`, and the wizard is on the target all the same.
		const arrived = stepNow();
		setHalfEnteredStep(!moved && arrived !== from ? arrived : null);
		setPending(null);
		callbacks.onSettled(moved);
	};

	const following = stepOrder[stepOrder.indexOf(state.currentStepId) + 1];

	const toTimes: PendingAction = { action: "next", target: "slot" };

	return {
		pending,
		busy,
		halfEnteredStep,
		next: () =>
			run({ action: "next", target: following ?? null }, navigation.goNext),
		back: () =>
			run(
				// Back follows the history; its last entry is the current step.
				{ action: "back", target: navigation.stepHistory.at(-2) ?? null },
				navigation.goPrevious,
			),
		book: () => run({ action: "book", target: null }, actions.submit),
		reloadTimes: () => run(toTimes, navigation.goPrevious, navigation.goNext),
		chooseAnotherTime: () =>
			run(toTimes, navigation.goPrevious, navigation.goPrevious),
	};
}
