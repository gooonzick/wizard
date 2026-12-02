import { defineScenario } from "../../../define-scenario";
import type { ScenarioCreateOptions, ScenarioFixture } from "../../../types";
import { clearWhatNoLongerFits } from "./catalogue";
import { createLaptopDefinition, type LaptopContext } from "./definition";
import { laptopFields } from "./fields";
import { initialLaptopData, type LaptopData } from "./types";
import { laptopWalkthroughs } from "./walkthroughs";

/** What one run keeps outside the wizard: the orders that were placed. */
interface LaptopFixture extends ScenarioFixture {
	orders: LaptopData[];
}

function createLaptopFixture(): LaptopFixture {
	const fixture: LaptopFixture = {
		orders: [],
		observe: () => ({ orders: fixture.orders }),
	};
	return fixture;
}

/**
 * A configuration saved last year: the Air came with the M2 chip then.
 * `reset(data)` takes it as it is. It fires no `onDataChange`, so the
 * cascading reset does not look at it either.
 */
const lastYear = (): LaptopData => ({
	...initialLaptopData,
	model: "air",
	chip: "m2",
	memory: "8gb",
	storage: "256gb",
	charger: "35w",
	delivery: "courier",
});

export const productConfigurator = defineScenario<
	LaptopData,
	ScenarioCreateOptions,
	LaptopFixture
>({
	id: "product-configurator",
	group: "state",
	title: "Product configurator",
	summary:
		"A laptop whose chips, memory, chargers and stores depend on earlier answers: a new model clears what no longer fits, and the review finds every step that needs another look.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"StepBuilder.enabled",
		"requiredFields",
		"createValidator",
		"combineValidators",
		"WizardMachine.validate",
		"WizardMachine.validateAll",
		"ValidationSummary",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"WizardMachine.reset",
		"WizardMachine.updateData",
		"WizardEvents.onDataChange",
		"WizardContext",
		"dependent fields",
		"reset with data",
	],
	createFixture: createLaptopFixture,
	create: (_options, fixture = createLaptopFixture()) => {
		const context: LaptopContext = {
			orders: {
				place: (order) => {
					fixture.orders.push({ ...order });
				},
			},
		};
		return {
			definition: createLaptopDefinition(),
			initialData: { ...initialLaptopData },
			context,
			resets: { "last-year": lastYear() },
			derive: clearWhatNoLongerFits,
		};
	},
	fields: laptopFields,
	walkthroughs: laptopWalkthroughs,
});
