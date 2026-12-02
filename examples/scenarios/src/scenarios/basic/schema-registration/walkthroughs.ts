import type { KnownIssue, Walkthrough } from "../../../types";
import { USERNAME_SERVICE_ERROR } from "./rules";
import {
	initialRegistrationData,
	type RegisteredAccount,
	type RegistrationData,
	type RegistrationOptions,
	type SchemaLibrary,
} from "./types";

type RegistrationWalkthrough = Walkthrough<
	RegistrationData,
	RegistrationOptions
>;

const account: Partial<RegistrationData> = {
	username: "grace_h",
	email: "grace@example.com",
};

const passwords: Partial<RegistrationData> = {
	password: "correct horse 1",
	confirmPassword: "correct horse 1",
};

const profile: Partial<RegistrationData> = {
	displayName: "Grace Hopper",
	birthDate: "1986-12-09",
	country: "us",
};

const registered: RegisteredAccount = {
	username: "grace_h",
	email: "grace@example.com",
	displayName: "Grace Hopper",
	country: "us",
	newsletter: false,
};

const ADA_IS_TAKEN = '"ada" is already taken';

// ---------------------------------------------------------------------------
// Library bugs these walkthroughs expose
// (docs/superpowers/plans/2026-12-02-example-scenarios-findings.md)
// ---------------------------------------------------------------------------

// FINDING-6 and FINDING-7. `validate()` writes its answer into whatever the
// state is when the validator returns. Only reset(), cancel() and restore()
// supersede it: a newer validation of the same step does not (FINDING-6),
// and a navigation to another step does not either (FINDING-7).
const staleAnswerOverNewer = (
	observed: KnownIssue["observed"],
): KnownIssue => ({
	finding:
		"FINDING-6: a validation overtaken by a newer one of the same step still writes its result",
	observed,
});
const staleAnswerOnAnotherStep = (
	observed: KnownIssue["observed"],
): KnownIssue => ({
	finding:
		"FINDING-7: a validation that ends after the wizard has moved on writes its result onto the new step",
	observed,
});

// FINDING-8. goNext() validates the data it finds when it starts and moves
// on with the data it finds when the validator returns.
const movedOnWithUncheckedData: KnownIssue = {
	finding:
		"FINDING-8: goNext() leaves a step whose data changed while it was being validated",
	observed: { result: "ok", step: "password" },
};

// FINDING-9. A validator that throws makes validate() answer "invalid", but
// nothing is written: isValid and validationErrors keep what the validation
// before it said.
const thrownValidatorNotInState = (
	observed: KnownIssue["observed"],
): KnownIssue => ({
	finding:
		"FINDING-9: the result of a validation whose validator threw is not written into the state",
	observed,
});

// FINDING-10. One flag for "this failure was reported already" is shared by
// every validation that is in flight.
const refusalNotReported: KnownIssue = {
	finding:
		"FINDING-10: a refused goNext() is not reported to onError when a validate() threw meanwhile",
	environments: ["machine"],
	observed: { events: ["error:Error"] },
};

// FINDING-13. createStandardSchemaValidator keeps one message per field, the
// last one. It joins the messages of form-level issues with "; ".
const fieldMessageLost: KnownIssue = {
	finding:
		"FINDING-13: createStandardSchemaValidator keeps only the last issue of a field",
	observed: { errors: { password: "Include at least one digit" } },
};

/**
 * The walkthroughs for one schema library. They are the same for both: what
 * the wizard shows must not depend on who wrote the schema.
 */
