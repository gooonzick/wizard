import type { Scenario } from "../../../types";
import type { VerificationData } from "./types";

export const verificationFields: Scenario<VerificationData>["fields"] = {
	personal: [
		{ kind: "text", name: "firstName", label: "First name" },
		{ kind: "text", name: "lastName", label: "Last name" },
		{ kind: "date", name: "dateOfBirth", label: "Date of birth" },
	],
	"document-type": [
		{
			kind: "radio",
			name: "documentType",
			label: "Document",
			options: [
				{ value: "passport", label: "Passport" },
				{ value: "id-card", label: "National identity card" },
				{ value: "driving-licence", label: "Driving licence" },
			],
		},
		{
			kind: "select",
			name: "issuingCountry",
			label: "Issued in",
			options: [
				{ value: "GB", label: "United Kingdom" },
				{ value: "DE", label: "Germany" },
				{ value: "FR", label: "France" },
				{ value: "US", label: "United States" },
			],
		},
	],
	"document-details": [
		{ kind: "text", name: "documentNumber", label: "Document number" },
		{ kind: "date", name: "expiryDate", label: "Expires on" },
	],
	selfie: [
		{
			kind: "checkbox",
			name: "selfieTaken",
			label: "I have taken a selfie holding the document",
		},
		{
			kind: "checkbox",
			name: "consent",
			label: "I agree that my identity is verified with this data",
		},
	],
};
