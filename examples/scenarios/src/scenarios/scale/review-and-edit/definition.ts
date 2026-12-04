import {
	andGuards,
	createWizard,
	type StepGuard,
	type Validator,
	type WizardDefinition,
} from "@wizardkit/core";
import type { RentalContext } from "./application-service";
import {
	incompleteSection,
	isComplete,
	MESSAGES,
	needsGuarantor,
	SECTION_IDS,
	type SectionId,
	sectionErrors,
	sectionsBefore,
} from "./sections";
import type { RentalApplicationData } from "./types";

type Rental = RentalApplicationData;

const toResult = (errors: Record<string, string>) =>
	Object.keys(errors).length === 0 ? { valid: true } : { valid: false, errors };

/** The validator of one section of the form. */
const section =
	(id: SectionId): Validator<Rental> =>
	(data) =>
		toResult(sectionErrors(id, data));

/**
 * A step is unlocked once every section before it is complete. This is what
 * keeps the user from jumping ahead with `goTo`: a section can be opened
 * again at any time once it has been reached, and never before.
 */
const unlocked =
	(step: SectionId | "review"): StepGuard<Rental> =>
	(data) =>
		sectionsBefore(step).every((id) => isComplete(id, data));

/**
 * The review is the last word on the whole form. `goTo` can get here past
 * the guard (`skipGuards`) and past a step's own validation
 * (`skipValidation`), so the review checks every section again. The error of
 * an incomplete section is filed under the section's step id, which is no
 * field of this step.
 */
const reviewed: Validator<Rental> = (data) => {
	const errors: Record<string, string> = {};
	for (const id of SECTION_IDS) {
		if (!isComplete(id, data)) {
			errors[id] = incompleteSection(id);
		}
	}
	if (!data.confirmAccurate) {
		errors.confirmAccurate = MESSAGES.confirmAccurate;
	}
	return toResult(errors);
};

/**
 * applicant → household → income → (guarantor) → review.
 *
 * Every step after the first has an `enabled` guard:
 * - `unlocked(step)` locks a step until the sections before it are complete;
 * - the guarantor step is also skipped while no guarantor is needed.
 *
 * To the library a locked step is a disabled one. It has the status
 * "skipped", does not count in the progress and is not among the available
 * steps, and Next would pass over it. That cannot happen here: a step only
 * lets the user on when its own section is complete, which is exactly what
 * unlocks the next one.
 *
 * The guards are evaluated when the wizard navigates. An edit made from the
 * review can therefore lock steps that were already completed: their status
 * follows at the next navigation, not while the user types.
 */
export function createRentalDefinition(): WizardDefinition<Rental> {
	return createWizard<Rental>("review-and-edit")
		.step("applicant", (step) =>
			step.title("Applicant").next("household").validate(section("applicant")),
		)
		.step("household", (step) =>
			step
				.title("Household")
				.enabled(unlocked("household"))
				.next("income")
				.validate(section("household")),
		)
		.step("income", (step) =>
			step
				.title("Income")
				.enabled(unlocked("income"))
				.next("guarantor")
				.validate(section("income")),
		)
		.step("guarantor", (step) =>
			step
				.title("Guarantor")
				.enabled(andGuards(unlocked("guarantor"), needsGuarantor))
				.next("review")
				.validate(section("guarantor")),
		)
		.step("review", (step) =>
			step
				.title("Review")
				.enabled(unlocked("review"))
				// What the step lists is built when it is entered.
				.onEnter((data, ctx) => (ctx as RentalContext).review.prepare(data))
				.validate(reviewed),
		)
		.onComplete(async (data, ctx) => {
			await (ctx as RentalContext).agency.submit(data);
		})
		.build();
}
