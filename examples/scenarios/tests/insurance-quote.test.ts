import { type WizardData, WizardMachine } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { insuranceQuote } from "../src/scenarios/branching/insurance-quote";
import type { InsuranceQuoteOptions } from "../src/scenarios/branching/insurance-quote/types";
import { RULES_UNAVAILABLE } from "../src/scenarios/branching/insurance-quote/underwriting";
import type { ScenarioInstance } from "../src/types";
import { trackWork } from "../src/work";
import {
	settled,
	unhandledRejectionsDuring,
} from "./fixtures/unhandled-rejections";

// Dedicated tests of the scenario "insurance-quote": the guard of its
// medical-exam step, `andGuards(insuresLife, orGuards(reachesExamAge,
// smokes))`, when the underwriting rules cannot be read (option
// `rulesUnavailable`). `reachesExamAge` throws. A guard built with a
// combinator is as synchronous as its parts, so this one throws too, like
// the plain function it is made of. (It used to be an `async` function
// whatever its parts were, and rejected: the guard half of FINDING-5.)
//
// A navigation that needs the guard reports the failure. Besides that the
// machine asks the guard of the next step when it computes `progress`, once
// per step and data, and reports a failure it finds there once. Nothing is
// ever left as a rejection nobody handles. No walkthrough step can assert
// that, so it is asserted here, on a bare machine.

const OPTIONS: InsuranceQuoteOptions = { rulesUnavailable: true };

/**
 * A life policy for a 55-year-old, up to the health step, whose next step is
 * the medical exam. `look` is what a page does after every change: it reads
 * the snapshot. `wrap` stands between the scenario and the machine, where
 * the harness puts `trackWork`.
 */
async function applyForLifeCover({
	look,
	wrap = (instance) => instance,
}: {
	look: boolean;
	wrap?: (
		instance: ScenarioInstance<WizardData>,
	) => ScenarioInstance<WizardData>;
}) {
	const instance = wrap(insuranceQuote.create(OPTIONS));
	const errors: string[] = [];
	const machine = new WizardMachine<WizardData>(
		instance.definition,
		instance.context ?? {},
		instance.initialData,
		{ onError: (error) => errors.push(error.message) },
	);
	const render = (): void => {
		if (look) {
			void machine.snapshot.progress.percentage;
		}
	};
	const refusals: string[] = [];

	const unhandled = await unhandledRejectionsDuring(async () => {
		await settled();
		machine.updateField("product", "life");
		render();
		await machine.goNext();
		render();
		machine.updateField("fullName", "Alan Turing");
		render();
		machine.updateField("age", 55);
		render();
		await settled();
		// The move to the health step does not need the exam rule.
		await machine.goNext();
		render();
		await settled();
		machine.updateField("coverAmount", "250000");
		render();
		await settled();
		// This one does: is the exam step next?
		await machine
			.goNext()
			.catch((error: Error) => refusals.push(error.message));
		render();
	});

	const state = {
		step: machine.history.at(-1),
		refusals,
		errors,
	};
	await machine.destroy();
	return { unhandled, ...state };
}

describe("insurance-quote: a guard built with andGuards that fails", () => {
	it("is reported by the navigation that needs it, and by the one that refreshes the statuses", async () => {
		const { step, refusals, errors } = await applyForLifeCover({ look: false });

		expect(step).toBe("health");
		expect(refusals).toEqual([RULES_UNAVAILABLE]);
		// Once by the move that arrived on the health step and refreshed the
		// statuses, once by the move that was refused.
		expect(errors).toEqual([RULES_UNAVAILABLE, RULES_UNAVAILABLE]);
	});

	it("leaves nothing unhandled on a machine whose snapshot nobody reads", async () => {
		// A navigation awaits the guards it asks.
		const { unhandled } = await applyForLifeCover({ look: false });

		expect(unhandled).toEqual([]);
	});

	// A page reads the snapshot after every change. On the health step the
	// progress calculation asks the guard of the exam step, which is next.
	it("leaves nothing unhandled on a page that reads the progress after every change, and reports the guard once per state", async () => {
		const { step, refusals, errors, unhandled } = await applyForLifeCover({
			look: true,
		});

		// The wizard itself behaves as without the reads.
		expect(step).toBe("health");
		expect(refusals).toEqual([RULES_UNAVAILABLE]);
		// (Before the fix of FINDING-5: three unhandled rejections, one per
		// read of a new state on the health step.)
		expect(unhandled).toEqual([]);
		expect(errors).toEqual([
			// The move that arrived on the health step refreshed the statuses.
			RULES_UNAVAILABLE,
			// The first read on the health step.
			RULES_UNAVAILABLE,
			// The read after the cover amount: new data.
			RULES_UNAVAILABLE,
			// The move that was refused. The read after it finds the same step
			// and the same data, and reports nothing.
			RULES_UNAVAILABLE,
		]);
	});

	it("behaves the same under the harness, which watches every promise of the definition", async () => {
		const { unhandled, refusals, errors } = await applyForLifeCover({
			look: true,
			wrap: (instance) => trackWork(instance, () => {}).instance,
		});

		expect(unhandled).toEqual([]);
		expect(refusals).toEqual([RULES_UNAVAILABLE]);
		expect(errors).toHaveLength(4);
	});
});
