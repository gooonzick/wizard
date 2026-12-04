import type { AnyScenario } from "../../types";
import { fiftySteps } from "./fifty-steps";
import { nestedWizard } from "./nested-wizard";
import { reviewAndEdit } from "./review-and-edit";
import { urlSynced } from "./url-synced";

/** Scenarios of the "scale" group, in catalog order. */
export const scaleScenarios: AnyScenario[] = [
	fiftySteps,
	urlSynced,
	reviewAndEdit,
	nestedWizard,
];
