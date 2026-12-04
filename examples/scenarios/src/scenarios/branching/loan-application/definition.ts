import {
	combineValidators,
	createValidator,
	createWizard,
	type StepGuard,
	type StepId,
	type WizardContext,
	type WizardDefinition,
} from "@wizardkit/core";
import {
	type CreditBureau,
	type Decision,
	type LoanContext,
	toCreditApplication,
} from "./credit-bureau";
import { type LoanApplicationData, SECURED_FROM } from "./types";

type LoanGuard = StepGuard<LoanApplicationData>;

const bureauOf = (ctx: WizardContext): CreditBureau =>
	(ctx as LoanContext).bureau;

const isEmployed: LoanGuard = (data) => data.employment === "employed";
const isSelfEmployed: LoanGuard = (data) => data.employment === "self-employed";
const isStudent: LoanGuard = (data) => data.employment === "student";
const otherwise: LoanGuard = () => true;
const needsCollateral: LoanGuard = (data) =>
	data.amount !== null && data.amount >= SECURED_FROM;

/** The step that tells the applicant what the bureau decided. */
const OUTCOME_STEP: Record<Decision, StepId> = {
	approved: "offer",
	review: "documents",
	declined: "declined",
};

/**
 * An outcome step is open once the bureau has decided that way on the
 * application as it stands. The guard only looks the decision up: it never
 * asks the bureau, so it stays synchronous and free of side effects.
 */
const decidedAs =
	(decision: Decision): LoanGuard =>
	(data, ctx) =>
		data.creditCheckConsent &&
		bureauOf(ctx).decisionFor(toCreditApplication(data)) === decision;

/**
 * loan → employment → (employer | business | studies) → collateral (large
 * loans only) → consent → review → (offer | documents | declined).
 *
 * The step after "review" is decided by the credit bureau: an asynchronous
 * resolver. Three things follow from that, and the definition is written
 * around them:
 *
 * - A resolver is called far more often than the applicant presses Next: for
 *   `progress.isLastStep` whenever the state changes, and by the bindings in
 *   the background for `canGoNext` and `isLastStep`. So it asks the bureau
 *   through a client that remembers its answers, and it asks nothing before
 *   the applicant has agreed to the check.
 * - `progress.isLastStep` cannot wait for the bureau. On "review" it is
 *   false, the primary button reads "Next" and `goNext()` awaits the answer.
 * - The machine does not wait for the resolver when it computes
 *   `progress`, so a promise that rejects there would be handled by nobody.
 *   An outage is therefore reported by throwing before the promise is made:
 *   the client knows that the bureau is down.
 */
export function createLoanApplicationDefinition(): WizardDefinition<LoanApplicationData> {
	return createWizard<LoanApplicationData>("loan-application")
		.step("loan", (step) =>
			step
				.title("Loan")
				.next("employment")
				.validate(
					combineValidators(
						createValidator(
							(data) =>
								data.amount !== null &&
								data.amount >= 1_000 &&
								data.amount <= 50_000,
							"Enter an amount between 1,000 and 50,000",
							"amount",
						),
						createValidator(
							(data) => data.termMonths !== "",
							"Choose a term",
							"termMonths",
						),
					),
				),
		)
		.step("employment", (step) =>
			step
				.title("Employment")
				.nextWhen([
					{ when: isEmployed, to: "employer" },
					{ when: isSelfEmployed, to: "business" },
					// The catch-all keeps a next step while nothing is chosen; the
					// validator refuses to leave the step in that state.
					{ when: otherwise, to: "studies" },
				])
				.required("employment", {
					messages: { employment: "Choose your employment status" },
				}),
		)
		.step("employer", (step) =>
			step
				.title("Your employer")
				.enabled(isEmployed)
				.next("collateral")
				.validate(
					combineValidators(
						createValidator(
							(data) => data.employerName.trim() !== "",
							"Enter your employer's name",
							"employerName",
						),
						createValidator(
							(data) => data.monthlySalary !== null && data.monthlySalary > 0,
							"Enter your monthly salary after tax",
							"monthlySalary",
						),
					),
				),
		)
		.step("business", (step) =>
			step
				.title("Your business")
				.enabled(isSelfEmployed)
				.next("collateral")
				.validate(
					combineValidators(
						createValidator(
							(data) => data.businessName.trim() !== "",
							"Enter the name of your business",
							"businessName",
						),
						createValidator(
							(data) => data.yearsTrading !== null && data.yearsTrading >= 0,
							"Enter how many years the business has been trading",
							"yearsTrading",
						),
						createValidator(
							(data) => data.monthlyProfit !== null && data.monthlyProfit > 0,
							"Enter your average monthly profit",
							"monthlyProfit",
						),
					),
				),
		)
		.step("studies", (step) =>
			step
				.title("Your studies")
				.enabled(isStudent)
				.next("collateral")
				.validate(
					combineValidators(
						createValidator(
							(data) => data.university.trim() !== "",
							"Enter your university",
							"university",
						),
						createValidator(
							(data) =>
								data.monthlyAllowance !== null && data.monthlyAllowance > 0,
							"Enter what you have to live on each month",
							"monthlyAllowance",
						),
						createValidator(
							(data) => !data.hasGuarantor || data.guarantorName.trim() !== "",
							"Enter the guarantor's name",
							"guarantorName",
						),
					),
				),
		)
		.step("collateral", (step) =>
			step
				.title("Collateral")
				.enabled(needsCollateral)
				.next("consent")
				.validate(
					combineValidators(
						createValidator(
							(data) => data.collateralType !== "",
							"Choose what secures the loan",
							"collateralType",
						),
						createValidator(
							(data) =>
								data.collateralValue !== null && data.collateralValue > 0,
							"Enter what the collateral is worth",
							"collateralValue",
						),
					),
				),
		)
		.step("consent", (step) =>
			step
				.title("Credit check")
				.next("review")
				.validate(
					createValidator(
						(data) => data.creditCheckConsent,
						"Agree to the credit check to continue",
						"creditCheckConsent",
					),
				),
		)
		.step("review", (step) =>
			step.title("Review").nextResolver((data, ctx) => {
				// Reached without consent (a jump that skipped the validation of
				// the consent step): back to the consent, and no credit check.
				if (!data.creditCheckConsent) {
					return "consent";
				}
				return bureauOf(ctx)
					.score(toCreditApplication(data))
					.then((decision) => OUTCOME_STEP[decision]);
			}),
		)
		.step("offer", (step) =>
			step
				.title("Your offer")
				.enabled(decidedAs("approved"))
				.validate(
					createValidator(
						(data) => data.acceptOffer,
						"Accept the offer to take the loan",
						"acceptOffer",
					),
				),
		)
		.step("documents", (step) =>
			step
				.title("Documents")
				.enabled(decidedAs("review"))
				.required("documentType", "documentReference", {
					messages: {
						documentType: "Choose the document you will send",
						documentReference: "Enter the reference of the document",
					},
				}),
		)
		.step("declined", (step) =>
			step.title("Declined").enabled(decidedAs("declined")),
		)
		.onComplete(async (data, ctx) => {
			const { bureau, applications } = ctx as LoanContext;
			await applications.submit({
				amount: data.amount ?? 0,
				termMonths: Number(data.termMonths),
				employment: data.employment,
				decision: bureau.decisionFor(toCreditApplication(data)) ?? null,
			});
		})
		.build();
}
