import { describe, expect, it, vi } from "vitest";
import { andGuards } from "../src/machine/transitions";
import {
	type WizardEvents,
	WizardMachine,
	type WizardState,
} from "../src/machine/wizard-machine";
import type { ErrorContext, WizardPlugin } from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";
import type { StepGuard } from "../src/types/transitions";
import { tick } from "./operation-fixtures";

/**
 * A completed wizard (FINDING-15, FINDING-16).
 *
 * - Completing asks the `enabled` guards again, about the answers the wizard
 *   ends with: a step those answers close is "skipped" in the very state
 *   change that announces the completion.
 * - `progress.percentage` is 100 on a completed wizard, whichever way it was
 *   walked. The counts and the statuses stay what they are.
 */

type Survey = { reason: string; details: string };

/** One call of a gated guard, answered by the test. */
interface Asked {
	stepId: string;
	answer(value: boolean): void;
	fail(error: Error): void;
}

const asksMore: StepGuard<Survey> = (data) => data.reason !== "no-need";

/**
 * `reason → details → contact`. Nothing more is asked of somebody who
 * answers "no-need": the guard of the two later steps says no.
 *
 * `aside`, when given, is the guard of a fourth step that no transition
 * leads to (a page reached from a step list). Finding out that the wizard
 * ends asks the guards on the way forward, `details` and `contact`; the
 * guard of `aside` is asked by nothing but a refresh of the statuses.
 */
function survey(
	guard: StepGuard<Survey> = asksMore,
	options: {
		aside?: StepGuard<Survey>;
		onComplete?: WizardDefinition<Survey>["onComplete"];
	} = {},
): WizardDefinition<Survey> {
	const definition: WizardDefinition<Survey> = {
		id: "survey",
		initialStepId: "reason",
		steps: {
			reason: { id: "reason", next: { type: "static", to: "details" } },
			details: {
				id: "details",
				enabled: guard,
				next: { type: "static", to: "contact" },
			},
			contact: { id: "contact", enabled: guard },
		},
		onComplete: options.onComplete,
	};
	if (options.aside) {
		definition.steps.aside = { id: "aside", enabled: options.aside };
	}
	return definition;
}

function build(
	definition: WizardDefinition<Survey>,
	events: WizardEvents<Survey> = {},
) {
	const states: WizardState<Survey>[] = [];
	const errors: string[] = [];
	const pluginErrors: string[] = [];
	const plugin: WizardPlugin<Survey> = {
		name: "witness",
		onError: (error: Error, ctx: ErrorContext<Survey>) => {
			pluginErrors.push(`${ctx.phase}: ${error.message}`);
		},
	};
	const machine = new WizardMachine<Survey>(
		definition,
		{},
		{ reason: "", details: "" },
		{
			...events,
			onStateChange: (state) => states.push(state),
			onError: (error) => errors.push(error.message),
		},
		[plugin],
	);
	return { machine, states, errors, pluginErrors };
}

