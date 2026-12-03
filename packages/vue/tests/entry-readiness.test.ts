import { mount } from "@vue/test-utils";
import type { WizardDefinition } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { defineComponent } from "vue";
import type { UseWizardReturn } from "../src/types";
import { useWizard } from "../src/use-wizard";

/** `loading.isEntering` while the first step is entered (FINDING-4). */

type D = { name: string };
const flush = () => new Promise((r) => setTimeout(r, 0));

function mountGated() {
	const gates: (() => void)[] = [];
	const definition: WizardDefinition<D> = {
		id: "vue-entering",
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
	let wizard!: UseWizardReturn<D>;
	mount(
		defineComponent({
			setup() {
				wizard = useWizard({ definition, initialData: { name: "" } });
				return {};
			},
			template: "<div></div>",
		}),
	);
	return { wizard, open: () => gates[gates.length - 1]() };
}

describe("loading.isEntering (vue)", () => {
	it("is on while the first step's onEnter runs, off when it has ended, on again after reset()", async () => {
		const { wizard, open } = mountGated();
		expect(wizard.loading.isEntering.value).toBe(true);

		open();
		await flush();
		expect(wizard.loading.isEntering.value).toBe(false);

		wizard.actions.reset();
		expect(wizard.loading.isEntering.value).toBe(true);
		open();
		await flush();
		expect(wizard.loading.isEntering.value).toBe(false);
	});

	it("is off once a restore() has dropped the entry", async () => {
		const { wizard } = mountGated();
		const stored = { ...wizard.actions.serialize(), data: { name: "Ada" } };

		wizard.actions.restore(stored);

		expect(wizard.loading.isEntering.value).toBe(false);
		expect(wizard.state.data.value).toEqual({ name: "Ada" });
	});
});
