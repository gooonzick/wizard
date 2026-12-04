import { z } from "zod";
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

const account = z.object({
	username: z
		.string()
		.min(USERNAME_MIN, MESSAGES.usernameLength)
		.max(USERNAME_MAX, MESSAGES.usernameLength)
		.regex(USERNAME_CHARACTERS, MESSAGES.usernameCharacters),
	email: z.email(MESSAGES.emailFormat),
});

const password = z
	.object({
		password: z
			.string()
			.min(PASSWORD_MIN, MESSAGES.passwordLength)
			.regex(/\d/, MESSAGES.passwordDigit),
		confirmPassword: z.string(),
	})
	// A rule about two fields. `path` says which of them shows the message.
	.refine((data) => data.password === data.confirmPassword, {
		message: MESSAGES.passwordsDiffer,
		path: ["confirmPassword"],
	});

const profile = z.object({
	displayName: z.string().trim().min(2, MESSAGES.displayNameLength),
	birthDate: z
		.string()
		.min(1, MESSAGES.birthDateRequired)
		// ISO dates compare as text.
		.refine(
			(date) => date === "" || date <= LATEST_BIRTH_DATE,
			MESSAGES.tooYoung,
		),
	country: z.enum(COUNTRIES, MESSAGES.countryRequired),
	referralCode: z.string().regex(REFERRAL_CODE, MESSAGES.referralCode),
});

const request = z.object({
	account,
	credentials: password,
	profile,
	consents: z.object({
		// No message here: the wizard words this one itself (`formatMessage`).
		terms: z.literal(true),
		newsletter: z.boolean(),
	}),
});

export const zodSchemas: RegistrationSchemas = {
	account,
	password,
	profile,
	request,
};
