import type {
	Gates,
	ScenarioCreateOptions,
	ScenarioFixture,
} from "../../../types";

export type CheckInData = {
	// booking
	bookingRef: string;
	lastName: string;
	// passengers
	passportNumber: string;
	passportCountry: "" | "GB" | "US" | "DE";
	// seats: the offered seats are loaded when the step is entered
	seat: string;
	// baggage
	checkedBags: number | null;
	noDangerousGoods: boolean;
	// boarding-pass
	delivery: "" | "email" | "wallet";
	email: string;
};

export const initialCheckInData: CheckInData = {
	bookingRef: "",
	lastName: "",
	passportNumber: "",
	passportCountry: "",
	seat: "",
	checkedBags: 0,
	noDangerousGoods: false,
	delivery: "",
	email: "",
};

export interface CheckInOptions extends ScenarioCreateOptions {
	/**
	 * The booking system does not answer in time for this many lookups, then
	 * it does. Default 0.
	 */
	lookupTimeouts?: number;
	/**
	 * The airline rejects a request of a session that has ended (a reset or a
	 * cancel starts a new one), the way a server answers 401 once the session
	 * cookie is gone. Default: it answers them like any other.
	 */
	rejectStaleRequests?: boolean;
}

export interface CheckInFixture extends ScenarioFixture {
	// Gates: `lookup:<REFERENCE>` (the validator of the booking step),
	// `documents` (onLeave of the passenger step), `seat-map` (onEnter of the
	// seat step), `seat-check` (its validator), `seat-hold` (its onSubmit),
	// `issue` (onComplete) and `abandon` (onCancel).
	gates: Gates;
	/** Counts the sessions with the airline: every reset starts a new one. */
	session: number;
	/** The booking references the airline was asked for, in order. */
	lookups: string[];
	/** The passport numbers the airline stored. */
	documents: string[];
	/** How often the airline was asked whether a seat is free. */
	seatChecks: number;
	/** The seats the airline holds for this check-in. */
	heldSeats: string[];
	/** How often the airline was told to give held seats back. */
	releases: number;
	/** The boarding passes that were issued, as "<reference> <seat>". */
	issued: string[];
}
