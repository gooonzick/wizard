import { createJobApplicationDefinition } from "@wizardkit/example-scenarios/scenarios/state/job-application/definition";
import type { JobApplicationData } from "@wizardkit/example-scenarios/scenarios/state/job-application/types";
import { createContext, useContext } from "react";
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

/**
 * FINDING-27: `restore()` validates the step it restores, so a returning
 * user would find "required" messages on a step they have not tried to
 * leave. The form shows messages only once the user has pressed Continue
 * on this page.
 */
export const ErrorsShown = createContext(true);

export function useApplicationField<
	K extends keyof JobApplicationData & string,
>(name: K): FieldBinding<JobApplicationData[K]> {
	const field = useField<JobApplicationData, K>(name);
	return useContext(ErrorsShown) ? field : { ...field, error: undefined };
}
