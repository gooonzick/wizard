import type { ScenarioCreateOptions } from "../../../types";

export type SignupData = {
	// account
	workEmail: string;
	password: string;
	// team
	teamName: string;
	teamSize: "" | "1-10" | "11-50" | "51+";
	// plan
	plan: "" | "free" | "pro" | "business";
	// billing: only for a paid plan
	cardholderName: string;
	billingEmail: string;
	// confirm
	acceptTerms: boolean;
};

export const initialSignupData: SignupData = {
	workEmail: "",
	password: "",
	teamName: "",
	teamSize: "",
	plan: "",
	cardholderName: "",
	billingEmail: "",
	acceptTerms: false,
};

export interface UrlSyncedOptions extends ScenarioCreateOptions {
	/**
	 * How often the router refuses to navigate to a path before it lets the
	 * wizard through, by path: `{ "/signup/plan": 1 }`. What a route guard of
	 * the application does. Default: never.
	 */
	blockNavigation?: Record<string, number>;
}
