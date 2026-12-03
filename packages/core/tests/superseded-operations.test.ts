import { describe, expect, it, vi } from "vitest";
import { WizardNavigationError } from "../src/errors";
import { WizardMachine } from "../src/machine/wizard-machine";
import type { WizardDefinition } from "../src/types/definition";
import { createEventSpies } from "./fixtures";
import {
	clearSpies,
	createGatedFlow,
	FINISH_PHASES,
	type FlowData,
	type GatedFlow,
	NEXT_PHASES,
	type Phase,
	tick,
} from "./operation-fixtures";

/**
 * What a reset(), a cancel() or a restore() does to an operation that is
 * waiting for user code (FINDING-35, FINDING-22):
 *
 * - the machine is free at once: the lock belonged to the operation that was
 *   superseded, and the new session can navigate while the old request is
 *   still on its way, or never returns;
 * - whatever the old request does later (answer, fail) reaches nobody: no
 *   write, no event, no `onError`, no plugin `onError`, and its promise
 *   resolves;
 * - the late end of the old operation cannot release the lock of an
 *   operation of the new session.
 */

type Superseder = "reset" | "cancel" | "restore";
const SUPERSEDERS: Superseder[] = ["reset", "cancel", "restore"];

/** Supersedes whatever is in flight and leaves the wizard on step `a`. */
async function supersede(flow: GatedFlow, how: Superseder): Promise<void> {
	if (how === "reset") {
		flow.machine.reset();
	} else if (how === "cancel") {
		// No cancel handler is registered: the cancel resets in the same task.
		await flow.machine.cancel();
	} else {
		flow.machine.restore({
			version: 1,
			currentStepId: "a",
			data: { name: "" },
			isValid: true,
			isCompleted: false,
			stepStatuses: { a: "active", b: "pristine", c: "pristine" },
			visitedSteps: ["a"],
			history: ["a"],
		});
	}
}

/** Walks an idle wizard to its last step, `c`. */
async function goToLastStep(flow: GatedFlow): Promise<void> {
	await flow.machine.goNext();
	await flow.machine.goNext();
	expect(flow.machine.snapshot.currentStepId).toBe("c");
}

interface Scenario {
	name: string;
	phases: Phase[];
	/** Brings the wizard to the step the operation starts on. */
	arrange(flow: GatedFlow): Promise<void>;
	/** Starts the operation that will wait in the gated phase. */
	start(flow: GatedFlow): Promise<unknown>;
}

const SCENARIOS: Scenario[] = [
	{
		name: "goNext()",
		phases: NEXT_PHASES,
		arrange: async () => {},
		start: (flow) => flow.machine.goNext(),
	},
	{
		name: "goNext() on the last step",
		phases: FINISH_PHASES,
		arrange: goToLastStep,
		start: (flow) => flow.machine.goNext(),
	},
	{
		name: "submit() on the last step",
		phases: FINISH_PHASES,
		arrange: goToLastStep,
		start: (flow) => flow.machine.submit(),
	},
	{
		name: 'goTo("c")',
		phases: ["validate", "beforeTransition", "onLeave", "onEnter"],
		arrange: async () => {},
		start: (flow) => flow.machine.goTo("c"),
	},
	{
		name: "goPrevious()",
		phases: ["beforeTransition", "onLeave", "onEnter"],
		arrange: goToLastStep,
		start: (flow) => flow.machine.goPrevious(),
	},
];

const outcomeOf = (operation: Promise<unknown>): Promise<string> =>
	operation.then(
		() => "resolved",
		(error: Error) => `rejected: ${error.message}`,
	);

