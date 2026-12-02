import { type RefObject, useCallback, useEffect, useState } from "react";

/** Put on the heading of a step: where the focus goes when a step is entered. */
export const STEP_HEADING = { tabIndex: -1, "data-step-heading": "" } as const;

const HEADING = "[data-step-heading]";
const INVALID_CONTROL = [
	'input[aria-invalid="true"]',
	'select[aria-invalid="true"]',
	'textarea[aria-invalid="true"]',
	'button[aria-invalid="true"]',
	// A radio group is invalid as a whole; the focus goes to its first choice.
	'[role="radiogroup"][aria-invalid="true"] input',
].join(", ");
const ALERT = '[role="alert"]';

/**
 * Moves the keyboard focus after a navigation, once React has rendered its
 * outcome. Call the returned function with what `goNext()`, `goPrevious()`,
 * `goTo()` or `submit()` resolved:
 *
 * - `true`: the heading of the step the user arrived on;
 * - `false`: the first invalid field, or the error message when the refusal
 *   was not about a field.
 *
 * A screen reader then announces where the user is, and a keyboard user goes
 * on from there. Buttons are disabled while the wizard works, which would
 * otherwise leave the focus on nothing.
 */
export function useNavigationFocus(
	container: RefObject<HTMLElement | null>,
): (moved: boolean) => void {
	const [outcome, setOutcome] = useState<{ moved: boolean } | null>(null);

	useEffect(() => {
		const root = container.current;
		if (outcome === null || root === null) {
			return;
		}
		const target = outcome.moved
			? root.querySelector<HTMLElement>(HEADING)
			: (root.querySelector<HTMLElement>(INVALID_CONTROL) ??
				root.querySelector<HTMLElement>(ALERT));
		target?.focus();
	}, [outcome, container]);

	return useCallback((moved: boolean) => setOutcome({ moved }), []);
}
