import type { FieldOption } from "../../../types";
import type { BookingData } from "./types";

// The salon itself: what it offers, who works there and when. Plain data and
// pure functions, shared by the definition, the fields and the mock backend.

type Service = Exclude<BookingData["service"], "">;

export const SERVICES: FieldOption[] = [
	{ value: "haircut", label: "Haircut" },
	{ value: "colour", label: "Colour" },
	{ value: "beard-trim", label: "Beard trim" },
];

const SPECIALISTS: Array<FieldOption & { services: Service[] }> = [
	{ value: "mia", label: "Mia", services: ["haircut", "colour"] },
	{ value: "jonas", label: "Jonas", services: ["haircut", "beard-trim"] },
	{ value: "aisha", label: "Aisha", services: ["colour"] },
];

/** The specialists who offer a service, in the order the salon lists them. */
export function specialistsFor(service: BookingData["service"]): FieldOption[] {
	return SPECIALISTS.filter(
		(specialist) => service !== "" && specialist.services.includes(service),
	).map(({ value, label }) => ({ value, label }));
}

export function offersService(
	specialist: string,
	service: BookingData["service"],
): boolean {
	return specialistsFor(service).some((option) => option.value === specialist);
}

const SUNDAY = 0;
const MONDAY = 1;
const SATURDAY = 6;

/** The weekday of a `YYYY-MM-DD` date, 0 for Sunday. No clock involved. */
function weekday(date: string): number {
	return new Date(`${date}T00:00:00Z`).getUTCDay();
}

export function isSunday(date: string): boolean {
	return weekday(date) === SUNDAY;
}

const WEEKDAY_TIMES: Record<string, string[]> = {
	mia: ["09:00", "10:30", "14:00"],
	jonas: ["12:00", "13:30", "16:00"],
	aisha: ["09:30", "11:00"],
};
const SATURDAY_TIMES = ["10:00", "11:30"];

/** Every time a specialist works on a date, free or not. */
export function workingTimes(specialist: string, date: string): string[] {
	const day = weekday(date);
	if (day === SUNDAY) {
		return [];
	}
	if (day === SATURDAY) {
		return SATURDAY_TIMES;
	}
	// Jonas has Mondays off.
	if (specialist === "jonas" && day === MONDAY) {
		return [];
	}
	return WEEKDAY_TIMES[specialist] ?? [];
}
