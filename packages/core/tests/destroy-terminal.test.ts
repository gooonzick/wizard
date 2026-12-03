import { describe, expect, it, vi } from "vitest";
import { WizardDestroyedError } from "../src/errors";
import {
	type WizardEvents,
	WizardMachine,
} from "../src/machine/wizard-machine";
import { createAnalyticsPlugin } from "../src/plugins/analytics";
import type { WizardPlugin } from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";
import { createEventSpies } from "./fixtures";
import {
	clearSpies,
	createGatedFlow,
	eventsFired,
	FINISH_PHASES,
	type GatedFlow,
	NEXT_PHASES,
	tick,
} from "./operation-fixtures";

/**
 * destroy() is terminal (FINDING-34):
 *
 * - a call made afterwards runs no user code and changes nothing: the
 *   commands (navigation, submit, cancel) reject with `WizardDestroyedError`,
 *   the questions (validate, validateAll, canSubmit) are answered "no", the
 *   synchronous methods do nothing, reads keep answering;
 * - an operation that was in flight stops at its next step: no further
 *   hook, no `onComplete`, no event, and its promise resolves.
 */

type Order = { name: string };

interface Destroyed {
	machine: WizardMachine<Order>;
	events: Required<WizardEvents<Order>>;
	/** Every call of user code of the definition and of the plugin. */
	userCode: string[];
	watcher: ReturnType<typeof vi.fn>;
}

/** A two-step wizard with every kind of user code, destroyed on step `a`. */
async function createDestroyed(): Promise<Destroyed> {
	const userCode: string[] = [];
	const definition: WizardDefinition<Order> = {
		id: "destroyed",
		initialStepId: "a",
		steps: {
			a: {
				id: "a",
				next: { type: "static", to: "b" },
				validate: () => {
					userCode.push("validate:a");
					return { valid: true };
				},
				onSubmit: () => void userCode.push("onSubmit:a"),
				onLeave: () => void userCode.push("onLeave:a"),
				onEnter: () => void userCode.push("onEnter:a"),
			},
			b: {
				id: "b",
				previous: { type: "static", to: "a" },
				onEnter: () => void userCode.push("onEnter:b"),
				load: async () => {
					userCode.push("load:b");
					return {};
				},
			},
		},
		onComplete: () => void userCode.push("onComplete"),
		onCancel: () => void userCode.push("onCancel"),
	};
	const plugin: WizardPlugin<Order> = {
		name: "witness",
		beforeTransition: () => void userCode.push("plugin.beforeTransition"),
		afterTransition: () => void userCode.push("plugin.afterTransition"),
		onDataChange: () => void userCode.push("plugin.onDataChange"),
		onReset: () => void userCode.push("plugin.onReset"),
		onComplete: () => void userCode.push("plugin.onComplete"),
		onError: () => void userCode.push("plugin.onError"),
	};
	const events = createEventSpies<Order>();
	const machine = new WizardMachine<Order>(
		definition,
		{},
		{ name: "Ada" },
		events,
		[plugin],
	);
	const watcher = vi.fn();
	machine.watchField("name", watcher);
	await tick();

	await machine.destroy();
	userCode.length = 0;
	for (const spy of Object.values(events)) {
		vi.mocked(spy).mockClear();
	}
	return { machine, events, userCode, watcher };
}

/** Asserts that a destroyed wizard is exactly as it was left. */
function expectUntouched(destroyed: Destroyed): void {
	const { machine, events, userCode, watcher } = destroyed;
	expect(userCode).toEqual([]);
	for (const [name, spy] of Object.entries(events)) {
		expect(spy, name).not.toHaveBeenCalled();
	}
	expect(watcher).not.toHaveBeenCalled();
	expect(machine.snapshot.currentStepId).toBe("a");
	expect(machine.snapshot.data).toEqual({ name: "Ada" });
	expect(machine.snapshot.isCompleted).toBe(false);
	expect(machine.snapshot.stepStatuses).toEqual({ a: "active", b: "pristine" });
	expect(machine.history).toEqual(["a"]);
	expect(machine.isBusy).toBe(false);
	expect(machine.isDestroyed).toBe(true);
}

