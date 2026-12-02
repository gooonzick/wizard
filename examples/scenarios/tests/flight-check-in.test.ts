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
	it("resolves the abandoned goNext() and keeps the machine busy until then", async () => {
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
		await settled();
		expect(machine.snapshot.currentStepId).toBe("booking");
		// FINDING-35, as it is today: the lock still belongs to the abandoned
		// navigation, so the new session cannot move, and the refusal says
		// "busy". These three assertions change when the reset releases it.
		expect(machine.isBusy).toBe(true);
		fillBooking();
		await expect(machine.goNext()).rejects.toMatchObject({
			name: "WizardNavigationError",
			reason: "busy",
		});
		expect(fixture.lookups).toEqual([REFERENCE]);

		fixture.gates.release(LOOKUP);
		// A superseded navigation is a silent no-op: it resolves.
		await expect(moving).resolves.toBeUndefined();
		expect(machine.isBusy).toBe(false);
		expect(machine.snapshot.currentStepId).toBe("booking");
		expect(machine.snapshot.isValid).toBe(true);
		expect(machine.snapshot.validationErrors).toBeUndefined();
		expect(errors).toEqual([]);

		// The lock is free again.
		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("passengers");
		await machine.destroy();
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