describe("completing the wizard asks the guards again (FINDING-15)", () => {
	for (const finish of ["submit", "goNext"] as const) {
		it(`marks the steps the last answer closes "skipped": ${finish}()`, async () => {
			const { machine, states } = build(survey());
			await tick();
			expect(machine.snapshot.stepStatuses).toEqual({
				reason: "active",
				details: "pristine",
				contact: "pristine",
			});

			machine.updateField("reason", "no-need");
			// A data change alone does not ask the guards.
			expect(machine.snapshot.stepStatuses.details).toBe("pristine");
			expect(machine.snapshot.progress.isLastStep).toBe(true);
			states.length = 0;

			await machine[finish]();

			const { isCompleted, stepStatuses, progress } = machine.snapshot;
			expect(isCompleted).toBe(true);
			expect(stepStatuses).toEqual({
				reason: "completed",
				details: "skipped",
				contact: "skipped",
			});
			expect(progress.enabledStepIds).toEqual(["reason"]);
			expect(progress.enabledSteps).toBe(1);
			expect(progress.completedSteps).toBe(1);
			expect(progress.percentage).toBe(100);
			expect(await machine.getAvailableSteps()).toEqual(["reason"]);

			// The state change that announces the completion carries the fresh
			// statuses: no state in which the wizard is finished and they are not.
			const completing = states.filter((state) => state.isCompleted);
			expect(completing).toHaveLength(1);
			expect(completing[0].stepStatuses.details).toBe("skipped");
			expect(completing[0].progress.percentage).toBe(100);
		});
	}

	it("does so for asynchronous guards and for guards built with a combinator", async () => {
		const closes: StepGuard<Survey> = (data) => data.reason !== "no-need";
		for (const guard of [
			async (data: Survey) => data.reason !== "no-need",
			andGuards(closes),
			andGuards<Survey>(async () => true, closes),
		]) {
			const { machine } = build(survey(guard));
			await tick();
			machine.updateField("reason", "no-need");

			await machine.submit();

			expect(machine.snapshot.isCompleted).toBe(true);
			expect(machine.snapshot.stepStatuses).toEqual({
				reason: "completed",
				details: "skipped",
				contact: "skipped",
			});
			expect(machine.snapshot.progress.percentage).toBe(100);
		}
	});

	it("opens a step again that the final answers enable", async () => {
		// "contact" is closed while the reason is empty and open afterwards;
		// the wizard ends on "details" (which has no way forward here).
		const definition: WizardDefinition<Survey> = {
			id: "reopen",
			initialStepId: "reason",
			steps: {
				reason: { id: "reason" },
				contact: { id: "contact", enabled: (data) => data.reason !== "" },
			},
		};
		const { machine } = build(definition);
		await tick();
		expect(machine.snapshot.stepStatuses.contact).toBe("skipped");

		machine.updateField("reason", "price");
		await machine.submit();

		// Enabled, never completed: the count says so, the percentage is 100.
		expect(machine.snapshot.stepStatuses).toEqual({
			reason: "completed",
			contact: "pristine",
		});
		expect(machine.snapshot.progress.completedSteps).toBe(1);
		expect(machine.snapshot.progress.enabledSteps).toBe(2);
		expect(machine.snapshot.progress.percentage).toBe(100);
	});

	it("never skips the step the wizard completes on", async () => {
		const definition: WizardDefinition<Survey> = {
			id: "last-is-closed",
			initialStepId: "reason",
			steps: {
				reason: { id: "reason", enabled: (data) => data.reason === "" },
			},
		};
		const { machine } = build(definition);
		await tick();
		machine.updateField("reason", "price");

		await machine.submit();

		expect(machine.snapshot.stepStatuses.reason).toBe("completed");
		expect(machine.snapshot.progress.currentStepIndex).toBe(0);
	});

	it("reports a guard that fails, once, and completes all the same", async () => {
		let broken = false;
		const { machine, errors, pluginErrors } = build(
			survey(asksMore, {
				aside: () => {
					if (broken) {
						throw new Error("rules unavailable");
					}
					return true;
				},
			}),
		);
		await tick();
		machine.updateField("reason", "no-need");
		broken = true;
		const onComplete = vi.fn();
		machine.use({ name: "completion", onComplete });

		await machine.submit();

		expect(machine.snapshot.isCompleted).toBe(true);
		expect(onComplete).toHaveBeenCalledTimes(1);
		// The step whose guard failed keeps its status; the others follow.
		expect(machine.snapshot.stepStatuses).toEqual({
			reason: "completed",
			details: "skipped",
			contact: "skipped",
			aside: "pristine",
		});
		expect(errors).toEqual(["rules unavailable"]);
		expect(pluginErrors).toEqual(["transition: rules unavailable"]);
		expect(machine.snapshot.progress.percentage).toBe(100);
	});

	it("refuses to complete when a guard on the way forward fails: that answer is needed", async () => {
		let broken = false;
		const { machine, errors } = build(
			survey((data) => {
				if (broken) {
					throw new Error("rules unavailable");
				}
				return data.reason !== "no-need";
			}),
		);
		await tick();
		machine.updateField("reason", "no-need");
		broken = true;

		await expect(machine.submit()).rejects.toThrow("rules unavailable");

		expect(machine.snapshot.isCompleted).toBe(false);
		expect(errors).toEqual(["rules unavailable"]);
	});

	it("leaves the statuses alone when onComplete fails, and asks again on the retry", async () => {
		const onComplete = vi
			.fn<() => Promise<void>>()
			.mockRejectedValueOnce(new Error("order service down"))
			.mockResolvedValue(undefined);
		const aside = vi.fn((data: Survey) => data.reason !== "no-need");
		const { machine } = build(survey(asksMore, { aside, onComplete }));
		await tick();
		machine.updateField("reason", "no-need");
		aside.mockClear();

		await expect(machine.submit()).rejects.toThrow("order service down");

		expect(machine.snapshot.isCompleted).toBe(false);
		expect(machine.snapshot.stepStatuses).toEqual({
			reason: "active",
			details: "pristine",
			contact: "pristine",
			aside: "pristine",
		});
		expect(machine.snapshot.progress.percentage).toBe(0);
		expect(aside).toHaveBeenCalledTimes(1);

		await machine.submit();

		expect(machine.snapshot.isCompleted).toBe(true);
		expect(machine.snapshot.stepStatuses).toEqual({
			reason: "completed",
			details: "skipped",
			contact: "skipped",
			aside: "skipped",
		});
		// Once per attempt.
		expect(aside).toHaveBeenCalledTimes(2);
	});

	it("does not ask anything on a wizard without function guards", async () => {
		const order: string[] = [];
		const definition: WizardDefinition<Survey> = {
			id: "plain",
			initialStepId: "reason",
			steps: {
				reason: { id: "reason" },
				hidden: { id: "hidden", enabled: false },
			},
			onComplete: () => {
				order.push("onComplete");
			},
		};
		const { machine } = build(definition, {
			onComplete: () => order.push("event"),
		});

		await machine.submit();

		expect(order).toEqual(["onComplete", "event"]);
		expect(machine.snapshot.stepStatuses).toEqual({
			reason: "completed",
			hidden: "skipped",
		});
		expect(machine.snapshot.progress.percentage).toBe(100);
	});
});

