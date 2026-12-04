import { defineScenario } from "../../../define-scenario";
import type { ScenarioCreateOptions } from "../../../types";
import {
	createBookingContext,
	createNestedWizardFixture,
	type NestedWizardFixture,
} from "./booking-service";
import { createTripDefinition } from "./definition";
import { nestedWizardFields } from "./fields";
import { createPresets } from "./presets";
import { initialTripData, type TripData } from "./types";
import { nestedWizardWalkthroughs } from "./walkthroughs";

export const nestedWizard = defineScenario<
	TripData,
	ScenarioCreateOptions,
	NestedWizardFixture
>({
	id: "nested-wizard",
	group: "scale",
	title: "Nested wizard on two machines",
	summary:
		"A group booking whose travellers step hosts a second wizard, one run per traveller. The library has no sub-wizards, so two wizards work side by side: the walkthroughs run the booking, and tests of their own run the booking and a traveller's form together.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"StepBuilder.enabled",
		"StepBuilder.required",
		"requiredFields",
		"createValidator",
		"combineValidators",
		"WizardMachine.validateAll",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardMachine.updateData",
		"WizardContext",
		"WizardDestroyedError",
		"createPersistencePlugin",
		"reset with data",
		"two machines",
	],
	createFixture: createNestedWizardFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (_options, fixture = createNestedWizardFixture()) => ({
		definition: createTripDefinition(),
		initialData: structuredClone(initialTripData),
		context: createBookingContext(fixture),
		resets: createPresets(),
	}),
	fields: nestedWizardFields,
	walkthroughs: nestedWizardWalkthroughs,
	dedicatedTests: [
		{
			features: [
				"WizardMachine.updateData",
				"WizardDestroyedError",
				"createPersistencePlugin",
				"two machines",
			],
			file: "scenarios/tests/nested-wizard.test.ts",
			why: "The generic runner renders one wizard. The inner wizard, its result in the outer data, Back, reset and cancel across the two machines and the persistence of both need two machines side by side. So does a wizard that is destroyed: an inner machine that was taken down while it submitted completes nothing, and one that is called afterwards refuses. Headless.",
		},
		{
			features: ["WizardMachine.updateData", "two machines"],
			file: "react-examples/tests/nested-wizard.test.tsx",
			why: "The same coordination in a binding: two useWizard hooks, the inner one in a component the outer step renders.",
		},
	],
});
