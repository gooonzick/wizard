import type { Walkthrough, WalkthroughStep } from "../../../types";
import {
	DECLINED_ERROR,
	NOT_CONFIRMED_ERROR,
	noAcquirerError,
	WRONG_CODE,
	WRONG_CODE_ERROR,
} from "./payment-gateway";
import {
	initialPaymentData,
	type PaymentData,
	type PaymentOptions,
} from "./types";

type PaymentWalkthrough = Walkthrough<PaymentData, PaymentOptions>;
type PaymentStep = WalkthroughStep<PaymentData>;

const invoice: Partial<PaymentData> = {
	amount: 120,
	reference: "Invoice 2027-014",
};
// `method` first: the card fields are rendered once it is chosen.
const visa: Partial<PaymentData> = {
	method: "card",
	cardNetwork: "visa",
	cardNumber: "4242 4242 4242 4242",
};
const amex: Partial<PaymentData> = {
	method: "card",
	cardNetwork: "amex",
	cardNumber: "3782 822463 10005",
};
const bankTransfer: Partial<PaymentData> = {
	method: "bank-transfer",
	iban: "DE89 3704 0044 0532 0130 00",
};
const CODE = "246810";

const VISA_TOKEN = "visa •••• 4242";
const AMEX_TOKEN = "amex •••• 0005";
const NO_ACQUIRER = noAcquirerError("amex");
const ALREADY_COMPLETED = "Wizard is already completed";

const paid = (method: PaymentData["method"], amount = 120) => ({
	amount,
	reference: invoice.reference,
	method,
});

/** To the method step, a Visa card typed. */
const untilCardIsTyped: PaymentStep[] = [
	{ do: "fill", data: invoice },
	{ do: "next" },
	{ do: "fill", data: visa },
];
/** To the review step by card: confirmed with the bank, payment authorised. */
const untilCardPaymentIsAuthorised: PaymentStep[] = [
	...untilCardIsTyped,
	{ do: "next" },
	{ do: "fill", data: { confirmationCode: CODE } },
	{ do: "next" },
	{ do: "fill", data: { authorise: true } },
];

const cardWithConfirmation: PaymentWalkthrough = {
	id: "card-with-confirmation",
	title: "A card payment that the bank wants confirmed",
	steps: [
		{
			expect: {
				step: "amount",
				completed: false,
				isLastStep: false,
				progress: 0,
				statuses: {
					amount: "active",
					method: "pristine",
					confirmation: "skipped",
					review: "pristine",
				},
				visibleFields: ["amount", "reference"],
				fixture: {
					tokenised: [],
					confirmed: [],
					captureAttempts: 0,
					captured: [],
				},
			},
		},
		{ do: "fill", data: invoice },
		{
			do: "next",
			expect: {
				step: "method",
				progress: 33,
				isLastStep: false,
				visibleFields: ["method"],
			},
		},
		{
			do: "fill",
			data: visa,
			expect: {
				visibleFields: ["method", "cardNetwork", "cardNumber"],
				// The resolver knows where this leads before Next is pressed.
				isLastStep: false,
				navigation: { canGoNext: true, isLastStep: false },
			},
		},
		{
			do: "next",
			expect: {
				step: "confirmation",
				banner: null,
				// The confirmation step opened: 2 of 4.
				progress: 50,
				statuses: { method: "completed", confirmation: "active" },
				fixture: { tokenised: [VISA_TOKEN] },
				events: ["submit:method", "leave:method", "enter:confirmation"],
				navigation: {
					availableSteps: ["amount", "method", "confirmation", "review"],
				},
			},
		},
		{ do: "fill", data: { confirmationCode: CODE } },
		{
			do: "next",
			expect: {
				step: "review",
				progress: 75,
				isLastStep: true,
				fixture: { confirmed: [120], captureAttempts: 0 },
				events: ["submit:confirmation", "leave:confirmation", "enter:review"],
				history: ["amount", "method", "confirmation", "review"],
			},
		},
		{ do: "fill", data: { authorise: true } },
		{
			do: "next",
			expect: {
				step: "review",
				completed: true,
				banner: null,
				progress: 100,
				statuses: {
					amount: "completed",
					method: "completed",
					confirmation: "completed",
					review: "completed",
				},
				// Asked once, taken once.
				fixture: { captureAttempts: 1, captured: [paid("card")] },
				events: ["complete"],
			},
		},
	],
};

