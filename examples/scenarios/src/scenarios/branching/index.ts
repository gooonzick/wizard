import type { AnyScenario } from "../../types";
import { checkout } from "./checkout";
import { eligibilityScreener } from "./eligibility-screener";
import { insuranceQuote } from "./insurance-quote";
import { loanApplication } from "./loan-application";
import { skipLogicSurvey } from "./skip-logic-survey";
import { supportTriage } from "./support-triage";

/** Scenarios of the "branching" group, in catalog order. */
export const branchingScenarios: AnyScenario[] = [
	checkout,
	insuranceQuote,
	loanApplication,
	skipLogicSurvey,
	supportTriage,
	eligibilityScreener,
];
