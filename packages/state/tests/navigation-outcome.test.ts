import { createWizard, type WizardPlugin } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { createWizardActions } from "../src/actions";
import { createMachineAndManager } from "../src/wiring";

/**
 * What a binding's navigation resolves, from the machine's outcome
 * (decision 12, FINDING-2 and FINDING-3), and what it resolves for a target
 * whose `onEnter` fails (decision 2, FINDING-21) and for Back on a completed
 * wizard (decision 1, FINDING-17). `true` is a move that was made, and
 * nothing else.
 */

type Data = { name: string; blocked?: boolean };

const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

function setup(
	options: {
		plugins?: WizardPlugin<Data>[];
		validateA?: () => Promise<{ valid: boolean }>;
		onEnterB?: () => Promise<void> | void;
	} = {},
) {
	const definition = createWizard<Data>("binding-outcome")
		.step("a", (step) => {
			const a = step.next("b");
			return options.validateA ? a.validate(options.validateA) : a;
		})
		.step("b", (step) => {
			const b = step.next("c").previous("a");
			return options.onEnterB ? b.onEnter(options.onEnterB) : b;
		})
		.step("c", (step) => step.previous("b"))
		.build();
	const errors: string[] = [];
	const { manager } = createMachineAndManager<Data>({
		definition,
		context: {},
		initialData: { name: "Ada" },
		getCallbacks: () => ({ onError: (error) => errors.push(error.message) }),
		plugins: options.plugins,
	});
	const actions = createWizardActions(manager, () => {});
	const step = () => manager.getMachine().snapshot.currentStepId;
	return { manager, actions, errors, step };
}

const vetoWhileBlocked: WizardPlugin<Data> = {
	name: "veto-while-blocked",
	beforeTransition: (event) => !event.data.blocked,
};

describe("FINDING-2: a vetoed move resolves false", () => {
	it("goNext, goPrevious, goBack, goTo and goToStep; nothing is reported", async () => {
		const { actions, errors, step } = setup({ plugins: [vetoWhileBlocked] });
		await tick();
		expect(await actions.goNext()).toBe(true);
		actions.updateField("blocked", true);

		expect(await actions.goNext()).toBe(false);
		expect(await actions.goPrevious()).toBe(false);
		expect(await actions.goBack(1)).toBe(false);
		expect(await actions.goTo("c")).toBe(false);
		expect(await actions.goToStep("a")).toBe(false);
		expect(step()).toBe("b");
		expect(errors).toEqual([]);

		actions.updateField("blocked", false);
		expect(await actions.goNext()).toBe(true);
		expect(step()).toBe("c");
	});
});

describe("FINDING-3: a superseded or dropped move resolves false", () => {
	/** A validator of step "a" that answers (every pending call) when told. */
	function gatedValidator() {
		const pending: Array<() => void> = [];
		let started!: () => void;
		const running = new Promise<void>((resolve) => {
			started = resolve;
		});
		const validateA = () => {
			started();
			return new Promise<{ valid: boolean }>((resolve) => {
				pending.push(() => resolve({ valid: true }));
			});
		};
		const answer = () => {
			for (const resolve of pending.splice(0)) {
				resolve();
			}
		};
		return { validateA, running, answer };
	}

	it("reset() during the validator", async () => {
		const gate = gatedValidator();
		const { actions, errors, step, manager } = setup({
			validateA: gate.validateA,
		});
		await tick();
		const moving = actions.goNext();
		await gate.running;
		actions.reset();
		gate.answer();
		expect(await moving).toBe(false);
		expect(step()).toBe("a");
		expect(manager.getLoadingSnapshot().isNavigating).toBe(false);
		expect(errors).toEqual([]);
	});

	it("cancel() and restore() during the validator; submit() as well", async () => {
		for (const ending of ["cancel", "restore"] as const) {
			const gate = gatedValidator();
			const { actions, step } = setup({ validateA: gate.validateA });
			await tick();
			const saved = actions.serialize();
			const moving = actions.goNext();
			await gate.running;
			if (ending === "cancel") {
				await actions.cancel();
			} else {
				actions.restore(saved);
			}
			gate.answer();
			expect(await moving).toBe(false);
			expect(step()).toBe("a");
		}

		const gate = gatedValidator();
		const { actions } = setup({ validateA: gate.validateA });
		await tick();
		const submitting = actions.submit();
		await gate.running;
		actions.reset();
		gate.answer();
		expect(await submitting).toBe(false);
	});

	it("a change of the data while the validator works: dropped, and the next click goes through", async () => {
		const gate = gatedValidator();
		const { actions, step } = setup({ validateA: gate.validateA });
		await tick();
		const moving = actions.goNext();
		await gate.running;
		actions.updateField("name", "Grace");
		gate.answer();
		expect(await moving).toBe(false);
		expect(step()).toBe("a");
	});
});

describe("FINDING-21: a target whose onEnter fails", () => {
	it("resolves false, the wizard is back on the step it left, and the same call retries", async () => {
		let down = true;
		const { actions, errors, step, manager } = setup({
			onEnterB: () => {
				if (down) {
					throw new Error("times down");
				}
			},
		});
		await tick();

		expect(await actions.goNext()).toBe(false);
		await tick();
		expect(step()).toBe("a");
		expect(manager.getStateSnapshot().currentStepId).toBe("a");
		expect(manager.getStateSnapshot().stepStatuses).toMatchObject({
			a: "active",
			b: "pristine",
		});
		expect(manager.getNavigationSnapshot()).toMatchObject({
			isFirstStep: true,
			canGoPrevious: false,
			canGoNext: true,
			stepHistory: ["a"],
			visitedSteps: ["a"],
		});
		expect(errors).toEqual(["times down"]);

		down = false;
		expect(await actions.goNext()).toBe(true);
		expect(step()).toBe("b");
	});
});

describe("FINDING-17: a completed wizard", () => {
	it("Back resolves false and the slice offers no move", async () => {
		const { actions, errors, step, manager } = setup();
		await tick();
		await actions.goNext();
		await actions.goNext();
		expect(await actions.submit()).toBe(true);
		await tick();

		expect(manager.getNavigationSnapshot()).toMatchObject({
			canGoPrevious: false,
			canGoNext: false,
			canGoBack: false,
		});
		expect(await actions.goPrevious()).toBe(false);
		expect(await actions.goBack(1)).toBe(false);
		expect(step()).toBe("c");
		expect(manager.getStateSnapshot().isCompleted).toBe(true);
		expect(errors).toEqual([
			"Wizard is already completed",
			"Wizard is already completed",
		]);

		// A write after the end does not bring a move back.
		actions.updateField("name", "Grace");
		await tick();
		expect(manager.getNavigationSnapshot()).toMatchObject({
			canGoPrevious: false,
			canGoNext: false,
		});

		actions.reset();
		await tick();
		await actions.goNext();
		await tick();
		expect(manager.getNavigationSnapshot().canGoPrevious).toBe(true);
	});
});
