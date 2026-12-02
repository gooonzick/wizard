import { createWizard } from "@wizardkit/core";
import { z } from "zod";

export const accountSchema = z.object({
	name: z.string().min(1, "Enter your name"),
	email: z.email("Enter a valid email"),
});

export const teamSchema = z.object({
	company: z.string().min(1, "Enter the company name"),
	seats: z
		.number("Enter the number of seats")
		.int("Enter a whole number")
		.min(2, "A team has at least 2 seats"),
});

export type SignupData = z.infer<typeof accountSchema> &
	z.infer<typeof teamSchema> & { isTeam: boolean };

export const initialSignupData: SignupData = {
	name: "",
	email: "",
	isTeam: false,
	company: "",
	seats: 2,
};

/**
 * Runs when the user confirms the last step. Replace the body with your own
 * request, and validate the data again on the server. If this throws, the
 * wizard stays on the review step so the user can try again.
 */
async function submitSignup(data: SignupData) {
	const response = await fetch("/api/signup", {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify(data),
	});
	// fetch() resolves on 4xx and 5xx responses, so check the status.
	if (!response.ok) throw new Error("Signup request failed");
}

/**
 * The whole flow lives here, not in the component: the order of the steps,
 * what each one validates, and when the team step applies.
 */
export const signupWizard = createWizard<SignupData>("signup")
	.initialStep("account")
	.step("account", (step) =>
		step.title("Account").validateWithSchema(accountSchema).next("plan"),
	)
	.step("plan", (step) => step.title("Plan").previous("account").next("team"))
	.step("team", (step) =>
		step
			.title("Team")
			// Skipped in both directions for personal accounts, and left out of
			// the progress count.
			.enabled((data) => data.isTeam)
			.validateWithSchema(teamSchema)
			.previous("plan")
			.next("review"),
	)
	.step("review", (step) => step.title("Review").previous("team"))
	.onComplete(submitSignup)
	.build();
