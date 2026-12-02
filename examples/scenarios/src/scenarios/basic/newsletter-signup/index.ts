import { defineScenario } from "../../../define-scenario";
import { createNewsletterDefinition } from "./definition";
import { newsletterFields } from "./fields";
import { initialNewsletterData, type NewsletterData } from "./types";
import { newsletterWalkthroughs } from "./walkthroughs";

export const newsletterSignup = defineScenario<NewsletterData>({
	id: "newsletter-signup",
	group: "basic",
	title: "Newsletter signup",
	summary:
		"The smallest useful wizard: three linear steps and required fields.",
	features: [
		"createLinearWizard",
		"requiredFields",
		"WizardMachine.goPrevious",
		"WizardMachine.goBack",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"GoToOptions.skipGuards",
		"GoToOptions.skipLifecycle",
		"WizardMachine.reset",
		"WizardMachine.cancel",
	],
	create: () => ({
		definition: createNewsletterDefinition(),
		initialData: { ...initialNewsletterData },
	}),
	fields: newsletterFields,
	walkthroughs: newsletterWalkthroughs,
});
