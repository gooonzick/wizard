import type { WizardContext, WizardPlugin } from "@wizardkit/core";
import { createGates } from "../../../gates";
import type { CheckInData, CheckInFixture, CheckInOptions } from "./types";

export const LOOKUP_TIMEOUT =
	"The booking system did not answer in time. Try again.";
export const SESSION_EXPIRED =
	"Your session has expired. Start the check-in again.";

/** The seats that are free when the seat map is loaded. */
export const SEATS = ["12A", "12F", "14C", "21D"];
/** Somebody else takes this one between the seat map and the check. */
export const TAKEN_SEAT = "14C";

/** Booking reference → the last name it was booked under. */
const BOOKINGS: Record<string, string> = {
	QK7M2P: "lovelace",
	H4T9XZ: "hopper",
};

/** The airline's API, as far as the check-in needs it. */
export interface Airline {
	/** Whether there is a booking with this reference and last name. */
	findBooking: (reference: string, lastName: string) => Promise<boolean>;
	saveTravelDocument: (passportNumber: string) => Promise<void>;
	/** Loads the free seats into `seatMap.loaded` of the context. */
	loadSeatMap: () => Promise<void>;
	isSeatFree: (seat: string) => Promise<boolean>;
	holdSeat: (seat: string) => Promise<void>;
	/** Gives back every seat held for this check-in. */
	releaseSeats: () => Promise<void>;
	issueBoardingPass: (data: CheckInData) => Promise<void>;
}

/** What the check-in expects to find in the wizard context. */
export type CheckInContext = WizardContext & {
	airline: Airline;
	/** What the seat step's `onEnter` loaded: the options of the seat field. */
	seatMap: { loaded: string[] };
};

export function createCheckInFixture(
	options: CheckInOptions = {},
): CheckInFixture {
	const fixture: CheckInFixture = {
		gates: createGates(options.hold),
		session: 1,
		lookups: [],
		documents: [],
		seatChecks: 0,
		heldSeats: [],
		releases: 0,
		issued: [],
		observe: () => ({
			session: fixture.session,
			lookups: fixture.lookups,
			documents: fixture.documents,
			seatChecks: fixture.seatChecks,
			heldSeats: fixture.heldSeats,
			releases: fixture.releases,
			issued: fixture.issued,
			waiting: fixture.gates.waiting(),
		}),
	};
	return fixture;
}

/** Reference as the airline spells it: upper case, no spaces around it. */
export const normaliseReference = (reference: string): string =>
	reference.trim().toUpperCase();

/**
 * In-memory airline: instant and reliable unless a walkthrough holds one of
 * its gates or asks for a failure. What it has recorded lives in the fixture.
 *
 * Every request belongs to the session it was made in. A request that is
 * answered after its session has ended (the wizard was reset meanwhile) is
 * answered like any other, or rejected with `SESSION_EXPIRED` when
 * `rejectStaleRequests` is set. Either way it never writes into the context:
 * the seat map of an old session is not the seat map of the new one.
 */
export function createAirline(
	options: CheckInOptions,
	fixture: CheckInFixture,
	seatMap: CheckInContext["seatMap"],
): Airline {
	const { gates } = fixture;
	let timeoutsLeft = options.lookupTimeouts ?? 0;

	/** Waits at the gate. Resolves `false` when the session ended meanwhile. */
	const answered = async (gate: string): Promise<boolean> => {
		const session = fixture.session;
		await gates.pass(gate);
		const current = fixture.session === session;
		if (!current && options.rejectStaleRequests) {
			throw new Error(SESSION_EXPIRED);
		}
		return current;
	};

	return {
		async findBooking(reference, lastName) {
			const normalised = normaliseReference(reference);
			fixture.lookups.push(normalised);
			await answered(`lookup:${normalised}`);
			if (timeoutsLeft > 0) {
				timeoutsLeft -= 1;
				throw new Error(LOOKUP_TIMEOUT);
			}
			return BOOKINGS[normalised] === lastName.trim().toLowerCase();
		},
		async saveTravelDocument(passportNumber) {
			await answered("documents");
			fixture.documents.push(passportNumber);
		},
		async loadSeatMap() {
			if (await answered("seat-map")) {
				seatMap.loaded = [...SEATS];
			}
		},
		async isSeatFree(seat) {
			fixture.seatChecks += 1;
			await answered("seat-check");
			return seat !== TAKEN_SEAT;
		},
		async holdSeat(seat) {
			await answered("seat-hold");
			fixture.heldSeats.push(seat);
		},
		async releaseSeats() {
			fixture.releases += 1;
			await answered("abandon");
			fixture.heldSeats = [];
		},
		async issueBoardingPass(data) {
			await answered("issue");
			fixture.issued.push(
				`${normaliseReference(data.bookingRef)} ${data.seat}`,
			);
		},
	};
}

/**
 * A reset (and the reset at the end of a cancel) ends the session with the
 * airline and starts a new one. Nothing of the old session is kept: the seat
 * map is loaded again when the seat step is entered.
 */
export function createSessionPlugin(
	fixture: CheckInFixture,
	seatMap: CheckInContext["seatMap"],
): WizardPlugin<CheckInData> {
	return {
		name: "check-in-session",
		onReset: () => {
			fixture.session += 1;
			seatMap.loaded = [];
		},
	};
}
