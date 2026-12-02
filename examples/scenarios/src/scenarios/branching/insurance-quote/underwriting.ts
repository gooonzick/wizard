import type { WizardContext } from "@wizardkit/core";
import type { InsuranceQuoteOptions } from "./types";

/** The underwriting rules the quote depends on, kept outside the wizard. */
export interface UnderwritingRules {
	/**
	 * The age from which a life policy needs a medical exam. Throws while the
	 * rules cannot be read.
	 */
	medicalExamAge: () => number;
}

/** What the insurance quote expects to find in the wizard context. */
export type QuoteContext = WizardContext & { underwriting: UnderwritingRules };

export const RULES_UNAVAILABLE =
	"The underwriting rules for life insurance are unavailable";

/** In-memory rules: always there unless told otherwise. */
export function createUnderwritingRules(
	options: InsuranceQuoteOptions = {},
): UnderwritingRules {
	return {
		medicalExamAge() {
			if (options.rulesUnavailable) {
				throw new Error(RULES_UNAVAILABLE);
			}
			return 50;
		},
	};
}
