import {
	combineValidators,
	createValidator,
	createWizard,
	type LifecycleHook,
	requiredFields,
	type StepGuard,
	type StepId,
	type WizardDefinition,
} from "@wizardkit/core";
import { stepPath, type UrlSyncedContext, WELCOME_PATH } from "./router";
import type { SignupData } from "./types";

export const MESSAGES = {
	workEmail: "Enter your work email",
	password: "Use at least 8 characters",
	teamName: "Name your team",
	teamSize: "Choose a team size",
	plan: "Choose a plan",
	cardholderName: "Enter the name on the card",
	billingEmail: "Enter an email for the invoices",
	acceptTerms: "Accept the terms to create the workspace",
} as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const paid: StepGuard<SignupData> = (data) =>
	data.plan === "pro" || data.plan === "business";

/**
 * Shows the step the wizard has entered in the address bar.
 *
 * - The bar already shows it: nothing to do. That is the case when the URL
 *   brought the wizard here (a deep link, the browser's Back) and when the
 *   first step is entered a second time (React StrictMode builds the wizard
 *   twice).
 * - The step is the page the user came from: go back instead of pushing, so
 *   that a step back in the wizard is a step back in the browser and its
 *   Forward button returns.
 * - Otherwise push a new entry.
 *
 * What the router returns is returned to the wizard, which waits for it. A
 * router that refuses makes this hook throw: the navigation is refused and
 * reported, with the wizard on the step and the address bar behind.
 */
const show =
	(step: StepId): LifecycleHook<SignupData> =>
	(_data, ctx) => {
		const { router } = ctx as UrlSyncedContext;
		const path = stepPath(step);
		if (router.current() === path) {
			return;
		}
		return router.behind() === path ? router.back() : router.navigate(path);
	};

/**
 * account → team → plan → (billing) → confirm, one URL per step.
 *
 * The wizard drives the URL: every step tells the router in its `onEnter`.
 * The other direction, a URL that drives the wizard (the browser's Back and
 * Forward, a deep link), is the application's part: it listens to its router
 * and calls `goPrevious()` / `goTo()`. See `tests/url-synced.test.ts`.
 */
export function createSignupDefinition(): WizardDefinition<SignupData> {
	return createWizard<SignupData>("url-synced")
		.step("account", (step) =>
			step
				.title("Account")
				.next("team")
				.onEnter(show("account"))
				.validate(
					combineValidators(
						createValidator(
							(data) => EMAIL.test(data.workEmail),
							MESSAGES.workEmail,
							"workEmail",
						),
						createValidator(
							(data) => data.password.length >= 8,
							MESSAGES.password,
							"password",
						),
					),
				),
		)
		.step("team", (step) =>
			step
				.title("Team")
				.next("plan")
				.onEnter(show("team"))
				.validate(
					requiredFields<SignupData>("teamName", "teamSize", {
						messages: {
							teamName: MESSAGES.teamName,
							teamSize: MESSAGES.teamSize,
						},
					}),
				),
		)
		.step("plan", (step) =>
			step
				.title("Plan")
				.next("billing")
				.onEnter(show("plan"))
				.required("plan", { messages: { plan: MESSAGES.plan } }),
		)
		.step("billing", (step) =>
			step
				.title("Billing")
				// A free plan needs no card: the step is skipped.
				.enabled(paid)
				.next("confirm")
				.onEnter(show("billing"))
				.validate(
					combineValidators(
						requiredFields<SignupData>("cardholderName", {
							messages: { cardholderName: MESSAGES.cardholderName },
						}),
						createValidator(
							(data) => EMAIL.test(data.billingEmail),
							MESSAGES.billingEmail,
							"billingEmail",
						),
					),
				),
		)
		.step("confirm", (step) =>
			step
				.title("Confirm")
				.onEnter(show("confirm"))
				.validate(
					createValidator(
						(data) => data.acceptTerms,
						MESSAGES.acceptTerms,
						"acceptTerms",
					),
				),
		)
		.onComplete((_data, ctx) =>
			(ctx as UrlSyncedContext).router.navigate(WELCOME_PATH),
		)
		.build();
}