describe("an operation superseded while user code is pending (FINDING-35)", () => {
	for (const scenario of SCENARIOS) {
		for (const phase of scenario.phases) {
			for (const how of SUPERSEDERS) {
				it(`${scenario.name} waiting in ${phase}, then ${how}(): the machine is free at once`, async () => {
					const flow = createGatedFlow(phase);
					await tick();
					await scenario.arrange(flow);

					const held = flow.hold();
					const abandoned = outcomeOf(scenario.start(flow));
					await tick();
					expect(flow.machine.isBusy).toBe(true);

					// Whatever the new session calls answers at once; the abandoned
					// operation keeps the request it is waiting for.
					flow.pass();
					await supersede(flow, how);
					expect(flow.machine.isBusy).toBe(false);
					expect(flow.machine.snapshot.currentStepId).toBe("a");

					// The new session navigates while the old request is still open.
					await tick();
					clearSpies(flow);
					if (phase === "lazyTarget") {
						// The load of step b is shared: the new move joins the one that
						// is on its way, so it cannot finish before that one does. It is
						// accepted all the same.
						const fresh = outcomeOf(flow.machine.goNext());
						await tick();
						held.release();
						expect(await fresh).toBe("resolved");
					} else {
						await flow.machine.goNext();
					}
					expect(flow.machine.snapshot.currentStepId).toBe("b");
					expect(flow.machine.isBusy).toBe(false);
					expect(flow.events.onStepEnter).toHaveBeenCalledTimes(1);
					expect(flow.events.onStepEnter).toHaveBeenCalledWith(
						"b",
						expect.anything(),
					);

					// The old request answers at last: nothing of it reaches the new
					// session, and its promise resolves.
					clearSpies(flow);
					held.release();
					expect(await abandoned).toBe("resolved");
					await tick();
					expect(flow.machine.snapshot.currentStepId).toBe("b");
					expect(flow.machine.snapshot.isCompleted).toBe(false);
					expect(flow.machine.isBusy).toBe(false);
					expect(flow.events.onStateChange).not.toHaveBeenCalled();
					expect(flow.events.onStepEnter).not.toHaveBeenCalled();
					expect(flow.events.onStepLeave).not.toHaveBeenCalled();
					expect(flow.events.onSubmit).not.toHaveBeenCalled();
					expect(flow.events.onComplete).not.toHaveBeenCalled();
					expect(flow.events.onError).not.toHaveBeenCalled();
					expect(flow.pluginOnError).not.toHaveBeenCalled();
				});
			}
		}
	}

	it("a request that never returns does not keep the new session busy", async () => {
		const flow = createGatedFlow("validate");
		await tick();
		flow.hold(); // never released
		void flow.machine.goNext();
		await tick();

		flow.machine.reset();
		flow.pass();
		expect(flow.machine.isBusy).toBe(false);

		await flow.machine.goNext();
		await flow.machine.goTo("c");
		await flow.machine.goPrevious();
		expect(flow.machine.snapshot.currentStepId).toBe("b");
		await flow.machine.goNext();
		await flow.machine.submit();
		expect(flow.machine.snapshot.isCompleted).toBe(true);
		expect(flow.events.onError).not.toHaveBeenCalled();
	});

	for (const how of SUPERSEDERS) {
		it(`the late end of an operation superseded by ${how}() does not release the lock of a newer one`, async () => {
			const flow = createGatedFlow("validate");
			await tick();

			const first = flow.hold();
			const abandoned = outcomeOf(flow.machine.goNext());
			await tick();
			flow.pass();
			await supersede(flow, how);

			// A navigation of the new session, waiting for its own validator.
			const second = flow.hold();
			const current = outcomeOf(flow.machine.goNext());
			await tick();
			expect(flow.machine.isBusy).toBe(true);

			// The old request returns: its `finally` must leave the new lock alone.
			first.release();
			expect(await abandoned).toBe("resolved");
			await tick();
			expect(flow.machine.isBusy).toBe(true);
			expect(flow.machine.snapshot.currentStepId).toBe("a");
			await expect(flow.machine.goNext()).rejects.toMatchObject({
				name: "WizardNavigationError",
				reason: "busy",
			});
			await expect(flow.machine.submit()).rejects.toBeInstanceOf(
				WizardNavigationError,
			);

			second.release();
			expect(await current).toBe("resolved");
			expect(flow.machine.snapshot.currentStepId).toBe("b");
			expect(flow.machine.isBusy).toBe(false);
			expect(flow.events.onStepEnter).toHaveBeenCalledWith(
				"b",
				expect.anything(),
			);
		});
	}

	it("a superseded operation that fails late does not release the lock of a newer one either", async () => {
		const flow = createGatedFlow("onLeave");
		await tick();

		const first = flow.hold();
		const abandoned = outcomeOf(flow.machine.goNext());
		await tick();
		flow.machine.reset();

		const second = flow.hold();
		const current = outcomeOf(flow.machine.goNext());
		await tick();

		first.fail(new Error("401: the session has expired"));
		expect(await abandoned).toBe("resolved");
		await tick();
		expect(flow.machine.isBusy).toBe(true);
		expect(flow.events.onError).not.toHaveBeenCalled();

		second.release();
		expect(await current).toBe("resolved");
		expect(flow.machine.snapshot.currentStepId).toBe("b");
	});

	it("two resets in a row leave one free machine", async () => {
		const flow = createGatedFlow("onSubmit");
		await tick();
		const held = flow.hold();
		const abandoned = outcomeOf(flow.machine.goNext());
		await tick();

		flow.machine.reset();
		flow.machine.reset();
		flow.pass();
		expect(flow.machine.isBusy).toBe(false);
		await flow.machine.goNext();
		expect(flow.machine.snapshot.currentStepId).toBe("b");

		held.release();
		expect(await abandoned).toBe("resolved");
		expect(flow.machine.snapshot.currentStepId).toBe("b");
	});

	it("a restore() that is rejected as invalid supersedes nothing and keeps the lock", async () => {
		const flow = createGatedFlow("validate");
		await tick();
		const held = flow.hold();
		const moving = outcomeOf(flow.machine.goNext());
		await tick();

		expect(() => flow.machine.restore({ version: 2 } as never)).toThrowError(
			/version/,
		);
		expect(flow.machine.isBusy).toBe(true);

		held.release();
		expect(await moving).toBe("resolved");
		expect(flow.machine.snapshot.currentStepId).toBe("b");
	});
});

