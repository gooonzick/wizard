import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
	type BookingFixture,
	createBookingFixture,
	SLOTS_ERROR,
	takenError,
} from "@wizardkit/example-scenarios/scenarios/async/appointment-booking/booking-api";
import type { BookingOptions } from "@wizardkit/example-scenarios/scenarios/async/appointment-booking/types";
import { describe, expect, it } from "vitest";
import { AppointmentBookingShowcase } from "../src/showcase/appointment-booking";
import {
	button,
	choose,
	currentStepOf,
	errorOf,
	expectFocusOn,
	fill,
	modes,
	press,
	step,
	tick,
	watchTheConsole,
} from "./showcase-support";

// The hand-written booking form of the Showcase tab. The wizard underneath
// is the catalog scenario `appointment-booking`; its mock salon answers when
// the test opens a gate (`slots`, `hold`, `release`, `book`), so every
// loading state is looked at while it lasts, without a clock.

watchTheConsole();

const STEPPER = "Booking steps";
const SUNDAY = "2026-12-06";
const MONDAY = "2026-12-07";
const TUESDAY = "2026-12-08";

const heading = (name: string) => () =>
	screen.getByRole("heading", { level: 2, name });
const times = (): string[] =>
	screen.getAllByRole<HTMLInputElement>("radio").map((radio) => radio.value);

function mountBooking(
	options: BookingOptions = {},
	mount: (typeof modes)[number]["mount"] = render,
): BookingFixture {
	const fixture = createBookingFixture(options);
	mount(<AppointmentBookingShowcase options={options} fixture={fixture} />);
	return fixture;
}

/** Service, specialist and date; ends with the click that loads the times. */
async function askForTimes(specialist = "Mia", date = TUESDAY): Promise<void> {
	await step("Service");
	choose("Haircut");
	await press("Continue");
	await step("Specialist");
	choose(specialist);
	await press("Continue");
	await step("Date");
	fill("Date", date);
	await press("Continue");
}

/** Picks a time and fills the contact step; ends with the click that reserves. */
async function askForReservation(time: string): Promise<void> {
	await screen.findByRole("radio", { name: time });
	choose(time);
	await press("Continue");
	await step("Your details");
	fill("Name", "Ada Lovelace");
	fill("Phone", "+44 20 7946 0000");
	await press("Continue");
}

describe.each(modes)("Appointment booking showcase ($mode)", ({ mount }) => {
	it("books an appointment, showing what it waits for at every request", async () => {
		const fixture = mountBooking({ hold: ["slots"] }, mount);

		await askForTimes();

		// The times are on their way: the form shows the step the user is
		// going to, says what it is doing and takes no input.
		const loading = await screen.findByRole("status");
		expect(loading.textContent).toContain("Looking for free times…");
		expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Time");
		expect(currentStepOf(STEPPER)).toContain("Time");
		expect(screen.getByRole("form").getAttribute("aria-busy")).toBe("true");
		expect(button("Loading times…").disabled).toBe(true);
		expect(button("Back").disabled).toBe(true);
		expect(screen.queryByRole("radio")).toBeNull();
		expect(fixture.slotRequests).toEqual([`mia ${TUESDAY}`]);

		fixture.gates.release("slots");

		await screen.findByRole("radio", { name: "09:00" });
		expect(times()).toEqual(["09:00", "10:30", "14:00"]);
		expect(screen.queryByRole("status")).toBeNull();
		expect(screen.getByRole("form").getAttribute("aria-busy")).toBe("false");
		await expectFocusOn(heading("Time"));

		fixture.gates.hold("hold");
		await askForReservation("10:30");

		const reserving = await screen.findByRole("status");
		expect(reserving.textContent).toBe("Reserving 10:30 for you…");
		expect(button("Reserving your time…").disabled).toBe(true);
		expect(fixture.holds).toEqual([]);

		fixture.gates.release("hold");

		await step("Confirm");
		expect(fixture.holds).toHaveLength(1);
		expect(screen.getByText(/Tuesday 8 December, 10:30/)).toBeTruthy();

		fixture.gates.hold("book");
		tick("I accept the cancellation policy");
		await press("Book appointment");

		const booking = await screen.findByRole("button", { name: "Booking…" });
		expect((booking as HTMLButtonElement).disabled).toBe(true);
		expect(booking.getAttribute("aria-busy")).toBe("true");
		// Nothing can be changed while the booking is on its way: a change
		// would make the wizard drop the submit.
		expect(
			screen.getByRole<HTMLInputElement>("checkbox", {
				name: "I accept the cancellation policy",
			}).disabled,
		).toBe(true);
		// A second submit, by Enter, while the first is in flight.
		fireEvent.submit(screen.getByRole("form"));
		expect(fixture.appointments).toEqual([]);

		fixture.gates.release("book");

		await step("You are booked");
		await expectFocusOn(heading("You are booked"));
		expect(fixture.appointments).toEqual([
			{
				specialist: "mia",
				date: TUESDAY,
				time: "10:30",
				name: "Ada Lovelace",
				phone: "+44 20 7946 0000",
			},
		]);
		expect(fixture.holds).toEqual([]);
		expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
	});
});

