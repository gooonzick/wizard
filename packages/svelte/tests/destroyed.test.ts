import { render } from "@testing-library/svelte";
import {
	createWizard as defineWizard,
	WizardDestroyedError,
} from "@wizardkit/core";
import { get } from "svelte/store";
import { describe, expect, it } from "vitest";
import type { Wizard } from "../src/runes/types";
import type { CreateWizardStoreOptions, WizardStore } from "../src/types";
import RunesOptions from "./fixtures/runes-options.svelte";
import StoreOptions from "./fixtures/store-options.svelte";
import { flush } from "./helpers/flush";

/**
 * FINDING-34 in the Svelte binding, stores and runes: a wizard whose
 * component was unmounted is destroyed, and a destroyed wizard does nothing
 * more. Its actions may have been kept (a closure of a timer, a parent, a
 * toast); they are inert.
 */

type Order = { name: string };

function orderOptions() {
	/** Every call of user code of the definition and of the callbacks. */
	const userCode: string[] = [];
	/** One entry per call of the validator, to let it answer. */
	const checks: Array<() => void> = [];
	let slowValidator = false;
	const definition = defineWizard<Order>("order")
		.step("pay", (step) =>
			step
				.validate(async () => {
					userCode.push("validate");
					if (slowValidator) {
						await new Promise<void>((resolve) => checks.push(resolve));
					}
					return { valid: true };
				})
				.onSubmit(() => void userCode.push("onSubmit")),
		)
		.onComplete(() => void userCode.push("definition.onComplete"))
		.onCancel(() => void userCode.push("definition.onCancel"))
		.build();
	const options: CreateWizardStoreOptions<Order> = {
		definition,
		initialData: { name: "Ada" },
		onComplete: () => void userCode.push("onComplete"),
		onCancel: () => void userCode.push("onCancel"),
		onReset: () => void userCode.push("onReset"),
		onError: () => void userCode.push("onError"),
		onDataChange: () => void userCode.push("onDataChange"),
		onStateChange: () => void userCode.push("onStateChange"),
	};
	return {
		options,
		userCode,
		checks,
		slow: () => {
			slowValidator = true;
		},
	};
}

/** What the two APIs have in common, for the assertions below. */
interface Mounted {
	wizard: WizardStore<Order> | Wizard<Order>;
	unmount(): void;
	/** Writes the field `name` the way the API's field helper does. */
	writeField(value: string): void;
	read(): { isCompleted: boolean; data: Order; isNavigating: boolean };
}

const APIS: Array<
	[string, (options: CreateWizardStoreOptions<Order>) => Mounted]
> = [
	[
		"createWizardStore",
		(options) => {
			let wizard!: WizardStore<Order>;
			const { unmount } = render(StoreOptions, {
				props: {
					options,
					onready: (created: WizardStore<Order>) => {
						wizard = created;
					},
				},
			});
			const name = wizard.field("name");
			return {
				wizard,
				unmount,
				writeField: (value) => {
					name.set(value);
					name.update(() => value);
				},
				read: () => {
					const snapshot = get(wizard);
					return {
						isCompleted: snapshot.isCompleted,
						data: snapshot.data,
						isNavigating: snapshot.isNavigating,
					};
				},
			};
		},
	],
	[
		"createWizard (runes)",
		(options) => {
			let wizard!: Wizard<Order>;
			const { unmount } = render(RunesOptions, {
				props: {
					options,
					onready: (created: Wizard<Order>) => {
						wizard = created;
					},
				},
			});
			const name = wizard.field("name");
			return {
				wizard,
				unmount,
				writeField: (value) => {
					name.value = value;
				},
				read: () => ({
					isCompleted: wizard.isCompleted,
					data: wizard.data,
					isNavigating: wizard.isNavigating,
				}),
			};
		},
	],
];

describe.each(
	APIS,
)("a wizard whose component was unmounted: %s (FINDING-34)", (_api, mount) => {
	it("kept actions resolve false, write nothing and run no user code", async () => {
		const { options, userCode } = orderOptions();
		const { wizard, unmount, writeField, read } = mount(options);
		await flush();

		unmount();
		expect(wizard.isDestroyed).toBe(true);
		await flush();
		userCode.length = 0;

		await expect(wizard.actions.submit()).resolves.toBe(false);
		await expect(wizard.goNext()).resolves.toBe(false);
		await expect(wizard.goPrevious()).resolves.toBe(false);
		await expect(wizard.goBack()).resolves.toBe(false);
		await expect(wizard.goTo("pay")).resolves.toBe(false);
		await expect(wizard.goToStep("pay")).resolves.toBe(false);
		await expect(wizard.actions.canSubmit()).resolves.toBe(false);
		wizard.actions.updateField("name", "Bo");
		wizard.actions.setData({ name: "Bo" });
		wizard.actions.updateData((data) => ({ ...data, name: "Bo" }));
		writeField("Bo");
		wizard.actions.reset();
		wizard.actions.reset({ name: "Bo" });
		await flush();

		expect(userCode).toEqual([]);
		expect(read()).toEqual({
			isCompleted: false,
			data: { name: "Ada" },
			isNavigating: false,
		});
		expect(wizard.getMachine().snapshot).toMatchObject({
			isCompleted: false,
			data: { name: "Ada" },
		});
	});

	it('validate() and validateAll() are answered "not valid", and cancel() rejects with WizardDestroyedError', async () => {
		const { options, userCode } = orderOptions();
		const { wizard, unmount } = mount(options);
		await flush();
		unmount();
		await flush();
		userCode.length = 0;

		await expect(wizard.actions.validate()).resolves.toBeUndefined();
		await expect(wizard.actions.validateAll()).resolves.toEqual({
			valid: false,
			steps: [],
			firstInvalidStepId: null,
			invalidStepIds: [],
		});
		await expect(wizard.actions.cancel()).rejects.toBeInstanceOf(
			WizardDestroyedError,
		);
		expect(userCode).toEqual([]);
	});

	it("a submit that is validating when the component is unmounted places no order", async () => {
		const { options, userCode, checks, slow } = orderOptions();
		const { wizard, unmount, read } = mount(options);
		await flush();
		slow();
		const submitting = wizard.actions.submit();
		await flush();
		expect(checks).toHaveLength(1);

		unmount();
		await flush();
		userCode.length = 0;
		checks[0]();
		await submitting;
		await flush();

		expect(userCode).toEqual([]);
		expect(wizard.getMachine().snapshot.isCompleted).toBe(false);
		expect(read().isCompleted).toBe(false);
	});
});
