import { type WizardData, WizardMachine } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { flightCheckIn } from "../src/scenarios/async/flight-check-in";
import {
	createCheckInFixture,
	LOOKUP_TIMEOUT,
} from "../src/scenarios/async/flight-check-in/airline";
import type { CheckInOptions } from "../src/scenarios/async/flight-check-in/types";

// Dedicated tests of the "flight-check-in" scenario: what the promises of
// `WizardMachine` settle with when a reset supersedes them. A walkthrough
// sees that an action went through or was refused, not the value or the
// reason.

/** What a `validate()` resolves when it was superseded, as the guide says. */
const NO_VERDICT = {
	valid: false,
	errors: { general: "Validation error occurred" },
};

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
		await expect(moving).resolves.toBe("superseded");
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

		// The validator said "not found". The caller is told that there is no
		// verdict, and the new session is told nothing.
		expect(result).toEqual(NO_VERDICT);
		expect(machine.snapshot.isValid).toBe(true);
		expect(machine.snapshot.validationErrors).toBeUndefined();
		expect(machine.snapshot.stepStatuses.booking).toBe("active");
		expect(errors).toEqual([]);
		await machine.destroy();
	});

	// The guide says: "A validate() superseded by reset() / cancel() /
	// restore() resolves { valid: false, errors: { general: "Validation error
	// occurred" } }". The lookup answers `{ valid: true }` for a booking that
	// exists: code that goes on after `(await machine.validate()).valid` must
	// not go on with a wizard that was reset meanwhile.
	for (const how of ["reset", "cancel", "restore"] as const) {
		it(`resolves the documented result for a validate() that ${how}() superseded, although the booking was found`, async () => {
			const { machine, fixture, errors, fillBooking } = startCheckIn({
				hold: [LOOKUP],
			});
			await settled();
			const untouched = machine.serialize();
			fillBooking();

			const checking = machine.validate();
			await settled();
			// The lookup is on its way when it is superseded.
			expect(fixture.gates.waiting()).toEqual([LOOKUP]);
			if (how === "reset") {
				machine.reset();
			} else if (how === "cancel") {
				await machine.cancel();
			} else {
				machine.restore(untouched);
			}
			fixture.gates.release(LOOKUP);
			const result = await checking;
			await settled();

			expect(result).toEqual(NO_VERDICT);
			// Superseded for good: the new session knows nothing of it.
			expect(machine.snapshot.data.bookingRef).toBe("");
			expect(errors).toEqual([]);
			await machine.destroy();
		});
	}
});

describe("flight-check-in: a lookup that times out", () => {
	it("rejects with a validation error, and the state says that the check failed", async () => {
		const { machine, errors, fillBooking } = startCheckIn({
			lookupTimeouts: 1,
		});
		fillBooking();

		await expect(machine.goNext()).rejects.toMatchObject({
			name: "WizardValidationError",
			errors: { general: "Validation error occurred" },
		});

		// The error is reported once, as the error it is. The state holds
		// what the rejection carries: the step is marked and is not valid.
		expect(errors).toEqual([`Error: ${LOOKUP_TIMEOUT}`]);
		expect(machine.snapshot.stepStatuses.booking).toBe("error");
		expect(machine.snapshot.isValid).toBe(false);
		expect(machine.snapshot.validationErrors).toEqual({
			general: "Validation error occurred",
		});

		// The second attempt goes through and takes the failure away.
		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("passengers");
		expect(machine.snapshot.isValid).toBe(true);
		expect(machine.snapshot.validationErrors).toBeUndefined();
		expect(errors).toEqual([`Error: ${LOOKUP_TIMEOUT}`]);
		await machine.destroy();
	});

	it("validate() resolves the same failure, writes it and leaves the step unmarked", async () => {
		const { machine, errors, fillBooking } = startCheckIn({
			lookupTimeouts: 1,
		});
		fillBooking();

		expect(await machine.validate()).toEqual(NO_VERDICT);
		expect(errors).toEqual([`Error: ${LOOKUP_TIMEOUT}`]);
		expect(machine.snapshot.isValid).toBe(false);
		expect(machine.snapshot.validationErrors).toEqual(NO_VERDICT.errors);
		expect(machine.snapshot.stepStatuses.booking).toBe("active");

		expect(await machine.validate()).toEqual({ valid: true });
		expect(machine.snapshot.isValid).toBe(true);
		expect(machine.snapshot.validationErrors).toBeUndefined();
		await machine.destroy();
	});
});
