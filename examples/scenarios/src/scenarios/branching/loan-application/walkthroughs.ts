import type { KnownIssue, Walkthrough } from "../../../types";
import {
	BUREAU_DOWN,
	type ScoredApplication,
	type SubmittedApplication,
} from "./credit-bureau";
import { staleNavigationAfterReset } from "./stale-navigation";
import {
	initialLoanApplicationData,
	type LoanApplicationData,
	type LoanApplicationOptions,
} from "./types";

type LoanWalkthrough = Walkthrough<LoanApplicationData, LoanApplicationOptions>;
type Steps = LoanWalkthrough["steps"];

// Definition order: loan, employment, employer, business, studies,
// collateral, consent, review, offer, documents, declined.
// "x of y" in the comments below: completed steps of the steps that are not
// skipped, which is what `progress.percentage` is made of.

/** 12,000 over two years: an instalment of 500. */
const smallLoan: Partial<LoanApplicationData> = {
	amount: 12000,
	termMonths: "24",
};
/** 30,000 over five years: an instalment of 500 again, and collateral. */
const largeLoan: Partial<LoanApplicationData> = {
	amount: 30000,
	termMonths: "60",
};
const employer = (monthlySalary: number): Partial<LoanApplicationData> => ({
	employerName: "Analytical Engines Ltd",
	monthlySalary,
});

/** A credit check as the bureau recorded it. */
const scored = (
	overrides: Partial<ScoredApplication> = {},
): ScoredApplication => ({
	amount: 12000,
	termMonths: 24,
	employment: "employed",
	monthlyIncome: 2500,
	yearsTrading: 0,
	guaranteed: false,
	collateralValue: 0,
	decision: "approved",
	...overrides,
});

const submitted = (
	overrides: Partial<SubmittedApplication> = {},
): SubmittedApplication => ({
	amount: 12000,
	termMonths: 24,
	employment: "employed",
	decision: "approved",
	...overrides,
});

/** An employee with the small loan, up to the consent step, box ticked. */
const employedToConsent = (monthlySalary: number): Steps => [
	{ do: "fill", data: smallLoan },
	{ do: "next" },
	{ do: "fill", data: { employment: "employed" } },
	{ do: "next" },
	{ do: "fill", data: employer(monthlySalary) },
	{ do: "next", expect: { step: "consent", progress: 60 } },
	{ do: "fill", data: { creditCheckConsent: true } },
];

