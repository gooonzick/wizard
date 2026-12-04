import type { PersistedWizardSnapshot } from "@wizardkit/core";
import type { ScenarioFixture } from "../../../types";
import type { QuoteData } from "./types";

/** What one run of the calculator keeps outside the wizard. */
export interface QuoteFixture extends ScenarioFixture {
	/** What the persistence plugin stored: survives a remount. */
	draft: PersistedWizardSnapshot<QuoteData> | null;
	/**
	 * The `changedFields` of every call of `derive`, in call order: what the
	 * binding's `onDataChange` reported.
	 */
	asked: string[][];
	/**
	 * What the price-history plugin heard in its `onDataChange`, in call
	 * order: the changed fields and the total of the data it was handed, as
	 * `"tax,total | total 2100"`.
	 */
	heard: string[];
	/** The quotes that were ordered. */
	orders: QuoteData[];
}

export function createQuoteFixture(): QuoteFixture {
	const fixture: QuoteFixture = {
		draft: null,
		asked: [],
		heard: [],
		orders: [],
		observe: () => ({
			asked: fixture.asked.map((fields) => [...fields]),
			heard: [...fixture.heard],
			orders: fixture.orders,
			savedStep: fixture.draft?.state.currentStepId ?? null,
		}),
	};
	return fixture;
}
