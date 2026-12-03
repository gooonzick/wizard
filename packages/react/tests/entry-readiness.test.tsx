import { act, renderHook } from "@testing-library/react";
import type { WizardDefinition } from "@wizardkit/core";
import type React from "react";
import { describe, expect, it } from "vitest";
import { useWizard } from "../src/use-wizard";
import { useWizardLoading } from "../src/use-wizard-granular";
import { WizardProvider } from "../src/wizard-provider";

/** `loading.isEntering` while the first step is entered (FINDING-4). */

type D = { name: string };

function gatedDefinition() {
	const gates: (() => void)[] = [];
	const definition: WizardDefinition<D> = {
		id: "react-entering",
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

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("loading.isEntering (react)", () => {
	it("useWizard: on while the first step's onEnter runs, off when it has ended, on again after reset()", async () => {
		const { definition, open } = gatedDefinition();
		const { result } = renderHook(() =>
			useWizard({ definition, initialData: { name: "" } }),
		);
		expect(result.current.loading.isEntering).toBe(true);

		await act(async () => {
			open();
			await tick();
		});
		expect(result.current.loading.isEntering).toBe(false);

		act(() => {
			result.current.actions.reset();
		});
		expect(result.current.loading.isEntering).toBe(true);
		await act(async () => {
			open();
			await tick();
		});
		expect(result.current.loading.isEntering).toBe(false);
	});

	it("useWizard: a restore() during the entry turns it off", async () => {
		const { definition } = gatedDefinition();
		const { result } = renderHook(() =>
			useWizard({ definition, initialData: { name: "" } }),
		);
		const stored = {
			...result.current.actions.serialize(),
			data: { name: "Ada" },
		};

		act(() => {
			result.current.actions.restore(stored);
		});

		expect(result.current.loading.isEntering).toBe(false);
		expect(result.current.state.data).toEqual({ name: "Ada" });
	});

	it("useWizardLoading under a provider", async () => {
		const { definition, open } = gatedDefinition();
		const wrapper = ({ children }: { children: React.ReactNode }) => (
			<WizardProvider definition={definition} initialData={{ name: "" }}>
				{children}
			</WizardProvider>
		);
		const { result } = renderHook(() => useWizardLoading(), { wrapper });
		expect(result.current.isEntering).toBe(true);

		await act(async () => {
			open();
			await tick();
		});
		expect(result.current.isEntering).toBe(false);
	});
});
