import { describe, expect, it } from "vitest";
import { WizardMachine, type WizardState } from "../src/machine/wizard-machine";
import type { WizardDefinition } from "../src/types/definition";
import type { StepGuard } from "../src/types/transitions";
import { tick } from "./operation-fixtures";

/**
 * `clearHistory()` and the steps a guard disables (FINDING-19).
 *
 * The call resets every status to its initial value, and the initial value
 * of a step with a function `enabled` guard is what the guard says: on a new
 * machine and after `reset()` the guards are asked. `clearHistory()` must
 * arrive at the same statuses: a step that was "skipped" stays so in the
 * state change of the call itself, and the guards are asked again for the
 * data as it is now.
 */

type Plan = { plan: string; extras: boolean };

/** One call of a gated guard, answered by the test. */
interface Asked {
	answer(value: boolean): void;
	fail(error: Error): void;
}

const isPro: StepGuard<Plan> = (data) => data.plan === "pro";

/** `plan → billing (pro only) → extras (when wanted) → done`. */
function definitionOf(
	guards: { billing?: StepGuard<Plan>; extras?: StepGuard<Plan> } = {},
): WizardDefinition<Plan> {
	return {
		id: "clear",
		initialStepId: "plan",
		steps: {
			plan: { id: "plan", next: { type: "static", to: "billing" } },
			billing: {
				id: "billing",
				enabled: guards.billing ?? isPro,
				next: { type: "static", to: "extras" },
			},
			extras: {
				id: "extras",
				enabled: guards.extras ?? ((data) => data.extras),
				next: { type: "static", to: "done" },
			},
			done: { id: "done" },
		},
	};
}

function build(definition: WizardDefinition<Plan>, data: Partial<Plan> = {}) {
	const states: WizardState<Plan>[] = [];
	const errors: string[] = [];
	const machine = new WizardMachine<Plan>(
		definition,
		{},
		{ plan: "free", extras: false, ...data },
		{
			onStateChange: (state) => states.push(state),
			onError: (error) => errors.push(error.message),
		},
	);
	return { machine, states, errors };
}

