import {
	type BookingFixture,
	createBookingFixture,
} from "@wizardkit/example-scenarios/scenarios/async/appointment-booking/booking-api";
import type { BookingOptions } from "@wizardkit/example-scenarios/scenarios/async/appointment-booking/types";
import { useId, useMemo, useState } from "react";
import { AppointmentBookingShowcase } from "./index";

const LATENCY_MS = 900;

/**
 * The scenario's mock salon answers at once, which is right for a test and
 * shows nothing in a browser. Here every request takes a moment.
 */
function slowSalon(options: BookingOptions): BookingFixture {
	const fixture = createBookingFixture(options);
	const { pass } = fixture.gates;
	fixture.gates.pass = async (name) => {
		await new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
		await pass(name);
	};
	return fixture;
}

/**
 * The booking example as the app shows it: a slow salon, and two switches
 * for the failures a reader cannot cause by hand. Changing a switch starts a
 * new booking.
 */
export function AppointmentBookingDemo() {
	const id = useId();
	const [timesFail, setTimesFail] = useState(false);
	const [timeTaken, setTimeTaken] = useState(false);

	const options = useMemo<BookingOptions>(
		() => ({
			failSlotLoads: timesFail ? 1 : 0,
			contestedSlots: timeTaken ? ["10:30"] : [],
		}),
		[timesFail, timeTaken],
	);
	const fixture = useMemo(() => slowSalon(options), [options]);

	return (
		<div className="space-y-4">
			<fieldset className="flex flex-wrap gap-x-6 gap-y-2 rounded-lg border border-dashed p-3 text-sm">
				<legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
					Make the salon misbehave
				</legend>
				<label htmlFor={`${id}-fail`} className="flex items-center gap-2">
					<input
						id={`${id}-fail`}
						type="checkbox"
						checked={timesFail}
						onChange={(event) => setTimesFail(event.target.checked)}
						className="accent-primary"
					/>
					The free times fail to load once
				</label>
				<label htmlFor={`${id}-taken`} className="flex items-center gap-2">
					<input
						id={`${id}-taken`}
						type="checkbox"
						checked={timeTaken}
						onChange={(event) => setTimeTaken(event.target.checked)}
						className="accent-primary"
					/>
					Somebody else books 10:30 (Mia, on a weekday) while you confirm
				</label>
			</fieldset>
			{/* The example reads its props once: a new key is a new booking. */}
			<AppointmentBookingShowcase
				key={`${timesFail}:${timeTaken}`}
				options={options}
				fixture={fixture}
			/>
		</div>
	);
}
