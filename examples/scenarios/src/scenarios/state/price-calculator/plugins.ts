import type { WizardPlugin } from "@wizardkit/core";
import type { QuoteFixture } from "./fixture";
import type { QuoteData } from "./types";

/**
 * Keeps a history of the quote: every change of the data, with the total it
 * was told about. A plugin hears data changes in `onDataChange`, whoever
 * made them: the user through `updateField`, or the application through the
 * `updateData` that writes the dependent fields.
 */
export function createPriceHistoryPlugin(
	fixture: QuoteFixture,
): WizardPlugin<QuoteData> {
	return {
		name: "price-history",
		onDataChange(_previous, next, changedFields) {
			fixture.heard.push(`${changedFields.join(",")} | total ${next.total}`);
		},
	};
}
