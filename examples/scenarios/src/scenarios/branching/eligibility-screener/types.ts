import type { ScenarioCreateOptions } from "../../../types";

export type Region = "north" | "south" | "islands";

export type ScreenerData = {
	// residency
	residency: "" | "resident" | "abroad";
	region: "" | Region;
	// household
	householdSize: number | null;
	monthlyIncome: number | null;
	// circumstances
	heating: "" | "electric" | "gas" | "oil";
	receivesPension: boolean;
	// contact
	email: string;
	consent: boolean;
	// hardship-grant
	requestHardshipGrant: boolean;
	hardshipReason: string;
};

export const initialScreenerData: ScreenerData = {
	residency: "",
	region: "",
	householdSize: null,
	monthlyIncome: null,
	heating: "",
	receivesPension: false,
	email: "",
	consent: false,
	requestHardshipGrant: false,
	hardshipReason: "",
};

export interface ScreenerOptions extends ScenarioCreateOptions {
	/** The decision service fails this many times before it stores a decision. Default 0. */
	failRecordTimes?: number;
}
