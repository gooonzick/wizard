import { createWizard, type WizardState } from "@wizardkit/core";
import { describe, expect, it, vi } from "vitest";
import { createWizardActions, type WizardBindingActions } from "../src/actions";
import type { WizardCallbacks } from "../src/wiring";
import { createMachineAndManager } from "../src/wiring";

/**
 * FINDING-39.1 / 39.2 as a binding sees them: a callback of the application
 * (the ones every binding forwards: `onStepLeave`, `onStateChange`,
 * `onComplete`, `onReset`, ...) calls a binding action that ends the session
 * while the machine is calling it. What the slices show afterwards must be
 * the session that follows, not the move that was abandoned.
 */

type Data = { name: string };

const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

function setup(
	callbacks: (
		actions: () => WizardBindingActions<Data>,
	) => WizardCallbacks<Data>,
	options: { onCancel?: () => Promise<void> } = {},
) {
	const entered: string[] = [];
	let builder = createWizard<Data>("state-session-boundaries")
		.step("a", (step) => step.next("b").validate(() => ({ valid: true })))
		.step("b", (step) =>
			step
				.next("c")
				.previous("a")
				.onEnter(() => {
					entered.push("b");
				}),
		)
		.step("c", (step) => step.previous("b"));
	if (options.onCancel) {
		builder = builder.onCancel(options.onCancel);
	}
	let actions!: WizardBindingActions<Data>;
	const { machine, manager } = createMachineAndManager<Data>({
		definition: builder.build(),
		context: {},
		initialData: { name: "" },
		getCallbacks: () => callbacks(() => actions),
	});
	actions = createWizardActions(manager, () => {});
	return { machine, manager, actions, entered };
}

/** Acts once, the first time it is called after `arm()`. */
function once(act: () => void) {
	let armed = false;
	let fired = false;
	return {
		arm: () => {
			armed = true;
		},
		fire: () => {
			if (armed && !fired) {
				fired = true;
				act();
			}
		},
		fired: () => fired,
	};
}

const IDLE = {
	isValidating: false,
	isSubmitting: false,
	isNavigating: false,
	isLoadingStep: false,
	isEntering: false,
};

describe("a callback ends the session through a binding action (FINDING-39)", () => {
	it("reset() from onStepLeave during goNext(): the slices show the first step, and no flag is left on", async () => {
		let trigger!: ReturnType<typeof once>;
		const built = setup((actions) => {
			trigger ??= once(() => actions().reset());
			return { onStepLeave: () => trigger.fire() };
		});
		await tick();
		built.actions.updateField("name", "Ada");

		trigger.arm();
		await built.actions.goNext();
		await tick();

		expect(trigger.fired()).toBe(true);
		expect(built.entered).toEqual([]);
		expect(built.machine.isBusy).toBe(false);
		expect(built.manager.getStateSnapshot()).toMatchObject({
			currentStepId: "a",
			data: { name: "" },
			stepStatuses: { a: "active", b: "pristine", c: "pristine" },
		});
		expect(built.manager.getNavigationSnapshot()).toMatchObject({
			stepHistory: ["a"],
			visitedSteps: ["a"],
			isFirstStep: true,
			canGoBack: false,
		});
		expect(built.manager.getLoadingSnapshot()).toEqual(IDLE);
	});

	it("cancel() from onStepLeave during goNext(): isNavigating is the cancel's until its handler has answered", async () => {
		let release!: () => void;
		const discarded = new Promise<void>((resolve) => {
			release = resolve;
		});
		let trigger!: ReturnType<typeof once>;
		let cancelling: Promise<void> | undefined;
		const built = setup(
			(actions) => {
				trigger ??= once(() => {
					cancelling = actions().cancel();
				});
				return { onStepLeave: () => trigger.fire() };
			},
			{ onCancel: () => discarded },
		);
		await tick();

		trigger.arm();
		await built.actions.goNext();
		await tick();

		// The move was superseded and is over; the cancel it started is not.
		expect(built.entered).toEqual([]);
		expect(built.machine.snapshot.currentStepId).toBe("a");
		expect(built.machine.isBusy).toBe(true);
		expect(built.manager.getLoadingSnapshot().isNavigating).toBe(true);

		release();
		await cancelling;
		expect(built.machine.isBusy).toBe(false);
		expect(built.manager.getLoadingSnapshot()).toEqual(IDLE);
		expect(built.manager.getNavigationSnapshot().stepHistory).toEqual(["a"]);
	});

	it("reset() from the state change that announces a completion: onComplete is not delivered to the session that follows", async () => {
		const completed = vi.fn();
		let trigger!: ReturnType<typeof once>;
		const built = setup((actions) => {
			trigger ??= once(() => actions().reset());
			return {
				onStateChange: (state: WizardState<Data>) => {
					if (state.isCompleted) {
						trigger.fire();
					}
				},
				onComplete: completed,
			};
		});
		await tick();
		await built.actions.goNext();
		await built.actions.goNext();
		expect(built.machine.snapshot.currentStepId).toBe("c");

		trigger.arm();
		await built.actions.submit();
		await tick();

		expect(trigger.fired()).toBe(true);
		expect(completed).not.toHaveBeenCalled();
		expect(built.manager.getStateSnapshot()).toMatchObject({
			currentStepId: "a",
			isCompleted: false,
		});
		expect(built.manager.getLoadingSnapshot()).toEqual(IDLE);
	});

	it("an updater that resets through the binding writes nothing", async () => {
		const changes = vi.fn();
		const built = setup(() => ({ onDataChange: changes }));
		await tick();
		built.actions.updateField("name", "Ada");
		changes.mockClear();

		built.actions.updateData((data) => {
			built.actions.reset();
			return { ...data, name: "written by the updater" };
		});
		await tick();

		expect(built.manager.getStateSnapshot().data).toEqual({ name: "" });
		expect(changes).not.toHaveBeenCalled();
	});

	it("destroy() from onStepLeave during goNext(): nothing of the move, and no subscriber hears anything afterwards", async () => {
		let trigger!: ReturnType<typeof once>;
		const built = setup(() => {
			trigger ??= once(() => {
				void built.manager.destroy();
			});
			return { onStepLeave: () => trigger.fire() };
		});
		await tick();
		const listener = vi.fn();
		built.manager.subscribe(listener);

		trigger.arm();
		await built.actions.goNext();
		await tick();

		expect(trigger.fired()).toBe(true);
		expect(built.entered).toEqual([]);
		expect(built.machine.isDestroyed).toBe(true);
		expect(built.machine.snapshot.currentStepId).toBe("a");
		expect(built.machine.history).toEqual(["a"]);
		// At most `isNavigating` on, and the all-idle loading snapshot that
		// destroy() publishes when a flag was on (FINDING-74); nothing after.
		expect(listener.mock.calls.length).toBeLessThanOrEqual(2);
		expect(built.manager.getLoadingSnapshot().isNavigating).toBe(false);
		// A destroyed wizard answers the binding's questions with "none".
		await expect(built.machine.getAvailableSteps()).resolves.toEqual([]);
		await expect(built.actions.goNext()).resolves.toBe(false);
	});
});
