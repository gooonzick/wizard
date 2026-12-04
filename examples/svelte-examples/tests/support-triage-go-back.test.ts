import type { WizardData } from "@wizardkit/core";
import { type AnyScenario, getScenario } from "@wizardkit/example-scenarios";
import { createWizardStore } from "@wizardkit/svelte";
import { get } from "svelte/store";
import { afterEach, describe, expect, it } from "vitest";

// Dedicated test of the scenario "support-triage": goBack(n) through the
// Svelte binding (the store API, which the runes API wraps). The generic
// runner has no control for it (goBack is deprecated and the Solid binding
// does not expose it), so the walkthroughs go back several levels on the
// machine only.

const scenario = getScenario("support-triage") as AnyScenario;

let destroy: (() => Promise<void>) | undefined;

afterEach(async () => {
	await destroy?.();
	destroy = undefined;
});

/** Lets the wizard enter its first step and ask its guards. */
const settled = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

async function startSession() {
	const { definition, initialData, context } = scenario.create();
	const errors: string[] = [];
	// Created outside a component: the test owns destroy().
	const wizard = createWizardStore<WizardData>({
		definition,
		initialData,
		context,
		onError: (error) => errors.push(error.message),
	});
	destroy = () => wizard.destroy();
	await settled();

	/** Answers the question of the current step and presses Next. */
	const answer = async (field: string, value: string): Promise<void> => {
		wizard.actions.updateField(field, value);
		await wizard.goNext();
	};

	// scope → router-lights → cable-check → line-test
	await answer("scope", "all-devices");
	await answer("routerLights", "red");
	await answer("internetLight", "red");
	expect(get(wizard).currentStepId).toBe("line-test");

	return { wizard, errors };
}

describe("support-triage: goBack(n) through createWizardStore", () => {
	it("goes back n levels in one move and resolves true", async () => {
		const { wizard, errors } = await startSession();

		expect(await wizard.goBack(2)).toBe(true);

		expect(get(wizard).currentStepId).toBe("router-lights");
		expect(get(wizard).stepHistory).toEqual(["scope", "router-lights"]);
		expect(get(wizard).stepStatuses).toMatchObject({
			scope: "completed",
			"router-lights": "completed",
			"cable-check": "completed",
			"line-test": "visited",
		});
		expect(get(wizard).isNavigating).toBe(false);
		expect(errors).toEqual([]);
	});

	it("resolves false and says why when the history is shorter", async () => {
		const { wizard, errors } = await startSession();

		expect(await wizard.goBack(4)).toBe(false);

		expect(get(wizard).currentStepId).toBe("line-test");
		expect(get(wizard).stepHistory).toHaveLength(4);
		expect(get(wizard).isNavigating).toBe(false);
		expect(errors).toEqual(["Cannot go back 4 steps, only 3 steps in history"]);

		// The wizard still moves.
		expect(await wizard.goBack(3)).toBe(true);
		expect(get(wizard).currentStepId).toBe("scope");
		expect(get(wizard).isFirstStep).toBe(true);
	});
});
