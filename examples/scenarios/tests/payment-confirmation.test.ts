import { type WizardData, WizardMachine } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { paymentConfirmation } from "../src/scenarios/async/payment-confirmation";
import {
	createPaymentFixture,
	noAcquirerError,
} from "../src/scenarios/async/payment-confirmation/payment-gateway";
import type { PaymentOptions } from "../src/scenarios/async/payment-confirmation/types";
import { expectKnownMismatch } from "../src/testing";
import type { ScenarioInstance } from "../src/types";
import { trackWork } from "../src/work";
import {
	settled,
	unhandledRejectionsDuring,
} from "./fixtures/unhandled-rejections";

// Dedicated tests of the scenario "payment-confirmation": the resolver of
// its method step as an `async` function that rejects (option
// `asyncRouting`), where the catalog walkthroughs have it throw.
//
// `goNext()` reports the rejection like the throw. Besides that the machine
// calls the resolver whenever it computes `progress`, and lets the promise
// go: a rejection nobody handles (FINDING-5). That is not a mismatch of a
// walkthrough step, so it is pinned down here.

const NO_ACQUIRER = noAcquirerError("amex");
const OPTIONS: PaymentOptions = {
	unroutedNetworks: ["amex"],
	asyncRouting: true,
};

/**
 * A payer on the method step who chooses a card no acquirer takes and
 * presses Next. `wrap` stands between the scenario and the machine, where
 * the harness puts `trackWork`.
 */
async function payByUnroutedCard(
	wrap: (
		instance: ScenarioInstance<WizardData>,
	) => ScenarioInstance<WizardData> = (instance) => instance,
) {
	const fixture = createPaymentFixture(OPTIONS);
	const instance = wrap(paymentConfirmation.create(OPTIONS, fixture));
	const errors: string[] = [];
	const machine = new WizardMachine<WizardData>(
		instance.definition,
		instance.context ?? {},
		instance.initialData,
		{ onError: (error) => errors.push(error.message) },
	);
	const refusals: unknown[] = [];

	const unhandled = await unhandledRejectionsDuring(async () => {
		await settled();
		machine.setData({
			...machine.snapshot.data,
			amount: 120,
			reference: "Invoice 2027-014",
		});
		await machine.goNext();

		// The payer types, and the page shows the progress: what any UI does.
		machine.setData({
			...machine.snapshot.data,
			method: "card",
			cardNetwork: "amex",
			cardNumber: "3782 822463 10005",
		});
		expect(machine.snapshot.progress.isLastStep).toBe(false);
		await settled();

		await machine.goNext().catch((error: unknown) => refusals.push(error));
	});

	return { fixture, machine, errors, refusals, unhandled };
}

describe("payment-confirmation: an async resolver that rejects", () => {
	it("is reported by goNext() like a resolver that throws", async () => {
		const { fixture, machine, errors, refusals } = await payByUnroutedCard();

		expect(refusals).toHaveLength(1);
		expect(refusals[0]).toBeInstanceOf(Error);
		expect((refusals[0] as Error).message).toBe(NO_ACQUIRER);
		// Once, by the navigation that needed the answer.
		expect(errors).toEqual([NO_ACQUIRER]);
		expect(machine.snapshot.currentStepId).toBe("method");
		expect(machine.snapshot.isCompleted).toBe(false);
		expect(machine.snapshot.stepStatuses.method).toBe("active");
		expect(machine.isBusy).toBe(false);
		// The step was submitted before the resolver was asked.
		expect(fixture.tokenised).toEqual(["amex •••• 0005"]);
	});

	// FINDING-5. The machine asks the resolver whenever it computes
	// `progress` and lets the promise go. Every one of those is a rejection
	// nobody handles: the list holds their reasons, one entry per rejection.
	it("FINDING-5: the rejections of the resolver that the progress calculation drops are unhandled", async () => {
		const { errors, refusals, unhandled } = await payByUnroutedCard();

		// The navigation itself reported its own rejection, once.
		expect(refusals).toHaveLength(1);
		expect(errors).toEqual([NO_ACQUIRER]);
		expectKnownMismatch(
			"FINDING-5: a rejecting async resolver is an unhandled rejection on every state change",
			{
				expected: [],
				// Two snapshot reads asked the resolver: two rejections.
				observed: [NO_ACQUIRER, NO_ACQUIRER],
				actual: unhandled,
			},
		);
	});

	it("is observed by the harness, so a walkthrough can have one", async () => {
		// `trackWork` watches every promise the definition returns, which
		// handles the rejections the machine drops. This is what keeps the
		// walkthrough "no-acquirer-async-routing" from failing its test run.
		const { errors, refusals, unhandled } = await payByUnroutedCard(
			(instance) => trackWork(instance, () => {}).instance,
		);

		expect(unhandled).toEqual([]);
		expect(refusals).toHaveLength(1);
		expect(errors).toEqual([NO_ACQUIRER]);
	});
});
