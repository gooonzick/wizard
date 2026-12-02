import {
	createValidator,
	createWizard,
	type StepGuard,
	type WizardContext,
	type WizardDefinition,
} from "@wizardkit/core";
import type { OnboardingData } from "./types";

/** The backend that marks an account as onboarded. */
export interface AccountService {
	finishOnboarding: (answers: OnboardingData) => Promise<void>;
}

/** What the wizard expects to find in its context. */
export type OnboardingContext = WizardContext & { accounts: AccountService };

const isDeveloper: StepGuard<OnboardingData> = (data) =>
	data.role === "developer";
const isDesigner: StepGuard<OnboardingData> = (data) =>
	data.role === "designer";
const isManager: StepGuard<OnboardingData> = (data) => data.role === "manager";
const otherwise: StepGuard<OnboardingData> = () => true;

/**
 * welcome → role → goals → (developer-setup | designer-setup | manager-setup)
 * → invite → done.
 *
 * The role decides which setup step follows the goals. `nextWhen` routes
 * there, and the `enabled` guard of each setup step marks the other two as
 * "skipped", so the progress counts the steps this user will see.
 *
 * Nothing here knows that the funnel is measured: the analytics and the
 * logging plugin watch it from outside (`plugins.ts`).
 */
export function createOnboardingDefinition(): WizardDefinition<OnboardingData> {
	return createWizard<OnboardingData>("onboarding-funnel")
		.step("welcome", (step) =>
			step
				.title("Welcome")
				.next("role")
				.required("displayName", {
					messages: { displayName: "Tell us what to call you" },
				}),
		)
		.step("role", (step) =>
			step
				.title("Your role")
				.next("goals")
				.required("role", { messages: { role: "Choose your role" } }),
		)
		.step("goals", (step) =>
			step
				.title("Your goal")
				.nextWhen([
					{ when: isDeveloper, to: "developer-setup" },
					{ when: isDesigner, to: "designer-setup" },
					// The role step lets nobody through without a role.
					{ when: otherwise, to: "manager-setup" },
				])
				.required("goal", { messages: { goal: "Choose what matters most" } }),
		)
		.step("developer-setup", (step) =>
			step
				.title("Connect your code")
				.enabled(isDeveloper)
				.next("invite")
				.required("repositoryHost", {
					messages: { repositoryHost: "Choose where your code lives" },
				}),
		)
		.step("designer-setup", (step) =>
			step
				.title("Connect your designs")
				.enabled(isDesigner)
				.next("invite")
				.required("designTool", {
					messages: { designTool: "Choose your design tool" },
				}),
		)
		.step("manager-setup", (step) =>
			step
				.title("Your team")
				.enabled(isManager)
				.next("invite")
				.validate(
					createValidator(
						(data) => data.teamSize !== null && data.teamSize >= 1,
						"Enter how many people are on your team",
						"teamSize",
					),
				),
		)
		.step("invite", (step) =>
			step
				.title("Invite a teammate")
				.next("done")
				.validate(
					createValidator(
						(data) => data.inviteEmail === "" || data.inviteEmail.includes("@"),
						"Enter an email address, or leave the field empty",
						"inviteEmail",
					),
				),
		)
		.step("done", (step) => step.title("All set"))
		.onComplete(async (data, context) => {
			await (context as OnboardingContext).accounts.finishOnboarding(data);
		})
		.build();
}
