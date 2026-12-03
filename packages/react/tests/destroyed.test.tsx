import { act, render, renderHook } from "@testing-library/react";
import {
	createWizard as defineWizard,
	WizardDestroyedError,
} from "@wizardkit/core";
import { type ReactNode, StrictMode, useEffect } from "react";
import { describe, expect, it } from "vitest";
import type { UseWizardOptions } from "../src/use-wizard";
import { useWizard } from "../src/use-wizard";
import {
	useWizardActions,
	useWizardData,
	useWizardLoading,
	useWizardNavigation,
} from "../src/use-wizard-granular";
import { WizardProvider } from "../src/wizard-provider";

/**
 * FINDING-34 in the React binding: a wizard whose component was unmounted is
 * destroyed (the effect cleanup of `useWizard` / `<WizardProvider>`), and a
 * destroyed wizard does nothing more. Its actions may have been kept (a ref,
 * a closure of a timer, a parent, a toast); they are inert.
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

/** The same surface from `useWizard` and from the provider's hooks. */
function useOrder(options: UseWizardOptions<Order>) {
	return useWizard<Order>(options);
}

function useProvidedOrder() {
	return {
		state: useWizardData<Order>(),
		navigation: useWizardNavigation(),
		loading: useWizardLoading(),
		actions: useWizardActions<Order>(),
	};
}

type Rendered = ReturnType<typeof useProvidedOrder>;

interface Mounted {
	current(): Rendered;
	unmount(): void;
}

const strict = ({ children }: { children: ReactNode }) => (
	<StrictMode>{children}</StrictMode>
);

function mountHook(
	options: UseWizardOptions<Order>,
	strictMode: boolean,
): Mounted {
	const { result, unmount } = renderHook(() => useOrder(options), {
		wrapper: strictMode ? strict : undefined,
	});
	return { current: () => result.current, unmount };
}

function mountProvider(
	options: UseWizardOptions<Order>,
	strictMode: boolean,
): Mounted {
	const provider = ({ children }: { children: ReactNode }) => {
		const tree = (
			<WizardProvider<Order> {...options}>{children}</WizardProvider>
		);
		return strictMode ? <StrictMode>{tree}</StrictMode> : tree;
	};
	const { result, unmount } = renderHook(() => useProvidedOrder(), {
		wrapper: provider,
	});
	return { current: () => result.current, unmount };
}

const VARIANTS: Array<[string, (options: UseWizardOptions<Order>) => Mounted]> =
	[
		["useWizard", (options) => mountHook(options, false)],
		["useWizard under StrictMode", (options) => mountHook(options, true)],
		["WizardProvider", (options) => mountProvider(options, false)],
		[
			"WizardProvider under StrictMode",
			(options) => mountProvider(options, true),
		],
	];

describe.each(
	VARIANTS,
)("a wizard whose component was unmounted: %s (FINDING-34)", (_variant, mountOrder) => {
	it("kept actions resolve false, write nothing and run no user code", async () => {
		const { options, userCode } = orderOptions();
		const { current, unmount } = mountOrder(options);
		await act(flush);
		const kept = current();

		unmount();
		await flush();
		userCode.length = 0;

		await expect(kept.actions.submit()).resolves.toBe(false);
		await expect(kept.navigation.goNext()).resolves.toBe(false);
		await expect(kept.navigation.goPrevious()).resolves.toBe(false);
		await expect(kept.navigation.goBack()).resolves.toBe(false);
		await expect(kept.navigation.goTo("pay")).resolves.toBe(false);
		await expect(kept.navigation.goToStep("pay")).resolves.toBe(false);
		await expect(kept.actions.canSubmit()).resolves.toBe(false);
		kept.actions.updateField("name", "Bo");
		kept.actions.setData({ name: "Bo" });
		kept.actions.updateData((data) => ({ ...data, name: "Bo" }));
		kept.actions.reset();
		kept.actions.reset({ name: "Bo" });
		await flush();

		expect(userCode).toEqual([]);
		expect(kept.actions.serialize()).toMatchObject({
			isCompleted: false,
			data: { name: "Ada" },
		});
	});

	it('validate() and validateAll() are answered "not valid", and cancel() rejects with WizardDestroyedError', async () => {
		const { options, userCode } = orderOptions();
		const { current, unmount } = mountOrder(options);
		await act(flush);
		const kept = current();
		unmount();
		await flush();
		userCode.length = 0;

		await expect(kept.actions.validate()).resolves.toBeUndefined();
		await expect(kept.actions.validateAll()).resolves.toEqual({
			valid: false,
			steps: [],
			firstInvalidStepId: null,
			invalidStepIds: [],
		});
		await expect(kept.actions.cancel()).rejects.toBeInstanceOf(
			WizardDestroyedError,
		);
		expect(userCode).toEqual([]);
	});

	it("a cancel() in the cleanup of an effect comes too late: it rejects and runs no cancel handler", async () => {
		// The cleanup of an effect runs after the cleanup that destroyed the
		// wizard, in the same component and in a child: cancel() belongs in the
		// handler that closes the wizard, before the unmount.
		const { options, userCode } = orderOptions();
		const { current, unmount } = mountOrder(options);
		await act(flush);
		const kept = current();
		userCode.length = 0;

		unmount();
		const outcome = await kept.actions.cancel().then(
			() => "resolved",
			(error: unknown) => error,
		);
		await flush();

		expect(outcome).toBeInstanceOf(WizardDestroyedError);
		expect(userCode).toEqual([]);
	});

	it("a submit that is validating when the component is unmounted places no order", async () => {
		const { options, userCode, checks, slow } = orderOptions();
		const { current, unmount } = mountOrder(options);
		await act(flush);
		const kept = current();
		slow();
		let submitting!: Promise<boolean>;
		act(() => {
			submitting = kept.actions.submit();
		});
		await act(flush);
		expect(checks).toHaveLength(1);

		unmount();
		await flush();
		userCode.length = 0;
		checks[0]();
		await submitting;
		await flush();

		expect(userCode).toEqual([]);
		expect(kept.actions.serialize().isCompleted).toBe(false);
	});
});

describe("the order of cleanups on unmount (FINDING-34)", () => {
	it("an effect cleanup of the component that owns the wizard, and one of a child, run after the wizard was destroyed", async () => {
		const { options, userCode } = orderOptions();
		const outcomes: string[] = [];
		const cancelOnUnmount =
			(label: string, cancel: () => Promise<void>) => () => () => {
				void cancel().then(
					() => outcomes.push(`${label}: resolved`),
					(error: Error) => outcomes.push(`${label}: ${error.name}`),
				);
			};

		function Child({ cancel }: { cancel: () => Promise<void> }) {
			// biome-ignore lint/correctness/useExhaustiveDependencies: the cleanup is the point
			useEffect(cancelOnUnmount("child", cancel), []);
			return null;
		}
		function Owner() {
			const wizard = useWizard<Order>(options);
			// biome-ignore lint/correctness/useExhaustiveDependencies: the cleanup is the point
			useEffect(cancelOnUnmount("owner", wizard.actions.cancel), []);
			return <Child cancel={wizard.actions.cancel} />;
		}

		const { unmount } = render(<Owner />);
		await act(flush);
		userCode.length = 0;

		unmount();
		await flush();

		expect(outcomes.sort()).toEqual([
			"child: WizardDestroyedError",
			"owner: WizardDestroyedError",
		]);
		// definition.onCancel and the onCancel callback did not run.
		expect(userCode).toEqual([]);
	});
});