describe("completing while the guards are being asked", () => {
	/**
	 * A survey that is being submitted by somebody who needs nothing more,
	 * with the completion waiting for the guard of the step `aside`.
	 */
	async function submitting() {
		const gate = { on: false };
		const asked: Asked[] = [];
		const onComplete = vi.fn();
		const completed = vi.fn();
		const built = build(
			survey(asksMore, {
				onComplete,
				aside: (data) => {
					if (!gate.on) {
						return data.reason !== "no-need";
					}
					return new Promise<boolean>((resolve, reject) => {
						asked.push({ stepId: "aside", answer: resolve, fail: reject });
					});
				},
			}),
			{ onComplete: completed },
		);
		await tick();
		built.machine.updateField("reason", "no-need");
		gate.on = true;
		const submit = built.machine.submit();
		await tick();
		// The step is validated and known to be the last one. Nothing
		// irreversible has happened yet.
		expect(asked.map((ask) => ask.stepId)).toEqual(["aside"]);
		expect(onComplete).not.toHaveBeenCalled();
		expect(built.machine.isBusy).toBe(true);
		const answerAll = (value = false): void => {
			for (const ask of asked.splice(0)) {
				ask.answer(value);
			}
		};
		return { ...built, gate, asked, submit, onComplete, completed, answerAll };
	}

	it("completes when they have answered", async () => {
		const flow = await submitting();

		flow.answerAll();
		await flow.submit;

		expect(flow.onComplete).toHaveBeenCalledTimes(1);
		expect(flow.completed).toHaveBeenCalledTimes(1);
		expect(flow.machine.snapshot.isCompleted).toBe(true);
		expect(flow.machine.snapshot.stepStatuses).toEqual({
			reason: "completed",
			details: "skipped",
			contact: "skipped",
			aside: "skipped",
		});
	});

	it("reports a guard that rejects while the completion waits for it, and completes", async () => {
		const flow = await submitting();

		flow.asked[0].fail(new Error("rules unavailable"));
		await flow.submit;

		expect(flow.onComplete).toHaveBeenCalledTimes(1);
		expect(flow.machine.snapshot.isCompleted).toBe(true);
		expect(flow.machine.snapshot.stepStatuses.aside).toBe("pristine");
		expect(flow.errors).toEqual(["rules unavailable"]);
	});

	it("drops the submit when the data changes meanwhile: onComplete has not run, and the next submit completes", async () => {
		const flow = await submitting();

		flow.machine.updateField("details", "typed while the rules were read");
		flow.answerAll();
		await flow.submit;

		expect(flow.onComplete).not.toHaveBeenCalled();
		expect(flow.completed).not.toHaveBeenCalled();
		expect(flow.machine.snapshot.isCompleted).toBe(false);
		expect(flow.machine.isBusy).toBe(false);
		expect(flow.errors).toEqual([]);

		flow.gate.on = false;
		await flow.machine.submit();
		expect(flow.onComplete).toHaveBeenCalledTimes(1);
		expect(flow.machine.snapshot.isCompleted).toBe(true);
	});

	for (const [how, end] of [
		["reset()", (machine: WizardMachine<Survey>) => machine.reset()],
		[
			"restore()",
			(machine: WizardMachine<Survey>) => machine.restore(machine.serialize()),
		],
		["destroy()", (machine: WizardMachine<Survey>) => machine.destroy()],
	] as const) {
		it(`is superseded by ${how}: no onComplete, no completion`, async () => {
			const flow = await submitting();

			const ended = end(flow.machine);
			flow.gate.on = false;
			flow.answerAll();
			await flow.submit;
			await ended;
			await tick();

			expect(flow.onComplete).not.toHaveBeenCalled();
			expect(flow.completed).not.toHaveBeenCalled();
			expect(flow.machine.snapshot.isCompleted).toBe(false);
			expect(flow.machine.isBusy).toBe(false);
			expect(flow.errors).toEqual([]);
		});
	}

	it("is superseded by cancel(), whose reset the late answers do not touch", async () => {
		const flow = await submitting();

		flow.gate.on = false;
		await flow.machine.cancel();
		flow.answerAll(true);
		await flow.submit;
		await tick();

		expect(flow.onComplete).not.toHaveBeenCalled();
		expect(flow.machine.snapshot.isCompleted).toBe(false);
		// The new session asked its own guards with its own (initial) data.
		expect(flow.machine.snapshot.stepStatuses).toEqual({
			reason: "active",
			details: "pristine",
			contact: "pristine",
			aside: "pristine",
		});
	});

	it("does not let an older refresh that answers late overwrite the statuses of the completion", async () => {
		// The entry of the first step asks the guards; `aside` answers late.
		const asked: Asked[] = [];
		let slow = true;
		const { machine } = build(
			survey(asksMore, {
				aside: (data) => {
					if (!slow) {
						return data.reason !== "no-need";
					}
					return new Promise<boolean>((resolve, reject) => {
						asked.push({ stepId: "aside", answer: resolve, fail: reject });
					});
				},
			}),
		);
		await tick();
		expect(asked).toHaveLength(1);
		slow = false;
		machine.updateField("reason", "no-need");

		await machine.submit();
		expect(machine.snapshot.stepStatuses.aside).toBe("skipped");

		// The answer about the data before the last answer: "open".
		asked[0].answer(true);
		await tick();

		expect(machine.snapshot.stepStatuses).toEqual({
			reason: "completed",
			details: "skipped",
			contact: "skipped",
			aside: "skipped",
		});
	});

	it("writes no status when the completion is dropped", async () => {
		const flow = await submitting();
		flow.machine.updateField("details", "changed");
		flow.answerAll();
		await flow.submit;

		expect(flow.machine.snapshot.stepStatuses).toEqual({
			reason: "active",
			details: "pristine",
			contact: "pristine",
			aside: "pristine",
		});
	});
});

