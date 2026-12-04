import {
	combineValidators,
	createValidator,
	createWizard,
	requiredFields,
	type WizardContext,
	type WizardDefinition,
} from "@wizardkit/core";
import {
	type Decision,
	isAboveLimit,
	type RuleBook,
	type ScreenerContext,
} from "./rule-book";
import type { ScreenerData } from "./types";

const services = (context: WizardContext): ScreenerContext =>
	context as ScreenerContext;

/**
 * The decision the office stores. It is taken from the answers alone, not
 * from the step the wizard ended on: the step list can jump past the income
 * check (`goTo` asks guards, not transitions), and the decision must not.
 */
async function decide(data: ScreenerData, rules: RuleBook): Promise<Decision> {
	if (data.residency !== "resident") {
		return { eligible: false, reason: "not-resident" };
	}
	const limit = await rules.incomeLimit(data.region, data.householdSize);
	if (limit !== null && isAboveLimit(data, limit)) {
		return { eligible: false, reason: "income-above-limit", limit };
	}
	return {
		eligible: true,
		region: data.region,
		email: data.email,
		hardshipGrant:
			data.requestHardshipGrant && (await rules.hasHardshipFund(data.region)),
	};
}

/**
 * A screener for a winter heating allowance. It ends as soon as an answer
 * rules the applicant out, and it has three places where that happens:
 *
 * - `residency`: someone who lives abroad has no next step. The transition
 *   is synchronous, so `progress.isLastStep` turns true with the answer and
 *   the primary button reads "Finish".
 * - `household`: the income limit comes from the rule book, so the
 *   transition is an async resolver. `progress.isLastStep` cannot know and
 *   stays false: the button reads "Next", and `goNext()` completes the
 *   wizard when the resolver finds no next step.
 * - `contact`: the last step, `hardship-grant`, is only open where the
 *   region runs a hardship fund, which is an async guard. Where it is closed
 *   `contact` is the last step, and again only `goNext()` finds out.
 *
 * A binding resolves the next step in the background and says what it found
 * in `navigation.isLastStep` and `navigation.canGoNext`.
 *
 * `onComplete` runs for every ending and stores the decision.
 */
export function createScreenerDefinition(): WizardDefinition<ScreenerData> {
	return createWizard<ScreenerData>("eligibility-screener")
		.step("residency", (step) =>
			step
				.title("Where you live")
				// One branch and no catch-all, on purpose: with "abroad" nothing
				// matches and the step has no next step.
				.nextWhen([
					{ when: (data) => data.residency !== "abroad", to: "household" },
				])
				.validate(
					combineValidators(
						requiredFields<ScreenerData>("residency", {
							messages: { residency: "Tell us where you live" },
						}),
						createValidator(
							(data) => data.residency !== "resident" || data.region !== "",
							"Choose your region",
							"region",
						),
					),
				),
		)
		.step("household", (step) =>
			step
				.title("Your household")
				// Never rejects: the rule book answers `null` for what it does not
				// know, and a household without a limit goes on.
				.nextResolver(async (data, context) => {
					const limit = await services(context).rules.incomeLimit(
						data.region,
						data.householdSize,
					);
					return isAboveLimit(data, limit) ? null : "circumstances";
				})
				.validate(
					combineValidators(
						createValidator(
							(data) =>
								data.householdSize !== null &&
								Number.isInteger(data.householdSize) &&
								data.householdSize >= 1,
							"Enter how many people live in your home, yourself included",
							"householdSize",
						),
						createValidator(
							(data) => data.monthlyIncome !== null && data.monthlyIncome >= 0,
							"Enter your household's monthly income",
							"monthlyIncome",
						),
					),
				),
		)
		.step("circumstances", (step) =>
			step
				.title("Your home")
				.next("contact")
				.required("heating", {
					messages: { heating: "Choose how your home is heated" },
				}),
		)
		.step("contact", (step) =>
			step
				.title("Contact")
				.next("hardship-grant")
				.validate(
					combineValidators(
						createValidator(
							(data) => /^\S+@\S+\.\S+$/.test(data.email),
							"Enter an email address we can reach you at",
							"email",
						),
						createValidator(
							(data) => data.consent,
							"We need your consent to check your answers",
							"consent",
						),
					),
				),
		)
		.step("hardship-grant", (step) =>
			step
				.title("Hardship grant")
				.enabled((data, context) =>
					services(context).rules.hasHardshipFund(data.region),
				)
				.validate(
					createValidator(
						(data) =>
							!data.requestHardshipGrant || data.hardshipReason.trim() !== "",
						"Tell us why you need the grant",
						"hardshipReason",
					),
				),
		)
		.onComplete(async (data, context) => {
			const { rules, decisions } = services(context);
			await decisions.record(await decide(data, rules));
		})
		.build();
}
