import type { WizardDefinition } from "@wizardkit/core";
import { createRoot } from "solid-js";
import { describe, expect, it } from "vitest";
import { createWizard } from "../src/create-wizard";
import { flush } from "./helpers/flush";

/** `isEntering` while the first step is entered (FINDING-4). */

type D = { name: string };

function gatedDefinition() {
	const gates: (() => void)[] = [];
	const definition: WizardDefinition<D> = {
		id: "solid-entering",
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

describe("isEntering (solid)", () => {
	it("the flat getter and the loading slice follow the entry, after creation and after reset()", async () => {
		const { definition, open } = gatedDefinition();
		await createRoot(async (dispose) => {
			const wizard = createWizard<D>({ definition, initialData: { name: "" } });
			expect(wizard.isEntering).toBe(true);
			expect(wizard.loading.isEntering).toBe(true);

			open();
			await flush();
			expect(wizard.isEntering).toBe(false);

			wizard.actions.reset();
			expect(wizard.isEntering).toBe(true);
			open();
			await flush();
			expect(wizard.isEntering).toBe(false);
			dispose();
		});
	});

	it("a restore() during the entry turns it off", async () => {
		const { definition } = gatedDefinition();
		await createRoot(async (dispose) => {
			const wizard = createWizard<D>({ definition, initialData: { name: "" } });
			wizard.actions.restore({
				...wizard.actions.serialize(),
				data: { name: "Ada" },
			});
			expect(wizard.isEntering).toBe(false);
			expect(wizard.data).toEqual({ name: "Ada" });
			dispose();
		});
	});
});
