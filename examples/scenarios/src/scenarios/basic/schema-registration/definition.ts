import {
	combineValidators,
	createStandardSchemaValidator,
	createWizard,
	type StandardSchemaValidatorOptions,
	type Validator,
	type WizardDefinition,
} from "@wizardkit/core";
import {
	MESSAGES,
	USERNAME_CHARACTERS,
	USERNAME_MAX,
	USERNAME_MIN,
	usernameTaken,
} from "./rules";
import { valibotSchemas } from "./schemas-valibot";
import { zodSchemas } from "./schemas-zod";
import type { RegistrationContext } from "./services";
import {
	type RegistrationData,
	type RegistrationSchemas,
	type SchemaLibrary,
	toRegistrationRequest,
} from "./types";

/**
 * The schemas of the four steps. With a library named, all four come from
 * it. Without one the wizard uses both: a schema is a Standard Schema, and
 * the wizard does not care who wrote it.
 */
export function registrationSchemas(
	library?: SchemaLibrary,
): RegistrationSchemas {
	if (library === "zod") {
		return zodSchemas;
	}
	if (library === "valibot") {
		return valibotSchemas;
	}
	return {
		account: zodSchemas.account,
		password: valibotSchemas.password,
		profile: zodSchemas.profile,
		request: valibotSchemas.request,
	};
}

const isWellFormed = (username: string): boolean =>
	username.length >= USERNAME_MIN &&
	username.length <= USERNAME_MAX &&
	USERNAME_CHARACTERS.test(username);

/**
 * Asks the username service. A name the schema rejects anyway is not sent:
 * `combineValidators` runs its validators side by side, so this one cannot
 * wait for the schema's verdict.
 */
const usernameIsAvailable: Validator<RegistrationData> = async (data, ctx) => {
	const name = data.username;
	if (!isWellFormed(name)) {
		return { valid: true };
	}
	const available = await (ctx as RegistrationContext).usernames.isAvailable(
		name,
	);
	return available
		? { valid: true }
		: { valid: false, errors: { username: usernameTaken(name) } };
};

/** A path of the request and the field of the wizard that holds its value. */
const FIELD_OF_REQUEST_PATH: Record<string, keyof RegistrationData & string> = {
	"account.username": "username",
	"account.email": "email",
	"credentials.password": "password",
	"credentials.confirmPassword": "confirmPassword",
	"profile.displayName": "displayName",
	"profile.birthDate": "birthDate",
	"profile.country": "country",
	"profile.referralCode": "referralCode",
	"consents.terms": "acceptTerms",
};

type SchemaIssue = Parameters<
	NonNullable<StandardSchemaValidatorOptions["mapIssueToField"]>
>[0];

/**
 * "account.email" for an issue at `["account", "email"]`. A segment of a
 * Standard Schema path is a key or an object with a `key`: Zod reports the
 * first form, Valibot the second.
 */
function requestPath(issue: SchemaIssue): string {
	return (issue.path ?? [])
		.map((segment) =>
			typeof segment === "object" ? String(segment.key) : String(segment),
		)
		.join(".");
}

/**
 * account → password → profile → confirm.
 *
 * - "account": a schema for the shape, combined with an asynchronous check
 *   against the username service.
 * - "password" and "profile": a schema and nothing else (`validateWithSchema`).
 *   The password schema has a rule about two fields.
 * - "confirm": the request the API is going to get, validated as a whole.
 *   Its issues carry nested paths, which `mapIssueToField` turns back into
 *   the wizard's field names. Without it the error keys would be "account",
 *   "credentials", …: the first segment of each path.
 */
export function createRegistrationDefinition(
	schemas: RegistrationSchemas,
): WizardDefinition<RegistrationData> {
	const validateRequest = createStandardSchemaValidator(schemas.request, {
		mapIssueToField: (issue) => FIELD_OF_REQUEST_PATH[requestPath(issue)],
		// The schema has no message for the terms, and each library words its
		// own differently.
		formatMessage: (issue) =>
			requestPath(issue) === "consents.terms"
				? MESSAGES.termsRequired
				: issue.message,
	});

	return createWizard<RegistrationData>("schema-registration")
		.step("account", (step) =>
			step
				.title("Account")
				.next("password")
				.validate(
					combineValidators<RegistrationData>(
						createStandardSchemaValidator(schemas.account),
						usernameIsAvailable,
					),
				),
		)
		.step("password", (step) =>
			step
				.title("Password")
				.next("profile")
				.validateWithSchema(schemas.password),
		)
		.step("profile", (step) =>
			step.title("Profile").next("confirm").validateWithSchema(schemas.profile),
		)
		.step("confirm", (step) =>
			step
				.title("Confirm")
				.validate((data, ctx) =>
					validateRequest(toRegistrationRequest(data), ctx),
				),
		)
		.onComplete((data, ctx) => {
			(ctx as RegistrationContext).accounts.register({
				username: data.username,
				email: data.email,
				displayName: data.displayName.trim(),
				country: data.country,
				newsletter: data.newsletter,
			});
		})
		.build();
}
