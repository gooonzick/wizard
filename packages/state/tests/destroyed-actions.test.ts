import { createWizard, WizardDestroyedError } from "@wizardkit/core";
import { describe, expect, it, vi } from "vitest";
import { createWizardActions, isNavigationRefusal } from "../src/actions";
import { createMachineAndManager } from "../src/wiring";

/**
 * FINDING-34 through the actions every binding hands out: actions that were
 * kept (a ref, a closure, a timer) are inert once the wizard is destroyed,
 * which is what a binding does when its component unmounts.
 */

type Data = { name: string };

const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
	/** Every call of user code: definition, callbacks and plugin. */
	const userCode: string[] = [];
	/** One entry per call of the validator of the first step. */
	const checks: Array<() => void> = [];
	let slowValidator = false;
	const definition = createWizard<Data>("destroyed-actions")
		.step("only", (step) =>
			step
				.validate(async () => {
					userCode.push("validate");
					if (slowValidator) {
						await new Promise<void>((resolve) => checks.push(resolve));
					}
					return { valid: true };
				})
				.onSubmit(() => void userCode.push("onSubmit"))
				.onEnter(() => void userCode.push("onEnter"))
				.onLeave(() => void userCode.push("onLeave")),
		)
		.onComplete(() => void userCode.push("definition.onComplete"))
		.onCancel(() => void userCode.push("definition.onCancel"))
		.build();
	const callbacks = {
		onStateChange: () => void userCode.push("onStateChange"),
		onStepEnter: () => void userCode.push("onStepEnter"),
		onStepLeave: () => void userCode.push("onStepLeave"),
		onComplete: () => void userCode.push("onComplete"),
		onCancel: () => void userCode.push("onCancel"),
		onReset: () => void userCode.push("onReset"),
		onError: () => void userCode.push("onError"),
		onDataChange: () => void userCode.push("onDataChange"),
	};
	const { machine, manager } = createMachineAndManager<Data>({
		definition,
		context: {},
		initialData: { name: "Ada" },
		getCallbacks: () => callbacks,
		plugins: [
			{
				name: "witness",
				onComplete: () => void userCode.push("plugin.onComplete"),
				onDataChange: () => void userCode.push("plugin.onDataChange"),
				onReset: () => void userCode.push("plugin.onReset"),
			},
		],
	});
	const reportError = vi.fn();
	const actions = createWizardActions(manager, reportError);
	const notified = vi.fn();
	manager.subscribe(notified, "all");
	return {
		machine,
		manager,
		actions,
		userCode,
		checks,
		reportError,
		notified,
		slow: (value: boolean) => {
			slowValidator = value;
		},
	};
}

describe("actions kept past the destruction of their wizard (FINDING-34)", () => {
	it("navigation and submit resolve false and run nothing", async () => {
		const { machine, manager, actions, userCode, notified } = setup();
		await tick();
		await manager.destroy();
		userCode.length = 0;
		notified.mockClear();

		await expect(actions.submit()).resolves.toBe(false);
		await expect(actions.goNext()).resolves.toBe(false);
		await expect(actions.goPrevious()).resolves.toBe(false);
		await expect(actions.goBack()).resolves.toBe(false);
		await expect(actions.goTo("only")).resolves.toBe(false);
		await expect(actions.goToStep("only")).resolves.toBe(false);
		await tick();

		expect(userCode).toEqual([]);
		expect(notified).not.toHaveBeenCalled();
		expect(machine.snapshot.isCompleted).toBe(false);
		expect(manager.getStateSnapshot().isCompleted).toBe(false);
		expect(manager.getLoadingSnapshot()).toMatchObject({
			isNavigating: false,
			isSubmitting: false,
			isValidating: false,
		});
	});

	it("data actions, reset and restore do nothing and report nothing", async () => {
		const { machine, manager, actions, userCode, reportError, notified } =
			setup();
		await tick();
		const saved = machine.serialize();
		await manager.destroy();
		userCode.length = 0;
		notified.mockClear();

		actions.updateField("name", "Bo");
		actions.updateData((data) => ({ ...data, name: "Bo" }));
		actions.setData({ name: "Bo" });
		actions.reset();
		actions.reset({ name: "Bo" });
		actions.restore({ ...saved, data: { name: "Bo" } });
		actions.restore({ version: 9 } as never);
		await tick();

		expect(userCode).toEqual([]);
		expect(reportError).not.toHaveBeenCalled();
		expect(notified).not.toHaveBeenCalled();
		expect(machine.snapshot.data).toEqual({ name: "Ada" });
		expect(actions.serialize()).toEqual(saved);
	});

	it('validation is answered "not valid", preloadStep resolves, and cancel rejects with WizardDestroyedError', async () => {
		const { manager, actions, userCode } = setup();
		await tick();
		await manager.destroy();
		userCode.length = 0;

		await expect(actions.canSubmit()).resolves.toBe(false);
		await expect(actions.preloadStep("only")).resolves.toBeUndefined();
		// An effect that validates may run once more with the actions of a
		// wizard that is gone (React StrictMode does that): no rejection.
		await expect(actions.validate()).resolves.toBeUndefined();
		await expect(actions.validateAll()).resolves.toEqual({
			valid: false,
			steps: [],
			firstInvalidStepId: null,
			invalidStepIds: [],
		});
		// A cancel is a command with a server-side half (definition.onCancel):
		// the caller is told that it did not happen.
		await expect(actions.cancel()).rejects.toBeInstanceOf(WizardDestroyedError);
		await tick();

		expect(userCode).toEqual([]);
		expect(manager.getLoadingSnapshot()).toMatchObject({
			isNavigating: false,
			isValidating: false,
		});
	});

	it("a submit that is validating when the wizard is destroyed completes nothing", async () => {
		const { machine, manager, actions, userCode, checks, notified, slow } =
			setup();
		await tick();
		slow(true);
		const submitting = actions.submit();
		await tick();
		expect(checks).toHaveLength(1);

		await manager.destroy();
		userCode.length = 0;
		notified.mockClear();
		checks[0]();
		await submitting;
		await tick();

		expect(userCode).toEqual([]);
		expect(notified).not.toHaveBeenCalled();
		expect(machine.snapshot.isCompleted).toBe(false);
	});

	it("WizardDestroyedError counts as a refusal, not as a failure to log", () => {
		expect(isNavigationRefusal(new WizardDestroyedError())).toBe(true);
	});
});
