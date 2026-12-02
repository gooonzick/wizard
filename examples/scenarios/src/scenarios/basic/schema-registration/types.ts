import type { createStandardSchemaValidator } from "@wizardkit/core";
import type {
	Gates,
	ScenarioCreateOptions,
	ScenarioFixture,
} from "../../../types";

export type RegistrationData = {
	// account
	username: string;
	email: string;
	// password
	password: string;
	confirmPassword: string;
	// profile
	displayName: string;
	birthDate: string;
	country: "" | "de" | "fr" | "gb" | "us";
	referralCode: string;
	// confirm
	acceptTerms: boolean;
	newsletter: boolean;
};

export const initialRegistrationData: RegistrationData = {
	username: "",
	email: "",
	password: "",
	confirmPassword: "",
	displayName: "",
	birthDate: "",
	country: "",
	referralCode: "",
	acceptTerms: false,
	newsletter: false,
};

/**
 * What the registration API accepts. The wizard keeps its data flat, one
 * property per field; the API groups it. The last step validates this
 * request, so its schema reports nested paths: `["account", "email"]`.
 */
export type RegistrationRequest = {
	account: { username: string; email: string };
	credentials: { password: string; confirmPassword: string };
	profile: {
		displayName: string;
		birthDate: string;
		country: string;
		referralCode: string;
	};
	consents: { terms: boolean; newsletter: boolean };
};

export function toRegistrationRequest(
	data: RegistrationData,
): RegistrationRequest {
	return {
		account: { username: data.username, email: data.email },
		credentials: {
			password: data.password,
			confirmPassword: data.confirmPassword,
		},
		profile: {
			displayName: data.displayName,
			birthDate: data.birthDate,
			country: data.country,
			referralCode: data.referralCode,
		},
		consents: { terms: data.acceptTerms, newsletter: data.newsletter },
	};
}

/** A schema of any Standard Schema library: what the library's helpers take. */
export type StandardSchema = Parameters<
	typeof createStandardSchemaValidator
>[0];

/** The schemas of the wizard, written once per schema library. */
export type RegistrationSchemas = {
	account: StandardSchema;
	password: StandardSchema;
	profile: StandardSchema;
	/** The whole request, nested as the API wants it. */
	request: StandardSchema;
};

export type SchemaLibrary = "zod" | "valibot";

export interface RegistrationOptions extends ScenarioCreateOptions {
	/**
	 * The schema library that validates every step. Default: both in one
	 * wizard, Zod for "account" and "profile", Valibot for "password" and
	 * "confirm".
	 */
	library?: SchemaLibrary;
	/**
	 * Which availability checks fail with a service error, counted from 1 in
	 * the order the service receives them. Default: none.
	 */
	failChecks?: number[];
}

/** An account as the account service stores it: no password in a test log. */
export type RegisteredAccount = {
	username: string;
	email: string;
	displayName: string;
	country: string;
	newsletter: boolean;
};

export interface RegistrationFixture extends ScenarioFixture {
	/** One gate per username: `username:<name>`. */
	gates: Gates;
	/** The names the username service was asked about, in order. */
	checks: string[];
	registered: RegisteredAccount[];
}
