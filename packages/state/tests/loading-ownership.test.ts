import {
	createWizard,
	type WizardSerializedState,
	type WizardState,
} from "@wizardkit/core";
import { describe, expect, it, vi } from "vitest";
import { createWizardActions, type WizardBindingActions } from "../src/actions";
import type { WizardCallbacks } from "../src/wiring";
import { createMachineAndManager } from "../src/wiring";

/**
 * FINDING-39.5: who owns a loading reference.
 *
 * A reset, a restore and a cancel end the session, and the loading
 * references of the work they superseded are retired with it. They must be
 * retired **once, when the old session ends**, not again when the call
 * returns: a listener of the reset (`onReset`, `onStateChange`) can start the
 * first move of the new session while `runReset()` is still on the stack,
 * and that move's reference belongs to the new session.
 *
 * The shape of every test here: the replacement work is started from inside
 * a callback of the machine, before the outer call of the manager returns.
 */

type Data = { name: string };

const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

interface Gate {
	promise: Promise<void>;
	resolve(): void;
}

function gate(): Gate {
	let resolve!: () => void;
	const promise = new Promise<void>((res) => {
		resolve = res;
	});
	return { promise, resolve };
}

function setup(
	options: {
		callbacks?: (
			actions: () => WizardBindingActions<Data>,
		) => WizardCallbacks<Data>;
		onCancel?: () => Promise<void> | void;
	} = {},
) {
	/** One entry per pending `onSubmit` of step "a". */
	const submits: Gate[] = [];
	/** One entry per pending call of the validator of step "a". */
	const checks: Gate[] = [];
	let slowValidator = false;
	let builder = createWizard<Data>("loading-ownership")
		.step("a", (step) =>
			step
				.next("b")
				.validate(async () => {
					if (slowValidator) {
						const pending = gate();
						checks.push(pending);
						await pending.promise;
					}
					return { valid: true };
				})
				.onSubmit(async () => {
					const pending = gate();
					submits.push(pending);
					await pending.promise;
				}),
		)
		.step("b", (step) => step.previous("a"));
	if (options.onCancel) {
		builder = builder.onCancel(options.onCancel);
	}
	const definition = builder.build();

	let actions!: WizardBindingActions<Data>;
	const callbacks = options.callbacks?.(() => actions) ?? {};
	const { machine, manager } = createMachineAndManager<Data>({
		definition,
		context: {},
		initialData: { name: "" },
		getCallbacks: () => callbacks,
	});
	actions = createWizardActions(manager, () => {});
	return {
		machine,
		manager,
		actions,
		submits,
		checks,
		loading: () => manager.getLoadingSnapshot(),
		slow: (value: boolean) => {
			slowValidator = value;
		},
	};
}

/** Starts one move, the first time it is called after `arm()`. */
function replacement(actions: () => WizardBindingActions<Data>) {
	let armed = false;
	let started: Promise<boolean> | undefined;
	return {
		arm: () => {
			armed = true;
		},
		start: () => {
			if (armed && !started) {
				started = actions().goNext();
			}
		},
		move: () => started,
	};
}

describe("the loading references of the session that follows a reset (FINDING-39.5)", () => {
	for (const from of ["onReset", "onStateChange"] as const) {
		it(`runReset(): a move started from ${from} keeps isNavigating on when runReset() returns`, async () => {
			let next!: ReturnType<typeof replacement>;
			const built = setup({
				callbacks: (actions) => {
					next = replacement(actions);
					return from === "onReset"
						? { onReset: () => next.start() }
						: { onStateChange: () => next.start() };
				},
			});
			await tick();

			next.arm();
			await built.manager.runReset();

			// The new session's move is in flight: the machine says so, and so
			// must the flag.
			expect(built.machine.isBusy).toBe(true);
			expect(built.loading().isNavigating).toBe(true);

			await tick();
			built.submits[0].resolve();
			expect(await next.move()).toBe(true);
			expect(built.machine.snapshot.currentStepId).toBe("b");
			expect(built.loading().isNavigating).toBe(false);
		});
	}

	it("runReset(): the references of the work it superseded are retired, and its late end releases nothing", async () => {
		let next!: ReturnType<typeof replacement>;
		const built = setup({
			callbacks: (actions) => {
				next = replacement(actions);
				return { onReset: () => next.start() };
			},
		});
		await tick();

		// The move of the old session, waiting in onSubmit.
		const old = built.actions.goNext();
		await tick();
		expect(built.loading().isNavigating).toBe(true);

		next.arm();
		await built.manager.runReset();
		expect(built.loading().isNavigating).toBe(true);
		await tick();
		expect(built.submits).toHaveLength(2);

		// The abandoned request answers: the flag is the new move's.
		built.submits[0].resolve();
		await old;
		expect(built.loading().isNavigating).toBe(true);

		built.submits[1].resolve();
		await next.move();
		expect(built.loading().isNavigating).toBe(false);
	});

	it("runReset(): one notification of the loading channel, not two", async () => {
		const built = setup();
		await tick();
		const listener = vi.fn();
		built.manager.subscribe(listener, "loading");

		await built.manager.runReset();
		expect(listener).toHaveBeenCalledTimes(1);
	});

	it("actions.reset(): the same through the binding action", async () => {
		let next!: ReturnType<typeof replacement>;
		const built = setup({
			callbacks: (actions) => {
				next = replacement(actions);
				return { onReset: () => next.start() };
			},
		});
		await tick();

		next.arm();
		built.actions.reset();
		await tick();

		expect(built.machine.isBusy).toBe(true);
		expect(built.loading().isNavigating).toBe(true);
		built.submits[0].resolve();
		await next.move();
		expect(built.loading().isNavigating).toBe(false);
	});
});

