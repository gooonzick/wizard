import { defineScenario } from "../../../define-scenario";
import {
	createRegistrationDefinition,
	registrationSchemas,
} from "./definition";
import { registrationFields } from "./fields";
import {
	createAccountService,
	createRegistrationFixture,
	createUsernameService,
	type RegistrationContext,
} from "./services";
import {
	initialRegistrationData,
	type RegistrationData,
	type RegistrationFixture,
	type RegistrationOptions,
} from "./types";
import { registrationWalkthroughs } from "./walkthroughs";

export const schemaRegistration = defineScenario<
	RegistrationData,
	RegistrationOptions,
	RegistrationFixture
>({
	id: "schema-registration",
	group: "basic",
	title: "Registration with Zod and Valibot",
	summary:
		"Steps validated by Standard Schema libraries, a username check against a service, and what happens when its answers arrive late, out of order or not at all.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"StepBuilder.validateWithSchema",
		"combineValidators",
		"createStandardSchemaValidator",
		"StandardSchemaValidatorOptions.mapIssueToField",
		"StandardSchemaValidatorOptions.formatMessage",
		"WizardMachine.validate",
		"WizardState.isValid",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"WizardMachine.reset",
		"WizardContext",
		"async validator",
		"form-level error",
		"overlapping validations",
		"Zod",
		"Valibot",
	],
	createFixture: createRegistrationFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (options = {}, fixture = createRegistrationFixture(options)) => {
		const context: RegistrationContext = {
			usernames: createUsernameService(options, fixture),
			accounts: createAccountService(fixture),
		};
		return {
			definition: createRegistrationDefinition(
				registrationSchemas(options.library),
			),
			initialData: { ...initialRegistrationData },
			context,
		};
	},
	fields: registrationFields,
	walkthroughs: registrationWalkthroughs,
	dedicatedTests: [
		{
			features: ["createStandardSchemaValidator"],
			file: "scenarios/tests/schema-registration.test.ts",
			why: "A field writes one top-level property, so no walkthrough can give a step nested data. The test validates the nested request directly, without mapIssueToField.",
		},
	],
});
