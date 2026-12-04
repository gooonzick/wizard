import type { FieldOption, Scenario } from "../../../types";
import type { LoanApplicationData } from "./types";

const BANK_STATEMENT: FieldOption = {
	value: "bank-statement",
	label: "Bank statements of the last three months",
};

/** What a reviewer accepts as proof of income, by kind of employment. */
const DOCUMENTS: Record<LoanApplicationData["employment"], FieldOption[]> = {
	"": [],
	employed: [{ value: "payslip", label: "Latest payslip" }, BANK_STATEMENT],
	"self-employed": [
		{ value: "tax-return", label: "Latest tax return" },
		BANK_STATEMENT,
	],
	student: [
		{ value: "enrolment", label: "Certificate of enrolment" },
		BANK_STATEMENT,
	],
};

export const loanApplicationFields: Scenario<LoanApplicationData>["fields"] = {
	loan: [
		{ kind: "number", name: "amount", label: "Amount" },
		{
			kind: "select",
			name: "termMonths",
			label: "Term",
			options: [
				{ value: "12", label: "1 year" },
				{ value: "24", label: "2 years" },
				{ value: "36", label: "3 years" },
				{ value: "60", label: "5 years" },
			],
		},
	],
	employment: [
		{
			kind: "radio",
			name: "employment",
			label: "Employment status",
			options: [
				{ value: "employed", label: "Employed" },
				{ value: "self-employed", label: "Self-employed" },
				{ value: "student", label: "Student" },
			],
		},
	],
	employer: [
		{ kind: "text", name: "employerName", label: "Employer" },
		{
			kind: "number",
			name: "monthlySalary",
			label: "Monthly salary after tax",
		},
	],
	business: [
		{ kind: "text", name: "businessName", label: "Business name" },
		{ kind: "number", name: "yearsTrading", label: "Years trading" },
		{ kind: "number", name: "monthlyProfit", label: "Average monthly profit" },
	],
	studies: [
		{ kind: "text", name: "university", label: "University" },
		{
			kind: "number",
			name: "monthlyAllowance",
			label: "Monthly allowance and earnings",
		},
		{ kind: "checkbox", name: "hasGuarantor", label: "I have a guarantor" },
		{
			kind: "text",
			name: "guarantorName",
			label: "Guarantor's full name",
			visibleWhen: (data) => data.hasGuarantor,
		},
	],
	collateral: [
		{
			kind: "select",
			name: "collateralType",
			label: "Secured by",
			options: [
				{ value: "vehicle", label: "A vehicle" },
				{ value: "property", label: "A property" },
				{ value: "savings", label: "Savings" },
			],
		},
		{ kind: "number", name: "collateralValue", label: "Value" },
	],
	consent: [
		{
			kind: "checkbox",
			name: "creditCheckConsent",
			label: "I agree that my credit record is checked",
		},
	],
	offer: [
		{ kind: "checkbox", name: "acceptOffer", label: "I accept the offer" },
	],
	documents: [
		{
			kind: "select",
			name: "documentType",
			label: "Proof of income",
			options: (data) => DOCUMENTS[data.employment],
		},
		{ kind: "text", name: "documentReference", label: "Document reference" },
	],
};
