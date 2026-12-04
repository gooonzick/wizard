import {
	combineValidators,
	createValidator,
	createWizard,
	patchData,
	type SubmitHandler,
	type WizardDefinition,
} from "@wizardkit/core";
import type { Stage, VerificationData } from "./types";
import type { VerificationContext } from "./verification-service";

/**
 * The `onSubmit` of a step: the service checks what the step collected
 * before the wizard moves on. The check gets the signal of the context, so
 * it ends when the session does.
 *
 * The check of the personal details answers with the reference of the
 * applicant's file, and the wizard keeps it for the application. The hook
 * **returns** it as a patch of the data (`patchData()`) and does not write it with
 * `updateField()`: a write while a move is being made drops that move,
 * whoever makes it, and a hook that wrote the reference itself would keep
 * the wizard on its step for good (every attempt gets a new reference). The
 * wizard applies what is returned only if the visitor has not typed
 * meanwhile, and moves on with the result.
 */
const check =
	(stage: Stage): SubmitHandler<VerificationData> =>
	async (data, ctx) => {
		const { verification, signal } = ctx as VerificationContext;
		const applicantId = await verification.check(stage, data, signal);
		return applicantId === undefined ? undefined : patchData({ applicantId });
	};

/**
 * personal → document-type → document-details → selfie, then the
 * application is filed.
 *
 * Every step has an `onSubmit` that asks the verification service. It runs
 * after the step's validation and before the wizard leaves the step, so a
 * check that fails keeps the wizard where it is, with its data, and the next
 * click on the same button is the retry.
 *
 * `onSubmit` runs when the step is left with Next (`goNext()`) and when the
 * last step is finished (`submit()`). A jump through the step list (`goTo()`)
 * validates the step it leaves and does not submit it. The service therefore
 * refuses an application that names data it has not checked.
 *
 * The first check also produces something: the reference of the applicant's
 * file (`applicantId`). It reaches the wizard data as the patch that
 * `onSubmit` returns, see `check` above.
 */
export function createVerificationDefinition(): WizardDefinition<VerificationData> {
	return createWizard<VerificationData>("identity-verification")
		.step("personal", (step) =>
			step
				.title("Personal details")
				.next("document-type")
				.required("firstName", "lastName", "dateOfBirth", {
					messages: {
						firstName: "Enter your first name",
						lastName: "Enter your last name",
						dateOfBirth: "Enter your date of birth",
					},
				})
				.onSubmit(check("personal")),
		)
		.step("document-type", (step) =>
			step
				.title("Document")
				.next("document-details")
				.required("documentType", "issuingCountry", {
					messages: {
						documentType: "Choose a document",
						issuingCountry: "Choose the country that issued it",
					},
				})
				.onSubmit(check("document-type")),
		)
		.step("document-details", (step) =>
			step
				.title("Document details")
				.next("selfie")
				.validate(
					createValidator(
						(data) => /^[A-Z0-9]{9}$/.test(data.documentNumber),
						"Enter the 9 letters and digits of the document number",
						"documentNumber",
					),
				)
				.required("expiryDate", {
					messages: { expiryDate: "Enter the date the document expires" },
				})
				.onSubmit(check("document-details")),
		)
		.step("selfie", (step) =>
			step
				.title("Selfie and consent")
				.validate(
					combineValidators(
						createValidator(
							(data) => data.selfieTaken,
							"Take a selfie with the document",
							"selfieTaken",
						),
						createValidator(
							(data) => data.consent,
							"We need your consent to verify your identity",
							"consent",
						),
					),
				)
				.onSubmit(check("selfie")),
		)
		.onComplete((data, ctx) =>
			(ctx as VerificationContext).verification.submit(data),
		)
		.build();
}
