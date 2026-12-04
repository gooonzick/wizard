import { mount } from "@vue/test-utils";
import type { WizardDefinition } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { defineComponent, h, watchEffect } from "vue";
import type { UseWizardReturn } from "../src/types";
import { useWizard } from "../src/use-wizard";

/**
 * FINDING-74 in the Vue binding: a wizard unmounted while it is busy leaves
 * no loading flag on. The binding destroys the manager before it lets go of
 * its loading mirror, so the refs it handed out (kept by a parent, a toast)
 * get the manager's last, all-idle loading snapshot; and the late end of the
 * operation that was in flight turns nothing back on.
 */

type Data = { name: string };

const flush = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

type Flag = "isNavigating" | "isValidating" | "isSubmitting" | "isEntering";

const OPERATIONS: Array<[string, Flag]> = [
	["goNext", "isNavigating"],
	["validate", "isValidating"],
	["submit", "isSubmitting"],
	["cancel", "isNavigating"],
	["entry", "isEntering"],
];

function options(operation: string) {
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
)("unmounted while %s is in flight (FINDING-74)", (operation, flag) => {
	it(`${flag} goes off for the refs that were handed out, and stays off`, async () => {
		const { definition, release } = options(operation);
		let wizard!: UseWizardReturn<Data>;
		const seen: boolean[] = [];
		const wrapper = mount(
			defineComponent({
				setup() {
					wizard = useWizard<Data>({
						definition,
						initialData: { name: "" },
						onError: () => undefined,
					});
					return () => h("div");
				},
			}),
		);
		// An observer that outlives the component (a parent, a toast).
		watchEffect(() => void seen.push(wizard.loading[flag].value), {
			flush: "sync",
		});
		await flush();
		let started: Promise<unknown> | undefined;
		if (operation === "goNext") started = wizard.navigation.goNext();
		if (operation === "validate") started = wizard.actions.validate();
		if (operation === "submit") started = wizard.actions.submit();
		if (operation === "cancel") started = wizard.actions.cancel();
		await flush();
		expect(wizard.loading[flag].value).toBe(true);

		wrapper.unmount();

		expect(wizard.loading[flag].value).toBe(false);
		expect(seen.at(-1)).toBe(false);
		release();
		await Promise.allSettled([started]);
		await flush();
		expect(wizard.loading[flag].value).toBe(false);
		expect(wizard.loading.isLoadingStep.value).toBe(false);
		expect(seen.at(-1)).toBe(false);
	});
});
