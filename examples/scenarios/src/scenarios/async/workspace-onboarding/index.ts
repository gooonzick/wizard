import { defineScenario } from "../../../define-scenario";
import { createOnboardingDefinition } from "./definition";
import { onboardingFields } from "./fields";
import {
	createOnboardingFixture,
	createWorkspaceService,
	type OnboardingContext,
} from "./services";
import {
	demoOnboardingData,
	initialOnboardingData,
	type OnboardingData,
	type OnboardingFixture,
	type OnboardingOptions,
	soloOnboardingData,
} from "./types";
import { onboardingWalkthroughs } from "./walkthroughs";

export const workspaceOnboarding = defineScenario<
	OnboardingData,
	OnboardingOptions,
	OnboardingFixture
>({
	id: "workspace-onboarding",
	group: "async",
	title: "Workspace onboarding",
	summary:
		"Cancel discards a server-side draft, may fail, and owns the wizard while it does; reset() starts over, reset(data) starts over from a template.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"WizardBuilder.onCancel",
		"StepBuilder.onLeave",
		"StepBuilder.enabled",
		"requiredFields",
		"createValidator",
		"combineValidators",
		"WizardMachine.validate",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardMachine.isBusy",
		"loading.isNavigating",
		"WizardContext",
		"reset with data",
	],
	createFixture: createOnboardingFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (options = {}, fixture = createOnboardingFixture(options)) => {
		const context: OnboardingContext = {
			workspaces: createWorkspaceService(options, fixture),
		};
		return {
			definition: createOnboardingDefinition(),
			initialData: { ...initialOnboardingData },
			context,
			// "Reset to demo" and "Reset to solo" in a runner: reset(data).
			resets: {
				demo: { ...demoOnboardingData },
				solo: { ...soloOnboardingData },
			},
		};
	},
	fields: onboardingFields,
	walkthroughs: onboardingWalkthroughs,
});