const bankTransferSkipsConfirmation: PaymentWalkthrough = {
	id: "bank-transfer",
	title: "A bank transfer needs no confirmation",
	steps: [
		{ do: "fill", data: invoice },
		{ do: "next" },
		{
			do: "fill",
			data: bankTransfer,
			expect: { visibleFields: ["method", "iban"] },
		},
		{
			do: "next",
			expect: {
				step: "review",
				// 2 of 3: the confirmation step stays closed.
				progress: 67,
				isLastStep: true,
				statuses: { method: "completed", confirmation: "skipped" },
				// The step was submitted, and there was no card to store.
				fixture: { tokenised: [] },
				events: ["submit:method", "leave:method", "enter:review"],
				history: ["amount", "method", "review"],
				navigation: { availableSteps: ["amount", "method", "review"] },
			},
		},
		{ do: "fill", data: { authorise: true } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: {
					confirmed: [],
					captureAttempts: 1,
					captured: [paid("bank-transfer")],
				},
			},
		},
	],
};

const smallAmountThenLarge: PaymentWalkthrough = {
	id: "amount-raised-after-review",
	title:
		"A small card payment is exempt; raising the amount brings the confirmation in",
	steps: [
		{ do: "fill", data: { amount: 25, reference: invoice.reference } },
		{ do: "next" },
		{ do: "fill", data: visa },
		{
			do: "next",
			expect: {
				step: "review",
				progress: 67,
				statuses: { confirmation: "skipped" },
				fixture: { tokenised: [VISA_TOKEN], confirmed: [] },
				history: ["amount", "method", "review"],
			},
		},
		{ do: "previous", expect: { step: "method", isLastStep: false } },
		{ do: "previous", expect: { step: "amount" } },
		{ do: "fill", data: { amount: 250 } },
		{
			do: "next",
			expect: {
				step: "method",
				// The guard was asked again on the way: the step is open now.
				statuses: {
					amount: "completed",
					method: "completed",
					confirmation: "pristine",
					review: "visited",
				},
				progress: 50,
			},
		},
		{
			do: "next",
			expect: {
				step: "confirmation",
				fixture: { tokenised: [VISA_TOKEN, VISA_TOKEN] },
				history: ["amount", "method", "confirmation"],
			},
		},
		{ do: "fill", data: { confirmationCode: CODE } },
		{ do: "next", expect: { step: "review", progress: 75, isLastStep: true } },
		{ do: "fill", data: { authorise: true } },
		{
			do: "next",
			expect: {
				completed: true,
				fixture: {
					confirmed: [250],
					captureAttempts: 1,
					captured: [paid("card", 250)],
				},
			},
		},
	],
};

