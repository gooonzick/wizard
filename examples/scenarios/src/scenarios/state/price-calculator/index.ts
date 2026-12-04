import { createPersistencePlugin, type WizardPlugin } from "@wizardkit/core";
import { defineScenario } from "../../../define-scenario";
import { createQuoteDefinition, type QuoteContext } from "./definition";
import { quoteFields } from "./fields";
import { createQuoteFixture, type QuoteFixture } from "./fixture";
import { createPriceHistoryPlugin } from "./plugins";
import { deriveQuote, withAmounts } from "./pricing";
import { initialQuoteData, type QuoteData, type QuoteOptions } from "./types";
import { quoteWalkthroughs } from "./walkthroughs";

/** A customer's last order, with the amounts it adds up to. */
const reorder = (): QuoteData =>
	withAmounts({
		...initialQuoteData,
		product: "chair",
		quantity: 10,
		region: "fr",
	});

/**
 * The same order as it arrives from another system: the choices without the
 * amounts. `reset(data)` does not fire `onDataChange`, so nothing calculates
 * them.
 */
const imported = (): QuoteData => ({
	...initialQuoteData,
	product: "chair",
	quantity: 10,
	region: "fr",
});

export const priceCalculator = defineScenario<
	QuoteData,
	QuoteOptions,
	QuoteFixture
>({
	id: "price-calculator",
	group: "state",
	title: "Price calculator",
	summary:
		"A quote whose unit price, subtotal, discount, tax and total are dependent fields: every change of a choice recalculates them down a chain.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"requiredFields",
		"createValidator",
		"combineValidators",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardMachine.updateField",
		"WizardMachine.updateData",
		"WizardMachine.watchField",
		"WizardEvents.onDataChange",
		"WizardContext",
		"WizardPlugin",
		"WizardPlugin.onDataChange",
		"createPersistencePlugin",
		"PersistencePluginConfig.debounceMs",
		"dependent fields",
		"reset with data",
	],
	createFixture: createQuoteFixture,
	create: (options = {}, fixture = createQuoteFixture()) => {
		const context: QuoteContext = {
			orders: {
				place: (quote) => {
					fixture.orders.push({ ...quote });
				},
			},
		};
		const plugins: WizardPlugin<QuoteData>[] = [];
		if (options.persist) {
			// Registered first, before the plugin that listens to the changes.
			// The place of a plugin in the list does not matter to what it
			// survives: React StrictMode builds the wizard twice with these
			// plugin objects, and every one of them is destroyed for the first
			// wizard before it is initialised for the second.
			plugins.push(
				createPersistencePlugin<QuoteData>({
					// 0: a change is saved in the next microtask.
					debounceMs: 0,
					adapter: {
						load: () => fixture.draft,
						save: (snapshot) => {
							fixture.draft = structuredClone(snapshot);
						},
						clear: () => {
							fixture.draft = null;
						},
					},
				}),
			);
		}
		plugins.push(createPriceHistoryPlugin(fixture));
		return {
			definition: createQuoteDefinition(),
			initialData: { ...initialQuoteData },
			context,
			plugins,
			resets: { reorder: reorder(), imported: imported() },
			// The binding's onDataChange: a runner writes what this returns with
			// updateData. The fixture notes what it was asked about.
			derive: (data, changedFields) => {
				fixture.asked.push([...changedFields]);
				return deriveQuote(data, changedFields);
			},
		};
	},
	fields: quoteFields,
	walkthroughs: quoteWalkthroughs,
	dedicatedTests: [
		{
			features: ["WizardMachine.watchField"],
			file: "scenarios/tests/price-calculator.test.ts",
			why: "watchField is a subscription on WizardMachine. No binding exposes it, and a runner has no control for it.",
		},
	],
});
