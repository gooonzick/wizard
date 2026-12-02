import type { WizardPlugin } from "@wizardkit/core";
import { defineScenario } from "../../../define-scenario";
import { createReportDefinition, type ReportContext } from "./definition";
import { reportFields } from "./fields";
import {
	createPaywallFixture,
	createReportServices,
	type PaywallFixture,
} from "./fixture";
import {
	createAuditLogPlugin,
	createCrmSyncPlugin,
	createPaywallPlugin,
	createUsageMeterPlugin,
} from "./plugins";
import {
	initialReportData,
	type PaywallOptions,
	type ReportData,
} from "./types";
import { paywallWalkthroughs } from "./walkthroughs";

export const paywallStep = defineScenario<
	ReportData,
	PaywallOptions,
	PaywallFixture
>({
	id: "paywall-step",
	group: "state",
	title: "Paywalled step",
	summary:
		"A report builder whose advanced options need the Pro plan: a plugin vetoes every way into that step until the plan is upgraded.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"StepBuilder.onSubmit",
		"StepBuilder.nextWhen",
		"StepBuilder.enabled",
		"StepBuilder.required",
		"createValidator",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"GoToOptions.skipGuards",
		"GoToOptions.skipLifecycle",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardContext",
		"WizardPlugin",
		"WizardPlugin.onInit",
		"WizardPlugin.destroy",
		"WizardPlugin.beforeTransition",
		"WizardPlugin.afterTransition",
		"WizardPlugin.onDataChange",
		"WizardPlugin.onReset",
		"WizardPlugin.onComplete",
		"WizardPlugin.onError",
		"plugin order and isolation",
	],
	createFixture: createPaywallFixture,
	create: (options = {}, fixture = createPaywallFixture(options)) => {
		const reports = createReportServices(options, fixture);
		const context: ReportContext = { reports };
		// Registration order is the order the plugins are asked in.
		const plugins: WizardPlugin<ReportData>[] = [
			createUsageMeterPlugin(fixture),
			...(options.crmFailsIn ? [createCrmSyncPlugin(fixture, options)] : []),
			createPaywallPlugin(fixture, reports),
			createAuditLogPlugin(fixture),
		];
		return {
			definition: createReportDefinition(),
			initialData: { ...initialReportData },
			context,
			plugins,
		};
	},
	fields: reportFields,
	walkthroughs: paywallWalkthroughs,
	dedicatedTests: [
		{
			features: [
				"WizardPlugin.destroy",
				"WizardPlugin.onError",
				"plugin order and isolation",
			],
			file: "scenarios/tests/paywall-step.test.ts",
			why: "A walkthrough cannot look at a wizard that was destroyed, and a plugin whose onError throws is reported on the console, which the runner tests keep quiet. The file also runs every failing hook as a rejected promise.",
		},
		{
			features: ["WizardPlugin.onInit", "WizardPlugin.destroy"],
			file: "react-examples/tests/paywall-step.test.tsx",
			why: "How often and in which order React StrictMode initialises and destroys the plugins differs from every other runner, so no shared walkthrough can state it.",
		},
	],
});
