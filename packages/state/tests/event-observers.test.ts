import { createWizard } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { createWizardActions } from "../src/actions";
import { createMachineAndManager, type WizardCallbacks } from "../src/wiring";

/**
 * A binding's callbacks are observers (review round 1, FINDING-53,
 * FINDING-54, FINDING-59): a callback that throws is reported to `onError`
 * and changes nothing else. A move or a completion that was made resolves
 * `true`, `reset()` does not throw, and `cancel()` resolves.
 */

type Data = { name: string };

const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

function setup(callbacks: WizardCallbacks<Data>) {
	const definition = createWizard<Data>("binding-observers")
		.step("a", (step) => step.next("b").onEnter(async () => undefined))
		.step("b", (step) => step.previous("a"))
		.build();
	const errors: string[] = [];
	const { manager, machine } = createMachineAndManager<Data>({
		definition,
		context: {},
		initialData: { name: "" },
		getCallbacks: () => ({
			...callbacks,
			onError: (error) => void errors.push(error.message),
		}),
	});
	const actions = createWizardActions(manager, () => {});
	return {
		manager,
		actions,
		errors,
		machine: () => machine,
		step: () => manager.getMachine().snapshot.currentStepId,
	};
}

const boom = (what: string) => {
	throw new Error(`${what} failed`);
};

describe("a binding's callbacks that throw", () => {
	it("onStepEnter: goNext() resolves true, the wizard is on the target", async () => {
		const { actions, errors, step } = setup({
			onStepEnter: (stepId) => {
				if (stepId === "b") boom("onStepEnter");
			},
		});
		await tick();

		expect(await actions.goNext()).toBe(true);
		expect(step()).toBe("b");
		expect(errors).toEqual(["onStepEnter failed"]);
	});

	it("onStepLeave: goNext() resolves true", async () => {
		const { actions, errors, step } = setup({
			onStepLeave: () => boom("onStepLeave"),
		});
		await tick();

		expect(await actions.goNext()).toBe(true);
		expect(step()).toBe("b");
		expect(errors).toEqual(["onStepLeave failed"]);
	});

	it("onComplete: submit() resolves true, the wizard is completed", async () => {
		const { actions, errors, manager } = setup({
			onComplete: () => boom("onComplete"),
		});
		await tick();
		await actions.goNext();

		expect(await actions.submit()).toBe(true);
		expect(manager.getMachine().snapshot.isCompleted).toBe(true);
		expect(errors).toEqual(["onComplete failed"]);
	});

	it("onComplete that resets and then throws: submit() resolves true, nothing is reported", async () => {
		const context = setup({
			onComplete: () => {
				context.machine().reset();
				boom("onComplete");
			},
		});
		await tick();
		await context.actions.goNext();

		expect(await context.actions.submit()).toBe(true);
		expect(context.step()).toBe("a");
		expect(context.errors).toEqual([]);
	});

	it("onReset: reset() does not throw, and the loading slice says the entry has ended", async () => {
		const { actions, errors, manager } = setup({
			onReset: () => boom("onReset"),
		});
		await tick();
		await actions.goNext();

		expect(() => actions.reset()).not.toThrow();
		await tick();
		expect(manager.getLoadingSnapshot().isEntering).toBe(false);
		expect(manager.getMachine().snapshot.isEntering).toBe(false);
		expect(errors).toEqual(["onReset failed"]);
	});

	it("onCancel: cancel() resolves, the wizard is reset, isNavigating goes off", async () => {
		const { actions, errors, manager, step } = setup({
			onCancel: async () => {
				await tick();
				boom("onCancel");
			},
		});
		await tick();
		await actions.goNext();

		await expect(actions.cancel()).resolves.toBeUndefined();
		expect(step()).toBe("a");
		expect(manager.getLoadingSnapshot().isNavigating).toBe(false);
		expect(errors).toEqual(["onCancel failed"]);
	});
});
