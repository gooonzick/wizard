import {
	createWizard as defineWizard,
	WizardDestroyedError,
} from "@wizardkit/core";
import { createRoot } from "solid-js";
import { describe, expect, it } from "vitest";
import { createWizard } from "../src/create-wizard";
import type { Wizard } from "../src/types";
import { flush } from "./helpers/flush";

/**
 * FINDING-34 in the Solid binding: a wizard whose owner was disposed is
 * destroyed, and a destroyed wizard does nothing more. Its actions may have
 * been kept (a closure of a timer, a parent, a toast); they are inert.
 */

type Order = { name: string };

function mountOrder() {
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

	let wizard!: Wizard<Order>;
	const dispose = createRoot((disposeRoot) => {
		wizard = createWizard<Order>({
			definition,
			initialData: { name: "Ada" },
			onComplete: () => void userCode.push("onComplete"),
			onCancel: () => void userCode.push("onCancel"),
			onReset: () => void userCode.push("onReset"),
			onError: () => void userCode.push("onError"),
			onDataChange: () => void userCode.push("onDataChange"),
			onStateChange: () => void userCode.push("onStateChange"),
		});
		return disposeRoot;
	});
	return {
		wizard,
		dispose,
		userCode,
		checks,
		slow: () => {
			slowValidator = true;
		},
	};
}

describe("a wizard whose owner was disposed (FINDING-34)", () => {
	it("kept actions resolve false, write nothing and run no user code", async () => {
		const { wizard, dispose, userCode } = mountOrder();
		await flush();
		const name = wizard.field("name");

		dispose();
		expect(wizard.isDestroyed).toBe(true);
		await flush();
		userCode.length = 0;

		await expect(wizard.actions.submit()).resolves.toBe(false);
		await expect(wizard.goNext()).resolves.toBe(false);
		await expect(wizard.goPrevious()).resolves.toBe(false);
		await expect(wizard.goTo("pay")).resolves.toBe(false);
		await expect(wizard.actions.canSubmit()).resolves.toBe(false);
		wizard.actions.updateField("name", "Bo");
		wizard.actions.setData({ name: "Bo" });
		wizard.actions.updateData((data) => ({ ...data, name: "Bo" }));
		name.value = "Bo";
		wizard.actions.reset();
		wizard.actions.reset({ name: "Bo" });
		await flush();

		expect(userCode).toEqual([]);
		expect(wizard.isCompleted).toBe(false);
		expect(wizard.data).toEqual({ name: "Ada" });
		expect(name.value).toBe("Ada");
		expect(wizard.getMachine().snapshot).toMatchObject({
			isCompleted: false,
			data: { name: "Ada" },
		});
		expect(wizard.isNavigating).toBe(false);
		expect(wizard.isSubmitting).toBe(false);
	});

	it('validate() and validateAll() are answered "not valid", and cancel() rejects with WizardDestroyedError', async () => {
		const { wizard, dispose, userCode } = mountOrder();
		await flush();
		dispose();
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

	it("a submit that is validating when the owner is disposed places no order", async () => {
		const { wizard, dispose, userCode, checks, slow } = mountOrder();
		await flush();
		slow();
		const submitting = wizard.actions.submit();
		await flush();
		expect(checks).toHaveLength(1);

		dispose();
		await flush();
		userCode.length = 0;
		checks[0]();
		await submitting;
		await flush();

		expect(userCode).toEqual([]);
		expect(wizard.getMachine().snapshot.isCompleted).toBe(false);
		expect(wizard.isCompleted).toBe(false);
	});

	it("destroy() called by hand is as final as a disposed owner", async () => {
		const { wizard, userCode } = mountOrder();
		await flush();
		await wizard.destroy();
		userCode.length = 0;

		await expect(wizard.actions.submit()).resolves.toBe(false);
		await flush();
		expect(userCode).toEqual([]);
	});
});
