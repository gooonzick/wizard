import {
	combineValidators,
	createValidator,
	createWizard,
	requiredFields,
	type WizardContext,
	type WizardDefinition,
} from "@wizardkit/core";
import type { JobApplicationData } from "./types";

/** The backend that receives a finished application. */
export interface ApplicationService {
	submit: (application: JobApplicationData) => Promise<void>;
}

/** What the wizard expects to find in its context. */
export type JobApplicationContext = WizardContext & {
	applications: ApplicationService;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * personal → experience → education → skills → documents → review.
 *
 * Six plain steps in a row: the scenario is about what happens to them when
 * the page is reloaded, and the definition knows nothing about that. Saving
 * and restoring is the job of the persistence plugin (`persistence.ts`).
 */
export function createJobApplicationDefinition(): WizardDefinition<JobApplicationData> {
	return createWizard<JobApplicationData>("job-application")
		.step("personal", (step) =>
			step
				.title("About you")
				.next("experience")
				.validate(
					combineValidators(
						requiredFields<JobApplicationData>("fullName", "email", {
							messages: {
								fullName: "Enter your full name",
								email: "Enter your email address",
							},
						}),
						createValidator(
							(data) => data.email === "" || EMAIL.test(data.email),
							"Enter a valid email address",
							"email",
						),
					),
				),
		)
		.step("experience", (step) =>
			step
				.title("Experience")
				.next("education")
				.validate(
					combineValidators(
						requiredFields<JobApplicationData>("currentTitle", {
							messages: { currentTitle: "Enter your current job title" },
						}),
						createValidator(
							(data) =>
								data.yearsOfExperience !== null && data.yearsOfExperience >= 0,
							"Enter your years of experience",
							"yearsOfExperience",
						),
					),
				),
		)
		.step("education", (step) =>
			step
				.title("Education")
				.next("skills")
				.validate(
					combineValidators(
						requiredFields<JobApplicationData>("degree", {
							messages: { degree: "Choose your highest degree" },
						}),
						createValidator(
							(data) =>
								data.degree === "" ||
								data.degree === "none" ||
								data.school.trim() !== "",
							"Enter the school you graduated from",
							"school",
						),
					),
				),
		)
		.step("skills", (step) =>
			step
				.title("Skills")
				.next("documents")
				.required("primarySkill", {
					messages: { primarySkill: "Choose your strongest area" },
				}),
		)
		.step("documents", (step) =>
			step
				.title("Documents")
				.next("review")
				.validate(
					combineValidators(
						requiredFields<JobApplicationData>("resumeUrl", {
							messages: { resumeUrl: "Add a link to your résumé" },
						}),
						createValidator(
							(data) =>
								data.resumeUrl === "" || data.resumeUrl.startsWith("https://"),
							"The link must start with https://",
							"resumeUrl",
						),
					),
				),
		)
		.step("review", (step) =>
			step
				.title("Review")
				.validate(
					createValidator(
						(data) => data.confirmAccuracy,
						"Confirm that the information is accurate",
						"confirmAccuracy",
					),
				),
		)
		.onComplete(async (data, context) => {
			await (context as JobApplicationContext).applications.submit(data);
		})
		.build();
}
