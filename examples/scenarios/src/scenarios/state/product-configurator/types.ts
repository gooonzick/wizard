export type LaptopData = {
	// model
	model: "" | "air" | "pro" | "studio";
	tradeIn: boolean;
	// specs: what is on offer depends on the model, and for the memory on
	// the chip
	chip: string;
	memory: string;
	storage: string;
	// accessories: the charger depends on the chip, the sleeve on the model
	charger: string;
	sleeve: string;
	// trade-in (only with "tradeIn")
	tradeInSerial: string;
	// delivery: the stores depend on the model
	delivery: string;
	store: string;
	// review
	confirmed: boolean;
};

export const initialLaptopData: LaptopData = {
	model: "",
	tradeIn: false,
	chip: "",
	memory: "",
	storage: "",
	charger: "",
	sleeve: "",
	tradeInSerial: "",
	delivery: "",
	store: "",
	confirmed: false,
};

/** The fields that hold one choice out of a list that depends on the data. */
export type ChoiceField =
	| "chip"
	| "memory"
	| "storage"
	| "charger"
	| "sleeve"
	| "store";
