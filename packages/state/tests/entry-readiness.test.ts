import { createWizard, type WizardPlugin } from "@wizardkit/core";
import { describe, expect, it, vi } from "vitest";
import { createWizardActions } from "../src/actions";
import { createMachineAndManager } from "../src/wiring";

/**
 * What a binding shows while the first step is entered (FINDING-4,
 * decision 16): `isEntering` in the loading slice, a flag the machine owns,
 * as it owns `isLoadingStep`. And what a binding's `validateAll()` does
 * with an `enabled` guard that fails (FINDING-38).
 */

type Data = { name: string };

const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

function setup(plugins?: WizardPlugin<Data>[]) {
	const gates: (() => void)[] = [];
	const definition = createWizard<Data>("entering")
		.step("intro", (step) =>
			step.next("details").onEnter(
				() =>
					new Promise<void>((resolve) => {
						gates.push(resolve);
					}),
			),
		)
		.step("details", (step) => step.previous("intro"))
		.build();
	const entered: string[] = [];
	const { machine, manager } = createMachineAndManager<Data>({
		definition,
		context: {},
		initialData: { name: "" },
		getCallbacks: () => ({
			onStepEnter: (stepId) => entered.push(stepId),
		}),
		plugins,
	});
	const actions = createWizardActions(manager, () => {});
	/** `isEntering` each time the loading channel notifies. */
	const flips: boolean[] = [];
	manager.subscribe(() => {
		flips.push(manager.getLoadingSnapshot().isEntering);
	}, "loading");
	const open = () => gates[gates.length - 1]();
	return { machine, manager, actions, entered, flips, open };
}

describe("isEntering in the loading slice", () => {
	it("is on from the start while the first step's onEnter runs, and off when it has ended", async () => {
		const { manager, entered, flips, open } = setup();
		expect(manager.getLoadingSnapshot()).toEqual({
			isValidating: false,
			isSubmitting: false,
			isNavigating: false,
			isLoadingStep: false,
			isEntering: true,
		});

		await tick();
		expect(manager.getLoadingSnapshot().isEntering).toBe(true);
		open();
		await tick();

		expect(manager.getLoadingSnapshot().isEntering).toBe(false);
		expect(entered).toEqual(["intro"]);
		expect(flips).toEqual([false]);
	});

	it("is on again after reset() and cancel(), each time until the entry has ended", async () => {
		const { actions, manager, flips, open } = setup();
		open();
		await tick();
		flips.length = 0;

		actions.reset();
		expect(manager.getLoadingSnapshot().isEntering).toBe(true);
		open();
		await tick();
		expect(manager.getLoadingSnapshot().isEntering).toBe(false);

		await actions.cancel();
		expect(manager.getLoadingSnapshot().isEntering).toBe(true);
		open();
		await tick();
		expect(manager.getLoadingSnapshot().isEntering).toBe(false);
		// The values the slice went through, from the `false` it started at
		// (other flags notify the channel as well).
		const changes = flips.filter(
			(flag, i) => flag !== (i === 0 ? false : flips[i - 1]),
		);
		expect(changes).toEqual([true, false, true, false]);
	});

	it("is off once a restore() has dropped the entry", async () => {
		const { actions, machine, manager, entered, open } = setup();
		await tick();
		const stored = { ...machine.serialize(), data: { name: "Ada" } };

		actions.restore(stored);

		expect(manager.getLoadingSnapshot().isEntering).toBe(false);
		open();
		await tick();
		expect(manager.getLoadingSnapshot().isEntering).toBe(false);
		expect(entered).toEqual([]);
	});

	it("is off from the start when a plugin restores a draft in onInit", async () => {
		let stored: ReturnType<
			ReturnType<typeof setup>["machine"]["serialize"]
		> | null = null;
		const draft: WizardPlugin<Data> = {
			name: "draft",
			onInit: (machine) => {
				if (stored) {
					machine.restore?.(stored);
				}
			},
		};
		const first = setup();
		await tick();
		stored = { ...first.machine.serialize(), data: { name: "Ada" } };

		const { manager } = setup([draft]);

		expect(manager.getLoadingSnapshot().isEntering).toBe(false);
		expect(manager.getStateSnapshot().data).toEqual({ name: "Ada" });
	});

	it("is no lock: goNext() right away moves, and isNavigating is the flag of that move", async () => {
		const { actions, manager } = setup();

		const moving = actions.goNext();
		expect(manager.getLoadingSnapshot().isNavigating).toBe(true);

		await expect(moving).resolves.toBe(true);
		expect(manager.getStateSnapshot().currentStepId).toBe("details");
		expect(manager.getLoadingSnapshot().isEntering).toBe(false);
	});

	it("cannot be set through trackLoading() or setLoadingState()", () => {
		const { manager } = setup();
		// @ts-expect-error isEntering is owned by the machine
		manager.setLoadingState({ isEntering: false });
		// @ts-expect-error isEntering is owned by the machine
		void manager.trackLoading("isEntering", async () => {});
	});
});

describe("validateAll() through the actions with a failing enabled guard (FINDING-38)", () => {
	for (const how of ["throws", "rejects"] as const) {
		it(`resolves its summary with the step invalid: a guard that ${how}`, async () => {
			const fail = (): boolean => {
				throw new Error("Underwriting rules are unavailable");
			};
			const definition = createWizard<{ n: number }>("guard")
				.step("a", (step) => step.next("b"))
				.step("b", (step) =>
					step
						.enabled(
							how === "throws"
								? fail
								: () =>
										Promise.reject(
											new Error("Underwriting rules are unavailable"),
										),
						)
						.next("c"),
				)
				.step("c", (step) => step)
				.build();
			const onError = vi.fn();
			const { manager } = createMachineAndManager<{ n: number }>({
				definition,
				context: {},
				initialData: { n: 0 },
				getCallbacks: () => ({ onError }),
			});
			const actions = createWizardActions(manager, () => {});
			await tick();
			onError.mockClear();

			const summary = await actions.validateAll({ updateStatuses: true });

			expect(summary.valid).toBe(false);
			expect(summary.invalidStepIds).toEqual(["b"]);
			expect(summary.steps[1]).toEqual({
				stepId: "b",
				valid: false,
				errors: { _error: "Underwriting rules are unavailable" },
			});
			expect(manager.getStateSnapshot().stepStatuses.b).toBe("error");
			expect(manager.getLoadingSnapshot().isValidating).toBe(false);
			await tick();
			// The navigation slice of the binding asks the guard on its own and
			// may report it; validateAll() itself reports nothing.
			for (const [error] of onError.mock.calls) {
				expect((error as Error).message).toBe(
					"Underwriting rules are unavailable",
				);
			}
		});
	}
});
