import { defineScenario } from "../../../define-scenario";
import {
	type CheckInContext,
	createAirline,
	createCheckInFixture,
	createSessionPlugin,
} from "./airline";
import { createCheckInDefinition } from "./definition";
import { checkInFields } from "./fields";
import {
	type CheckInData,
	type CheckInFixture,
	type CheckInOptions,
	initialCheckInData,
} from "./types";
import { checkInWalkthroughs } from "./walkthroughs";

export const flightCheckIn = defineScenario<
	CheckInData,
	CheckInOptions,
	CheckInFixture
>({
	id: "flight-check-in",
	group: "async",
	title: "Flight check-in with timeout",
	summary:
		"Asynchronous validators and hooks that a session timeout (reset) or a cancel meets in mid-flight: what a superseded operation leaves behind.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"WizardBuilder.onCancel",
		"StepBuilder.onEnter",
		"StepBuilder.onLeave",
		"StepBuilder.onSubmit",
		"StepBuilder.required",
		"createValidator",
		"combineValidators",
		"WizardMachine.validate",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"GoToOptions.skipGuards",
		"GoToOptions.skipLifecycle",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardMachine.isBusy",
		"loading.isNavigating",
		"loading.isSubmitting",
		"WizardContext",
		"WizardPlugin",
		"WizardPlugin.onReset",
		"async validator",
		"superseded operations",
	],
	createFixture: createCheckInFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (options = {}, fixture = createCheckInFixture(options)) => {
		const seatMap: CheckInContext["seatMap"] = { loaded: [] };
		const context: CheckInContext = {
			airline: createAirline(options, fixture, seatMap),
			seatMap,
		};
		return {
			definition: createCheckInDefinition(),
			initialData: { ...initialCheckInData },
			context,
			plugins: [createSessionPlugin(fixture, seatMap)],
		};
	},
	fields: checkInFields,
	walkthroughs: checkInWalkthroughs,
	dedicatedTests: [
		{
			features: [
				"WizardMachine.validate",
				"WizardMachine.isBusy",
				"superseded operations",
			],
			file: "scenarios/tests/flight-check-in.test.ts",
			why: 'A walkthrough sees that an action went through or was refused. It does not see what the promise of WizardMachine settled with: the result of a superseded validate(), the reason of a refusal ("busy").',
		},
	],
});
