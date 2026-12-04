/** One person on the booking: what a finished run of the inner wizard yields. */
export type Traveller = {
	firstName: string;
	lastName: string;
	dateOfBirth: string;
	/** Empty for a trip that needs no passport. */
	passportNumber: string;
	meal: "standard" | "vegetarian" | "vegan";
};

/** The data of the outer wizard: the booking. */
export type TripData = {
	// trip
	destination: "" | "lisbon" | "reykjavik" | "kyoto";
	departureDate: string;
	travellerCount: number | null;
	// travellers: no field of the outer form writes this. The step hosts the
	// inner wizard, and every finished run of it adds one entry.
	travellers: Traveller[];
	// extras
	contactEmail: string;
	insurance: boolean;
	// confirm
	acceptTerms: boolean;
};

export const initialTripData: TripData = {
	destination: "",
	departureDate: "",
	travellerCount: null,
	travellers: [],
	contactEmail: "",
	insurance: false,
	acceptTerms: false,
};

/** The data of the inner wizard: one traveller being entered. */
export type TravellerDraft = {
	firstName: string;
	lastName: string;
	dateOfBirth: string;
	passportNumber: string;
	meal: "" | Traveller["meal"];
};

export const blankTraveller: TravellerDraft = {
	firstName: "",
	lastName: "",
	dateOfBirth: "",
	passportNumber: "",
	meal: "",
};
