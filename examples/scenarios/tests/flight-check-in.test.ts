import { type WizardData, WizardMachine } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { flightCheckIn } from "../src/scenarios/async/flight-check-in";
import {
	createCheckInFixture,
	LOOKUP_TIMEOUT,
} from "../src/scenarios/async/flight-check-in/airline";
import type { CheckInOptions } from "../src/scenarios/async/flight-check-in/types";
import { expectKnownMismatch } from "../src/testing";

// Dedicated tests of the "flight-check-in" scenario: what the promises of
// `WizardMachine` settle with when a reset supersedes them. A walkthrough
// sees that an action went through or was refused, not the value or the
// reason; and it cannot see `isValid`.

const REFERENCE = "QK7M2P";
const LOOKUP = `lookup:${REFERENCE}`;

function startCheckIn(options: CheckInOptions = {}) {
	const fixture = createCheckInFixture(options);
	const instance = flightCheckIn.create(options, fixture);
	const errors: string[] = [];
	const machine = new WizardMachine<WizardData>(
		instance.definition,
		instance.context ?? {},
		instance.initialData,
		{ onError: (error) => errors.push(`${error.name}: ${error.message}`) },
		instance.plugins,
	);
	const fillBooking = (): void => {
		machine.updateField("bookingRef", REFERENCE);
		machine.updateField("lastName", "Lovelace");
	};
	return { machine, fixture, errors, fillBooking };
}

/** Lets everything the machine does in microtasks happen. */
const settled = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe("flight-check-in: a lookup superseded by a reset", () => {
	it("resolves the abandoned goNext(), and the reset frees the machine at once", async () => {
		const { machine, fixture, errors, fillBooking } = startCheckIn({
			hold: [LOOKUP],
		});
		fillBooking();

		const moving = machine.goNext();
		await settled();
		expect(fixture.gates.waiting()).toEqual([LOOKUP]);
		expect(machine.isBusy).toBe(true);

		// The session timeout.
		machine.reset();
		expect(machine.isBusy).toBe(false);
		await settled();
		expect(machine.snapshot.currentStepId).toBe("booking");

		// The lock belonged to the navigation that was abandoned, and went
		// with it: the new session moves while the old lookup is still open.
		machine.updateField("bookingRef", "H4T9XZ");
		machine.updateField("lastName", "Hopper");
		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("passengers");
		expect(fixture.lookups).toEqual([REFERENCE, "H4T9XZ"]);
		expect(fixture.gates.waiting()).toEqual([LOOKUP]);
		expect(machine.isBusy).toBe(false);

		fixture.gates.release(LOOKUP);
		// A superseded navigation is a silent no-op: it resolves, and the
		// session after it hears nothing of the booking it found.
		await expect(moving).resolves.toBeUndefined();
		await settled();
		expect(machine.isBusy).toBe(false);
		expect(machine.snapshot.currentStepId).toBe("passengers");
		expect(machine.snapshot.data).toMatchObject({
			bookingRef: "H4T9XZ",
			lastName: "Hopper",
		});
		expect(machine.snapshot.isValid).toBe(true);
		expect(machine.snapshot.validationErrors).toBeUndefined();
		expect(errors).toEqual([]);
		await machine.destroy();
	});

	it("a lookup that never returns does not keep the new session busy", async () => {
		const { machine, fixture, errors, fillBooking } = startCheckIn({
			hold: [LOOKUP],
		});
		await settled();
		const untouched = machine.serialize();
		fillBooking();
		void machine.goNext();
		await settled();

		for (const supersede of [
			() => machine.reset(),
			() => machine.cancel(),
			() => machine.restore(untouched),
		]) {
			// Each of the three ends the session of whatever is in flight.
			await supersede();
			expect(machine.isBusy).toBe(false);
			machine.updateField("bookingRef", "H4T9XZ");
			machine.updateField("lastName", "Hopper");
			await machine.goNext();
			expect(machine.snapshot.currentStepId).toBe("passengers");
		}
		// The first lookup is still waiting for its answer.
		expect(fixture.gates.waiting()).toEqual([LOOKUP]);
		expect(errors).toEqual([]);
		await machine.destroy();
		fixture.gates.release(LOOKUP);
	});

	it("writes nothing when a superseded validate() comes back", async () => {
		const { machine, fixture, errors } = startCheckIn({
			hold: ["lookup:ZZ0000"],
		});
		machine.updateField("bookingRef", "ZZ0000");
		machine.updateField("lastName", "Nobody");

		const checking = machine.validate();
		await settled();
		machine.reset();
		fixture.gates.release("lookup:ZZ0000");
		const result = await checking;
		await settled();

		// The validator said "not found", and the caller is told so…
		expect(result.valid).toBe(false);
		// …but the new session is not.
		expect(machine.snapshot.isValid).toBe(true);
		expect(machine.snapshot.validationErrors).toBeUndefined();
		expect(machine.snapshot.stepStatuses.booking).toBe("active");
		expect(errors).toEqual([]);
		await machine.destroy();
	});

	// FINDING-25. The guide says: "A validate() superseded by reset() /
	// cancel() / restore() resolves { valid: false, errors: { general:
	// "Validation error occurred" } }". It resolves what the validator
	// answered, which is `{ valid: true }` for a booking that exists.
	it("FINDING-25: a superseded validate() resolves the validator's answer, not the documented result", async () => {
		const { machine, fixture, errors, fillBooking } = startCheckIn({
			hold: [LOOKUP],
		});
		fillBooking();

		const checking = machine.validate();
		await settled();
		// The lookup is on its way when the reset supersedes it.
		expect(fixture.gates.waiting()).toEqual([LOOKUP]);
		machine.reset();
		fixture.gates.release(LOOKUP);
		const result = await checking;
		await settled();

		// Superseded for good: the new session knows nothing of it.
		expect(machine.snapshot.data.bookingRef).toBe("");
		expect(errors).toEqual([]);
		expectKnownMismatch(
			"FINDING-25: a superseded validate() resolves the validator's answer",
			{
				expected: {
					valid: false,
					errors: { general: "Validation error occurred" },
				},
				observed: { valid: true },
				actual: result,
			},
		);
		await machine.destroy();
	});
});

describe("flight-check-in: a lookup that times out", () => {
	it("rejects with a validation error and leaves isValid as it was", async () => {
		const { machine, errors, fillBooking } = startCheckIn({
			lookupTimeouts: 1,
		});
		fillBooking();

		await expect(machine.goNext()).rejects.toMatchObject({
			name: "WizardValidationError",
			errors: { general: "Validation error occurred" },
		});

		// The error is reported once, as the error it is. The state holds no
		// validation error for it: the step is marked, and that is all.
		expect(errors).toEqual([`Error: ${LOOKUP_TIMEOUT}`]);
		expect(machine.snapshot.stepStatuses.booking).toBe("error");
		expect(machine.snapshot.isValid).toBe(true);
		expect(machine.snapshot.validationErrors).toBeUndefined();
		await machine.destroy();
	});
});
