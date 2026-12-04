import type { WizardContext } from "@wizardkit/core";
import type { ScenarioFixture } from "../../../types";
import { summarise } from "./sections";
import type { RentalApplicationData } from "./types";

/** What one walkthrough run can look at besides the wizard. */
export interface ReviewAndEditFixture extends ScenarioFixture {
	/** The summary the review step last prepared, one line per section. */
	summary: string[];
	/** The applications the letting agency received. */
	submitted: RentalApplicationData[];
}

export function createReviewAndEditFixture(): ReviewAndEditFixture {
	const fixture: ReviewAndEditFixture = {
		summary: [],
		submitted: [],
		observe: () => ({
			summary: [...fixture.summary],
			submitted: fixture.submitted.map((application) => ({ ...application })),
		}),
	};
	return fixture;
}

/** What the application form expects to find in the wizard context. */
export type RentalContext = WizardContext & {
	/** Builds what the review step lists: called when the step is entered. */
	review: { prepare: (application: RentalApplicationData) => void };
	agency: { submit: (application: RentalApplicationData) => Promise<void> };
};

export function createRentalContext(
	fixture: ReviewAndEditFixture,
): RentalContext {
	return {
		review: {
			prepare(application) {
				fixture.summary = summarise(application);
			},
		},
		agency: {
			async submit(application) {
				fixture.submitted.push({ ...application });
			},
		},
	};
}