describe("a superseded operation whose request fails late (FINDING-22)", () => {
	const expired = () => new Error("401: the session has expired");

	for (const scenario of SCENARIOS) {
		for (const phase of scenario.phases) {
			for (const how of [...SUPERSEDERS, "destroy"] as const) {
				it(`${scenario.name} waiting in ${phase}, then ${how}(): the late failure reaches nobody`, async () => {
					const flow = createGatedFlow(phase);
					await tick();
					await scenario.arrange(flow);

					const held = flow.hold();
					const abandoned = outcomeOf(scenario.start(flow));
					await tick();

					flow.pass();
					if (how === "destroy") {
						await flow.machine.destroy();
					} else {
						await supersede(flow, how);
						flow.machine.updateField("name", "new session");
					}
					await tick();
					clearSpies(flow);

					held.fail(expired());
					expect(await abandoned).toBe("resolved");
					await tick();

					expect(flow.events.onError).not.toHaveBeenCalled();
					expect(flow.pluginOnError).not.toHaveBeenCalled();
					expect(flow.events.onStateChange).not.toHaveBeenCalled();
					expect(flow.machine.isBusy).toBe(false);
					if (how !== "destroy") {
						expect(flow.machine.snapshot.currentStepId).toBe("a");
						expect(flow.machine.snapshot.data).toEqual({ name: "new session" });
						expect(flow.machine.snapshot.isValid).toBe(true);
						expect(flow.machine.snapshot.validationErrors).toBeUndefined();
						expect(flow.machine.snapshot.stepStatuses.a).toBe("active");
					}
				});
			}
		}
	}

	it("still reports the same failure when nothing superseded the operation", async () => {
		for (const phase of [
			"onSubmit",
			"resolver",
			"beforeTransition",
			"onLeave",
			"onEnter",
		] as const) {
			const flow = createGatedFlow(phase);
			await tick();
			const held = flow.hold();
			const moving = outcomeOf(flow.machine.goNext());
			await tick();
			held.fail(expired());
			expect(await moving, phase).toBe(
				"rejected: 401: the session has expired",
			);
			expect(flow.events.onError, phase).toHaveBeenCalledTimes(1);
			await tick();
			expect(flow.pluginOnError, phase).toHaveBeenCalledTimes(1);
			expect(flow.machine.isBusy, phase).toBe(false);
		}
	});

	it("a refusal a superseded navigation was about to raise is dropped with it", async () => {
		// Back on the first step: the machine resolves the previous step
		// (asynchronously) and finds none. A reset in the same task ends the
		// session before it gets there.
		const flow = createGatedFlow("validate");
		await tick();
		clearSpies(flow);

		const back = outcomeOf(flow.machine.goPrevious());
		flow.machine.reset();
		expect(await back).toBe("resolved");
		await tick();
		expect(flow.events.onError).not.toHaveBeenCalled();
		expect(flow.pluginOnError).not.toHaveBeenCalled();

		// Left alone, the same call is refused and reported.
		expect(await outcomeOf(flow.machine.goPrevious())).toBe(
			"rejected: No previous step available",
		);
		expect(flow.events.onError).toHaveBeenCalledTimes(1);
	});

	it("the onEnter of the initial step, superseded by a reset, fails late without a report", async () => {
		const entries: Array<{ reject(error: Error): void }> = [];
		const definition: WizardDefinition<FlowData> = {
			id: "initial-entry",
			initialStepId: "a",
			steps: {
				a: {
					id: "a",
					onEnter: () =>
						new Promise<void>((_resolve, reject) => {
							entries.push({ reject });
						}),
				},
			},
		};
		const events = createEventSpies<FlowData>();
		const pluginOnError = vi.fn();
		const machine = new WizardMachine<FlowData>(
			definition,
			{},
			{ name: "" },
			events,
			[{ name: "witness", onError: pluginOnError }],
		);
		await tick();
		expect(entries).toHaveLength(1);

		machine.reset();
		await tick();
		expect(entries).toHaveLength(2);

		// The entry of the session before the reset fails: nobody is told.
		entries[0].reject(expired());
		await tick();
		expect(events.onError).not.toHaveBeenCalled();
		expect(pluginOnError).not.toHaveBeenCalled();

		// The entry of the current session fails: that one is reported.
		entries[1].reject(new Error("the first step failed to load"));
		await tick();
		expect(events.onError).toHaveBeenCalledTimes(1);
		expect(vi.mocked(events.onError).mock.calls[0][0].message).toBe(
			"the first step failed to load",
		);
		expect(pluginOnError).toHaveBeenCalledTimes(1);
	});

	for (const how of ["reset", "destroy"] as const) {
		it(`plugins are asked and told nothing more once ${how}() has ended the session of a navigation`, async () => {
			// Two plugins. The first one's hook is pending when the session ends:
			// the second one is not called for an operation that is over, and a
			// failure of the first reaches nobody.
			for (const hook of ["beforeTransition", "afterTransition"] as const) {
				let fail: ((error: Error) => void) | undefined;
				const later = vi.fn();
				const pluginOnError = vi.fn();
				const events = createEventSpies<FlowData>();
				const machine = new WizardMachine<FlowData>(
					{
						id: `plugins-${hook}`,
						initialStepId: "a",
						steps: {
							a: { id: "a", next: { type: "static", to: "b" } },
							b: { id: "b" },
						},
					},
					{},
					{ name: "" },
					events,
					[
						{
							name: "slow",
							[hook]: () =>
								new Promise<undefined>((_resolve, reject) => {
									fail = reject;
								}),
						},
						{ name: "later", [hook]: later, onError: pluginOnError },
					],
				);
				await tick();

				const moving = outcomeOf(machine.goNext());
				await tick();
				expect(later, hook).not.toHaveBeenCalled();

				if (how === "reset") {
					machine.reset();
					machine.updateField("name", "new session");
				} else {
					await machine.destroy();
				}
				await tick();
				vi.mocked(events.onError).mockClear();

				fail?.(expired());
				expect(await moving, hook).toBe("resolved");
				await tick();
				expect(later, hook).not.toHaveBeenCalled();
				expect(events.onError, hook).not.toHaveBeenCalled();
				expect(pluginOnError, hook).not.toHaveBeenCalled();
			}
		});
	}

	it("an afterTransition that fails in a session that is still current is reported, and the move stands", async () => {
		const pluginOnError = vi.fn();
		const later = vi.fn();
		const events = createEventSpies<FlowData>();
		const machine = new WizardMachine<FlowData>(
			{
				id: "after-fails",
				initialStepId: "a",
				steps: {
					a: { id: "a", next: { type: "static", to: "b" } },
					b: { id: "b" },
				},
			},
			{},
			{ name: "" },
			events,
			[
				{
					name: "failing",
					afterTransition: async () => {
						throw expired();
					},
				},
				{ name: "later", afterTransition: later, onError: pluginOnError },
			],
		);
		await tick();
		expect(await outcomeOf(machine.goNext())).toBe("resolved");
		await tick();
		expect(machine.snapshot.currentStepId).toBe("b");
		expect(later).toHaveBeenCalledTimes(1);
		expect(events.onError).toHaveBeenCalledTimes(1);
		expect(pluginOnError).toHaveBeenCalledTimes(1);
	});

	it("a throwing guard found by a superseded navigation is not reported after an async afterTransition", async () => {
		// The guard refresh of a navigation reports a throwing guard after the
		// plugins' afterTransition. A reset during that await ends the session
		// the report belongs to.
		let throwing = false;
		let releaseAfter: (() => void) | undefined;
		const definition: WizardDefinition<FlowData> = {
			id: "guard-report",
			initialStepId: "a",
			steps: {
				a: { id: "a", next: { type: "static", to: "b" } },
				b: { id: "b", next: { type: "static", to: "c" } },
				c: {
					id: "c",
					enabled: () => {
						if (throwing) {
							throw new Error("guard failed");
						}
						return true;
					},
				},
			},
		};
		const events = createEventSpies<FlowData>();
		const machine = new WizardMachine<FlowData>(
			definition,
			{},
			{ name: "" },
			events,
			[
				{
					name: "slow",
					afterTransition: () =>
						new Promise<void>((resolve) => {
							releaseAfter = resolve;
						}),
				},
			],
		);
		await tick();

		throwing = true;
		const moving = outcomeOf(machine.goNext());
		await tick();
		expect(machine.snapshot.currentStepId).toBe("b");
		throwing = false;
		machine.reset();
		await tick();
		vi.mocked(events.onError).mockClear();

		releaseAfter?.();
		expect(await moving).toBe("resolved");
		await tick();
		expect(events.onError).not.toHaveBeenCalled();
	});
});
