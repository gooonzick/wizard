import type { Scenario } from "../../../types";
import type { RegistrationData } from "./types";

export const registrationFields: Scenario<RegistrationData>["fields"] = {
	account: [
		{ kind: "text", name: "username", label: "Username" },
		{ kind: "email", name: "email", label: "Email" },
	],
	password: [
		{ kind: "password", name: "password", label: "Password" },
		{ kind: "password", name: "confirmPassword", label: "Repeat the password" },
	],
	profile: [
		{ kind: "text", name: "displayName", label: "Display name" },
		{ kind: "date", name: "birthDate", label: "Date of birth" },
		{
			kind: "select",
			name: "country",
			label: "Country",
			options: [
				{ value: "de", label: "Germany" },
				{ value: "fr", label: "France" },
				{ value: "gb", label: "United Kingdom" },
				{ value: "us", label: "United States" },
			],
		},
		{ kind: "text", name: "referralCode", label: "Referral code (optional)" },
	],
	confirm: [
		{ kind: "checkbox", name: "acceptTerms", label: "I accept the terms" },
		{ kind: "checkbox", name: "newsletter", label: "Send me product news" },
	],
};