function walkthroughsFor(library: SchemaLibrary): RegistrationWalkthrough[] {
	const happyPath: RegistrationWalkthrough = {
		id: `${library}-happy-path`,
		title: `Registers an account (${library})`,
		options: { library },
		steps: [
			{
				expect: {
					step: "account",
					completed: false,
					isLastStep: false,
					isValid: true,
					progress: 0,
					errors: [],
					banner: null,
					statuses: {
						account: "active",
						password: "pristine",
						profile: "pristine",
						confirm: "pristine",
					},
					visibleFields: ["username", "email"],
					data: initialRegistrationData,
					fixture: { checks: [], registered: [] },
					history: ["account"],
				},
			},
			{ do: "fill", data: account },
			{
				do: "next",
				expect: {
					step: "password",
					progress: 25,
					visibleFields: ["password", "confirmPassword"],
					statuses: { account: "completed", password: "active" },
					// The service was asked once, for the name that was entered.
					fixture: { checks: ["grace_h"] },
				},
			},
			{ do: "fill", data: passwords },
			{
				do: "next",
				expect: {
					step: "profile",
					progress: 50,
					visibleFields: [
						"displayName",
						"birthDate",
						"country",
						"referralCode",
					],
				},
			},
			{ do: "fill", data: profile },
			{
				do: "next",
				expect: {
					step: "confirm",
					progress: 75,
					isLastStep: true,
					visibleFields: ["acceptTerms", "newsletter"],
					history: ["account", "password", "profile", "confirm"],
				},
			},
			{ do: "fill", data: { acceptTerms: true } },
			{
				do: "next",
				expect: {
					step: "confirm",
					completed: true,
					progress: 100,
					banner: null,
					errors: [],
					statuses: {
						account: "completed",
						password: "completed",
						profile: "completed",
						confirm: "completed",
					},
					// The last step validates the request and asks nobody again.
					fixture: { checks: ["grace_h"], registered: [registered] },
					events: ["complete"],
				},
			},
		],
	};

	const schemaMessages: RegistrationWalkthrough = {
		id: `${library}-schema-messages`,
		title: `Every schema issue reaches its field (${library})`,
		options: { library },
		steps: [
			{
				do: "next",
				refused: true,
				expect: {
					step: "account",
					isValid: false,
					errors: {
						username: "Use 3 to 20 characters",
						email: "Enter a valid email address",
					},
					statuses: { account: "error" },
					banner: null,
					// A name the schema rejects is not sent to the service.
					fixture: { checks: [] },
					events: ["error:WizardValidationError"],
				},
			},
			{ do: "fill", data: { username: "Grace Hopper", email: "grace@" } },
			{
				do: "validate",
				expect: {
					isValid: false,
					errors: {
						username: "Use lowercase letters, digits and underscores only",
						email: "Enter a valid email address",
					},
					fixture: { checks: [] },
				},
			},
			{ do: "fill", data: { username: "ada", email: "grace@example.com" } },
			{
				// The schema is satisfied; the service is not.
				do: "next",
				refused: true,
				expect: {
					step: "account",
					isValid: false,
					errors: { username: ADA_IS_TAKEN },
					banner: null,
					fixture: { checks: ["ada"] },
				},
			},
			{ do: "fill", data: { username: "grace_h" } },
			{
				do: "validate",
				expect: {
					isValid: true,
					errors: [],
					statuses: { account: "active" },
					fixture: { checks: ["ada", "grace_h"] },
				},
			},
			{
				// Next validates for itself: it does not trust the last validate().
				do: "next",
				expect: {
					step: "password",
					fixture: { checks: ["ada", "grace_h", "grace_h"] },
				},
			},
			{
				// An empty password breaks two rules of one field.
				do: "next",
				refused: true,
				expect: {
					step: "password",
					isValid: false,
					errors: {
						password: "Use at least 8 characters; Include at least one digit",
					},
					statuses: { password: "error" },
				},
				knownIssue: fieldMessageLost,
			},
			{ do: "fill", data: { password: "hunter2", confirmPassword: "hunter" } },
			{
				// A rule about one field and a rule about two, at once.
				do: "next",
				refused: true,
				expect: {
					errors: {
						password: "Use at least 8 characters",
						confirmPassword: "The passwords do not match",
					},
				},
			},
			{ do: "fill", data: { password: "correct horse 1" } },
			{
				do: "next",
				refused: true,
				expect: {
					step: "password",
					errors: { confirmPassword: "The passwords do not match" },
				},
			},
			{ do: "fill", data: { confirmPassword: "correct horse 1" } },
			{ do: "next", expect: { step: "profile", isValid: true, errors: [] } },
			{
				do: "next",
				refused: true,
				expect: {
					step: "profile",
					errors: {
						displayName: "Enter a name of at least 2 characters",
						birthDate: "Enter your date of birth",
						country: "Choose your country",
					},
				},
			},
			{
				// A refinement on a date, and blanks that the schema trims away.
				do: "fill",
				data: {
					displayName: "   G   ",
					birthDate: "2015-06-01",
					country: "de",
				},
			},
			{
				do: "validate",
				expect: {
					isValid: false,
					errors: {
						displayName: "Enter a name of at least 2 characters",
						birthDate: "You must be 16 or older to register",
					},
				},
			},
			{
				do: "fill",
				data: {
					displayName: "Grace Hopper",
					// The last day that is old enough.
					birthDate: "2010-12-02",
					referralCode: "wiz",
				},
			},
			{
				do: "next",
				refused: true,
				expect: {
					errors: {
						referralCode: "A referral code has 6 capital letters or digits",
					},
				},
			},
			{ do: "fill", data: { referralCode: "WIZ026" } },
			{ do: "next", expect: { step: "confirm", isValid: true, errors: [] } },
			{
				do: "next",
				refused: true,
				expect: {
					step: "confirm",
					completed: false,
					isValid: false,
					// The schema has no message for this one: the wizard's own.
					errors: { acceptTerms: "Accept the terms to create the account" },
					statuses: { confirm: "error" },
					fixture: { registered: [] },
				},
			},
			{ do: "fill", data: { acceptTerms: true, newsletter: true } },
			{
				do: "next",
				expect: {
					completed: true,
					errors: [],
					fixture: {
						registered: [
							{
								username: "grace_h",
								email: "grace@example.com",
								displayName: "Grace Hopper",
								country: "de",
								newsletter: true,
							},
						],
					},
				},
			},
		],
	};

	const invalidDataCaughtAtConfirm: RegistrationWalkthrough = {
		id: `${library}-request-checked-at-confirm`,
		title: `The last step validates the whole request (${library})`,
		options: { library },
		steps: [
			{ do: "fill", data: account },
			{ do: "next" },
			{ do: "fill", data: passwords },
			{ do: "next" },
			{ do: "fill", data: profile },
			{ do: "next", expect: { step: "confirm", progress: 75 } },
			{ do: "fill", data: { acceptTerms: true } },
			// Back to two steps that were completed, to break both.
			{ do: "goTo", step: "password", expect: { step: "password" } },
			{ do: "fill", data: { password: "another horse 2" } },
			{
				do: "goTo",
				step: "account",
				options: { skipValidation: true },
				expect: { step: "account", statuses: { password: "completed" } },
			},
			{ do: "fill", data: { email: "grace@" } },
			{
				// The step that is left says no…
				do: "goTo",
				step: "confirm",
				refused: true,
				expect: {
					step: "account",
					errors: { email: "Enter a valid email address" },
					statuses: { account: "error" },
				},
			},
			{
				// …unless it is not asked.
				do: "goTo",
				step: "confirm",
				options: { skipValidation: true },
				expect: {
					step: "confirm",
					isLastStep: true,
					isValid: true,
					errors: [],
					statuses: {
						account: "visited",
						password: "completed",
						profile: "completed",
						confirm: "active",
					},
					progress: 50,
				},
			},
			{
				do: "next",
				refused: true,
				expect: {
					step: "confirm",
					completed: false,
					isValid: false,
					// Issues at ["account", "email"] and ["credentials",
					// "confirmPassword"], under the names of the wizard's fields.
					// Neither is a field of this step.
					errors: {
						email: "Enter a valid email address",
						confirmPassword: "The passwords do not match",
					},
					visibleFields: ["acceptTerms", "newsletter"],
					statuses: { confirm: "error" },
					fixture: { registered: [] },
				},
			},
			{
				do: "goTo",
				step: "account",
				options: { skipValidation: true },
				expect: {
					step: "account",
					errors: [],
					statuses: { account: "active" },
				},
			},
			{ do: "fill", data: { email: "grace@example.com" } },
			{ do: "next", expect: { step: "password", errors: [] } },
			{
				do: "next",
				refused: true,
				expect: {
					step: "password",
					errors: { confirmPassword: "The passwords do not match" },
				},
			},
			{ do: "fill", data: { confirmPassword: "another horse 2" } },
			{ do: "next", expect: { step: "profile" } },
			{ do: "next", expect: { step: "confirm", progress: 75 } },
			{
				do: "next",
				expect: {
					completed: true,
					fixture: { registered: [registered] },
				},
			},
		],
	};

	const staleAnswerOverwritesNewer: RegistrationWalkthrough = {
		id: `${library}-stale-answer-overwrites-newer`,
		title: `Two checks answered out of order: the older answer must not win (${library})`,
		options: { library, hold: ["username:ada", "username:grace_h"] },
		steps: [
			{ do: "fill", data: { username: "ada", email: "grace@example.com" } },
			{
				do: "validate",
				pending: "first",
				expect: {
					step: "account",
					busy: ["first", "validate:account"],
					fixture: { checks: ["ada"], waiting: ["username:ada"] },
					// A validation is not a navigation: the machine is free.
					isBusy: false,
					loading: { isValidating: true, isNavigating: false },
				},
			},
			// The user does not wait for the answer and types another name.
			{
				do: "fill",
				data: { username: "grace_h" },
				expect: { busy: ["first", "validate:account"], isValid: true },
			},
			{
				do: "validate",
				pending: "second",
				expect: {
					step: "account",
					busy: ["first", "second", "validate:account"],
					fixture: {
						checks: ["ada", "grace_h"],
						waiting: ["username:ada", "username:grace_h"],
					},
					isValid: true,
					errors: [],
				},
			},
			{ do: "release", gate: "username:grace_h" },
			{
				// The answer for the name on screen.
				do: "await",
				pending: "second",
				expect: {
					step: "account",
					busy: ["first", "validate:account"],
					isValid: true,
					errors: [],
					data: { username: "grace_h" },
					loading: { isValidating: true },
				},
			},
			{ do: "release", gate: "username:ada" },
			{
				// The answer for a name that is no longer there.
				do: "await",
				pending: "first",
				expect: {
					step: "account",
					isValid: true,
					errors: {},
					data: { username: "grace_h" },
					banner: null,
					statuses: { account: "active" },
					loading: { isValidating: false },
				},
				knownIssue: staleAnswerOverNewer({
					isValid: false,
					errors: { username: ADA_IS_TAKEN },
				}),
			},
			{
				// Next validates again, so the wrong verdict does not hold the user.
				do: "next",
				expect: {
					step: "password",
					isValid: true,
					errors: [],
					fixture: { checks: ["ada", "grace_h", "grace_h"] },
				},
			},
		],
	};

	const stalePassHidesAnError: RegistrationWalkthrough = {
		id: `${library}-stale-pass-hides-an-error`,
		title: `A late "available" must not clear the error of the name on screen (${library})`,
		options: { library, hold: ["username:grace_h"] },
		steps: [
			{ do: "fill", data: account },
			{
				do: "validate",
				pending: "first",
				expect: {
					step: "account",
					busy: ["first", "validate:account"],
					fixture: { checks: ["grace_h"] },
				},
			},
			{
				do: "fill",
				data: { username: "ada" },
				expect: { busy: ["first", "validate:account"], isValid: true },
			},
			{
				// Refused for the name that is entered now.
				do: "next",
				refused: true,
				expect: {
					step: "account",
					busy: ["first", "validate:account"],
					isValid: false,
					errors: { username: ADA_IS_TAKEN },
					statuses: { account: "error" },
					fixture: { checks: ["grace_h", "ada"] },
				},
			},
			{ do: "release", gate: "username:grace_h" },
			{
				do: "await",
				pending: "first",
				expect: {
					step: "account",
					data: { username: "ada" },
					isValid: false,
					errors: { username: ADA_IS_TAKEN },
					statuses: { account: "error" },
				},
				knownIssue: staleAnswerOverNewer({
					isValid: true,
					errors: {},
					// "A validation that passes clears the mark": this one passed
					// for another name.
					"statuses.account": "active",
				}),
			},
			{
				do: "next",
				refused: true,
				expect: {
					step: "account",
					isValid: false,
					errors: { username: ADA_IS_TAKEN },
					statuses: { account: "error" },
				},
			},
		],
	};

	const staleAnswerOnNextStep: RegistrationWalkthrough = {
		id: `${library}-stale-answer-on-next-step`,
		title: `A check answered after the step was left must not touch the next step (${library})`,
		options: { library, hold: ["username:ada"] },
		steps: [
			{ do: "fill", data: { username: "ada", email: "grace@example.com" } },
			{
				do: "validate",
				pending: "stale",
				expect: { step: "account", busy: ["stale", "validate:account"] },
			},
			{
				do: "fill",
				data: { username: "grace_h" },
				expect: { busy: ["stale", "validate:account"], isValid: true },
			},
			{
				// The gate of this name is open: the wizard moves on at once.
				do: "next",
				expect: {
					step: "password",
					busy: ["stale", "validate:account"],
					isValid: true,
					errors: [],
					statuses: { account: "completed", password: "active" },
					fixture: { checks: ["ada", "grace_h"] },
				},
			},
			{ do: "release", gate: "username:ada" },
			{
				do: "await",
				pending: "stale",
				expect: {
					step: "password",
					isValid: true,
					errors: {},
					visibleFields: ["password", "confirmPassword"],
					statuses: { account: "completed", password: "active" },
					banner: null,
				},
				// The password step shows an error about a username.
				knownIssue: staleAnswerOnAnotherStep({
					isValid: false,
					errors: { username: ADA_IS_TAKEN },
				}),
			},
			{ do: "fill", data: passwords },
			{ do: "next", expect: { step: "profile", isValid: true, errors: [] } },
		],
	};

	const typingDuringNext: RegistrationWalkthrough = {
		id: `${library}-typing-during-next`,
		title: `Next is pressed, and the name is changed before the check answers (${library})`,
		options: { library, hold: ["username:grace_h"] },
		steps: [
			{ do: "fill", data: account },
			{
				do: "next",
				pending: "go",
				expect: {
					step: "account",
					busy: ["go", "validate:account"],
					fixture: { checks: ["grace_h"], waiting: ["username:grace_h"] },
					isBusy: true,
					loading: { isNavigating: true },
				},
			},
			{
				// Nothing stops the user from typing while the wizard is busy.
				do: "fill",
				data: { username: "ada" },
				expect: {
					step: "account",
					data: { username: "ada" },
					busy: ["go", "validate:account"],
				},
			},
			{ do: "release", gate: "username:grace_h" },
			{
				// "grace_h" is available. The step holds "ada", which nobody
				// checked and which is taken.
				do: "await",
				pending: "go",
				refused: true,
				expect: {
					step: "account",
					completed: false,
					data: { username: "ada" },
				},
				knownIssue: movedOnWithUncheckedData,
			},
		],
	};

	const serviceErrorOnNext: RegistrationWalkthrough = {
		id: `${library}-service-error-on-next`,
		title: `The username service fails once, the second attempt goes through (${library})`,
		options: { library, failChecks: [1] },
		steps: [
			{ do: "fill", data: account },
			{
				do: "next",
				refused: true,
				expect: {
					step: "account",
					banner: USERNAME_SERVICE_ERROR,
					// What validate() answers for a validator that threw.
					isValid: false,
					errors: { general: "Validation error occurred" },
					statuses: { account: "error" },
					fixture: { checks: ["grace_h"] },
					// Reported once, as the error it is.
					events: ["error:Error"],
				},
				// The step is marked and the move refused, and the validation
				// slice still says that everything is fine.
				knownIssue: thrownValidatorNotInState({ isValid: true, errors: {} }),
			},
			{
				do: "next",
				expect: {
					step: "password",
					banner: null,
					isValid: true,
					errors: [],
					statuses: { account: "completed" },
					fixture: { checks: ["grace_h", "grace_h"] },
				},
			},
		],
	};

	const serviceErrorOnValidate: RegistrationWalkthrough = {
		id: `${library}-service-error-on-validate`,
		title: `A failed check must not leave the verdict of the check before it (${library})`,
		options: { library, failChecks: [2] },
		steps: [
			{ do: "fill", data: { username: "ada", email: "grace@example.com" } },
			{
				do: "validate",
				expect: {
					step: "account",
					isValid: false,
					errors: { username: ADA_IS_TAKEN },
					banner: null,
				},
			},
			{ do: "fill", data: { username: "grace_h" } },
			{
				// The service is down for this one. validate() resolves, as it
				// does for any invalid step.
				do: "validate",
				expect: {
					step: "account",
					banner: USERNAME_SERVICE_ERROR,
					isValid: false,
					errors: { general: "Validation error occurred" },
					statuses: { account: "active" },
					fixture: { checks: ["ada", "grace_h"] },
					events: ["error:Error"],
				},
				// The page still says that "ada" is taken, next to "grace_h".
				knownIssue: thrownValidatorNotInState({
					errors: { username: ADA_IS_TAKEN },
				}),
			},
			{
				do: "validate",
				expect: {
					isValid: true,
					errors: [],
					banner: null,
					fixture: { checks: ["ada", "grace_h", "grace_h"] },
				},
			},
		],
	};

	const doubleClickDuringCheck: RegistrationWalkthrough = {
		id: `${library}-double-click-during-check`,
		title: `Clicks during a pending check are refused and ask the service nothing (${library})`,
		options: { library, hold: ["username:grace_h"] },
		steps: [
			{ do: "fill", data: account },
			{
				do: "next",
				pending: "first",
				expect: {
					step: "account",
					busy: ["first", "validate:account"],
					fixture: { checks: ["grace_h"] },
					isBusy: true,
					loading: { isNavigating: true, isValidating: false },
				},
			},
			{
				do: "next",
				refused: true,
				expect: {
					step: "account",
					banner: null,
					busy: ["first", "validate:account"],
					fixture: { checks: ["grace_h"] },
				},
			},
			{
				do: "goTo",
				step: "password",
				options: { skipValidation: true },
				refused: true,
				expect: {
					step: "account",
					banner: null,
					busy: ["first", "validate:account"],
					statuses: { account: "active", password: "pristine" },
				},
			},
			{ do: "release", gate: "username:grace_h" },
			{
				do: "await",
				pending: "first",
				expect: {
					step: "password",
					banner: null,
					isValid: true,
					errors: [],
					statuses: { account: "completed", password: "active" },
					fixture: { checks: ["grace_h"] },
					loading: { isNavigating: false },
				},
			},
		],
	};

	const resetDuringValidate: RegistrationWalkthrough = {
		id: `${library}-reset-during-validate`,
		title: `A reset supersedes a pending check: its answer is dropped (${library})`,
		options: { library, hold: ["username:ada"] },
		steps: [
			{ do: "fill", data: { username: "ada", email: "grace@example.com" } },
			{
				do: "validate",
				pending: "check",
				expect: {
					step: "account",
					busy: ["check", "validate:account"],
					loading: { isValidating: true },
				},
			},
			{
				do: "reset",
				expect: {
					step: "account",
					data: initialRegistrationData,
					isValid: true,
					errors: [],
					// The check still runs; the binding's flag was forced off.
					busy: ["check", "validate:account"],
					loading: { isValidating: false },
				},
			},
			{ do: "release", gate: "username:ada" },
			{
				// "ada" is taken, and nobody is told: the form is empty again.
				do: "await",
				pending: "check",
				expect: {
					step: "account",
					data: initialRegistrationData,
					isValid: true,
					errors: [],
					banner: null,
					statuses: { account: "active" },
				},
			},
		],
	};

	const refusedMoveNotReported: RegistrationWalkthrough = {
		id: `${library}-refusal-reported-next-to-a-failed-check`,
		title: `A refused Next is reported even if another check failed meanwhile (${library})`,
		options: { library, hold: ["username:ada"], failChecks: [2] },
		steps: [
			{ do: "fill", data: { username: "ada", email: "grace@example.com" } },
			{
				do: "next",
				pending: "go",
				expect: {
					step: "account",
					busy: ["go", "validate:account"],
					fixture: { checks: ["ada"] },
				},
			},
			{
				// A second check of the same name, started by hand. It fails.
				do: "validate",
				expect: {
					step: "account",
					banner: USERNAME_SERVICE_ERROR,
					busy: ["go", "validate:account"],
					fixture: { checks: ["ada", "ada"] },
					events: ["error:Error"],
				},
			},
			{ do: "release", gate: "username:ada" },
			{
				do: "await",
				pending: "go",
				refused: true,
				expect: {
					step: "account",
					isValid: false,
					errors: { username: ADA_IS_TAKEN },
					statuses: { account: "error" },
					// The failed check, then the refusal of the move.
					events: ["error:Error", "error:WizardValidationError"],
				},
				knownIssue: refusalNotReported,
			},
		],
	};

	return [
		happyPath,
		schemaMessages,
		invalidDataCaughtAtConfirm,
		staleAnswerOverwritesNewer,
		stalePassHidesAnError,
		staleAnswerOnNextStep,
		typingDuringNext,
		serviceErrorOnNext,
		serviceErrorOnValidate,
		doubleClickDuringCheck,
		resetDuringValidate,
		refusedMoveNotReported,
	];
}