const employedApproved: LoanWalkthrough = {
	id: "employed-approved",
	title: "An employee is approved: Next waits for the credit bureau",
	steps: [
		{
			expect: {
				step: "loan",
				completed: false,
				isLastStep: false,
				progress: 0,
				// No employment, no large amount, no decision: seven steps closed.
				statuses: {
					loan: "active",
					employment: "pristine",
					employer: "skipped",
					business: "skipped",
					studies: "skipped",
					collateral: "skipped",
					consent: "pristine",
					review: "pristine",
					offer: "skipped",
					documents: "skipped",
					declined: "skipped",
				},
				visibleFields: ["amount", "termMonths"],
				fixture: { scored: [], submitted: [], waiting: [] },
				navigation: {
					canGoNext: true,
					isFirstStep: true,
					isLastStep: false,
					availableSteps: ["loan", "employment", "consent", "review"],
				},
			},
		},
		{ do: "fill", data: smallLoan },
		{
			do: "next",
			expect: {
				step: "employment",
				progress: 25,
				// Nothing chosen yet, but the catch-all branch keeps a next step.
				isLastStep: false,
				visibleFields: ["employment"],
			},
		},
		{
			do: "fill",
			data: { employment: "employed" },
			expect: {
				statuses: { employer: "skipped" },
				progress: 25,
				navigation: {
					availableSteps: [
						"loan",
						"employment",
						"employer",
						"consent",
						"review",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "employer",
				// The employee branch opened: 2 of 5.
				progress: 40,
				statuses: {
					employment: "completed",
					employer: "active",
					business: "skipped",
					studies: "skipped",
					collateral: "skipped",
				},
				visibleFields: ["employerName", "monthlySalary"],
			},
		},
		{ do: "fill", data: employer(2500) },
		{
			do: "next",
			expect: {
				// A small loan needs no collateral.
				step: "consent",
				progress: 60,
				isLastStep: false,
				visibleFields: ["creditCheckConsent"],
				history: ["loan", "employment", "employer", "consent"],
				fixture: { scored: [] },
			},
		},
		{ do: "fill", data: { creditCheckConsent: true } },
		// The bureau takes its time from here on.
		{ do: "hold", gate: "scoring" },
		{
			do: "next",
			expect: {
				step: "review",
				progress: 80,
				// Nobody has pressed Next on this step, and the bureau is being
				// asked already: the wizard resolves the next step as soon as the
				// step is shown, for `isLastStep` and `canGoNext`.
				busy: ["next:review"],
				fixture: { scored: [], waiting: ["scoring"] },
				// The synchronous flag cannot wait for the answer: not the last
				// step, the button reads "Next".
				isLastStep: false,
				statuses: {
					consent: "completed",
					review: "active",
					offer: "skipped",
					documents: "skipped",
					declined: "skipped",
				},
				visibleFields: [],
				// What a binding shows until the answer is in.
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{
			do: "next",
			pending: "go",
			expect: {
				step: "review",
				busy: ["go", "next:review"],
				fixture: { scored: [], waiting: ["scoring"] },
				isBusy: true,
				loading: { isNavigating: true, isSubmitting: false },
			},
		},
		{ do: "release", gate: "scoring" },
		{
			do: "await",
			pending: "go",
			expect: {
				step: "offer",
				banner: null,
				// The offer opened: 5 of 6.
				progress: 83,
				isLastStep: true,
				statuses: {
					review: "completed",
					offer: "active",
					documents: "skipped",
					declined: "skipped",
				},
				visibleFields: ["acceptOffer"],
				// One credit check, although the bureau was asked several times.
				fixture: { scored: [scored()], waiting: [] },
				history: [
					"loan",
					"employment",
					"employer",
					"consent",
					"review",
					"offer",
				],
				events: ["leave:review", "enter:offer"],
				isBusy: false,
				loading: { isNavigating: false },
				navigation: {
					canGoNext: false,
					canGoPrevious: true,
					isLastStep: true,
					availableSteps: [
						"loan",
						"employment",
						"employer",
						"consent",
						"review",
						"offer",
					],
				},
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "offer",
				completed: false,
				errors: { acceptOffer: "Accept the offer to take the loan" },
				fixture: { submitted: [] },
			},
		},
		{ do: "fill", data: { acceptOffer: true } },
		{
			do: "next",
			expect: {
				step: "offer",
				completed: true,
				progress: 100,
				banner: null,
				statuses: {
					loan: "completed",
					employment: "completed",
					employer: "completed",
					business: "skipped",
					studies: "skipped",
					collateral: "skipped",
					consent: "completed",
					review: "completed",
					offer: "completed",
					documents: "skipped",
					declined: "skipped",
				},
				fixture: { scored: [scored()], submitted: [submitted()] },
				events: ["complete"],
			},
		},
	],
};

const selfEmployedReview = scored({
	employment: "self-employed",
	monthlyIncome: 4000,
	yearsTrading: 1,
	decision: "review",
});

const selfEmployedManualReview: LoanWalkthrough = {
	id: "self-employed-manual-review",
	title: "A young business goes to manual review and sends a document",
	steps: [
		{ do: "fill", data: smallLoan },
		{ do: "next" },
		{ do: "fill", data: { employment: "self-employed" } },
		{
			do: "next",
			expect: {
				step: "business",
				progress: 40,
				statuses: {
					employer: "skipped",
					business: "active",
					studies: "skipped",
				},
				visibleFields: ["businessName", "yearsTrading", "monthlyProfit"],
			},
		},
		{
			do: "fill",
			data: {
				businessName: "Lovelace Consulting",
				yearsTrading: 1,
				monthlyProfit: 4000,
			},
		},
		{ do: "next", expect: { step: "consent", progress: 60 } },
		{ do: "fill", data: { creditCheckConsent: true } },
		{
			do: "next",
			expect: {
				step: "review",
				progress: 80,
				// The machine's flag and what a binding derives, side by side: the
				// first never waits, the second has asked the bureau.
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
				// Asked when the step was shown, before anybody pressed Next.
				fixture: { scored: [selfEmployedReview] },
			},
		},
		{
			do: "next",
			expect: {
				step: "documents",
				progress: 83,
				isLastStep: true,
				statuses: {
					offer: "skipped",
					documents: "active",
					declined: "skipped",
				},
				visibleFields: ["documentType", "documentReference"],
				options: { documentType: ["tax-return", "bank-statement"] },
				fixture: { scored: [selfEmployedReview] },
				navigation: {
					isLastStep: true,
					canGoNext: false,
					availableSteps: [
						"loan",
						"employment",
						"business",
						"consent",
						"review",
						"documents",
					],
				},
			},
		},
		{
			// Back from an outcome follows the history.
			do: "previous",
			expect: {
				step: "review",
				statuses: { review: "completed", documents: "visited" },
				progress: 83,
				isLastStep: false,
				history: ["loan", "employment", "business", "consent", "review"],
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{
			do: "next",
			expect: {
				step: "documents",
				// The bureau answered from memory: still one credit check.
				fixture: { scored: [selfEmployedReview] },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					documentType: "Choose the document you will send",
					documentReference: "Enter the reference of the document",
				},
				statuses: { documents: "error" },
			},
		},
		{
			do: "fill",
			data: { documentType: "tax-return", documentReference: "TR-2025-0042" },
		},
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: {
					submitted: [
						submitted({ employment: "self-employed", decision: "review" }),
					],
				},
			},
		},
	],
};

const studentDeclined = scored({
	amount: 3000,
	termMonths: 12,
	employment: "student",
	monthlyIncome: 500,
	decision: "declined",
});
const studentGuaranteed = scored({
	amount: 3000,
	termMonths: 12,
	employment: "student",
	monthlyIncome: 1000,
	guaranteed: true,
	decision: "approved",
});

const studentDeclinedThenApproved: LoanWalkthrough = {
	id: "student-declined-then-approved",
	title:
		"A student is declined, goes back, corrects the income and names a guarantor",
	steps: [
		// 3,000 over a year: an instalment of 250.
		{ do: "fill", data: { amount: 3000, termMonths: "12" } },
		{ do: "next" },
		{ do: "fill", data: { employment: "student" } },
		{
			do: "next",
			expect: {
				step: "studies",
				progress: 40,
				statuses: {
					employer: "skipped",
					business: "skipped",
					studies: "active",
				},
				visibleFields: ["university", "monthlyAllowance", "hasGuarantor"],
			},
		},
		{
			do: "fill",
			data: { university: "University of London", monthlyAllowance: 500 },
		},
		{ do: "next", expect: { step: "consent" } },
		{ do: "fill", data: { creditCheckConsent: true } },
		{
			do: "next",
			expect: { step: "review", fixture: { scored: [studentDeclined] } },
		},
		{
			do: "next",
			expect: {
				step: "declined",
				progress: 83,
				isLastStep: true,
				statuses: {
					offer: "skipped",
					documents: "skipped",
					declined: "active",
				},
				visibleFields: [],
				history: [
					"loan",
					"employment",
					"studies",
					"consent",
					"review",
					"declined",
				],
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{ do: "previous", expect: { step: "review" } },
		{ do: "previous", expect: { step: "consent" } },
		{
			do: "previous",
			expect: {
				step: "studies",
				// The decision still stands for the application as it is.
				statuses: { declined: "visited" },
				history: ["loan", "employment", "studies"],
			},
		},
		{
			do: "fill",
			data: { monthlyAllowance: 1000, hasGuarantor: true },
			expect: {
				visibleFields: [
					"university",
					"monthlyAllowance",
					"hasGuarantor",
					"guarantorName",
				],
				statuses: { declined: "visited" },
			},
		},
		{ do: "fill", data: { guarantorName: "Ada Lovelace" } },
		{
			do: "next",
			expect: {
				step: "consent",
				// Another application: the old decision does not apply to it, and
				// no outcome step is open. Every open step is completed: 5 of 5.
				statuses: {
					studies: "completed",
					consent: "completed",
					review: "completed",
					offer: "skipped",
					documents: "skipped",
					declined: "skipped",
				},
				progress: 100,
				completed: false,
				data: { creditCheckConsent: true },
				fixture: { scored: [studentDeclined] },
			},
		},
		{
			do: "next",
			expect: {
				step: "review",
				// A second credit check, for the changed application.
				fixture: { scored: [studentDeclined, studentGuaranteed] },
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{
			do: "next",
			expect: {
				step: "offer",
				statuses: {
					offer: "active",
					documents: "skipped",
					declined: "skipped",
				},
				progress: 83,
				history: [
					"loan",
					"employment",
					"studies",
					"consent",
					"review",
					"offer",
				],
				visited: [
					"loan",
					"employment",
					"studies",
					"consent",
					"review",
					"declined",
					"offer",
				],
			},
		},
		{ do: "fill", data: { acceptOffer: true } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: {
					scored: [studentDeclined, studentGuaranteed],
					submitted: [
						submitted({
							amount: 3000,
							termMonths: 12,
							employment: "student",
							decision: "approved",
						}),
					],
				},
			},
		},
	],
};

const underSecured = scored({
	amount: 30000,
	termMonths: 60,
	collateralValue: 10000,
	decision: "review",
});
const secured = scored({
	amount: 30000,
	termMonths: 60,
	collateralValue: 40000,
	decision: "approved",
});

const largeLoanCollateral: LoanWalkthrough = {
	id: "large-loan-collateral",
	title:
		"A large loan asks for collateral; the application is sent exactly once",
	steps: [
		{
			do: "fill",
			data: largeLoan,
			expect: {
				statuses: { collateral: "skipped" },
				progress: 0,
				navigation: {
					availableSteps: [
						"loan",
						"employment",
						"collateral",
						"consent",
						"review",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "employment",
				// The collateral step opened: 1 of 5.
				statuses: { collateral: "pristine" },
				progress: 20,
			},
		},
		{ do: "fill", data: { employment: "employed" } },
		{ do: "next", expect: { step: "employer", progress: 33 } },
		{ do: "fill", data: employer(2500) },
		{
			do: "next",
			expect: {
				step: "collateral",
				progress: 50,
				visibleFields: ["collateralType", "collateralValue"],
				history: ["loan", "employment", "employer", "collateral"],
			},
		},
		{ do: "fill", data: { collateralType: "vehicle", collateralValue: 10000 } },
		{ do: "next", expect: { step: "consent", progress: 67 } },
		{ do: "fill", data: { creditCheckConsent: true } },
		{
			do: "next",
			expect: {
				step: "review",
				progress: 83,
				fixture: { scored: [underSecured] },
			},
		},
		{
			do: "next",
			expect: {
				// Collateral worth less than the loan: a second look.
				step: "documents",
				// 6 of 7.
				progress: 86,
				options: { documentType: ["payslip", "bank-statement"] },
			},
		},
		{ do: "previous", expect: { step: "review" } },
		{ do: "previous", expect: { step: "consent" } },
		{
			do: "previous",
			expect: {
				step: "collateral",
				statuses: { collateral: "completed", documents: "visited" },
			},
		},
		{
			do: "fill",
			data: { collateralType: "property", collateralValue: 40000 },
		},
		{
			do: "next",
			expect: {
				step: "consent",
				statuses: { documents: "skipped", offer: "skipped" },
				progress: 100,
			},
		},
		{
			do: "next",
			expect: { step: "review", fixture: { scored: [underSecured, secured] } },
		},
		{
			do: "next",
			expect: {
				step: "offer",
				progress: 86,
				statuses: { offer: "active", documents: "skipped" },
			},
		},
		{ do: "fill", data: { acceptOffer: true } },
		// Sending the application takes a moment.
		{ do: "hold", gate: "submit" },
		{
			do: "next",
			pending: "send",
			expect: {
				step: "offer",
				completed: false,
				busy: ["send", "onComplete"],
				fixture: { submitted: [], waiting: ["submit"] },
				isBusy: true,
				// The last step submits: another flag than a navigation.
				loading: { isSubmitting: true, isNavigating: false },
			},
		},
		{
			// A second click on Finish is refused and sends nothing.
			do: "next",
			refused: true,
			expect: {
				step: "offer",
				completed: false,
				banner: null,
				busy: ["send", "onComplete"],
				fixture: { submitted: [] },
				loading: { isSubmitting: true },
			},
		},
		{ do: "release", gate: "submit" },
		{
			do: "await",
			pending: "send",
			expect: {
				step: "offer",
				completed: true,
				progress: 100,
				banner: null,
				fixture: {
					submitted: [submitted({ amount: 30000, termMonths: 60 })],
				},
				statuses: { collateral: "completed", offer: "completed" },
				loading: { isSubmitting: false },
			},
		},
	],
};

const largeSecured = scored({
	amount: 30000,
	termMonths: 60,
	collateralValue: 45000,
	decision: "approved",
});

const amountRaisedAfterApproval: LoanWalkthrough = {
	id: "amount-raised-after-approval",
	title:
		"Raising the amount on an approved application opens the collateral step and asks the bureau again",
	steps: [
		...employedToConsent(2500),
		{ do: "next", expect: { step: "review" } },
		{
			do: "next",
			expect: { step: "offer", progress: 83, fixture: { scored: [scored()] } },
		},
		{
			// goTo validates the step it leaves.
			do: "goTo",
			step: "loan",
			refused: true,
			expect: {
				step: "offer",
				errors: { acceptOffer: "Accept the offer to take the loan" },
				statuses: { offer: "error" },
				banner: null,
			},
		},
		{
			do: "goTo",
			step: "loan",
			options: { skipValidation: true },
			expect: {
				step: "loan",
				errors: [],
				statuses: { loan: "completed", offer: "visited" },
				progress: 83,
				history: [
					"loan",
					"employment",
					"employer",
					"consent",
					"review",
					"offer",
					"loan",
				],
			},
		},
		{
			do: "fill",
			data: largeLoan,
			expect: {
				statuses: { collateral: "skipped", offer: "visited" },
				progress: 83,
				navigation: {
					// The approval was for another amount: no offer any more.
					availableSteps: [
						"loan",
						"employment",
						"employer",
						"collateral",
						"consent",
						"review",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "employment",
				// 5 of 6: the collateral step is the one that is not done.
				statuses: {
					employment: "completed",
					collateral: "pristine",
					offer: "skipped",
				},
				progress: 83,
			},
		},
		{ do: "next", expect: { step: "employer", progress: 83 } },
		{
			do: "next",
			expect: {
				step: "collateral",
				statuses: { collateral: "active" },
				progress: 83,
			},
		},
		{
			do: "fill",
			data: { collateralType: "property", collateralValue: 45000 },
		},
		{ do: "next", expect: { step: "consent", progress: 100 } },
		{
			do: "next",
			expect: {
				step: "review",
				fixture: { scored: [scored(), largeSecured] },
			},
		},
		{
			do: "next",
			expect: {
				step: "offer",
				progress: 86,
				// The box was never ticked for the first offer.
				data: { acceptOffer: false },
				history: [
					"loan",
					"employment",
					"employer",
					"consent",
					"review",
					"offer",
					"loan",
					"employment",
					"employer",
					"collateral",
					"consent",
					"review",
					"offer",
				],
			},
		},
		{ do: "fill", data: { acceptOffer: true } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: {
					submitted: [submitted({ amount: 30000, termMonths: 60 })],
				},
			},
		},
	],
};

const selfEmployedApproved = scored({
	employment: "self-employed",
	monthlyIncome: 2500,
	yearsTrading: 5,
	decision: "approved",
});

const switchEmployment: LoanWalkthrough = {
	id: "switch-employment",
	title:
		"Going back from the offer and switching to self-employed closes the employee branch",
	steps: [
		...employedToConsent(2500),
		{ do: "next", expect: { step: "review" } },
		{ do: "next", expect: { step: "offer" } },
		{ do: "previous", expect: { step: "review" } },
		{ do: "previous", expect: { step: "consent" } },
		{ do: "previous", expect: { step: "employer" } },
		{
			do: "previous",
			expect: {
				step: "employment",
				statuses: { employer: "completed", offer: "visited" },
				history: ["loan", "employment"],
			},
		},
		{
			do: "fill",
			data: { employment: "self-employed" },
			expect: {
				statuses: { employer: "completed", business: "skipped" },
				progress: 83,
				navigation: {
					availableSteps: [
						"loan",
						"employment",
						"business",
						"consent",
						"review",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "business",
				// 4 of 5: the completed employee step and the offer are closed.
				statuses: {
					employer: "skipped",
					business: "active",
					consent: "completed",
					review: "completed",
					offer: "skipped",
				},
				progress: 80,
				history: ["loan", "employment", "business"],
			},
		},
		{
			do: "fill",
			data: {
				businessName: "Lovelace Consulting",
				yearsTrading: 5,
				monthlyProfit: 2500,
			},
		},
		{ do: "next", expect: { step: "consent", progress: 100 } },
		{
			do: "next",
			expect: {
				step: "review",
				fixture: { scored: [scored(), selfEmployedApproved] },
			},
		},
		{
			do: "next",
			expect: {
				step: "offer",
				progress: 83,
				// The answers of the abandoned branch are kept, but they are no
				// part of the application any more.
				data: { employerName: "Analytical Engines Ltd", monthlySalary: 2500 },
				visited: [
					"loan",
					"employment",
					"employer",
					"consent",
					"review",
					"offer",
					"business",
				],
			},
		},
		{ do: "fill", data: { acceptOffer: true } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				statuses: { employer: "skipped", business: "completed" },
				fixture: {
					submitted: [submitted({ employment: "self-employed" })],
				},
			},
		},
	],
};

const bureauOutage: LoanWalkthrough = {
	id: "bureau-outage",
	title: "The credit bureau is down, then answers the second attempt",
	options: { bureauDown: true },
	steps: [
		{
			expect: {
				step: "loan",
				banner: null,
				fixture: { scored: [], waiting: ["bureau-recovery"] },
			},
		},
		...employedToConsent(2500),
		{
			do: "next",
			expect: {
				step: "review",
				progress: 80,
				statuses: { review: "active" },
				// The move went through, and the outage shows at once: the wizard
				// has already tried to resolve the next step.
				banner: BUREAU_DOWN,
				isLastStep: false,
				fixture: { scored: [] },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				banner: BUREAU_DOWN,
				errors: [],
				statuses: { review: "active", offer: "skipped" },
				progress: 80,
				fixture: { scored: [] },
				history: ["loan", "employment", "employer", "consent", "review"],
				isBusy: false,
				loading: { isNavigating: false },
			},
		},
		{
			// Still down.
			do: "next",
			refused: true,
			expect: { step: "review", banner: BUREAU_DOWN, fixture: { scored: [] } },
		},
		{
			do: "release",
			gate: "bureau-recovery",
			expect: { step: "review", fixture: { scored: [], waiting: [] } },
		},
		{
			do: "next",
			expect: {
				step: "offer",
				banner: null,
				progress: 83,
				statuses: { review: "completed", offer: "active" },
				fixture: { scored: [scored()] },
				events: ["leave:review", "enter:offer"],
			},
		},
		{ do: "fill", data: { acceptOffer: true } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: { submitted: [submitted()] },
			},
		},
	],
};

const doubleClickWhileScoring: LoanWalkthrough = {
	id: "double-click-while-scoring",
	title: "While the bureau is asked, every other move is refused",
	steps: [
		...employedToConsent(2500),
		{ do: "hold", gate: "scoring" },
		{ do: "next", expect: { step: "review", busy: ["next:review"] } },
		{
			do: "next",
			pending: "go",
			expect: { step: "review", busy: ["go", "next:review"], isBusy: true },
		},
		{
			// The double click: refused at once, and it tells nobody why.
			do: "next",
			refused: true,
			expect: {
				step: "review",
				banner: null,
				errors: [],
				busy: ["go", "next:review"],
				fixture: { scored: [] },
				loading: { isNavigating: true },
			},
		},
		{
			do: "previous",
			refused: true,
			expect: {
				step: "review",
				banner: null,
				busy: ["go", "next:review"],
				history: ["loan", "employment", "employer", "consent", "review"],
			},
		},
		{
			do: "goTo",
			step: "loan",
			options: { skipValidation: true },
			refused: true,
			expect: { step: "review", banner: null, busy: ["go", "next:review"] },
		},
		{ do: "release", gate: "scoring" },
		{
			do: "await",
			pending: "go",
			expect: {
				step: "offer",
				banner: null,
				fixture: { scored: [scored()] },
				history: [
					"loan",
					"employment",
					"employer",
					"consent",
					"review",
					"offer",
				],
				loading: { isNavigating: false },
			},
		},
	],
};

// FINDING-3. A reset supersedes the navigation that waits for the bureau.
// The machine lets the abandoned call resolve; a binding must report it as a
// move that was not made, and reports `true`.
const supersededReportedAsMoved: KnownIssue = {
	finding:
		"FINDING-3: a binding's navigation resolves true after a reset superseded it",
	environments: ["dom"],
	observed: { result: "ok" },
};

const resetWhileScoring: LoanWalkthrough = {
	id: "reset-while-scoring",
	title: "A reset while the bureau is asked drops the navigation",
	steps: [
		...employedToConsent(2500),
		{ do: "hold", gate: "scoring" },
		{ do: "next", expect: { step: "review", busy: ["next:review"] } },
		{
			do: "next",
			pending: "go",
			expect: { step: "review", busy: ["go", "next:review"] },
		},
		{
			do: "reset",
			expect: {
				step: "loan",
				banner: null,
				progress: 0,
				data: initialLoanApplicationData,
				// The question is still open, and so is the call that asked it.
				busy: ["go", "next:review"],
				fixture: { scored: [], waiting: ["scoring"] },
				loading: { isNavigating: false },
			},
		},
		{ do: "release", gate: "scoring" },
		{
			do: "await",
			pending: "go",
			dropped: true,
			expect: {
				step: "loan",
				completed: false,
				banner: null,
				data: initialLoanApplicationData,
				statuses: {
					loan: "active",
					employment: "pristine",
					review: "pristine",
					offer: "skipped",
				},
				progress: 0,
				// The bureau answered a question nobody waits for any more.
				fixture: { scored: [scored()], waiting: [] },
				history: ["loan"],
				navigation: {
					canGoPrevious: false,
					isFirstStep: true,
					availableSteps: ["loan", "employment", "consent", "review"],
				},
			},
			knownIssue: supersededReportedAsMoved,
		},
		// The wizard works as before.
		{ do: "fill", data: smallLoan },
		{ do: "next", expect: { step: "employment", progress: 25 } },
	],
};

const reviewWithoutConsent: LoanWalkthrough = {
	id: "review-without-consent",
	title:
		"A jump past the consent step: no credit check, and Next leads back to the consent",
	steps: [
		{ do: "fill", data: smallLoan },
		{ do: "next" },
		{ do: "fill", data: { employment: "employed" } },
		{ do: "next" },
		{ do: "fill", data: employer(2500) },
		{ do: "next", expect: { step: "consent" } },
		{
			// No decision, no offer: its guard says no.
			do: "goTo",
			step: "offer",
			options: { skipValidation: true },
			refused: true,
			expect: {
				step: "consent",
				banner: 'Step "offer" is not enabled',
				errors: [],
				events: ["error:WizardNavigationError"],
			},
		},
		{
			do: "goTo",
			step: "review",
			options: { skipValidation: true },
			expect: {
				step: "review",
				banner: null,
				statuses: { consent: "visited", review: "active" },
				// 3 of 5.
				progress: 60,
				// The resolver answers at once here, without the bureau: the next
				// step is the consent.
				isLastStep: false,
				navigation: { isLastStep: false, canGoNext: true },
				fixture: { scored: [] },
				history: ["loan", "employment", "employer", "consent", "review"],
			},
		},
		{
			do: "next",
			expect: {
				step: "consent",
				statuses: { consent: "active", review: "completed" },
				progress: 80,
				fixture: { scored: [] },
				history: [
					"loan",
					"employment",
					"employer",
					"consent",
					"review",
					"consent",
				],
				events: ["leave:review", "enter:consent"],
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "consent",
				errors: {
					creditCheckConsent: "Agree to the credit check to continue",
				},
				fixture: { scored: [] },
			},
		},
		{ do: "fill", data: { creditCheckConsent: true } },
		{
			do: "next",
			expect: {
				step: "review",
				statuses: { consent: "completed", review: "completed" },
				progress: 100,
				fixture: { scored: [scored()] },
				history: [
					"loan",
					"employment",
					"employer",
					"consent",
					"review",
					"consent",
					"review",
				],
			},
		},
		// Back walks the detour, entry by entry.
		{ do: "previous", expect: { step: "consent" } },
		{ do: "previous", expect: { step: "review" } },
		{
			do: "previous",
			expect: {
				step: "consent",
				history: ["loan", "employment", "employer", "consent"],
			},
		},
		{ do: "previous", expect: { step: "employer" } },
		{ do: "next", expect: { step: "consent" } },
		{ do: "next", expect: { step: "review" } },
		{
			do: "next",
			expect: {
				step: "offer",
				progress: 83,
				fixture: { scored: [scored()] },
				history: [
					"loan",
					"employment",
					"employer",
					"consent",
					"review",
					"offer",
				],
			},
		},
	],
};

const validationFailures: LoanWalkthrough = {
	id: "validation-failures",
	title: "Every step refuses invalid data and names the fields",
	steps: [
		{
			do: "next",
			refused: true,
			expect: {
				step: "loan",
				errors: {
					amount: "Enter an amount between 1,000 and 50,000",
					termMonths: "Choose a term",
				},
				statuses: { loan: "error" },
				banner: null,
			},
		},
		{ do: "fill", data: { amount: 60000, termMonths: "60" } },
		{ do: "next", refused: true, expect: { errors: ["amount"] } },
		{ do: "fill", data: { amount: 30000 } },
		{ do: "next", expect: { step: "employment", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "employment",
				errors: { employment: "Choose your employment status" },
				isLastStep: false,
			},
		},
		{ do: "fill", data: { employment: "employed" } },
		{ do: "next", expect: { step: "employer" } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					employerName: "Enter your employer's name",
					monthlySalary: "Enter your monthly salary after tax",
				},
			},
		},
		{ do: "previous", expect: { step: "employment" } },
		{ do: "fill", data: { employment: "self-employed" } },
		{
			do: "next",
			expect: { step: "business", statuses: { employer: "skipped" } },
		},
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					businessName: "Enter the name of your business",
					yearsTrading: "Enter how many years the business has been trading",
					monthlyProfit: "Enter your average monthly profit",
				},
			},
		},
		{ do: "previous", expect: { step: "employment" } },
		{ do: "fill", data: { employment: "student" } },
		{
			do: "next",
			expect: { step: "studies", statuses: { business: "skipped" } },
		},
		{ do: "fill", data: { hasGuarantor: true } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					university: "Enter your university",
					monthlyAllowance: "Enter what you have to live on each month",
					guarantorName: "Enter the guarantor's name",
				},
				statuses: { studies: "error" },
			},
		},
		{
			do: "fill",
			data: {
				university: "University of London",
				monthlyAllowance: 900,
				hasGuarantor: false,
			},
		},
		{ do: "next", expect: { step: "collateral", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					collateralType: "Choose what secures the loan",
					collateralValue: "Enter what the collateral is worth",
				},
			},
		},
		{ do: "fill", data: { collateralType: "savings", collateralValue: 30000 } },
		{ do: "next", expect: { step: "consent" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "consent",
				errors: {
					creditCheckConsent: "Agree to the credit check to continue",
				},
				statuses: { consent: "error" },
				fixture: { scored: [] },
			},
		},
	],
};

export const loanApplicationWalkthroughs: LoanWalkthrough[] = [
	employedApproved,
	selfEmployedManualReview,
	studentDeclinedThenApproved,
	largeLoanCollateral,
	amountRaisedAfterApproval,
	switchEmployment,
	bureauOutage,
	doubleClickWhileScoring,
	resetWhileScoring,
	staleNavigationAfterReset,
	reviewWithoutConsent,
	validationFailures,
];
