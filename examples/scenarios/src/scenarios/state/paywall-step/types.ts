import type { ScenarioCreateOptions } from "../../../types";

export type ReportData = {
	// source
	reportName: string;
	dataset: "" | "sales" | "traffic" | "support";
	// layout
	chart: "table" | "bar" | "line";
	/** Whether the report gets the advanced options step. */
	customise: boolean;
	/**
	 * The account's plan. It stands in for the upgrade dialog of a real app,
	 * and is shown on the two steps next to the paid one.
	 */
	plan: "free" | "pro";
	// advanced (needs the Pro plan)
	schedule: "" | "daily" | "weekly" | "monthly";
	whiteLabel: boolean;
	// delivery
	recipient: string;
	// review
	confirmed: boolean;
};

export const initialReportData: ReportData = {
	reportName: "",
	dataset: "",
	chart: "table",
	customise: false,
	plan: "free",
	schedule: "",
	whiteLabel: false,
	recipient: "",
	confirmed: false,
};

/** The hooks of a `WizardPlugin`. */
export type PluginHook =
	| "onInit"
	| "beforeTransition"
	| "afterTransition"
	| "onError"
	| "onComplete"
	| "onReset"
	| "onDataChange"
	| "destroy";

export interface PaywallOptions extends ScenarioCreateOptions {
	/**
	 * The billing service answers that the Pro licence has expired, so the
	 * paywall vetoes after its asynchronous check. Default false.
	 */
	licenceExpired?: boolean;
	/**
	 * Registers a fourth plugin, a CRM integration with a bug: it fails in
	 * this hook. Default: the plugin is not registered.
	 */
	crmFailsIn?: PluginHook;
	/** The CRM plugin rejects a promise instead of throwing. Default false. */
	crmFailsAsync?: boolean;
}

/** What the broken CRM plugin reports. */
export const crmError = (hook: PluginHook): string =>
	`The CRM sync failed in ${hook}`;
