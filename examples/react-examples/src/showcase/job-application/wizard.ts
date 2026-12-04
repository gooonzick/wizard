import { createJobApplicationDefinition } from "@wizardkit/example-scenarios/scenarios/state/job-application/definition";
import type { JobApplicationData } from "@wizardkit/example-scenarios/scenarios/state/job-application/types";
import { type FieldBinding, useField } from "../shared/use-field";

// The wizard itself (six steps and their validators) and its persistence
// plugin are the catalog scenario `job-application`:
// examples/scenarios/src/scenarios/state/job-application.
// A definition holds no state, so one instance serves every mount.
export const applicationDefinition = createJobApplicationDefinition();

/** Every step of the definition, in order, with the title of its `meta`. */
export const APPLICATION_STEPS = Object.entries(
	applicationDefinition.steps,
).map(([id, step]) => ({ id, title: step.meta?.title ?? id }));

/** One field of the application as props for a control. */
export function useApplicationField<
	K extends keyof JobApplicationData & string,
>(name: K): FieldBinding<JobApplicationData[K]> {
	return useField<JobApplicationData, K>(name);
}