describe("clearHistory() keeps the steps a guard disables skipped (FINDING-19)", () => {
	it("on the first step: as on a new machine and after reset()", async () => {
		const { machine, states } = build(definitionOf());
		await tick();
		const constructed = machine.snapshot;
		expect(constructed.stepStatuses).toEqual({
			plan: "active",
			billing: "skipped",
			extras: "skipped",
			done: "pristine",
		});
		states.length = 0;

		machine.clearHistory();

		// At once, in the state change of the call itself.
		expect(machine.snapshot.stepStatuses).toEqual(constructed.stepStatuses);
		expect(machine.snapshot.progress.enabledStepIds).toEqual(["plan", "done"]);
		expect(states).toHaveLength(1);
		expect(states[0].stepStatuses).toEqual(constructed.stepStatuses);

		await tick();
		// The guards were asked again and said the same: nothing to announce.
		expect(states).toHaveLength(1);
		expect(machine.snapshot.stepStatuses).toEqual(constructed.stepStatuses);

		machine.reset();
		await tick();
		expect(machine.snapshot.stepStatuses).toEqual(constructed.stepStatuses);
	});

	it("in the middle of a wizard: the completed steps start over, the closed ones stay closed", async () => {
		const { machine } = build(definitionOf());
		await tick();
		await machine.goNext(); // plan → done, both branch steps are skipped
		expect(machine.snapshot.stepStatuses).toEqual({
			plan: "completed",
			billing: "skipped",
			extras: "skipped",
			done: "active",
		});
		expect(machine.snapshot.progress.percentage).toBe(50);

		machine.clearHistory();

		expect(machine.snapshot.stepStatuses).toEqual({
			plan: "pristine",
			billing: "skipped",
			extras: "skipped",
			done: "active",
		});
		expect(machine.history).toEqual(["done"]);
		expect(machine.snapshot.canGoBack).toBe(false);
		expect(machine.snapshot.progress.enabledSteps).toBe(2);
		expect(machine.snapshot.progress.percentage).toBe(0);
		await tick();
		expect(machine.snapshot.progress.enabledSteps).toBe(2);
	});

	it("asks the guards again: a step the data closed since the last navigation is skipped, one it opened is pristine", async () => {
		const { machine, states } = build(definitionOf(), { plan: "pro" });
		await tick();
		await machine.goNext(); // plan → billing
		expect(machine.snapshot.stepStatuses).toEqual({
			plan: "completed",
			billing: "active",
			extras: "skipped",
			done: "pristine",
		});
		// On the billing step the user downgrades and asks for extras. A data
		// change alone does not ask the guards.
		machine.setData({ plan: "free", extras: true });
		await machine.goTo("done", { skipGuards: true });
		machine.setData({ plan: "pro", extras: false });
		expect(machine.snapshot.stepStatuses).toEqual({
			plan: "completed",
			billing: "skipped",
			extras: "pristine",
			done: "active",
		});
		states.length = 0;

		machine.clearHistory();

		// What the guards said last, until they have answered again.
		expect(states).toHaveLength(1);
		expect(states[0].stepStatuses).toEqual({
			plan: "pristine",
			billing: "skipped",
			extras: "pristine",
			done: "active",
		});

		await tick();

		// What they say about the data as it is now.
		expect(states).toHaveLength(2);
		expect(machine.snapshot.stepStatuses).toEqual({
			plan: "pristine",
			billing: "pristine",
			extras: "skipped",
			done: "active",
		});
		expect(machine.snapshot.progress.enabledStepIds).toEqual([
			"plan",
			"billing",
			"done",
		]);
	});

	it("never skips the current step, whatever its guard says", async () => {
		const { machine } = build(definitionOf(), { plan: "pro" });
		await tick();
		await machine.goNext();
		machine.updateField("plan", "free");

		machine.clearHistory();
		await tick();

		expect(machine.snapshot.currentStepId).toBe("billing");
		expect(machine.snapshot.stepStatuses.billing).toBe("active");
	});

	it("resets a status set by hand, and keeps a static enabled: false", async () => {
		const definition = definitionOf();
		definition.steps.legacy = { id: "legacy", enabled: false };
		const { machine } = build(definition);
		await tick();
		machine.setStepStatus("done", "skipped");
		machine.setStepStatus("billing", "error");

		machine.clearHistory();
		await tick();

		expect(machine.snapshot.stepStatuses).toEqual({
			plan: "active",
			// It was "error", not "skipped": only the guards can say it is closed.
			billing: "skipped",
			extras: "skipped",
			// No guard: "skipped" was the application's, and is reset.
			done: "pristine",
			legacy: "skipped",
		});
	});

	it("emits one state change and asks nothing on a wizard without function guards", async () => {
		const definition: WizardDefinition<Plan> = {
			id: "plain",
			initialStepId: "a",
			steps: {
				a: { id: "a", next: { type: "static", to: "b" } },
				b: { id: "b" },
				c: { id: "c", enabled: false },
			},
		};
		const { machine, states } = build(definition);
		await machine.goNext();
		states.length = 0;

		machine.clearHistory();
		await tick();

		expect(states).toHaveLength(1);
		expect(machine.snapshot.stepStatuses).toEqual({
			a: "pristine",
			b: "active",
			c: "skipped",
		});
	});

	it("reports a guard that fails, once, and leaves its step as it is", async () => {
		let broken = false;
		const { machine, errors, states } = build(
			definitionOf({
				billing: (data) => {
					if (broken) {
						throw new Error("plans unavailable");
					}
					return data.plan === "pro";
				},
			}),
		);
		await tick();
		broken = true;
		states.length = 0;

		machine.clearHistory();
		await tick();

		expect(errors).toEqual(["plans unavailable"]);
		expect(machine.snapshot.stepStatuses.billing).toBe("skipped");
		expect(states).toHaveLength(1);
	});
});

