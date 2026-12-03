import type { WizardDefinition } from "@wizardkit/core";
import { get } from "svelte/store";
import { describe, expect, it } from "vitest";
import { createWizardStore } from "../src/create-wizard-store";
import { createWizard } from "../src/runes/create-wizard.svelte";
import { flush } from "./helpers/flush";

/**
 * `isEntering` while the first step is entered (FINDING-4), in the store
 * (aggregate and `loading` sub-store) and on the runes wizard.
 */

type D = { name: string };

function gatedDefinition() {
	const gates: (() => void)[] = [];
	const definition: WizardDefinition<D> = {
		id: "svelte-entering",
		initialStepId: "a",
		steps: {
			a: {
				id: "a",
				next: { type: "static", to: "b" },
				onEnter: () =>
					new Promise<void>((resolve) => {
						gates.push(resolve);
					}),
			},
			b: { id: "b" },
		},
	};
	return { definition, open: () => gates[gates.length - 1]() };
}

describe("isEntering (svelte)", () => {
	it("store: on while the first step's onEnter runs, off when it has ended, on again after reset()", async () => {
		const { definition, open } = gatedDefinition();
		const wizard = createWizardStore<D>({
			definition,
			initialData: { name: "" },
		});
		expect(get(wizard).isEntering).toBe(true);
		expect(get(wizard.loading).isEntering).toBe(true);

		open();
		await flush();
		expect(get(wizard).isEntering).toBe(false);
		expect(get(wizard.loading).isEntering).toBe(false);

		wizard.actions.reset();
		expect(get(wizard).isEntering).toBe(true);
		open();
		await flush();
		expect(get(wizard).isEntering).toBe(false);
	});

	it("runes: the flat getter and the loading slice follow the entry, and a restore() turns them off", async () => {
		const { definition, open } = gatedDefinition();
		const wizard = createWizard<D>({ definition, initialData: { name: "" } });
		expect(wizard.isEntering).toBe(true);
		expect(wizard.loading.isEntering).toBe(true);

		open();
		await flush();
		expect(wizard.isEntering).toBe(false);

		wizard.actions.reset();
		expect(wizard.isEntering).toBe(true);
		wizard.actions.restore({
			...wizard.actions.serialize(),
			data: { name: "Ada" },
		});
		expect(wizard.isEntering).toBe(false);
		expect(wizard.loading.isEntering).toBe(false);
	});
});