const noAcquirer = (
	id: string,
	title: string,
	options: PaymentOptions,
): PaymentWalkthrough => ({
	id,
	title,
	options,
	steps: [
		{ do: "fill", data: invoice },
		{ do: "next" },
		{
			// No banner is asserted here: a binding asks the resolver in the
			// background and shows its error at once, the machine when it
			// navigates.
			do: "fill",
			data: amex,
			expect: { step: "method", isLastStep: false },
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "method",
				completed: false,
				banner: NO_ACQUIRER,
				// Not a validation failure, and no step is marked.
				errors: [],
				isValid: true,
				statuses: { amount: "completed", method: "active" },
				progress: 33,
				isLastStep: false,
				// The step was submitted before the resolver was asked.
				fixture: { tokenised: [AMEX_TOKEN] },
				events: ["submit:method", "error:Error"],
				isBusy: false,
				loading: { isNavigating: false, isSubmitting: false },
			},
		},
		{
			// The same click, the same answer, and the card is stored again.
			do: "next",
			refused: true,
			expect: {
				step: "method",
				banner: NO_ACQUIRER,
				fixture: { tokenised: [AMEX_TOKEN, AMEX_TOKEN] },
				events: ["submit:method", "error:Error"],
			},
		},
		{
			// The step list does not ask the resolver: it validates the step
			// and goes where it is told. Nothing is reported on the way: the
			// verdict it writes on the method step changes neither the step
			// nor the data, so nobody asks the resolver about them once more.
			do: "goTo",
			step: "review",
			expect: {
				step: "review",
				banner: null,
				statuses: { method: "visited", confirmation: "pristine" },
				fixture: { tokenised: [AMEX_TOKEN, AMEX_TOKEN], confirmed: [] },
				history: ["amount", "method", "review"],
			},
		},
		{ do: "fill", data: { authorise: true } },
		{
			// The provider routes the payment itself, and onComplete rejects
			// with what the resolver threw.
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				banner: NO_ACQUIRER,
				statuses: { review: "active" },
				fixture: { captureAttempts: 1, captured: [] },
				events: ["error:Error"],
			},
		},
		// Back to the method step, for a card that can be routed.
		{ do: "previous", expect: { step: "method", completed: false } },
		{ do: "fill", data: visa },
		{
			do: "next",
			expect: {
				step: "confirmation",
				banner: null,
				statuses: { method: "completed", confirmation: "active" },
				fixture: { tokenised: [AMEX_TOKEN, AMEX_TOKEN, VISA_TOKEN] },
				events: ["submit:method", "leave:method", "enter:confirmation"],
			},
		},
		{ do: "fill", data: { confirmationCode: CODE } },
		{ do: "next", expect: { step: "review", data: { authorise: true } } },
		{
			do: "next",
			expect: {
				completed: true,
				banner: null,
				fixture: { captureAttempts: 2, captured: [paid("card")] },
				events: ["complete"],
			},
		},
	],
});

const resolverThrows = noAcquirer(
	"no-acquirer-for-the-card",
	"The resolver throws: Next is refused until another card is chosen",
	{ unroutedNetworks: ["amex"] },
);

const asyncResolverRejects = noAcquirer(
	"no-acquirer-async-routing",
	"The resolver is async and rejects: the same refusals, the same recovery",
	{ unroutedNetworks: ["amex"], asyncRouting: true },
);

const captureDeclinedOnce: PaymentWalkthrough = {
	id: "capture-declined-once",
	title: "The capture fails after the last step; the second click pays once",
	options: { failCaptures: 1, hold: ["capture"] },
	steps: [
		...untilCardPaymentIsAuthorised,
		{
			do: "next",
			pending: "pay",
			expect: {
				step: "review",
				completed: false,
				busy: ["pay", "onComplete"],
				fixture: { captureAttempts: 1, captured: [], waiting: ["capture"] },
				isBusy: true,
				loading: { isSubmitting: true, isNavigating: false },
			},
		},
		{
			// The double click on Pay: refused, and the bank is not asked twice.
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				banner: null,
				busy: ["pay", "onComplete"],
				fixture: { captureAttempts: 1 },
			},
		},
		{ do: "release", gate: "capture" },
		{
			do: "await",
			pending: "pay",
			refused: true,
			expect: {
				// onComplete rejected: the wizard is where it was, not completed.
				step: "review",
				completed: false,
				isLastStep: true,
				banner: DECLINED_ERROR,
				errors: [],
				statuses: { confirmation: "completed", review: "active" },
				progress: 75,
				data: { authorise: true },
				fixture: { captureAttempts: 1, captured: [] },
				// No "complete".
				events: ["error:Error"],
				isBusy: false,
				loading: { isSubmitting: false },
				navigation: { canGoPrevious: true },
			},
		},
		{
			do: "next",
			expect: {
				step: "review",
				completed: true,
				banner: null,
				progress: 100,
				statuses: { review: "completed" },
				// Two attempts, one payment.
				fixture: { captureAttempts: 2, captured: [paid("card")] },
				events: ["complete"],
			},
		},
	],
};

