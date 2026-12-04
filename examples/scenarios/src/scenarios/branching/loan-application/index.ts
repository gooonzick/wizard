import { defineScenario } from "../../../define-scenario";
import {
	createLoanFixture,
	createLoanServices,
	type LoanFixture,
} from "./credit-bureau";
import { createLoanApplicationDefinition } from "./definition";
import { loanApplicationFields } from "./fields";
import {
	initialLoanApplicationData,
	type LoanApplicationData,
	type LoanApplicationOptions,
} from "./types";
import { loanApplicationWalkthroughs } from "./walkthroughs";

export const loanApplication = defineScenario<
	LoanApplicationData,
	LoanApplicationOptions,
	LoanFixture
>({
	id: "loan-application",
	group: "branching",
	title: "Loan application",
	summary:
		"Three kinds of employment, collateral for a large loan, and a credit bureau that decides where the application goes next.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"StepBuilder.nextWhen",
		"StepBuilder.nextResolver",
		"StepBuilder.enabled",
		"StepBuilder.required",
		"createValidator",
		"combineValidators",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"WizardMachine.reset",
		"WizardProgress.isLastStep",
		"navigation.canGoNext",
		"navigation.canGoPrevious",
		"navigation.isLastStep",
		"navigation.availableSteps",
		"WizardContext",
		"async resolver",
	],
	createFixture: createLoanFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (options = {}, fixture = createLoanFixture(options)) => ({
		definition: createLoanApplicationDefinition(),
		initialData: { ...initialLoanApplicationData },
		context: createLoanServices(options, fixture),
	}),
	fields: loanApplicationFields,
	walkthroughs: loanApplicationWalkthroughs,
});
