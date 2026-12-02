import { flushPromises, mount } from "@vue/test-utils";
import type { WizardData } from "@wizardkit/core";
import { type AnyScenario, getScenario } from "@wizardkit/example-scenarios";
import { useWizard } from "@wizardkit/vue";
import { afterEach, describe, expect, it } from "vitest";
import { defineComponent, h } from "vue";

// Dedicated test of the scenario "support-triage": goBack(n) through the
// Vue binding. The generic runner has no control for it (goBack is
// deprecated and the Solid binding does not expose it), so the walkthroughs
// go back several levels on the machine only.

const scenario = getScenario("support-triage") as AnyScenario;

let unmount: (() => void) | undefined;

afterEach(() => {
	unmount?.();
	unmount = undefined;
});

async function startSession() {
	const { definition, initialData, context } = scenario.create();
	const errors: string[] = [];
	let wizard: ReturnType<typeof useWizard<WizardData>> | undefined;
	const wrapper = mount(
		defineComponent({
			setup() {
				wizard = useWizard<WizardData>({
					definition,
					initialData,
					context,
					onError: (error) => errors.push(error.message),
				});
				return () => h("div");
			},
		}),
	);
	unmount = () => wrapper.unmount();
	if (!wizard) {
		throw new Error("the wizard was not created");
	}
	const { state, navigation, loading, actions } = wizard;
	// The first step is entered and the guards are asked.
	await flushPromises();

	/** Answers the question of the current step and presses Next. */
	const answer = async (field: string, value: string): Promise<void> => {
		actions.updateField(field, value);
		await navigation.goNext();
	};

	// scope → router-lights → cable-check → line-test
	await answer("scope", "all-devices");
	await answer("routerLights", "red");
	await answer("internetLight", "red");
	expect(state.currentStepId.value).toBe("line-test");

	return { state, navigation, loading, errors };
}

describe("support-triage: goBack(n) through useWizard", () => {
	it("goes back n levels in one move and resolves true", async () => {
		const { state, navigation, loading, errors } = await startSession();

		expect(await navigation.goBack(2)).toBe(true);

		expect(state.currentStepId.value).toBe("router-lights");
		expect(navigation.stepHistory.value).toEqual(["scope", "router-lights"]);
		expect(state.stepStatuses.value).toMatchObject({
			scope: "completed",
			"router-lights": "completed",
			"cable-check": "completed",
			"line-test": "visited",
		});
		expect(loading.isNavigating.value).toBe(false);
		expect(errors).toEqual([]);
	});

	it("resolves false and says why when the history is shorter", async () => {
		const { state, navigation, loading, errors } = await startSession();

		expect(await navigation.goBack(4)).toBe(false);

		expect(state.currentStepId.value).toBe("line-test");
		expect(navigation.stepHistory.value).toHaveLength(4);
		expect(loading.isNavigating.value).toBe(false);
		expect(errors).toEqual([
			"Cannot go back 4 steps, only 3 steps in history",
		]);

		// The wizard still moves.
		expect(await navigation.goBack(3)).toBe(true);
		expect(state.currentStepId.value).toBe("scope");
		expect(navigation.isFirstStep.value).toBe(true);
	});
});
