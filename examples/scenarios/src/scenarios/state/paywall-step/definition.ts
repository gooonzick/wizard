import {
	createValidator,
	createWizard,
	type StepGuard,
	type WizardContext,
	type WizardDefinition,
} from "@wizardkit/core";
import type { ReportServices } from "./fixture";
import type { ReportData } from "./types";

/** What the report builder expects to find in the wizard context. */
export type ReportContext = WizardContext & { reports: ReportServices };

/** The step that needs a paid plan. The paywall plugin guards it. */
export const PAID_STEP = "advanced";

const customises: StepGuard<ReportData> = (data) => data.customise;
const otherwise: StepGuard<ReportData> = () => true;

/**
 * source → layout → (advanced) → delivery → review.
 *
 * The advanced step is on the path only while "customise" is ticked: the
 * `nextWhen` of the layout step routes there, and the `enabled` guard keeps
 * it out of the progress otherwise.
 *
 * Nothing here knows about plans. That the advanced step needs the Pro plan
 * is a rule of the product, not of the form, so a plugin enforces it for
 * every way of getting there (see `plugins.ts`).
 */
export function createReportDefinition(): WizardDefinition<ReportData> {
	return createWizard<ReportData>("report-builder")
		.step("source", (step) =>
			step
				.title("Data source")
				.next("layout")
				.required("reportName", "dataset", {
					messages: {
						reportName: "Give the report a name",
						dataset: "Choose a data set",
					},
				}),
		)
		.step("layout", (step) =>
			step
				.title("Layout")
				.nextWhen([
					{ when: customises, to: PAID_STEP },
					{ when: otherwise, to: "delivery" },
				])
				// Runs before the plugins are asked: a veto does not undo it.
				.onSubmit((_data, ctx) => {
					(ctx as ReportContext).reports.saveDraft();
				}),
		)
		.step(PAID_STEP, (step) =>
			step
				.title("Advanced options")
				.enabled(customises)
				.next("delivery")
				.required("schedule", {
					messages: { schedule: "Choose how often the report is sent" },
				}),
		)
		.step("delivery", (step) =>
			step
				.title("Delivery")
				.next("review")
				.validate(
					createValidator(
						(data) => /^\S+@\S+\.\S+$/.test(data.recipient),
						"Enter the email address the report goes to",
						"recipient",
					),
				),
		)
		.step("review", (step) =>
			step
				.title("Review")
				.validate(
					createValidator(
						(data) => data.confirmed,
						"Confirm the report to create it",
						"confirmed",
					),
				),
		)
		.onComplete((data, ctx) => {
			(ctx as ReportContext).reports.deliver(data);
		})
		.build();
}
