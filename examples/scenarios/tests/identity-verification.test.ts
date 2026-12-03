import {
	WizardAbortError,
	type WizardData,
	WizardMachine,
} from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { identityVerification } from "../src/scenarios/async/identity-verification";
import type { VerificationOptions } from "../src/scenarios/async/identity-verification/types";
import {
	createVerificationFixture,
	SessionExpiredError,
	type VerificationContext,
} from "../src/scenarios/async/identity-verification/verification-service";

// Dedicated tests of the scenario "identity-verification": what the
// `AbortSignal` of the wizard context does to a wizard that is at work.
//
// The walkthrough "session-expires" covers the part every runner can show:
// once the signal is aborted, navigation is refused and nothing is reported.
// What it cannot do is abort the signal while a hook is in flight, and no
// runner shows which error a navigation was refused with. That is tested
// here, on `WizardMachine`.

const application = {
	firstName: "Ada",
	lastName: "Lovelace",
	dateOfBirth: "1990-12-10",
	documentType: "passport",
	issuingCountry: "GB",
	documentNumber: "P12345678",
	expiryDate: "2031-05-31",
	selfieTaken: true,
	consent: true,
};

/** A task later: everything the machine does in microtasks has happened. */
const settled = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

function build(options: VerificationOptions = {}) {
	const fixture = createVerificationFixture(options);
	const instance = identityVerification.create(options, fixture);
	const context = instance.context as VerificationContext;
	const errors: Error[] = [];
	const events: string[] = [];
	const machine = new WizardMachine<WizardData>(
		instance.definition,
		context,
		instance.initialData,
		{
			onError: (error) => errors.push(error),
			onStepEnter: (stepId) => events.push(`enter:${stepId}`),
			onSubmit: (stepId) => events.push(`submit:${stepId}`),
			onComplete: () => events.push("complete"),
		},
	);
	return { fixture, context, machine, errors, events };
}

describe("identity-verification: the abort signal of the context", () => {
	it("hands the signal to the hooks, and a check that listens to it ends with the session", async () => {
		const { fixture, context, machine, errors, events } = build({
			hold: ["check:personal"],
		});
		await settled();
		machine.setData({ ...machine.snapshot.data, ...application });

		const move = machine.goNext();
		await settled();
		expect(fixture.gates.waiting()).toEqual(["check:personal"]);
		expect(machine.isBusy).toBe(true);

		// The library does not end the hook. The hook does, because the
		// client it calls listens to the signal it was given.
		context.verification.endSession();

		await expect(move).rejects.toBeInstanceOf(SessionExpiredError);
		expect(errors).toHaveLength(1);
		expect(errors[0]).toBeInstanceOf(SessionExpiredError);
		expect(machine.isBusy).toBe(false);
		expect(machine.snapshot.currentStepId).toBe("personal");
		expect(machine.snapshot.stepStatuses.personal).toBe("active");
		expect(events).toEqual(["enter:personal"]);

		// The answer that arrives afterwards changes nothing.
		fixture.gates.release("check:personal");
		await settled();
		expect(fixture.verified).toEqual({});
		expect(errors).toHaveLength(1);
		expect(machine.snapshot.currentStepId).toBe("personal");
	});

	it("rejects every operation with WizardAbortError once the signal is aborted, and tells onError nothing", async () => {
		const { fixture, context, machine, errors, events } = build();
		await settled();
		machine.setData({ ...machine.snapshot.data, ...application });
		context.verification.endSession();

		for (const refused of [
			() => machine.goNext(),
			() => machine.goPrevious(),
			() => machine.goTo("selfie", { skipValidation: true }),
			() => machine.submit(),
			() => machine.validate(),
			() => machine.validateAll(),
			() => machine.canSubmit(),
		]) {
			await expect(refused()).rejects.toBeInstanceOf(WizardAbortError);
		}
		// Not one of them reached a hook, and not one was reported.
		expect(fixture.checks).toEqual([]);
		expect(errors).toEqual([]);
		expect(machine.snapshot.currentStepId).toBe("personal");
		expect(machine.isBusy).toBe(false);

		// What does not navigate still works: data, reset and cancel.
		machine.updateField("firstName", "Augusta");
		expect(machine.snapshot.data.firstName).toBe("Augusta");
		machine.reset();
		await settled();
		expect(machine.snapshot.data.firstName).toBe("");
		expect(events).toEqual(["enter:personal", "enter:personal"]);
		await expect(machine.cancel()).resolves.toBeUndefined();

		// None of them revives the wizard: the signal belongs to the context
		// the machine was built with.
		await expect(machine.goNext()).rejects.toBeInstanceOf(WizardAbortError);
		expect(errors).toEqual([]);
	});

	it("checks the signal when a method is called and interrupts nothing that is in flight", async () => {
		const { fixture, context, machine, errors, events } = build({
			hold: ["submit"],
		});
		await settled();
		machine.setData({ ...machine.snapshot.data, ...application });
		await machine.goNext();
		await machine.goNext();
		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("selfie");

		// Filing the application takes no signal: once sent it cannot be
		// called back.
		const finish = machine.submit();
		await settled();
		expect(fixture.gates.waiting()).toEqual(["submit"]);

		context.verification.endSession();
		fixture.gates.release("submit");

		// The submit that was under way completes the wizard although the
		// signal was aborted meanwhile.
		await expect(finish).resolves.toBeUndefined();
		expect(machine.snapshot.isCompleted).toBe(true);
		// With the reference the first check answered with, which its
		// `onSubmit` returned as a patch.
		expect(fixture.applications).toEqual([
			{ ...application, applicantId: "applicant-1" },
		]);
		expect(events.slice(-2)).toEqual(["submit:selfie", "complete"]);
		expect(errors).toEqual([]);
	});
});
