import { type WizardData, WizardMachine } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { paymentConfirmation } from "../src/scenarios/async/payment-confirmation";
import {
	createPaymentFixture,
	noAcquirerError,
} from "../src/scenarios/async/payment-confirmation/payment-gateway";
import type { PaymentOptions } from "../src/scenarios/async/payment-confirmation/types";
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
// asks the resolver when it computes `progress`, once per step and data, and
// cannot wait for the promise. It keeps an eye on it all the same: a
// rejection is reported through `onError` like a throw, once, and is never
// one that nobody handles. No walkthrough step can assert "no unhandled
// rejection", and under the harness every promise of the definition is
// handled anyway, so that is asserted here, on a bare machine.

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
		// Once by the read of the progress, for the card the payer had typed,
		// and once by the navigation that needed the answer: what a resolver
		// that throws gets. The reads after the refusal find the same step and
		// the same data and report nothing more.
		void machine.snapshot.progress;
		await settled();
		expect(errors).toEqual([NO_ACQUIRER, NO_ACQUIRER]);
		expect(machine.snapshot.currentStepId).toBe("method");
		expect(machine.snapshot.isCompleted).toBe(false);
		expect(machine.snapshot.stepStatuses.method).toBe("active");
		expect(machine.isBusy).toBe(false);
		// The step was submitted before the resolver was asked.
		expect(fixture.tokenised).toEqual(["amex •••• 0005"]);
	});

	it("leaves no rejection unhandled, however often the page reads the progress", async () => {
		const { errors, refusals, unhandled } = await payByUnroutedCard();

		expect(refusals).toHaveLength(1);
		expect(errors).toEqual([NO_ACQUIRER, NO_ACQUIRER]);
		// The promise the progress calculation could not wait for was handled
		// by the machine. (Before the fix of FINDING-5: two unhandled
		// rejections, one per read of a new state.)
		expect(unhandled).toEqual([]);
	});

	it("behaves the same under the harness, which watches every promise of the definition", async () => {
		// `trackWork` attaches handlers of its own. The machine reports and
		// handles as without it: the walkthrough "no-acquirer-async-routing"
		// sees what an application sees.
		const { errors, refusals, unhandled } = await payByUnroutedCard(
			(instance) => trackWork(instance, () => {}).instance,
		);

		expect(unhandled).toEqual([]);
		expect(refusals).toHaveLength(1);
		expect(errors).toEqual([NO_ACQUIRER, NO_ACQUIRER]);
	});
});