/** No library named: both validate one wizard, two steps each. */
const bothLibraries: RegistrationWalkthrough = {
	id: "both-libraries-in-one-wizard",
	title: "Zod and Valibot validate steps of the same wizard",
	steps: [
		{
			// Zod.
			do: "next",
			refused: true,
			expect: {
				step: "account",
				errors: {
					username: "Use 3 to 20 characters",
					email: "Enter a valid email address",
				},
			},
		},
		{ do: "fill", data: account },
		{ do: "next", expect: { step: "password" } },
		{ do: "fill", data: { password: "hunter2", confirmPassword: "hunter" } },
		{
			// Valibot.
			do: "next",
			refused: true,
			expect: {
				step: "password",
				errors: {
					password: "Use at least 8 characters",
					confirmPassword: "The passwords do not match",
				},
			},
		},
		{ do: "fill", data: passwords },
		{ do: "next", expect: { step: "profile" } },
		{
			// Zod.
			do: "next",
			refused: true,
			expect: {
				step: "profile",
				errors: {
					displayName: "Enter a name of at least 2 characters",
					birthDate: "Enter your date of birth",
					country: "Choose your country",
				},
			},
		},
		{ do: "fill", data: profile },
		{ do: "next", expect: { step: "confirm" } },
		{
			// Valibot, on the nested request.
			do: "next",
			refused: true,
			expect: {
				step: "confirm",
				errors: { acceptTerms: "Accept the terms to create the account" },
			},
		},
		{ do: "fill", data: { acceptTerms: true } },
		{
			do: "next",
			expect: { completed: true, fixture: { registered: [registered] } },
		},
	],
};

export const registrationWalkthroughs: RegistrationWalkthrough[] = [
	...walkthroughsFor("zod"),
	...walkthroughsFor("valibot"),
	bothLibraries,
];
