import type { RentalApplicationData } from "./types";

// The rules of the four sections of the form, as plain functions of the
// data. The definition uses them three times: as the validator of each
// section, as the guards that unlock the later steps, and in the validator
// of the review step, which checks the whole form once more.

export type SectionId = "applicant" | "household" | "income" | "guarantor";

/** In form order. */
export const SECTION_IDS: readonly SectionId[] = [
	"applicant",
	"household",
	"income",
	"guarantor",
];

export const SECTION_TITLES: Record<SectionId, string> = {
	applicant: "Applicant",
	household: "Household",
	income: "Income",
	guarantor: "Guarantor",
};

export const MONTHLY_RENT = 1200;
/** The landlord wants an income of 2.5 times the rent, or a guarantor. */
export const INCOME_MULTIPLE = 2.5;

export const MESSAGES = {
	fullName: "Enter your full name",
	email: "Enter a valid email address",
	phone: "Enter a phone number",
	adults: "At least one adult must live in the flat",
	petDetails: "Tell us about your pets",
	employment: "Choose your employment status",
	employer: "Enter your employer",
	monthlyIncome: "Enter your monthly income",
	guarantorName: "Enter the guarantor's name",
	guarantorEmail: "Enter a valid email address for the guarantor",
	confirmAccurate: "Confirm that the details are accurate",
} as const;

export const incompleteSection = (section: SectionId): string =>
	`The section "${SECTION_TITLES[section]}" is incomplete`;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const blank = (value: string): boolean => value.trim() === "";

/** A student or a low income needs somebody to vouch for the rent. */
export const needsGuarantor = (data: RentalApplicationData): boolean =>
	data.employment === "student" ||
	(data.monthlyIncome !== null &&
		data.monthlyIncome < MONTHLY_RENT * INCOME_MULTIPLE);

type Errors = Record<string, string>;

const RULES: Record<SectionId, (data: RentalApplicationData) => Errors> = {
	applicant: (data) => ({
		...(blank(data.fullName) && { fullName: MESSAGES.fullName }),
		...(!EMAIL.test(data.email) && { email: MESSAGES.email }),
		...(blank(data.phone) && { phone: MESSAGES.phone }),
	}),
	household: (data) => ({
		...((data.adults === null || data.adults < 1) && {
			adults: MESSAGES.adults,
		}),
		...(data.hasPets &&
			blank(data.petDetails) && { petDetails: MESSAGES.petDetails }),
	}),
	income: (data) => ({
		...(data.employment === "" && { employment: MESSAGES.employment }),
		...(data.employment === "employed" &&
			blank(data.employer) && { employer: MESSAGES.employer }),
		...((data.monthlyIncome === null || data.monthlyIncome < 0) && {
			monthlyIncome: MESSAGES.monthlyIncome,
		}),
	}),
	guarantor: (data) => ({
		...(blank(data.guarantorName) && {
			guarantorName: MESSAGES.guarantorName,
		}),
		...(!EMAIL.test(data.guarantorEmail) && {
			guarantorEmail: MESSAGES.guarantorEmail,
		}),
	}),
};

/** The validation errors of one section, `{}` when it is fine. */
export const sectionErrors = (
	section: SectionId,
	data: RentalApplicationData,
): Errors => RULES[section](data);

/**
 * Whether a section needs nothing more. The guarantor section is complete
 * when no guarantor is needed.
 */
export const isComplete = (
	section: SectionId,
	data: RentalApplicationData,
): boolean =>
	(section === "guarantor" && !needsGuarantor(data)) ||
	Object.keys(sectionErrors(section, data)).length === 0;

/** The sections that come before a step, in form order. */
export const sectionsBefore = (step: SectionId | "review"): SectionId[] =>
	step === "review"
		? [...SECTION_IDS]
		: SECTION_IDS.slice(0, SECTION_IDS.indexOf(step));

/** What the review step shows of the application, one line per section. */
export function summarise(data: RentalApplicationData): string[] {
	return [
		`Applicant: ${data.fullName}, ${data.email}, ${data.phone}`,
		`Household: ${data.adults ?? 0} ${data.adults === 1 ? "adult" : "adults"}, ${
			data.hasPets ? data.petDetails : "no pets"
		}`,
		`Income: ${data.employment}${
			data.employment === "employed" ? ` at ${data.employer}` : ""
		}, ${data.monthlyIncome ?? 0} a month`,
		needsGuarantor(data)
			? `Guarantor: ${data.guarantorName}, ${data.guarantorEmail}`
			: "Guarantor: not required",
	];
}