describe("a completed wizard reports 100% (FINDING-16)", () => {
	type Screener = { residency: string; name: string };

	const screener = (): WizardDefinition<Screener> => ({
		id: "screener",
		initialStepId: "residency",
		steps: {
			residency: {
				id: "residency",
				// Living abroad ends the wizard: no branch matches.
				next: {
					type: "conditional",
					branches: [
						{ when: (data) => data.residency !== "abroad", to: "household" },
					],
				},
			},
			household: {
				id: "household",
				next: { type: "static", to: "contact" },
				validate: (data) => ({
					valid: data.name !== "",
					errors: data.name === "" ? { name: "Required" } : undefined,
				}),
			},
			contact: { id: "contact" },
		},
	});

	const create = (data: Partial<Screener> = {}) =>
		new WizardMachine<Screener>(
			screener(),
			{},
			{ residency: "", name: "Ada", ...data },
		);

	it("after an early exit, with the counts as they are", async () => {
		const machine = create({ residency: "abroad" });
		expect(machine.snapshot.progress.percentage).toBe(0);

		await machine.goNext();

		const { isCompleted, stepStatuses, progress } = machine.snapshot;
		expect(isCompleted).toBe(true);
		// Nothing closes the two later steps, and nobody was on them.
		expect(stepStatuses).toEqual({
			residency: "completed",
			household: "pristine",
			contact: "pristine",
		});
		expect(progress.completedSteps).toBe(1);
		expect(progress.enabledSteps).toBe(3);
		expect(progress.enabledStepIds).toEqual([
			"residency",
			"household",
			"contact",
		]);
		expect(progress.currentStepIndex).toBe(0);
		expect(progress.percentage).toBe(100);
	});

	it("after a goTo() over steps", async () => {
		const machine = create();
		await machine.goTo("contact");
		expect(machine.snapshot.progress.percentage).toBe(0);

		await machine.submit();

		expect(machine.snapshot.stepStatuses).toEqual({
			residency: "visited",
			household: "pristine",
			contact: "completed",
		});
		expect(machine.snapshot.progress.completedSteps).toBe(1);
		expect(machine.snapshot.progress.percentage).toBe(100);
	});

	it("after a completed step lost its mark on an edit round trip", async () => {
		const machine = create();
		await machine.goNext();
		await machine.goNext();
		await machine.goTo("household");
		machine.updateField("name", "");
		await expect(machine.goTo("contact")).rejects.toThrow();
		machine.updateField("name", "Ada King");
		await machine.goTo("contact");
		expect(machine.snapshot.stepStatuses.household).toBe("visited");
		expect(machine.snapshot.progress.percentage).toBe(33);

		await machine.submit();

		expect(machine.snapshot.progress.completedSteps).toBe(2);
		expect(machine.snapshot.progress.enabledSteps).toBe(3);
		expect(machine.snapshot.progress.percentage).toBe(100);
	});

	it("is 100 whatever is done to the statuses afterwards, and 0 again after reset()", async () => {
		const machine = create({ residency: "abroad" });
		await machine.goNext();

		machine.setStepStatus("residency", "error");
		expect(machine.snapshot.progress.completedSteps).toBe(0);
		expect(machine.snapshot.progress.percentage).toBe(100);
		machine.clearHistory();
		expect(machine.snapshot.isCompleted).toBe(true);
		expect(machine.snapshot.progress.percentage).toBe(100);

		machine.reset();
		expect(machine.snapshot.isCompleted).toBe(false);
		expect(machine.snapshot.progress.percentage).toBe(0);
	});

	it("comes back with a restored completed state", async () => {
		const machine = create({ residency: "abroad" });
		await machine.goNext();
		const saved = machine.serialize();

		const other = create();
		other.restore(saved);

		expect(other.snapshot.isCompleted).toBe(true);
		expect(other.snapshot.progress.completedSteps).toBe(1);
		expect(other.snapshot.progress.percentage).toBe(100);
	});

	it("is 100 when every step is skipped by hand", async () => {
		const machine = create({ residency: "abroad" });
		await machine.goNext();
		for (const stepId of ["residency", "household", "contact"]) {
			machine.setStepStatus(stepId, "skipped");
		}

		expect(machine.snapshot.progress.enabledSteps).toBe(0);
		expect(machine.snapshot.progress.percentage).toBe(100);
	});

	it("says nothing about the converse: 100% does not mean completed", async () => {
		const machine = create({ residency: "home" });
		await machine.goNext();
		await machine.goNext();
		// On the last step: two of three.
		expect(machine.snapshot.progress.percentage).toBe(67);
		machine.setStepStatus("contact", "completed");

		expect(machine.snapshot.progress.percentage).toBe(100);
		expect(machine.snapshot.isCompleted).toBe(false);
	});
});