describe("Appointment booking showcase", () => {
	it("stays on the date when the times fail to load, and Continue tries again", async () => {
		const fixture = mountBooking({ failSlotLoads: 1 });

		await askForTimes();

		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain(SLOTS_ERROR);
		await expectFocusOn(() => alert);
		// The time step was not entered: the wizard is on the date step, with
		// what was typed there, and the same button goes on.
		expect(currentStepOf(STEPPER)).toContain("Date");
		expect(screen.getByLabelText<HTMLInputElement>("Date").value).toBe(TUESDAY);
		expect(screen.queryByRole("radiogroup")).toBeNull();
		expect(button("Continue").disabled).toBe(false);
		expect(button("Back").disabled).toBe(false);

		fixture.gates.hold("slots");
		await press("Continue");

		expect((await screen.findByRole("status")).textContent).toContain(
			"Looking for free times…",
		);
		expect(screen.queryByRole("alert")).toBeNull();
		fixture.gates.release("slots");

		await screen.findByRole("radio", { name: "09:00" });
		expect(times()).toEqual(["09:00", "10:30", "14:00"]);
		expect(fixture.slotRequests).toEqual([`mia ${TUESDAY}`, `mia ${TUESDAY}`]);
		await expectFocusOn(heading("Time"));
	});

	it("goes back from the date after a failed load like from any other step", async () => {
		mountBooking({ failSlotLoads: 1 });
		await askForTimes();
		await screen.findByRole("alert");

		await press("Back");

		await step("Specialist");
		expect(screen.queryByRole("alert")).toBeNull();
		await press("Continue");
		await step("Date");
		expect(screen.getByLabelText<HTMLInputElement>("Date").value).toBe(TUESDAY);
		await press("Continue");
		await screen.findByRole("radio", { name: "09:00" });
	});

	it("says that a time was just taken, and Back offers the times that are left", async () => {
		const fixture = mountBooking({ contestedSlots: ["10:30"] });
		await askForTimes();

		await askForReservation("10:30");

		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain(takenError("10:30"));
		await expectFocusOn(() => alert);
		// Nothing was reserved, so the confirm step was not entered: the
		// wizard is on the details step, and nothing can be booked.
		expect(currentStepOf(STEPPER)).toContain("Your details");
		expect(
			screen.queryByRole("button", { name: "Book appointment" }),
		).toBeNull();

		await press("Back");

		await screen.findByRole("radio", { name: "09:00" });
		expect(times()).toEqual(["09:00", "14:00"]);
		expect(
			screen
				.getAllByRole<HTMLInputElement>("radio")
				.some((radio) => radio.checked),
		).toBe(false);
		expect(screen.queryByRole("alert")).toBeNull();

		await askForReservation("14:00");
		await step("Confirm");
		tick("I accept the cancellation policy");
		await press("Book appointment");

		await step("You are booked");
		expect(fixture.appointments).toMatchObject([{ time: "14:00" }]);
		expect(fixture.holds).toEqual([]);
	});

	it("stays on the details when the times fail to load on the way back, and Back tries again", async () => {
		const fixture = mountBooking();
		await askForTimes();
		await screen.findByRole("radio", { name: "09:00" });
		choose("09:00");
		await press("Continue");
		await step("Your details");

		// Back enters the time step again, and this time the salon is down.
		fixture.slotLoadFailuresLeft = 1;
		await press("Back");

		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain(SLOTS_ERROR);
		expect(currentStepOf(STEPPER)).toContain("Your details");
		expect(screen.queryByRole("radiogroup")).toBeNull();

		await press("Back");

		await screen.findByRole("radio", { name: "09:00" });
		expect(times()).toEqual(["09:00", "10:30", "14:00"]);
		// Back from here leads to the date, once.
		await press("Back");
		await step("Date");
		await press("Back");
		await step("Specialist");
	});

	it("says so when nothing is free on the chosen day", async () => {
		mountBooking();

		// Jonas has Mondays off.
		await askForTimes("Jonas", MONDAY);

		await step("Time");
		expect(
			screen.getByText(
				"Nothing is free on this day. Go back and pick another date.",
			),
		).toBeTruthy();
		expect(screen.queryByRole("radio")).toBeNull();
	});

	it("puts a refusal next to its field and the focus on it", async () => {
		mountBooking();
		await step("Service");

		await press("Continue");

		const services = screen.getByRole("radiogroup", {
			name: "What can we do for you?",
		});
		await waitFor(() => {
			expect(errorOf(services)).toBe("Choose a service");
		});
		await expectFocusOn(() => screen.getByRole("radio", { name: "Haircut" }));

		choose("Haircut");
		await press("Continue");
		await step("Specialist");
		choose("Mia");
		await press("Continue");
		await step("Date");
		fill("Date", SUNDAY);
		await press("Continue");

		const date = screen.getByLabelText("Date");
		await waitFor(() => {
			expect(errorOf(date)).toBe("The salon is closed on Sundays");
		});
		await expectFocusOn(() => date);
		// The step before the last one never reads "Book appointment".
		expect(button("Continue").disabled).toBe(false);
	});

	it("offers the specialists of the service, and forgets one who does not fit", async () => {
		mountBooking();
		await step("Service");
		choose("Colour");
		await press("Continue");
		await step("Specialist");
		expect(times()).toEqual(["mia", "aisha"]);
		choose("Aisha");

		await press("Back");
		await step("Service");
		choose("Beard trim");
		await press("Continue");

		await step("Specialist");
		expect(times()).toEqual(["jonas"]);
		expect(
			screen.getByRole<HTMLInputElement>("radio", { name: "Jonas" }).checked,
		).toBe(false);
	});

	it("gives the reserved time back when the visitor goes back", async () => {
		const fixture = mountBooking();
		await askForTimes();
		await askForReservation("10:30");
		await step("Confirm");
		expect(fixture.holds).toHaveLength(1);

		await press("Back");

		await step("Your details");
		expect(fixture.holds).toEqual([]);
		expect(fixture.released).toEqual([`mia ${TUESDAY} 10:30`]);
		expect(screen.getByLabelText<HTMLInputElement>("Name").value).toBe(
			"Ada Lovelace",
		);
	});

	it("starts a new booking after one is made", async () => {
		mountBooking();
		await askForTimes();
		await askForReservation("09:00");
		await step("Confirm");
		tick("I accept the cancellation policy");
		await press("Book appointment");
		await step("You are booked");

		await press("Book another appointment");

		await step("Service");
		await expectFocusOn(heading("Service"));
		expect(
			screen
				.getAllByRole<HTMLInputElement>("radio")
				.some((radio) => radio.checked),
		).toBe(false);
	});
});
