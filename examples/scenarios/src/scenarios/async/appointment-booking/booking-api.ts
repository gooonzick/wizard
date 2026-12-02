import type { ApiContext, WizardContext } from "@wizardkit/core";
import { createGates } from "../../../gates";
import type { Gates, ScenarioFixture } from "../../../types";
import { workingTimes } from "./salon";
import type { BookingOptions } from "./types";

/** A time that is reserved for this visitor until they confirm or leave. */
export interface Hold {
	id: string;
	specialist: string;
	date: string;
	time: string;
}

export interface Appointment {
	specialist: string;
	date: string;
	time: string;
	name: string;
	phone: string;
}

/**
 * What the booking wizard expects in its context: the `api` of the library's
 * `ApiContext`, and a place for what the hooks load. A hook cannot write
 * wizard data, so the offered times and the hold live here, where the
 * validator and the options of the time field find them.
 */
export type BookingContext = WizardContext &
	Required<ApiContext> & {
		session: {
			/** The free times of the chosen specialist and date, as loaded. */
			slots: string[];
			/** The time that is reserved while the confirm step is shown. */
			hold: Hold | null;
			/**
			 * Counts how often the visitor cancelled or started over. A request
			 * that was sent before and answers after belongs to nobody any more.
			 */
			visit: number;
		};
	};

/**
 * What one walkthrough run owns: the salon's backend. It records every
 * request, so a walkthrough can tell one booking from two.
 */
export interface BookingFixture extends ScenarioFixture {
	// Gates: `slots` (the list of free times), `hold` and `release` (the
	// provisional reservation) and `book` (the appointment itself).
	gates: Gates;
	/** Every list of free times that was requested: "<specialist> <date>". */
	slotRequests: string[];
	slotLoadFailuresLeft: number;
	/** Times somebody else has booked: "<specialist> <date> <time>". */
	taken: string[];
	/** The holds in force. */
	holds: Hold[];
	/** Every hold that was given back: "<specialist> <date> <time>". */
	released: string[];
	appointments: Appointment[];
	lastHoldId: number;
}

export const SLOTS_ERROR =
	"The free times could not be loaded. Go back and try again.";
const NO_HOLD_ERROR =
	"This time is no longer reserved for you. Choose a time again.";
export const takenError = (time: string): string =>
	`${time} has just been booked by someone else. Choose another time.`;

const key = (slot: { specialist: string; date: string; time: string }) =>
	`${slot.specialist} ${slot.date} ${slot.time}`;

export function createBookingFixture(
	options: BookingOptions = {},
): BookingFixture {
	const fixture: BookingFixture = {
		gates: createGates(options.hold),
		slotRequests: [],
		slotLoadFailuresLeft: options.failSlotLoads ?? 0,
		taken: [],
		holds: [],
		released: [],
		appointments: [],
		lastHoldId: 0,
		observe: () => ({
			slotRequests: fixture.slotRequests,
			holds: fixture.holds.map(key),
			released: fixture.released,
			appointments: fixture.appointments,
			waiting: fixture.gates.waiting(),
		}),
	};
	return fixture;
}

/**
 * The salon's backend behind an `ApiContext`-style `fetch`. In memory,
 * instant and reliable unless the options or a held gate say otherwise.
 *
 * - `GET /specialists/<id>/slots?date=<date>`: the free times, `string[]`
 * - `POST /holds`: reserves a time, `Hold`
 * - `DELETE /holds/<id>`: gives it back
 * - `POST /appointments`: turns a hold into an appointment
 */
export function createBookingApi(
	options: BookingOptions,
	fixture: BookingFixture,
): Required<ApiContext>["api"] {
	const { gates } = fixture;
	const contested = new Set(options.contestedSlots ?? []);

	const routes = {
		async slots(specialist: string, date: string): Promise<string[]> {
			fixture.slotRequests.push(`${specialist} ${date}`);
			await gates.pass("slots");
			if (fixture.slotLoadFailuresLeft > 0) {
				fixture.slotLoadFailuresLeft -= 1;
				throw new Error(SLOTS_ERROR);
			}
			// Free: neither booked nor reserved for somebody.
			const occupied = [...fixture.taken, ...fixture.holds.map(key)];
			return workingTimes(specialist, date).filter(
				(time) => !occupied.includes(key({ specialist, date, time })),
			);
		},
		async hold(slot: Omit<Hold, "id">): Promise<Hold> {
			await gates.pass("hold");
			if (contested.has(slot.time) || fixture.taken.includes(key(slot))) {
				// The other customer was faster, and stays so.
				if (!fixture.taken.includes(key(slot))) {
					fixture.taken.push(key(slot));
				}
				throw new Error(takenError(slot.time));
			}
			fixture.lastHoldId += 1;
			const hold: Hold = { ...slot, id: `hold-${fixture.lastHoldId}` };
			fixture.holds.push(hold);
			return hold;
		},
		async release(id: string): Promise<void> {
			await gates.pass("release");
			const hold = fixture.holds.find((candidate) => candidate.id === id);
			if (hold) {
				fixture.holds = fixture.holds.filter((candidate) => candidate !== hold);
				fixture.released.push(key(hold));
			}
		},
		async book(request: {
			holdId: string | null;
			name: string;
			phone: string;
		}): Promise<Appointment> {
			await gates.pass("book");
			const hold = fixture.holds.find(
				(candidate) => candidate.id === request.holdId,
			);
			if (!hold) {
				throw new Error(NO_HOLD_ERROR);
			}
			fixture.holds = fixture.holds.filter((candidate) => candidate !== hold);
			fixture.taken.push(key(hold));
			const appointment: Appointment = {
				specialist: hold.specialist,
				date: hold.date,
				time: hold.time,
				name: request.name,
				phone: request.phone,
			};
			fixture.appointments.push(appointment);
			return appointment;
		},
	};

	return {
		async fetch<T>(url: string, init?: RequestInit): Promise<T> {
			const { pathname, searchParams } = new URL(url, "https://salon.example");
			const method = init?.method ?? "GET";
			const body: unknown =
				typeof init?.body === "string" ? JSON.parse(init.body) : undefined;
			const [, resource, id, child] = pathname.split("/");

			let response: unknown;
			if (method === "GET" && resource === "specialists" && child === "slots") {
				response = await routes.slots(id ?? "", searchParams.get("date") ?? "");
			} else if (method === "POST" && resource === "holds") {
				response = await routes.hold(body as Omit<Hold, "id">);
			} else if (method === "DELETE" && resource === "holds") {
				response = await routes.release(id ?? "");
			} else if (method === "POST" && resource === "appointments") {
				response = await routes.book(
					body as { holdId: string | null; name: string; phone: string },
				);
			} else {
				throw new Error(`${method} ${pathname}: no such endpoint`);
			}
			return response as T;
		},
	};
}
