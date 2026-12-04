import * as v from "valibot";
import {
	COUNTRIES,
	LATEST_BIRTH_DATE,
	MESSAGES,
	PASSWORD_MIN,
	REFERRAL_CODE,
	USERNAME_CHARACTERS,
	USERNAME_MAX,
	USERNAME_MIN,
} from "./rules";
import type { RegistrationSchemas } from "./types";

const account = v.object({
	username: v.pipe(
		v.string(),
		v.minLength(USERNAME_MIN, MESSAGES.usernameLength),
		v.maxLength(USERNAME_MAX, MESSAGES.usernameLength),
		v.regex(USERNAME_CHARACTERS, MESSAGES.usernameCharacters),
	),
	email: v.pipe(v.string(), v.email(MESSAGES.emailFormat)),
});

const password = v.pipe(
	v.object({
		password: v.pipe(
			v.string(),
			v.minLength(PASSWORD_MIN, MESSAGES.passwordLength),
			v.regex(/\d/, MESSAGES.passwordDigit),
		),
		confirmPassword: v.string(),
	}),
	// A rule about two fields. `forward` says which of them shows the message.
	v.forward(
		v.partialCheck(
			[["password"], ["confirmPassword"]],
			(data) => data.password === data.confirmPassword,
			MESSAGES.passwordsDiffer,
		),
		["confirmPassword"],
	),
);

const profile = v.object({
	displayName: v.pipe(
		v.string(),
		v.trim(),
		v.minLength(2, MESSAGES.displayNameLength),
	),
	birthDate: v.pipe(
		v.string(),
		v.minLength(1, MESSAGES.birthDateRequired),
		// ISO dates compare as text.
		v.check(
			(date) => date === "" || date <= LATEST_BIRTH_DATE,
			MESSAGES.tooYoung,
		),
	),
	country: v.picklist(COUNTRIES, MESSAGES.countryRequired),
	referralCode: v.pipe(
		v.string(),
		v.regex(REFERRAL_CODE, MESSAGES.referralCode),
	),
});

const request = v.object({
	account,
	credentials: password,
	profile,
	consents: v.object({
		// No message here: the wizard words this one itself (`formatMessage`).
		terms: v.literal(true),
		newsletter: v.boolean(),
	}),
});

export const valibotSchemas: RegistrationSchemas = {
	account,
	password,
	profile,
	request,
};
