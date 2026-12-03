import type { Walkthrough } from "../../../types";
import {
	initialLoanApplicationData,
	type LoanApplicationData,
	type LoanApplicationOptions,
} from "./types";

// A reset while the bureau is asked for the review step: the navigation
// slice of the fresh first step must not wait for that answer (it did until
// FINDING-18 was fixed: a binding computed one slice at a time).
/** What the first step of a fresh wizard shows. */
const freshNavigation = {
	canGoNext: true,
	canGoPrevious: false,
	isFirstStep: true,
	isLastStep: false,
	availableSteps: ["loan", "employment", "consent", "review"],
};

export const staleNavigationAfterReset: Walkthrough<
	LoanApplicationData,
	LoanApplicationOptions
> = {
	id: "stale-navigation-after-reset",
	title:
		"After a reset the navigation slice does not wait for a bureau nobody asks any more",
	steps: [
		{ do: "fill", data: { amount: 12000, termMonths: "24" } },
		{ do: "next" },
		{ do: "fill", data: { employment: "employed" } },
		{ do: "next" },
		{
			do: "fill",
			data: { employerName: "Analytical Engines Ltd", monthlySalary: 2500 },
		},
		{ do: "next", expect: { step: "consent" } },
		{ do: "fill", data: { creditCheckConsent: true } },
		{ do: "hold", gate: "scoring" },
		// The bureau is asked in the background: for the primary button, and
		// in a binding for `canGoNext`.
		{ do: "next", expect: { step: "review", busy: ["next:review"] } },
		{
			do: "reset",
			expect: {
				step: "loan",
				data: initialLoanApplicationData,
				busy: ["next:review"],
				navigation: freshNavigation,
			},
		},
		{ do: "release", gate: "scoring" },
		// With the answer in, every runner shows the first step as it is.
		{
			expect: {
				step: "loan",
				data: initialLoanApplicationData,
				navigation: freshNavigation,
			},
		},
	],
};