const resetWhilePaying: PaymentWalkthrough = {
	id: "reset-while-paying",
	title:
		"Starts over while the capture is on its way: the money is taken all the same",
	options: { hold: ["capture"] },
	steps: [
		...untilCardPaymentIsAuthorised,
		{
			do: "next",
			pending: "pay",
			expect: {
				step: "review",
				completed: false,
				busy: ["pay", "onComplete"],
				fixture: { captureAttempts: 1, captured: [], waiting: ["capture"] },
				isBusy: true,
				loading: { isSubmitting: true },
			},
		},
		{
			// The form is empty at once. The request to the bank is still out:
			// no hook is interrupted.
			do: "reset",
			expect: {
				step: "amount",
				completed: false,
				banner: null,
				data: initialPaymentData,
				busy: ["pay", "onComplete"],
				fixture: { captured: [], waiting: ["capture"] },
				events: ["reset", "enter:amount"],
				loading: { isSubmitting: false },
			},
		},
		{ do: "release", gate: "capture" },
		{
			// The bank took the money. The wizard it was for is gone: nothing
			// is completed, and the submit that paid must not report a move.
			do: "await",
			pending: "pay",
			dropped: true,
			expect: {
				step: "amount",
				completed: false,
				banner: null,
				progress: 0,
				data: initialPaymentData,
				statuses: { amount: "active", review: "pristine" },
				fixture: { captureAttempts: 1, captured: [paid("card")] },
			},
			knownIssue: {
				finding:
					"FINDING-3: a binding's navigation resolves true after a reset superseded it",
				environments: ["dom"],
				observed: { result: "ok" },
			},
		},
		// The wizard works again.
		{ do: "fill", data: invoice },
		{ do: "next", expect: { step: "method", banner: null } },
	],
};

const paidIsFinal: PaymentWalkthrough = {
	id: "paid-is-final",
	title: "A completed payment cannot be moved or paid again",
	steps: [
		{ do: "fill", data: invoice },
		{ do: "next" },
		{ do: "fill", data: bankTransfer },
		{ do: "next" },
		{ do: "fill", data: { authorise: true } },
		{
			do: "next",
			expect: { completed: true, fixture: { captureAttempts: 1 } },
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: true,
				banner: ALREADY_COMPLETED,
				fixture: { captureAttempts: 1, captured: [paid("bank-transfer")] },
				events: ["error:WizardNavigationError"],
			},
		},
		{
			do: "goTo",
			step: "amount",
			refused: true,
			expect: { step: "review", completed: true, banner: ALREADY_COMPLETED },
		},
		{
			// Back is the one move a completed wizard still makes.
			do: "previous",
			refused: true,
			expect: { step: "review", completed: true, isLastStep: true },
			knownIssue: {
				finding:
					"FINDING-17: goPrevious() and goBack() move a completed wizard, which every other navigation refuses",
				observed: { result: "ok", step: "method", isLastStep: false },
			},
		},
		{
			// A reset starts a new payment. The one that was taken stays taken.
			do: "reset",
			expect: {
				step: "amount",
				completed: false,
				progress: 0,
				data: initialPaymentData,
				fixture: { captureAttempts: 1, captured: [paid("bank-transfer")] },
			},
		},
	],
};

const wrongCode: PaymentWalkthrough = {
	id: "wrong-confirmation-code",
	title: "The bank refuses the code; the right one confirms the payment",
	steps: [
		...untilCardIsTyped,
		{ do: "next", expect: { step: "confirmation" } },
		{ do: "fill", data: { confirmationCode: "2468" } },
		{
			// Not six digits: the validator refuses, the bank is not asked.
			do: "next",
			refused: true,
			expect: {
				step: "confirmation",
				errors: { confirmationCode: "Enter the 6 digits your bank sent you" },
				statuses: { confirmation: "error" },
				banner: null,
				events: ["error:WizardValidationError"],
			},
		},
		{ do: "fill", data: { confirmationCode: WRONG_CODE } },
		{
			// Six digits, and the wrong ones: onSubmit rejects.
			do: "next",
			refused: true,
			expect: {
				step: "confirmation",
				banner: WRONG_CODE_ERROR,
				errors: [],
				// The passing validation cleared the mark of the failed one.
				statuses: { confirmation: "active", review: "pristine" },
				fixture: { confirmed: [] },
				events: ["error:Error"],
			},
		},
		{ do: "fill", data: { confirmationCode: CODE } },
		{
			do: "next",
			expect: {
				step: "review",
				banner: null,
				fixture: { confirmed: [120] },
				events: ["submit:confirmation", "leave:confirmation", "enter:review"],
			},
		},
	],
};