describe("the loading references of the session that follows a restore (FINDING-39.5)", () => {
	const saved = (step: string): WizardSerializedState<Data> => ({
		version: 1,
		currentStepId: step,
		data: { name: "restored" },
		isValid: true,
		isCompleted: false,
		stepStatuses: { a: "active", b: "pristine" },
		visitedSteps: ["a"],
		history: ["a"],
	});

	it("runRestore(): a move started from the state change of the restore keeps isNavigating on", async () => {
		let next!: ReturnType<typeof replacement>;
		const built = setup({
			callbacks: (actions) => {
				next = replacement(actions);
				return {
					onStateChange: (state: WizardState<Data>) => {
						if (state.data.name === "restored") {
							next.start();
						}
					},
				};
			},
		});
		await tick();

		next.arm();
		await built.manager.runRestore(saved("a"));

		expect(built.machine.isBusy).toBe(true);
		expect(built.loading().isNavigating).toBe(true);
		await tick();
		built.submits[0].resolve();
		await next.move();
		expect(built.loading().isNavigating).toBe(false);
	});

	it("runRestore(): a payload that is refused supersedes nothing, and the work in flight keeps its flag", async () => {
		const built = setup();
		await tick();
		const moving = built.actions.goNext();
		await tick();
		expect(built.loading().isNavigating).toBe(true);

		await expect(
			built.manager.runRestore(saved("no-such-step")),
		).rejects.toThrow();

		// The machine refused the payload before it ended anything.
		expect(built.machine.isBusy).toBe(true);
		expect(built.loading().isNavigating).toBe(true);

		built.submits[0].resolve();
		expect(await moving).toBe(true);
		expect(built.loading().isNavigating).toBe(false);
	});
});

describe("a refused restore changes nothing in the manager (FINDING-61)", () => {
	const uncloneable = (): WizardSerializedState<Data> =>
		({
			version: 1,
			currentStepId: "b",
			data: { name: "x", fn: () => 1 },
			isValid: true,
			isCompleted: false,
			stepStatuses: { a: "completed", b: "active" },
			visitedSteps: ["a", "b"],
			history: ["a", "b"],
		}) as unknown as WizardSerializedState<Data>;
	const malformed = (): WizardSerializedState<Data> =>
		({
			version: 1,
			currentStepId: "b",
			data: null,
			isValid: "false",
			isCompleted: false,
			stepStatuses: { a: "completed", b: "active" },
			visitedSteps: ["a", "b"],
			history: ["a", "b"],
		}) as unknown as WizardSerializedState<Data>;

	for (const [label, payload] of [
		["data that cannot be cloned", uncloneable],
		["a malformed envelope", malformed],
	] as const) {
		it(`${label} while a navigation waits on its validator: no loading notification, the move goes on`, async () => {
			const built = setup();
			await tick();
			built.slow(true);
			const moving = built.actions.goNext();
			await tick();
			expect(built.loading().isNavigating).toBe(true);
			const loadingNotifications = vi.fn();
			built.manager.subscribe(loadingNotifications, "loading");
			const stateNotifications = vi.fn();
			built.manager.subscribe(stateNotifications, "state");

			const restoring = built.manager.runRestore(payload());

			await expect(restoring).rejects.toMatchObject({
				name: "WizardRestoreError",
			});
			expect(loadingNotifications).not.toHaveBeenCalled();
			expect(stateNotifications).not.toHaveBeenCalled();
			expect(built.machine.isBusy).toBe(true);
			expect(built.machine.history).toEqual(["a"]);
			expect(built.loading().isNavigating).toBe(true);

			built.checks[0].resolve();
			await tick();
			built.submits[0].resolve();
			expect(await moving).toBe(true);
			expect(built.machine.snapshot.currentStepId).toBe("b");
			expect(built.loading().isNavigating).toBe(false);
		});
	}

	it("a restore that is accepted still retires the references of the work it superseded", async () => {
		const built = setup();
		await tick();
		built.slow(true);
		const moving = built.actions.goNext();
		await tick();
		expect(built.loading().isNavigating).toBe(true);

		await built.manager.runRestore({
			version: 1,
			currentStepId: "a",
			data: { name: "restored" },
			isValid: true,
			isCompleted: false,
			stepStatuses: { a: "active", b: "pristine" },
			visitedSteps: ["a"],
			history: ["a"],
		});

		expect(built.loading().isNavigating).toBe(false);
		built.checks[0].resolve();
		expect(await moving).toBe(false);
		expect(built.loading().isNavigating).toBe(false);
	});
});

