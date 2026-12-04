import type { WizardDefinition } from "@wizardkit/core";
import { createComputed, createRoot } from "solid-js";
import { describe, expect, it } from "vitest";
import { createWizard } from "../src/create-wizard";
import type { Wizard } from "../src/types";
import { flush } from "./helpers/flush";

/**
 * FINDING-74 in the Solid binding: a wizard whose owner was disposed while
 * it was busy leaves no loading flag on, for a computation that tracked the
 * flag before (it gets the manager's last, all-idle loading snapshot) and
 * for a read afterwards; the late end of the operation that was in flight
 * turns nothing back on.
 */

type Data = { name: string };

type Flag = "isNavigating" | "isValidating" | "isSubmitting" | "isEntering";

const OPERATIONS: Array<[string, Flag]> = [
	["goNext", "isNavigating"],
	["validate", "isValidating"],
	["submit", "isSubmitting"],
	["cancel", "isNavigating"],
	["entry", "isEntering"],
];

function definitionFor(operation: string) {
	const gates: Array<() => void> = [];
	const hold = (): Promise<void> =>
		new Promise<void>((resolve) => gates.push(resolve));
	let entered = false;
	const definition: WizardDefinition<Data> = {
		id: "destroy-loading",
		initialStepId: "a",
		onCancel: hold,
		steps: {
			a: {
				id: "a",
				next: { type: "static", to: "b" },
				onEnter: () => {
					if (operation === "entry" && !entered) {
						entered = true;
						return hold();
					}
				},
				validate: async () => {
					if (operation !== "entry" && operation !== "cancel") {
						await hold();
					}
					return { valid: true };
				},
			},
			b: { id: "b" },
		},
	};
	return {
		definition,
		release: () => {
			for (const open of gates.splice(0)) open();
		},
	};
}

describe.each(
	OPERATIONS,
)("disposed while %s is in flight (FINDING-74)", (operation, flag) => {
	it(`${flag} goes off and stays off`, async () => {
		const { definition, release } = definitionFor(operation);
		let wizard!: Wizard<Data>;
		const dispose = createRoot((disposeRoot) => {
			wizard = createWizard<Data>({
				definition,
				initialData: { name: "" },
				onError: () => undefined,
			});
			return disposeRoot;
		});
		// A computation that outlives the wizard's owner.
		const seen: boolean[] = [];
		const disposeObserver = createRoot((disposeRoot) => {
			createComputed(() => void seen.push(wizard[flag]));
			return disposeRoot;
		});
		await flush();
		let started: Promise<unknown> | undefined;
		if (operation === "goNext") started = wizard.goNext();
		if (operation === "validate") started = wizard.actions.validate();
		if (operation === "submit") started = wizard.actions.submit();
		if (operation === "cancel") started = wizard.actions.cancel();
		await flush();
		expect(wizard[flag]).toBe(true);
		expect(seen.at(-1)).toBe(true);

		dispose();

		expect(seen.at(-1)).toBe(false);
		expect(wizard[flag]).toBe(false);
		release();
		await Promise.allSettled([started]);
		await flush();
		expect(wizard[flag]).toBe(false);
		expect(wizard.isLoadingStep).toBe(false);
		expect(seen.at(-1)).toBe(false);
		disposeObserver();
	});
});
