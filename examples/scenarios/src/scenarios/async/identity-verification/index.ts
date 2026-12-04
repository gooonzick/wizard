import { defineScenario } from "../../../define-scenario";
import { createVerificationDefinition } from "./definition";
import { verificationFields } from "./fields";
import {
	initialVerificationData,
	type VerificationData,
	type VerificationOptions,
} from "./types";
import {
	createVerificationClient,
	createVerificationFixture,
	type VerificationContext,
	type VerificationFixture,
} from "./verification-service";
import { verificationWalkthroughs } from "./walkthroughs";

export const identityVerification = defineScenario<
	VerificationData,
	VerificationOptions,
	VerificationFixture
>({
	id: "identity-verification",
	group: "async",
	title: "Identity verification",
	summary:
		"Every step is checked by a verification service in its onSubmit, and the first check answers with a reference that onSubmit returns as a patch of the wizard data. What a failed check leaves behind, how the retry goes, and what an aborted session does to the wizard.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"StepBuilder.onSubmit",
		"StepBuilder.required",
		"createValidator",
		"combineValidators",
		"WizardMachine.validate",
		"WizardMachine.validateAll",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"WizardMachine.reset",
		"WizardMachine.isBusy",
		"loading.isSubmitting",
		"WizardContext",
		"WizardContext.signal",
		"WizardEvents.onError",
		"WizardAbortError",
		"failing submit and retry",
		"data patch from onSubmit",
	],
	createFixture: createVerificationFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (options = {}, fixture = createVerificationFixture(options)) => {
		// A session per page: a reload starts a new one.
		const { client, signal } = createVerificationClient(options, fixture);
		const context: VerificationContext = { signal, verification: client };
		return {
			definition: createVerificationDefinition(),
			initialData: { ...initialVerificationData },
			context,
		};
	},
	fields: verificationFields,
	walkthroughs: verificationWalkthroughs,
	dedicatedTests: [
		{
			features: ["WizardContext.signal", "WizardAbortError"],
			file: "scenarios/tests/identity-verification.test.ts",
			why: "A walkthrough cannot end the session while a check is in flight, and a runner does not show which error a navigation was refused with.",
		},
	],
});