describe("a call on a destroyed machine (FINDING-34)", () => {
	const rejecting: Array<
		[string, (machine: WizardMachine<Order>) => Promise<unknown>]
	> = [
		["submit()", (machine) => machine.submit()],
		["goNext()", (machine) => machine.goNext()],
		["goPrevious()", (machine) => machine.goPrevious()],
		["goBack()", (machine) => machine.goBack()],
		['goTo("b")', (machine) => machine.goTo("b")],
		[
			'goTo("b") without validation, guards and lifecycle',
			(machine) =>
				machine.goTo("b", {
					skipValidation: true,
					skipGuards: true,
					skipLifecycle: true,
				}),
		],
		['goToStep("b")', (machine) => machine.goToStep("b")],
		["cancel()", (machine) => machine.cancel()],
	];

	for (const [name, call] of rejecting) {
		it(`${name} rejects with WizardDestroyedError and runs nothing`, async () => {
			const destroyed = await createDestroyed();
			const error = await call(destroyed.machine).then(
				() => undefined,
				(reason: unknown) => reason,
			);
			await tick();
			expect(error).toBeInstanceOf(WizardDestroyedError);
			expect((error as Error).name).toBe("WizardDestroyedError");
			expectUntouched(destroyed);
		});
	}

	const silent: Array<[string, (machine: WizardMachine<Order>) => void]> = [
		['updateField("name", …)', (machine) => machine.updateField("name", "Bo")],
		[
			"updateData()",
			(machine) => machine.updateData((data) => ({ ...data, name: "Bo" })),
		],
		["setData()", (machine) => machine.setData({ name: "Bo" })],
		["reset()", (machine) => machine.reset()],
		["reset(data)", (machine) => machine.reset({ name: "Bo" })],
		[
			"restore()",
			(machine) =>
				machine.restore({
					version: 1,
					currentStepId: "b",
					data: { name: "Bo" },
					isValid: true,
					isCompleted: true,
					stepStatuses: { a: "completed", b: "completed" },
					visitedSteps: ["a", "b"],
					history: ["a", "b"],
				}),
		],
		[
			"restore() of a state that is not valid",
			(machine) => machine.restore({ version: 7 } as never),
		],
		[
			'setStepStatus("b", "error")',
			(machine) => machine.setStepStatus("b", "error"),
		],
		[
			"setStepStatus() of an unknown step",
			(machine) => machine.setStepStatus("nowhere", "error"),
		],
		["clearHistory()", (machine) => machine.clearHistory()],
	];

	for (const [name, call] of silent) {
		it(`${name} does nothing and does not throw`, async () => {
			const destroyed = await createDestroyed();
			expect(() => call(destroyed.machine)).not.toThrow();
			await tick();
			expectUntouched(destroyed);
		});
	}

	it("updateData() does not call its updater", async () => {
		const destroyed = await createDestroyed();
		const updater = vi.fn((data: Order) => ({ ...data, name: "Bo" }));
		destroyed.machine.updateData(updater);
		expect(updater).not.toHaveBeenCalled();
	});

	it('validate() is answered "not valid" without running the validator or writing anything', async () => {
		const destroyed = await createDestroyed();
		await expect(destroyed.machine.validate()).resolves.toEqual({
			valid: false,
			errors: { general: "Validation error occurred" },
		});
		await tick();
		expectUntouched(destroyed);
		expect(destroyed.machine.snapshot.isValid).toBe(true);
		expect(destroyed.machine.snapshot.validationErrors).toBeUndefined();
	});

	it("validateAll() is answered with a summary that validated nothing", async () => {
		const destroyed = await createDestroyed();
		const nothing = {
			valid: false,
			steps: [],
			firstInvalidStepId: null,
			invalidStepIds: [],
		};
		await expect(destroyed.machine.validateAll()).resolves.toEqual(nothing);
		await expect(
			destroyed.machine.validateAll({ updateStatuses: true }),
		).resolves.toEqual(nothing);
		await tick();
		expectUntouched(destroyed);
	});

	it("canSubmit() resolves false without validating", async () => {
		const destroyed = await createDestroyed();
		await expect(destroyed.machine.canSubmit()).resolves.toBe(false);
		expectUntouched(destroyed);
	});

	it("preloadStep() resolves without loading anything, also for an unknown step", async () => {
		const destroyed = await createDestroyed();
		await expect(destroyed.machine.preloadStep("b")).resolves.toBeUndefined();
		await expect(
			destroyed.machine.preloadStep("nowhere"),
		).resolves.toBeUndefined();
		expectUntouched(destroyed);
	});

	it("the frozen state keeps answering with the state the wizard was destroyed in", async () => {
		const destroyed = await createDestroyed();
		const { machine } = destroyed;
		expect(machine.currentStep.id).toBe("a");
		expect(machine.getStepStatus("a")).toBe("active");
		expect(machine.visited).toEqual(["a"]);
		expect(machine.history).toEqual(["a"]);
		expect(machine.serialize()).toMatchObject({
			currentStepId: "a",
			data: { name: "Ada" },
			isCompleted: false,
		});
		expect(machine.snapshot.progress.totalSteps).toBe(2);
		expectUntouched(destroyed);
	});

	it("the questions that would call a guard or a transition are answered 'none' (FINDING-39.3)", async () => {
		// Terminal means that no code of the application runs: these four
		// used to evaluate the definition's guards and resolvers.
		const destroyed = await createDestroyed();
		const { machine } = destroyed;
		await expect(machine.getNextStepId()).resolves.toBeNull();
		await expect(machine.getPreviousStepId()).resolves.toBeNull();
		await expect(machine.getAvailableSteps()).resolves.toEqual([]);
		await expect(machine.canNavigateToStep("b")).resolves.toBe(false);
		expectUntouched(destroyed);
	});

	it("watchField() still returns an unsubscribe, and the watcher is never called", async () => {
		const destroyed = await createDestroyed();
		const late = vi.fn();
		const unsubscribe = destroyed.machine.watchField("name", late);
		destroyed.machine.updateField("name", "Bo");
		expect(late).not.toHaveBeenCalled();
		expect(() => unsubscribe()).not.toThrow();
	});

	it("destroy() again and removePlugin() are no-ops; use() still throws", async () => {
		const destroyed = await createDestroyed();
		await expect(destroyed.machine.destroy()).resolves.toBeUndefined();
		await expect(
			destroyed.machine.removePlugin("witness"),
		).resolves.toBeUndefined();
		expect(() => destroyed.machine.use({ name: "late" })).toThrowError(
			/destroyed/,
		);
		expectUntouched(destroyed);
	});

	it("is destroyed from the call on, before the plugins have finished their teardown", async () => {
		let finishTeardown: (() => void) | undefined;
		const complete = vi.fn();
		const machine = new WizardMachine<Order>(
			{
				id: "slow-teardown",
				initialStepId: "only",
				steps: { only: { id: "only" } },
				onComplete: complete,
			},
			{},
			{ name: "Ada" },
			{},
			[
				{
					name: "slow",
					destroy: () =>
						new Promise<void>((resolve) => {
							finishTeardown = resolve;
						}),
				},
			],
		);
		await tick();

		const destroying = machine.destroy();
		expect(machine.isDestroyed).toBe(true);
		await expect(machine.submit()).rejects.toBeInstanceOf(WizardDestroyedError);
		machine.updateField("name", "Bo");
		expect(machine.snapshot.data).toEqual({ name: "Ada" });
		expect(complete).not.toHaveBeenCalled();

		finishTeardown?.();
		await destroying;
		expect(machine.snapshot.isCompleted).toBe(false);
	});

	it("a plugin can still read the wizard while it is torn down", async () => {
		const seen: unknown[] = [];
		let view: Parameters<NonNullable<WizardPlugin<Order>["onInit"]>>[0];
		const machine = new WizardMachine<Order>(
			{ id: "flush", initialStepId: "only", steps: { only: { id: "only" } } },
			{},
			{ name: "Ada" },
			{},
			[
				{
					name: "flusher",
					onInit: (machineView) => {
						view = machineView;
					},
					destroy: () => {
						seen.push(view.serialize?.().data, view.snapshot.currentStepId);
						// A write through the facade is refused like any other.
						view.restore?.({
							version: 1,
							currentStepId: "only",
							data: { name: "Bo" },
							isValid: true,
							isCompleted: true,
							stepStatuses: { only: "completed" },
							visitedSteps: ["only"],
							history: ["only"],
						});
					},
				},
			],
		);
		await tick();
		await machine.destroy();
		expect(seen).toEqual([{ name: "Ada" }, "only"]);
		expect(machine.snapshot.data).toEqual({ name: "Ada" });
		expect(machine.snapshot.isCompleted).toBe(false);
	});
});

