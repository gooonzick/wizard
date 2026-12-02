import { type WizardData, WizardMachine } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { insuranceQuote } from "../src/scenarios/branching/insurance-quote";
import type { InsuranceQuoteOptions } from "../src/scenarios/branching/insurance-quote/types";
import { RULES_UNAVAILABLE } from "../src/scenarios/branching/insurance-quote/underwriting";
import { expectKnownMismatch } from "../src/testing";
import type { ScenarioInstance } from "../src/types";
import { trackWork } from "../src/work";
import {
	settled,
	unhandledRejectionsDuring,
} from "./fixtures/unhandled-rejections";

// Dedicated tests of the scenario "insurance-quote": the guard of its
// medical-exam step, `andGuards(insuresLife, orGuards(reachesExamAge,
// smokes))`, when the underwriting rules cannot be read (option
// `rulesUnavailable`). `reachesExamAge` throws, and a guard built with a
// combinator is an `async` function, so the guard rejects.
//
// A navigation that needs the guard reports the rejection. Besides that the
// machine asks the guard of the next step whenever it computes `progress`,
// synchronously, and lets the promise go: a rejection nobody handles
// (FINDING-5, the guard half). No walkthrough can show it, because the
// harness observes every promise the definition returns: the walkthrough
// "rules-unavailable" runs this very path with a quiet console.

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

describe("insurance-quote: a guard built with andGuards that rejects", () => {
	it("is reported by the navigation that needs it, and by the one that refreshes the statuses", async () => {
		const { step, refusals, errors } = await applyForLifeCover({ look: false });

		expect(step).toBe("health");
		expect(refusals).toEqual([RULES_UNAVAILABLE]);
		// Once by the move that arrived on the health step and refreshed the
		// statuses, once by the move that was refused.
		expect(errors).toEqual([RULES_UNAVAILABLE, RULES_UNAVAILABLE]);
	});

	it("leaves nothing unhandled on a machine whose snapshot nobody reads", async () => {
		// The trigger of FINDING-5 is the synchronous progress calculation, and
		// that runs when the snapshot is read after a change. A navigation
		// awaits the guards it asks.
		const { unhandled } = await applyForLifeCover({ look: false });

		expect(unhandled).toEqual([]);
	});

	// FINDING-5, the guard half. A page reads the snapshot after every change.
	// On the health step the progress calculation asks the guard of the exam
	// step and drops the promise: one unhandled rejection per read of a new
	// state. The list holds their reasons, one entry per rejection.
	it("FINDING-5: the rejections of the guard that the progress calculation drops are unhandled", async () => {
		const { step, refusals, errors, unhandled } = await applyForLifeCover({
			look: true,
		});

		// The wizard itself behaves as without the reads.
		expect(step).toBe("health");
		expect(refusals).toEqual([RULES_UNAVAILABLE]);
		expect(errors).toContain(RULES_UNAVAILABLE);
		expectKnownMismatch(
			"FINDING-5: a rejecting async guard is an unhandled rejection whenever the progress calculation inspects it",
			{
				expected: [],
				// Three reads of a new state on the health step: after the move
				// there, after the cover amount, after the refused move.
				observed: [RULES_UNAVAILABLE, RULES_UNAVAILABLE, RULES_UNAVAILABLE],
				actual: unhandled,
			},
		);
	});

	it("is observed by the harness, which is why no walkthrough can show it", async () => {
		const { unhandled, refusals } = await applyForLifeCover({
			look: true,
			wrap: (instance) => trackWork(instance, () => {}).instance,
		});

		expect(unhandled).toEqual([]);
		expect(refusals).toEqual([RULES_UNAVAILABLE]);
	});
});
