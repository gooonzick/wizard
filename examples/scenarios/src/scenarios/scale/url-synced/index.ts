import { defineScenario } from "../../../define-scenario";
import { createSignupDefinition } from "./definition";
import { urlSyncedFields } from "./fields";
import { createUrlSyncedFixture, type UrlSyncedFixture } from "./fixture";
import type { UrlSyncedContext } from "./router";
import {
	initialSignupData,
	type SignupData,
	type UrlSyncedOptions,
} from "./types";
import { urlSyncedWalkthroughs } from "./walkthroughs";

export const urlSynced = defineScenario<
	SignupData,
	UrlSyncedOptions,
	UrlSyncedFixture
>({
	id: "url-synced",
	group: "scale",
	title: "Step in the URL",
	summary:
		"A sign-up wizard with one URL per step: every step tells the router of the wizard context where the wizard is, and a step back is a step back in the browser.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"StepBuilder.onEnter",
		"StepBuilder.enabled",
		"StepBuilder.required",
		"requiredFields",
		"createValidator",
		"combineValidators",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardContext",
		"RouterContext",
		"browser Back and Forward",
		"deep link",
	],
	createFixture: createUrlSyncedFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (options = {}, fixture = createUrlSyncedFixture(options)) => {
		const context: UrlSyncedContext = { router: fixture.router };
		return {
			definition: createSignupDefinition(),
			initialData: { ...initialSignupData },
			context,
		};
	},
	fields: urlSyncedFields,
	walkthroughs: urlSyncedWalkthroughs,
	dedicatedTests: [
		{
			features: ["browser Back and Forward", "deep link"],
			file: "scenarios/tests/url-synced.test.ts",
			why: "The generic runner has no address bar: nothing in it can press the browser's Back or open a URL. Headless, on WizardMachine and the in-memory router.",
		},
		{
			features: ["browser Back and Forward", "deep link"],
			file: "vue-examples/tests/url-synced.test.ts",
			why: "The same in a real binding: useWizard in a Vue component, vue-router on the History API of jsdom.",
		},
	],
});
