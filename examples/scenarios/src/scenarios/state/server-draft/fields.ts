import type { Scenario } from "../../../types";
import type { ListingData } from "./types";

export const listingFields: Scenario<ListingData>["fields"] = {
	basics: [
		{ kind: "text", name: "title", label: "Title" },
		{
			kind: "select",
			name: "propertyType",
			label: "Property",
			options: [
				{ value: "flat", label: "Flat" },
				{ value: "house", label: "House" },
				{ value: "room", label: "Room in a shared home" },
			],
		},
	],
	details: [
		{ kind: "number", name: "bedrooms", label: "Bedrooms" },
		{ kind: "number", name: "monthlyRent", label: "Monthly rent" },
		{ kind: "textarea", name: "description", label: "Description (optional)" },
	],
	availability: [
		{ kind: "date", name: "availableFrom", label: "Available from" },
		{ kind: "email", name: "contactEmail", label: "Email for enquiries" },
	],
	publish: [
		{
			kind: "checkbox",
			name: "acceptTerms",
			label: "I accept the listing terms",
		},
	],
};
