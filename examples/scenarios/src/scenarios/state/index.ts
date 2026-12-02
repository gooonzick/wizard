import type { AnyScenario } from "../../types";
import { jobApplication } from "./job-application";
import { onboardingFunnel } from "./onboarding-funnel";
import { paywallStep } from "./paywall-step";
import { priceCalculator } from "./price-calculator";
import { productConfigurator } from "./product-configurator";
import { serverDraft } from "./server-draft";

/** Scenarios of the "state" group, in catalog order. */
export const stateScenarios: AnyScenario[] = [
	jobApplication,
	serverDraft,
	onboardingFunnel,
	paywallStep,
	priceCalculator,
	productConfigurator,
];
