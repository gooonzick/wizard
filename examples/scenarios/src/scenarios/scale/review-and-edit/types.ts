export type RentalApplicationData = {
	// applicant
	fullName: string;
	email: string;
	phone: string;
	// household
	adults: number | null;
	hasPets: boolean;
	petDetails: string;
	// income
	employment: "" | "employed" | "self-employed" | "student" | "retired";
	employer: string;
	monthlyIncome: number | null;
	// guarantor: only for a student or a low income
	guarantorName: string;
	guarantorEmail: string;
	// review
	confirmAccurate: boolean;
};

export const initialRentalApplication: RentalApplicationData = {
	fullName: "",
	email: "",
	phone: "",
	// No default: a section that starts out valid would unlock the one after
	// it before the user has seen it.
	adults: null,
	hasPets: false,
	petDetails: "",
	employment: "",
	employer: "",
	monthlyIncome: null,
	guarantorName: "",
	guarantorEmail: "",
	confirmAccurate: false,
};
