// What both schema files and the availability check agree on. The messages
// are given to the schemas explicitly, so the wizard shows the same text
// whichever library validates a step.

/** Lowercase letters, digits and underscores. Empty is a matter of length. */
export const USERNAME_CHARACTERS = /^[a-z0-9_]*$/;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;

export const PASSWORD_MIN = 8;

/**
 * Born on or before this day: 16 years before the day the terms took
 * effect. A fixed date, so the rule does not move with the clock.
 */
export const LATEST_BIRTH_DATE = "2010-12-02";

/** Six capital letters or digits, or nothing: the code is optional. */
export const REFERRAL_CODE = /^([A-Z0-9]{6})?$/;

export const COUNTRIES = ["de", "fr", "gb", "us"] as const;

export const MESSAGES = {
	usernameLength: "Use 3 to 20 characters",
	usernameCharacters: "Use lowercase letters, digits and underscores only",
	emailFormat: "Enter a valid email address",
	passwordLength: "Use at least 8 characters",
	passwordDigit: "Include at least one digit",
	passwordsDiffer: "The passwords do not match",
	displayNameLength: "Enter a name of at least 2 characters",
	birthDateRequired: "Enter your date of birth",
	tooYoung: "You must be 16 or older to register",
	countryRequired: "Choose your country",
	referralCode: "A referral code has 6 capital letters or digits",
	termsRequired: "Accept the terms to create the account",
} as const;

export const usernameTaken = (name: string): string =>
	`"${name}" is already taken`;

export const USERNAME_SERVICE_ERROR =
	"The username service is unavailable. Try again.";
