import type { AnyScenario } from "../../types";
import { feedbackForm } from "./feedback-form";
import { newsletterSignup } from "./newsletter-signup";
import { schemaRegistration } from "./schema-registration";

/** Scenarios of the "basic" group, in catalog order. */
export const basicScenarios: AnyScenario[] = [
	newsletterSignup,
	feedbackForm,
	schemaRegistration,
];
