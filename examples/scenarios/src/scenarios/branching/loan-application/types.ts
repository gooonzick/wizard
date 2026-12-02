import type { ScenarioCreateOptions } from "../../../types";

export type LoanApplicationData = {
	// loan
	amount: number | null;
	termMonths: "" | "12" | "24" | "36" | "60";
	// employment
	employment: "" | "employed" | "self-employed" | "student";
	// employer
	employerName: string;
	monthlySalary: number | null;
	// business
	businessName: string;
	yearsTrading: number | null;
	monthlyProfit: number | null;
	// studies
	university: string;
	monthlyAllowance: number | null;
	hasGuarantor: boolean;
	guarantorName: string;
	// collateral
	collateralType: "" | "vehicle" | "property" | "savings";
	collateralValue: number | null;
	// consent
	creditCheckConsent: boolean;
	// offer
	acceptOffer: boolean;
	// documents: the offered documents depend on the employment
	documentType: string;
	documentReference: string;
};

export const initialLoanApplicationData: LoanApplicationData = {
	amount: null,
	termMonths: "",
	employment: "",
	employerName: "",
	monthlySalary: null,
	businessName: "",
	yearsTrading: null,
	monthlyProfit: null,
	university: "",
	monthlyAllowance: null,
	hasGuarantor: false,
	guarantorName: "",
	collateralType: "",
	collateralValue: null,
	creditCheckConsent: false,
	acceptOffer: false,
	documentType: "",
	documentReference: "",
};

export interface LoanApplicationOptions extends ScenarioCreateOptions {
	/**
	 * The credit bureau is down when the wizard starts. It comes back when the
	 * gate `bureau-recovery` is released. Default false.
	 */
	bureauDown?: boolean;
}

/** A loan from this amount on needs collateral. */
export const SECURED_FROM = 25_000;