describe("an operation in flight when the machine is destroyed (FINDING-34)", () => {
	const outcomeOf = (operation: Promise<unknown>): Promise<string> =>
		operation.then(
			() => "resolved",
			(error: Error) => `rejected: ${error.message}`,
		);

	async function goToLastStep(flow: GatedFlow): Promise<void> {
		await flow.machine.goNext();
		await flow.machine.goNext();
	}

	const scenarios = [
		{
			name: "goNext()",
			phases: NEXT_PHASES,
			arrange: async (_flow: GatedFlow) => {},
			start: (flow: GatedFlow) => flow.machine.goNext(),
		},
		{
			name: "submit() on the last step",
			phases: FINISH_PHASES,
			arrange: goToLastStep,
			start: (flow: GatedFlow) => flow.machine.submit(),
		},
		{
			name: "goNext() on the last step",
			phases: FINISH_PHASES,
			arrange: goToLastStep,
			start: (flow: GatedFlow) => flow.machine.goNext(),
		},
		{
			name: 'goTo("c")',
			phases: ["validate", "beforeTransition", "onLeave", "onEnter"] as const,
			arrange: async (_flow: GatedFlow) => {},
			start: (flow: GatedFlow) => flow.machine.goTo("c"),
		},
		{
			name: "goPrevious()",
			phases: ["beforeTransition", "onLeave", "onEnter"] as const,
			arrange: goToLastStep,
			start: (flow: GatedFlow) => flow.machine.goPrevious(),
		},
	];

	for (const scenario of scenarios) {
		for (const phase of scenario.phases) {
			it(`${scenario.name} waiting in ${phase}: nothing more runs once the request answers`, async () => {
				const flow = createGatedFlow(phase);
				await tick();
				await scenario.arrange(flow);

				const held = flow.hold();
				const operation = outcomeOf(scenario.start(flow));
				await tick();
				const before = flow.machine.serialize();

				const destroying = flow.machine.destroy();
				expect(flow.machine.isBusy).toBe(false);
				await destroying;
				flow.pass();
				clearSpies(flow);

				held.release();
				expect(await operation).toBe("resolved");
				await tick();

				// No hook after the one that was pending, no event, no write.
				expect(flow.calls).toEqual([]);
				expect(eventsFired(flow)).toEqual([]);
				expect(flow.pluginOnError).not.toHaveBeenCalled();
				expect(flow.machine.serialize()).toEqual(before);
				expect(flow.machine.snapshot.isCompleted).toBe(false);
				expect(flow.machine.isBusy).toBe(false);
			});
		}
	}

	it("the order is not placed when the wizard is destroyed while the card is checked", async () => {
		// The reproduction of the finding: a submit() that waits for its
		// validator, an unmount, and then the validator's answer.
		const log: string[] = [];
		let cardChecked: (() => void) | undefined;
		const analytics = createAnalyticsPlugin<Order>({
			onWizardComplete: () => void log.push("analytics: completed"),
			onDropOff: (stepId) =>
				void log.push(`analytics: dropped off on "${stepId}"`),
		});
		const machine = new WizardMachine<Order>(
			{
				id: "checkout",
				initialStepId: "pay",
				steps: {
					pay: {
						id: "pay",
						validate: async () => {
							await new Promise<void>((resolve) => {
								cardChecked = resolve;
							});
							return { valid: true };
						},
						onSubmit: () => void log.push("onSubmit"),
					},
				},
				onComplete: () => void log.push("definition.onComplete"),
			},
			{},
			{ name: "Ada" },
			{
				onComplete: () => void log.push("events.onComplete"),
				onStateChange: (state) =>
					void log.push(`onStateChange isCompleted=${state.isCompleted}`),
			},
			[analytics],
		);
		await tick();
		log.length = 0;

		const submitting = machine.submit();
		await tick();
		await machine.destroy();
		cardChecked?.();
		await submitting;
		await tick();

		expect(machine.snapshot.isCompleted).toBe(false);
		expect(log).toEqual(['analytics: dropped off on "pay"']);
	});

	it("validate() in flight resolves without a write or an onValidation", async () => {
		const flow = createGatedFlow("validate");
		await tick();
		const held = flow.hold();
		const validating = flow.machine.validate();
		await tick();
		await flow.machine.destroy();
		clearSpies(flow);

		held.release();
		await expect(validating).resolves.toBeDefined();
		await tick();
		expect(eventsFired(flow)).toEqual([]);
	});

	it("a cancel() in flight neither runs its second handler nor resets", async () => {
		let releaseDiscard: (() => void) | undefined;
		const flow = createGatedFlow("validate", {
			onCancel: () =>
				new Promise<void>((resolve) => {
					releaseDiscard = resolve;
				}),
		});
		await tick();
		flow.machine.updateField("name", "Ada");
		const cancelling = outcomeOf(flow.machine.cancel());
		await tick();
		await flow.machine.destroy();
		clearSpies(flow);

		releaseDiscard?.();
		expect(await cancelling).toBe("resolved");
		await tick();
		expect(eventsFired(flow)).toEqual([]);
		expect(flow.machine.snapshot.data).toEqual({ name: "Ada" });
	});

	it("a cancel() in flight whose handler fails after the destroy reaches nobody", async () => {
		let failDiscard: ((error: Error) => void) | undefined;
		const flow = createGatedFlow("validate", {
			onCancel: () =>
				new Promise<void>((_resolve, reject) => {
					failDiscard = reject;
				}),
		});
		await tick();
		const cancelling = outcomeOf(flow.machine.cancel());
		await tick();
		await flow.machine.destroy();
		clearSpies(flow);

		failDiscard?.(new Error("gone"));
		expect(await cancelling).toBe("resolved");
		await tick();
		expect(eventsFired(flow)).toEqual([]);
		expect(flow.pluginOnError).not.toHaveBeenCalled();
	});

	it("the entry of the first step is cut off as well", async () => {
		let entered: (() => void) | undefined;
		const events = createEventSpies<Order>();
		const machine = new WizardMachine<Order>(
			{
				id: "entry",
				initialStepId: "a",
				steps: {
					a: {
						id: "a",
						onEnter: () =>
							new Promise<void>((resolve) => {
								entered = resolve;
							}),
					},
				},
			},
			{},
			{ name: "Ada" },
			events,
		);
		await tick();
		await machine.destroy();
		for (const spy of Object.values(events)) {
			vi.mocked(spy).mockClear();
		}
		entered?.();
		await tick();
		for (const [name, spy] of Object.entries(events)) {
			expect(spy, name).not.toHaveBeenCalled();
		}
	});

	it("user code that resumes after the destroy cannot write through the machine", async () => {
		// An onSubmit hook that stores what the server answered: the answer
		// arrives after the wizard is gone.
		let answer: ((value: string) => void) | undefined;
		const events = createEventSpies<Order>();
		let machine: WizardMachine<Order> | undefined;
		machine = new WizardMachine<Order>(
			{
				id: "late-write",
				initialStepId: "a",
				steps: {
					a: {
						id: "a",
						onSubmit: async () => {
							const name = await new Promise<string>((resolve) => {
								answer = resolve;
							});
							machine?.updateField("name", name);
						},
					},
				},
			},
			{},
			{ name: "Ada" },
			events,
		);
		await tick();
		const submitting = outcomeOf(machine.submit());
		await tick();
		await machine.destroy();
		for (const spy of Object.values(events)) {
			vi.mocked(spy).mockClear();
		}

		answer?.("from the server");
		expect(await submitting).toBe("resolved");
		await tick();
		expect(machine.snapshot.data).toEqual({ name: "Ada" });
		for (const [name, spy] of Object.entries(events)) {
			expect(spy, name).not.toHaveBeenCalled();
		}
	});
});
