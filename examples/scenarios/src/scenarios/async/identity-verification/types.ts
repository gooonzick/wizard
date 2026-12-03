import type { ScenarioCreateOptions } from "../../../types";

export type VerificationData = {
	// personal
	firstName: string;
	lastName: string;
	dateOfBirth: string;
	// document-type
	documentType: "" | "passport" | "id-card" | "driving-licence";
	issuingCountry: "" | "GB" | "DE" | "FR" | "US";
	// document-details
	documentNumber: string;
	expiryDate: string;
	// selfie
	selfieTaken: boolean;
	consent: boolean;
	/**
	 * Not typed by anybody: the reference the service files the applicant
	 * under. The check of the personal details answers with it, and the
	 * `onSubmit` of that step returns it as a patch of the wizard data.
	 */
	applicantId: string;
};

export const initialVerificationData: VerificationData = {
	firstName: "",
	lastName: "",
	dateOfBirth: "",
	documentType: "",
	issuingCountry: "",
	documentNumber: "",
	expiryDate: "",
	selfieTaken: false,
	consent: false,
	applicantId: "",
};

/** What the verification service is asked: one check per step, then the application. */
export type Stage =
	| "personal"
	| "document-type"
	| "document-details"
	| "selfie"
	| "submission";

export interface VerificationOptions extends ScenarioCreateOptions {
	/**
	 * How often the service fails to answer a request of a stage before it
	 * answers one: `{ "document-details": 2 }`. Default: never.
	 */
	outages?: Partial<Record<Stage, number>>;
	/** Document numbers the registry reports as lost or stolen. Default: none. */
	lostDocuments?: string[];
	/**
	 * The provider ends the verification session while it handles this check,
	 * counted from 1 over all checks of a run. Default: the session never ends.
	 */
	sessionEndsAtCheck?: number;
}