describe("the loading references around a cancel (FINDING-39.5)", () => {
	it("runCancel(): a move started from the onReset of the cancel's own reset keeps isNavigating on when the cancel has ended", async () => {
		let next!: ReturnType<typeof replacement>;
		const discard = gate();
		const built = setup({
			onCancel: () => discard.promise,
			callbacks: (actions) => {
				next = replacement(actions);
				return { onReset: () => next.start() };
			},
		});
		await tick();

		const cancelling = built.manager.runCancel();
		await tick();
		expect(built.loading().isNavigating).toBe(true);

		next.arm();
		discard.resolve();
		await cancelling;

		expect(built.machine.isBusy).toBe(true);
		expect(built.loading().isNavigating).toBe(true);
		await tick();
		built.submits[0].resolve();
		expect(await next.move()).toBe(true);
		expect(built.loading().isNavigating).toBe(false);
	});

	it("runCancel() without a handler: the same, the reset happens inside the call", async () => {
		let next!: ReturnType<typeof replacement>;
		const built = setup({
			callbacks: (actions) => {
				next = replacement(actions);
				return { onReset: () => next.start() };
			},
		});
		await tick();

		next.arm();
		await built.manager.runCancel();

		expect(built.machine.isBusy).toBe(true);
		expect(built.loading().isNavigating).toBe(true);
		await tick();
		built.submits[0].resolve();
		await next.move();
		expect(built.loading().isNavigating).toBe(false);
	});

	it("runCancel(): a validation started while the cancel was pending is retired by the cancel's reset, also when its validator never answers", async () => {
		const discard = gate();
		const built = setup({ onCancel: () => discard.promise });
		await tick();

		const cancelling = built.manager.runCancel();
		await tick();
		built.slow(true);
		void built.actions.validate();
		await tick();
		expect(built.loading()).toMatchObject({
			isNavigating: true,
			isValidating: true,
		});

		discard.resolve();
		await cancelling;
		expect(built.checks).toHaveLength(1);
		expect(built.loading()).toMatchObject({
			isNavigating: false,
			isValidating: false,
			isSubmitting: false,
		});
	});

	it("runCancel(): the flags of the work it supersedes go off when it starts, and isNavigating is the cancel's", async () => {
		const discard = gate();
		const built = setup({ onCancel: () => discard.promise });
		await tick();
		// A submit of the old session, waiting in onSubmit.
		const submitting = built.actions.submit();
		await tick();
		expect(built.loading().isSubmitting).toBe(true);

		const cancelling = built.manager.runCancel();
		await tick();
		expect(built.loading()).toMatchObject({
			isNavigating: true,
			isSubmitting: false,
		});

		built.submits[0].resolve();
		await submitting;
		expect(built.loading().isNavigating).toBe(true);
		discard.resolve();
		await cancelling;
		expect(built.loading().isNavigating).toBe(false);
	});

	for (const from of [
		"definition.onCancel",
		"the onCancel callback",
	] as const) {
		it(`cancel() called from ${from} while it is being called: acknowledged, and isNavigating stays the pending cancel's`, async () => {
			const discard = gate();
			const calls = vi.fn();
			let actions!: () => WizardBindingActions<Data>;
			const reenter = async () => {
				calls();
				// Before the first await: the handler is still being called.
				const acknowledged = actions().cancel();
				await acknowledged;
				await discard.promise;
			};
			const built = setup({
				onCancel: from === "definition.onCancel" ? reenter : undefined,
				callbacks: (get) => {
					actions = get;
					return from === "definition.onCancel" ? {} : { onCancel: reenter };
				},
			});
			await tick();

			const cancelling = built.actions.cancel();
			await tick();
			expect(calls).toHaveBeenCalledTimes(1);
			expect(built.machine.isBusy).toBe(true);
			expect(built.loading().isNavigating).toBe(true);

			discard.resolve();
			await cancelling;
			expect(calls).toHaveBeenCalledTimes(1);
			expect(built.machine.isBusy).toBe(false);
			expect(built.loading().isNavigating).toBe(false);
		});
	}
});
