import {
	combineValidators,
	createValidator,
	createWizard,
	type LifecycleHook,
	requiredFields,
	type StepGuard,
	type WizardDefinition,
} from "@wizardkit/core";
import type { OnboardingContext } from "./services";
import type { OnboardingData } from "./types";

const URL_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The addresses typed into the invite box, one per line. */
export const invitedEmails = (data: OnboardingData): string[] =>
	data.inviteEmails
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => line !== "");

/** A team of one has nobody to invite. */
const hasTeammates: StepGuard<OnboardingData> = (data) =>
	data.teamSize !== "solo";

/** The answers so far are kept on the server whenever a step is left. */
const saveDraft: LifecycleHook<OnboardingData> = (data, ctx) =>
	(ctx as OnboardingContext).workspaces.saveDraft(data);

/**
 * workspace → team → invites (skipped for a team of one) → integrations →
 * finish.
 *
 * - Leaving a step saves a draft on the server (`onLeave`), in either
 *   direction.
 * - `onCancel` discards that draft before the wizard is reset. `cancel()`
 *   waits for it; when it rejects, the wizard is reset all the same and
 *   `cancel()` rejects with its error.
 * - `onComplete` creates the workspace. It never runs for a cancelled wizard.
 */
export function createOnboardingDefinition(): WizardDefinition<OnboardingData> {
	return createWizard<OnboardingData>("workspace-onboarding")
		.step("workspace", (step) =>
			step
				.title("Workspace")
				.next("team")
				.validate(
					combineValidators(
						requiredFields<OnboardingData>("workspaceName", "workspaceUrl", {
							messages: {
								workspaceName: "Give your workspace a name",
								workspaceUrl: "Choose an address for your workspace",
							},
						}),
						createValidator(
							(data) =>
								data.workspaceUrl === "" || URL_PATTERN.test(data.workspaceUrl),
							"Use lower-case letters, digits and hyphens",
							"workspaceUrl",
						),
					),
				)
				.onLeave(saveDraft),
		)
		.step("team", (step) =>
			step
				.title("Team")
				.next("invites")
				.validate(
					combineValidators(
						requiredFields<OnboardingData>("teamSize", "plan", {
							messages: {
								teamSize: "Tell us how many people will join",
								plan: "Choose a plan",
							},
						}),
						createValidator(
							(data) => !(data.teamSize === "large" && data.plan === "free"),
							"The Free plan covers up to 10 people",
							"plan",
						),
					),
				)
				.onLeave(saveDraft),
		)
		.step("invites", (step) =>
			step
				.title("Invite teammates")
				.enabled(hasTeammates)
				.next("integrations")
				.validate((data) => {
					if (data.inviteLater) {
						return { valid: true };
					}
					const emails = invitedEmails(data);
					if (emails.length === 0) {
						return {
							valid: false,
							errors: {
								inviteEmails:
									"Add at least one teammate, or choose to invite them later",
							},
						};
					}
					const wrong = emails.find((email) => !EMAIL_PATTERN.test(email));
					return wrong === undefined
						? { valid: true }
						: {
								valid: false,
								errors: { inviteEmails: `"${wrong}" is not an email address` },
							};
				})
				.onLeave(saveDraft),
		)
		.step("integrations", (step) =>
			step.title("Integrations").next("finish").onLeave(saveDraft),
		)
		.step("finish", (step) =>
			step
				.title("Finish")
				.validate(
					createValidator(
						(data) => data.acceptTerms,
						"Accept the terms to create the workspace",
						"acceptTerms",
					),
				)
				.onLeave(saveDraft),
		)
		.onComplete((data, ctx) =>
			(ctx as OnboardingContext).workspaces.create(data),
		)
		.onCancel((_data, ctx) =>
			(ctx as OnboardingContext).workspaces.discardDraft(),
		)
		.build();
}
