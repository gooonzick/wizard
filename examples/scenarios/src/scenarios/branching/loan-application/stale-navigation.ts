import type { KnownIssue, Walkthrough } from "../../../types";
import {
	initialLoanApplicationData,
	type LoanApplicationData,
	type LoanApplicationOptions,
} from "./types";

// FINDING-18. `WizardStateManager` derives the navigation slice with one
// computation at a time. While the computation of the review step waits for
// the bureau, nothing newer is computed: after a reset the slice still shows
// what the step before had. The bug is in `@wizardkit/state`, so the marker
// names the bindings. The vanilla reference runner derives the slice itself,
// starts a computation on every change and lets the latest win: it must pass.
const staleNavigationSlice: KnownIssue = {
	finding:
		"FINDING-18: the navigation slice waits for a computation of a step the wizard has left",
	runners: ["bindings"],
	observed: {
		// Both are what the consent step had.
		"navigation.canGoPrevious": true,
		"navigation.availableSteps": [
			"loan",
			"employment",
			"employer",
			"consent",
			"review",
		],
	},
};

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
			knownIssue: staleNavigationSlice,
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
