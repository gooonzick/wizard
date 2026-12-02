import { act, renderHook } from "@testing-library/react";
import type { WizardData } from "@wizardkit/core";
import { type AnyScenario, getScenario } from "@wizardkit/example-scenarios";
import { useWizard } from "@wizardkit/react";
import { describe, expect, it } from "vitest";

// Dedicated test of the scenario "support-triage": goBack(n) through the
// React binding. The generic runner has no control for it (goBack is
// deprecated and the Solid binding does not expose it), so the walkthroughs
// go back several levels on the machine only.

const scenario = getScenario("support-triage") as AnyScenario;

async function startSession() {
	const { definition, initialData, context } = scenario.create();
	const errors: string[] = [];
	const { result } = renderHook(() =>
		useWizard<WizardData>({
			definition,
			initialData,
			context,
			onError: (error) => errors.push(error.message),
		}),
	);
	// The first step is entered and the guards are asked.
	await act(async () => {});

	/** Answers the question of the current step and presses Next. */
	const answer = async (field: string, value: string): Promise<void> => {
		await act(async () => {
			result.current.actions.updateField(field, value);
		});
		await act(async () => {
			await result.current.navigation.goNext();
		});
	};
	const goBack = async (steps: number): Promise<boolean | undefined> => {
		let moved: boolean | undefined;
		await act(async () => {
			moved = await result.current.navigation.goBack(steps);
		});
		return moved;
	};

	// scope → router-lights → cable-check → line-test
	await answer("scope", "all-devices");
	await answer("routerLights", "red");
	await answer("internetLight", "red");
	expect(result.current.state.currentStepId).toBe("line-test");

	return { result, errors, goBack };
}

describe("support-triage: goBack(n) through useWizard", () => {
	it("goes back n levels in one move and resolves true", async () => {
		const { result, errors, goBack } = await startSession();

		expect(await goBack(2)).toBe(true);

		expect(result.current.state.currentStepId).toBe("router-lights");
		expect(result.current.navigation.stepHistory).toEqual([
			"scope",
			"router-lights",
		]);
		expect(result.current.state.stepStatuses).toMatchObject({
			scope: "completed",
			"router-lights": "completed",
			"cable-check": "completed",
			"line-test": "visited",
		});
		expect(result.current.loading.isNavigating).toBe(false);
		expect(errors).toEqual([]);
	});

	it("resolves false and says why when the history is shorter", async () => {
		const { result, errors, goBack } = await startSession();

		expect(await goBack(4)).toBe(false);

		expect(result.current.state.currentStepId).toBe("line-test");
		expect(result.current.navigation.stepHistory).toHaveLength(4);
		expect(result.current.loading.isNavigating).toBe(false);
		expect(errors).toEqual(["Cannot go back 4 steps, only 3 steps in history"]);

		// The wizard still moves.
		expect(await goBack(3)).toBe(true);
		expect(result.current.state.currentStepId).toBe("scope");
		expect(result.current.navigation.isFirstStep).toBe(true);
	});
});
