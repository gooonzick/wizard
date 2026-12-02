import type { ScenarioCreateOptions } from "../../../types";

export type ListingData = {
	// basics
	title: string;
	propertyType: "" | "flat" | "house" | "room";
	// details
	bedrooms: number | null;
	monthlyRent: number | null;
	description: string;
	// availability
	availableFrom: string;
	contactEmail: string;
	// publish
	acceptTerms: boolean;
};

export const initialListingData: ListingData = {
	title: "",
	propertyType: "",
	bedrooms: null,
	monthlyRent: null,
	description: "",
	availableFrom: "",
	contactEmail: "",
	acceptTerms: false,
};

export interface ServerDraftOptions extends ScenarioCreateOptions {
	/**
	 * Debounce of the saves that typing causes, in ms. Default 1000: a server
	 * is not written to on every keystroke. A walkthrough that looks at the
	 * server right after typing sets 0 (sent in the next microtask).
	 */
	debounceMs?: number;
	/** The account already has a draft, left on the details step. */
	serverDraft?: boolean;
	/** The draft service rejects this many saves before it accepts. Default 0. */
	failSaves?: number;
	/** The draft service fails to return the draft. */
	failLoad?: boolean;
}
