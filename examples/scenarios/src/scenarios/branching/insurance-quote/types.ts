import type { ScenarioCreateOptions } from "../../../types";

export type InsuranceQuoteData = {
	// product
	product: "" | "auto" | "home" | "life";
	// applicant
	fullName: string;
	age: number | null;
	previousClaims: boolean;
	// vehicle
	vehicleMake: string;
	vehicleYear: number | null;
	addNamedDriver: boolean;
	// named-driver
	namedDriverName: string;
	namedDriverAge: number | null;
	// driving-history
	licenceYears: number | null;
	penaltyPoints: number | null;
	// property
	propertyType: "" | "house" | "flat";
	rebuildCost: number | null;
	// health
	smoker: boolean;
	coverAmount: "" | "100000" | "250000" | "500000";
	// medical-exam
	examDate: string;
	// claims
	claimsCount: number | null;
	claimsTotal: number | null;
	// quote
	email: string;
	acceptQuote: boolean;
};

export const initialInsuranceQuoteData: InsuranceQuoteData = {
	product: "",
	fullName: "",
	age: null,
	previousClaims: false,
	vehicleMake: "",
	vehicleYear: null,
	addNamedDriver: false,
	namedDriverName: "",
	namedDriverAge: null,
	licenceYears: null,
	penaltyPoints: null,
	propertyType: "",
	rebuildCost: null,
	smoker: false,
	coverAmount: "",
	examDate: "",
	claimsCount: null,
	claimsTotal: null,
	email: "",
	acceptQuote: false,
};

export interface InsuranceQuoteOptions extends ScenarioCreateOptions {
	/**
	 * The underwriting rules for life insurance cannot be read: the guard that
	 * needs them throws. Default false.
	 */
	rulesUnavailable?: boolean;
}