describe("clearHistory() while the guards are being asked", () => {
	/** `billing` answers when the test says so, once `gate.on` is set. */
	function gated(data: Partial<Plan> = {}) {
		const gate = { on: false };
		const asked: Asked[] = [];
		const built = build(
			definitionOf({
				billing: (plan) => {
					if (!gate.on) {
						return plan.plan === "pro";
					}
					return new Promise<boolean>((resolve, reject) => {
						asked.push({ answer: resolve, fail: reject });
					});
				},
			}),
			data,
		);
		return { ...built, gate, asked };
	}

	it("a navigation that starts meanwhile wins: the late answer writes nothing", async () => {
		const { machine, gate, asked } = gated();
		await tick();
		gate.on = true;
		machine.clearHistory();
		expect(asked).toHaveLength(1);

		// The user upgrades and moves on while the old question is open.
		gate.on = false;
		machine.updateField("plan", "pro");
		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("billing");
		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("done");
		expect(machine.snapshot.stepStatuses.billing).toBe("completed");

		// "Closed", about the data before the upgrade.
		asked[0].answer(false);
		await tick();

		expect(machine.snapshot.stepStatuses.billing).toBe("completed");
	});

	for (const [how, end] of [
		["reset()", (machine: WizardMachine<Plan>) => machine.reset()],
		["cancel()", (machine: WizardMachine<Plan>) => machine.cancel()],
		[
			"restore()",
			(machine: WizardMachine<Plan>) => machine.restore(machine.serialize()),
		],
		["destroy()", (machine: WizardMachine<Plan>) => machine.destroy()],
	] as const) {
		it(`${how} meanwhile: the late answer neither writes nor announces nor reports`, async () => {
			const { machine, gate, asked, states, errors } = gated({ plan: "pro" });
			await tick();
			gate.on = true;
			machine.clearHistory();
			expect(asked).toHaveLength(1);

			gate.on = false;
			await end(machine);
			await tick();
			const before = machine.snapshot.stepStatuses;
			states.length = 0;

			asked[0].fail(new Error("plans unavailable"));
			await tick();

			expect(machine.snapshot.stepStatuses).toEqual(before);
			expect(states).toEqual([]);
			expect(errors).toEqual([]);
		});
	}

	it("a second clearHistory() overtakes the first", async () => {
		const { machine, gate, asked, states } = gated({ plan: "pro" });
		await tick();
		expect(machine.snapshot.stepStatuses.billing).toBe("pristine");
		gate.on = true;
		machine.clearHistory();
		machine.clearHistory();
		expect(asked).toHaveLength(2);
		states.length = 0;

		asked[0].answer(false);
		await tick();
		// Overtaken: nothing written.
		expect(machine.snapshot.stepStatuses.billing).toBe("pristine");
		expect(states).toEqual([]);

		asked[1].answer(false);
		await tick();
		expect(machine.snapshot.stepStatuses.billing).toBe("skipped");
		expect(states).toHaveLength(1);
	});

	describe("an answer about data that has changed since (FINDING-41)", () => {
		/** `billing` answers when the test says so; each question names the plan it was asked about. */
		function asking(data: Partial<Plan> = {}) {
			const gate = { on: false };
			const asked: (Asked & { plan: string })[] = [];
			const built = build(
				definitionOf({
					billing: (plan) => {
						if (!gate.on) {
							return plan.plan === "pro";
						}
						return new Promise<boolean>((resolve, reject) => {
							asked.push({ plan: plan.plan, answer: resolve, fail: reject });
						});
					},
				}),
				data,
			);
			/** Answers every open question truthfully, about the plan it was asked about. */
			const answerAll = () => {
				for (const question of asked.splice(0)) {
					question.answer(question.plan === "pro");
				}
			};
			return { ...built, gate, asked, answerAll };
		}

		it("is not written: the guards are asked again about the data as it is", async () => {
			const { machine, gate, asked, states, answerAll } = asking({
				plan: "free",
			});
			await tick();
			expect(machine.snapshot.stepStatuses.billing).toBe("skipped");
			gate.on = true;
			machine.clearHistory();
			const question = asked.find((q) => q.plan === "free");
			expect(question).toBeDefined();
			asked.splice(asked.indexOf(question as Asked & { plan: string }), 1);

			// The user upgrades while the question about "free" is open.
			machine.updateField("plan", "pro");
			answerAll();
			await tick();
			states.length = 0;
			question?.answer(false);
			await tick();

			// "Closed" was about "free": it is not written, and the guard is
			// asked again, about "pro".
			expect(asked.map((q) => q.plan)).toContain("pro");
			answerAll();
			await tick();
			expect(machine.snapshot.stepStatuses.billing).toBe("pristine");
			expect(states).toHaveLength(1);
			expect(states[0].stepStatuses.billing).toBe("pristine");
		});

		it("the answer about the data as it is, when it comes, is written once", async () => {
			const { machine, gate, asked, states, answerAll } = asking({
				plan: "pro",
			});
			await tick();
			expect(machine.snapshot.stepStatuses.billing).toBe("pristine");
			gate.on = true;
			machine.clearHistory();
			const question = asked.find((q) => q.plan === "pro");
			asked.splice(asked.indexOf(question as Asked & { plan: string }), 1);

			// The user downgrades while the question about "pro" is open.
			machine.updateField("plan", "free");
			answerAll();
			await tick();
			states.length = 0;
			question?.answer(true); // "open", about "pro"
			await tick();
			expect(machine.snapshot.stepStatuses.billing).toBe("pristine");
			expect(states).toEqual([]);

			expect(asked.map((q) => q.plan)).toContain("free");
			answerAll(); // "closed", about "free"
			await tick();
			expect(machine.snapshot.stepStatuses.billing).toBe("skipped");
			expect(states).toHaveLength(1);
		});
	});

	it("does nothing on a destroyed machine", async () => {
		const { machine, states } = gated();
		await tick();
		await machine.destroy();
		states.length = 0;
		const before = machine.snapshot;

		machine.clearHistory();
		await tick();

		expect(states).toEqual([]);
		expect(machine.snapshot.stepStatuses).toEqual(before.stepStatuses);
		expect(machine.history).toEqual(["plan"]);
	});
});
