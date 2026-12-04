import {
	andGuards,
	type WizardDefinition,
	type WizardStepDefinition,
} from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { createWizardActions } from "../src/actions";
import { createMachineAndManager } from "../src/wiring";

/**
 * A guard or a transition that fails while nobody navigates (FINDING-5),
 * through the manager every binding wraps.
 *
 * A binding reads the machine's snapshot on every change, and with it
 * `progress.isLastStep`: the machine asks the transition of the current step
 * and the guard of the step it leads to, and cannot wait for a promise. That
 * promise must never be an unhandled rejection, and what it reports must not
 * grow with the state changes that touch neither the step nor the data.
 *
 * The manager also asks, in the background, for its navigation slice, and
 * reports what fails there: a failure is reported once by the machine and
 * once by the slice for a change of the data.
 */

type Data = { amount: number };

const DOWN = "The payment provider is down";

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

// Collect unhandled rejections raised while a test runs (the tests run in
// Node; the package does not depend on @types/node, hence the local type).
type RejectionListener = (reason: unknown) => void;
const nodeProcess = (
	globalThis as unknown as {
		process: {
			listeners(event: "unhandledRejection"): RejectionListener[];
			removeAllListeners(event: "unhandledRejection"): void;
			on(event: "unhandledRejection", listener: RejectionListener): void;
			off(event: "unhandledRejection", listener: RejectionListener): void;
		};
	}
).process;

/** The reasons of the rejections nobody handled while `work` ran. */
async function unhandledRejectionsDuring(
	work: () => void | Promise<void>,
): Promise<string[]> {
	const others = nodeProcess.listeners("unhandledRejection");
	const seen: string[] = [];
	const record: RejectionListener = (reason) => {
		seen.push(reason instanceof Error ? reason.message : String(reason));
	};
	nodeProcess.removeAllListeners("unhandledRejection");
	nodeProcess.on("unhandledRejection", record);
	try {
		await work();
		await settle();
	} finally {
		nodeProcess.off("unhandledRejection", record);
		for (const listener of others) {
			nodeProcess.on("unhandledRejection", listener);
		}
	}
	return seen;
}

function mount(steps: Record<string, Partial<WizardStepDefinition<Data>>>) {
	const step = (
		id: string,
		next: string | undefined,
	): WizardStepDefinition<Data> => ({
		id,
		...(next ? { next: { type: "static", to: next } } : {}),
		...steps[id],
	});
	const definition: WizardDefinition<Data> = {
		id: "speculative",
		initialStepId: "a",
		steps: { a: step("a", "b"), b: step("b", "c"), c: step("c", undefined) },
	};
	const errors: string[] = [];
	const { machine, manager } = createMachineAndManager<Data>({
		definition,
		context: {},
		initialData: { amount: 0 },
		getCallbacks: () => ({ onError: (error) => errors.push(error.message) }),
	});
	const actions = createWizardActions(manager, () => {});
	return { machine, manager, actions, errors };
}

const rejecting = async (): Promise<never> => {
	throw new Error(DOWN);
};
const throwing = (): never => {
	throw new Error(DOWN);
};

describe("a resolver or a guard that fails, in a binding", () => {
	for (const [what, steps] of [
		[
			"an async resolver that rejects",
			{ a: { next: { type: "resolver", resolve: rejecting } } },
		],
		["an async guard that rejects", { b: { enabled: rejecting } }],
		[
			"a guard that throws behind an asynchronous one in andGuards",
			{ b: { enabled: andGuards<Data>(async () => true, throwing) } },
		],
	] as const) {
		it(`leaves no rejection unhandled while the user types: ${what}`, async () => {
			let mounted: ReturnType<typeof mount> | undefined;

			const unhandled = await unhandledRejectionsDuring(async () => {
				mounted = mount(steps);
				await settle();
				mounted.actions.updateField("amount", 1);
				await settle();
				mounted.actions.updateField("amount", 2);
				mounted.actions.updateField("amount", 3);
				await settle();
				await mounted.actions.validate();
				await settle();
			});

			expect(unhandled).toEqual([]);
			expect(mounted?.manager.getStateSnapshot().progress.isLastStep).toBe(
				false,
			);
			// The failure reached the application.
			expect(mounted?.errors).toContain(DOWN);
		});
	}

	for (const [how, fail] of [
		["rejects", rejecting],
		["throws", throwing],
	] as const) {
		it(`is reported per change of the data, not per state change: a resolver that ${how}`, async () => {
			const { actions, errors } = mount({
				a: { next: { type: "resolver", resolve: fail } },
			});
			await settle();
			// Once by the machine, for the progress, and once by the navigation
			// slice, which asks on its own.
			expect(errors).toEqual([DOWN, DOWN]);

			// A verdict is a state change that touches neither the step nor the
			// data: nobody asks again.
			await actions.validate();
			await settle();
			expect(errors).toEqual([DOWN, DOWN]);

			actions.updateField("amount", 1);
			await settle();
			expect(errors).toEqual([DOWN, DOWN, DOWN, DOWN]);
		});

		it(`is not reported once more by a goTo() that leaves the step: a resolver that ${how}`, async () => {
			const { actions, errors, manager } = mount({
				a: {
					next: { type: "resolver", resolve: fail },
					validate: () => ({ valid: true, errors: {} }),
				},
			});
			await settle();
			errors.length = 0;

			await expect(actions.goTo("c")).resolves.toBe(true);
			await settle();

			expect(manager.getStateSnapshot().currentStepId).toBe("c");
			expect(errors).toEqual([]);
		});
	}
});