const amountChangedAfterConfirmation: PaymentWalkthrough = {
	id: "amount-changed-after-confirmation",
	title:
		"Changes the amount after the bank confirmed it and jumps to the review",
	steps: [
		...untilCardPaymentIsAuthorised,
		{
			// Back along the path that was taken, step by step.
			do: "previous",
			expect: {
				step: "confirmation",
				statuses: { confirmation: "completed", review: "visited" },
			},
		},
		{ do: "previous", expect: { step: "method" } },
		{ do: "previous", expect: { step: "amount", history: ["amount"] } },
		{ do: "fill", data: { amount: 480 } },
		{
			// The step list takes the payer straight to the review: every step
			// on the way is completed, and none of them is submitted again.
			do: "goTo",
			step: "review",
			expect: {
				step: "review",
				statuses: {
					amount: "completed",
					method: "completed",
					confirmation: "completed",
					review: "active",
				},
				progress: 75,
				data: { amount: 480, authorise: true },
				fixture: { confirmed: [120], tokenised: [VISA_TOKEN] },
				history: ["amount", "review"],
			},
		},
		{
			// The bank confirmed 120, not 480: the capture is refused.
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				banner: NOT_CONFIRMED_ERROR,
				fixture: { captureAttempts: 1, captured: [] },
				events: ["error:Error"],
			},
		},
		{ do: "previous", expect: { step: "amount", banner: null } },
		{ do: "next", expect: { step: "method" } },
		{ do: "next", expect: { step: "confirmation" } },
		{
			// The code is still typed. Next submits the step again, and this
			// time the bank confirms the new amount.
			do: "next",
			expect: {
				step: "review",
				fixture: { confirmed: [120, 480], tokenised: [VISA_TOKEN, VISA_TOKEN] },
			},
		},
		{
			do: "next",
			expect: {
				completed: true,
				banner: null,
				fixture: { captureAttempts: 2, captured: [paid("card", 480)] },
			},
		},
	],
};

const invalidPayment: PaymentWalkthrough = {
	id: "refuses-invalid-payment",
	title: "Every step refuses what cannot be paid",
	steps: [
		{
			do: "next",
			refused: true,
			expect: {
				step: "amount",
				errors: {
					amount: "Enter an amount greater than zero",
					reference: "Enter what the payment is for",
				},
				statuses: { amount: "error" },
				banner: null,
			},
		},
		{ do: "fill", data: { amount: 7500, reference: "Deposit" } },
		{
			do: "next",
			refused: true,
			expect: { errors: { amount: "One payment can be 5,000.00 at most" } },
		},
		{ do: "fill", data: { amount: 0 } },
		{
			do: "next",
			refused: true,
			expect: { errors: { amount: "Enter an amount greater than zero" } },
		},
		{ do: "fill", data: { amount: 49.9 } },
		{ do: "next", expect: { step: "method", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "method",
				errors: { method: "Choose how to pay" },
				// Refused by the validator: the step is not submitted and the
				// resolver is not asked.
				events: ["error:WizardValidationError"],
			},
		},
		{ do: "fill", data: { method: "card" } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					cardNetwork: "Choose the card network",
					cardNumber: "Enter the 15 or 16 digits of the card number",
				},
				visibleFields: ["method", "cardNetwork", "cardNumber"],
				fixture: { tokenised: [] },
			},
		},
		{
			do: "fill",
			data: { method: "bank-transfer" },
			expect: { visibleFields: ["method", "iban"] },
		},
		{
			do: "next",
			refused: true,
			expect: { errors: { iban: "Enter the IBAN of the account to pay from" } },
		},
		{ do: "fill", data: { iban: "DE89 3704 0044 0532 0130 00" } },
		{ do: "next", expect: { step: "review", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				errors: { authorise: "Authorise the payment to continue" },
				statuses: { review: "error" },
				// The bank is not asked for a payment nobody authorised.
				fixture: { captureAttempts: 0 },
			},
		},
	],
};

export const paymentWalkthroughs: PaymentWalkthrough[] = [
	cardWithConfirmation,
	bankTransferSkipsConfirmation,
	smallAmountThenLarge,
	resolverThrows,
	asyncResolverRejects,
	captureDeclinedOnce,
	resetWhilePaying,
	paidIsFinal,
	wrongCode,
	amountChangedAfterConfirmation,
	invalidPayment,
];
