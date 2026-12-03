import { mount } from "@vue/test-utils";
import {
	createWizard as defineWizard,
	WizardDestroyedError,
} from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";
import type { UseWizardOptions, UseWizardReturn } from "../src/types";
import { useWizard } from "../src/use-wizard";
import {
	useWizardProviderContext,
	WizardProvider,
} from "../src/wizard-provider";

/**
 * FINDING-34 in the Vue binding: a wizard whose component was unmounted is
 * destroyed (`onScopeDispose`), and a destroyed wizard does nothing more. Its
 * actions may have been kept (a closure of a timer, a parent, a toast); they
 * are inert.
 */

type Order = { name: string };

const flush = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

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
	const options: UseWizardOptions<Order> = {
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

interface Mounted {
	wizard: UseWizardReturn<Order>;
	unmount(): void;
}

const VARIANTS: Array<[string, (options: UseWizardOptions<Order>) => Mounted]> =
	[
		[
			"useWizard",
			(options) => {
				let wizard!: UseWizardReturn<Order>;
				const wrapper = mount(
					defineComponent({
						setup() {
							wizard = useWizard(options);
							return () => h("div");
						},
					}),
				);
				return { wizard, unmount: () => wrapper.unmount() };
			},
		],
		[
			"WizardProvider",
			(options) => {
				let wizard!: UseWizardReturn<Order>;
				const Child = defineComponent({
					setup() {
						wizard = useWizardProviderContext<Order>().wizard;
						return () => h("div");
					},
				});
				const wrapper = mount(
					defineComponent({
						setup() {
							return () =>
								h(
									WizardProvider,
									// The provider's props are not generic (see
									// createTypedWizardProvider).
									options as never,
									() => h(Child),
								);
						},
					}),
				);
				return { wizard, unmount: () => wrapper.unmount() };
			},
		],
	];

describe.each(
	VARIANTS,
)("a wizard whose component was unmounted: %s (FINDING-34)", (_variant, mountOrder) => {
	it("kept actions resolve false, write nothing and run no user code", async () => {
		const { options, userCode } = orderOptions();
		const { wizard, unmount } = mountOrder(options);
		await flush();

		unmount();
		await flush();
		userCode.length = 0;

		await expect(wizard.actions.submit()).resolves.toBe(false);
		await expect(wizard.navigation.goNext()).resolves.toBe(false);
		await expect(wizard.navigation.goPrevious()).resolves.toBe(false);
		await expect(wizard.navigation.goBack()).resolves.toBe(false);
		await expect(wizard.navigation.goTo("pay")).resolves.toBe(false);
		await expect(wizard.navigation.goToStep("pay")).resolves.toBe(false);
		await expect(wizard.actions.canSubmit()).resolves.toBe(false);
		wizard.actions.updateField("name", "Bo");
		wizard.actions.setData({ name: "Bo" });
		wizard.actions.updateData((data) => ({ ...data, name: "Bo" }));
		wizard.actions.reset();
		wizard.actions.reset({ name: "Bo" });
		await flush();

		expect(userCode).toEqual([]);
		expect(wizard.state.isCompleted.value).toBe(false);
		expect(wizard.state.data.value).toEqual({ name: "Ada" });
		expect(wizard.actions.serialize()).toMatchObject({
			isCompleted: false,
			data: { name: "Ada" },
		});
		expect(wizard.loading.isNavigating.value).toBe(false);
		expect(wizard.loading.isSubmitting.value).toBe(false);
	});

	it('validate() and validateAll() are answered "not valid", and cancel() rejects with WizardDestroyedError', async () => {
		const { options, userCode } = orderOptions();
		const { wizard, unmount } = mountOrder(options);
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
		const { wizard, unmount } = mountOrder(options);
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
		expect(wizard.actions.serialize().isCompleted).toBe(false);
		expect(wizard.state.isCompleted.value).toBe(false);
	});
});
