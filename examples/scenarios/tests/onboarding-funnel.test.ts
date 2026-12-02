import { type WizardData, WizardMachine } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { onboardingFunnel } from "../src/scenarios/state/onboarding-funnel";
import { createOnboardingFixture } from "../src/scenarios/state/onboarding-funnel/fixture";
import type { OnboardingOptions } from "../src/scenarios/state/onboarding-funnel/types";
import { expectKnownMismatch } from "../src/testing";

// Dedicated tests of the scenario "onboarding-funnel": what happens to its
// plugins when one set of plugin objects serves two machines in a row. A
// walkthrough cannot build two machines; a binding does exactly this under
// React StrictMode, and so does an app that keeps its `plugins` array at
// module level and mounts the wizard again while the old one is torn down.

const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Builds the funnel twice from one `create()`, the way `useWizard` does
 * under StrictMode: the first machine is destroyed without waiting (an
 * effect cleanup cannot wait) and the second one is built in the same task.
 */
function buildTwice(options: OnboardingOptions = {}) {
	const fixture = createOnboardingFixture(options);
	const instance = onboardingFunnel.create(options, fixture);
	const build = (): WizardMachine<WizardData> =>
		new WizardMachine<WizardData>(
			instance.definition,
			instance.context ?? {},
			instance.initialData,
			{},
			instance.plugins,
		);
	const first = build();
	void first.destroy();
	const machine = build();
	return { fixture, machine, observe: () => fixture.observe?.() ?? {} };
}

describe("onboarding-funnel: one set of plugins, two machines in a row", () => {
	it("starts the analytics report afresh for the second machine", async () => {
		const { fixture, machine, observe } = buildTwice();
		await tick();

		expect(observe()).toMatchObject({
			currentStep: "welcome",
			completed: false,
			startedAt: 0,
			totalDuration: 0,
			stepTimings: { welcome: 0 },
			backtrackCount: 0,
			tracked: ["view:welcome"],
			log: ['debug [wizard:logging] init @ step "welcome"'],
			// The drop-off of the first machine belongs to no visitor.
			dropOffs: [],
		});

		// And the second machine is the one that is measured.
		fixture.clock.advance(2000);
		machine.updateField("displayName", "Ada");
		await machine.goNext();
		expect(observe()).toMatchObject({
			currentStep: "role",
			stepTimings: { welcome: 2000, role: 0 },
			tracked: ["view:welcome", "step-complete:welcome:2000", "view:role"],
		});
		await machine.destroy();
	});

	it("destroys the plugins of the first machine after the second one initialised them (FINDING-29)", async () => {
		const fixture = createOnboardingFixture();
		const instance = onboardingFunnel.create({}, fixture);
		const calls: string[] = [];
		const plugins = (instance.plugins ?? []).map((plugin) => ({
			...plugin,
			onInit: (...args: Parameters<NonNullable<typeof plugin.onInit>>) => {
				calls.push(`${plugin.name}.onInit`);
				return plugin.onInit?.(...args);
			},
			destroy: () => {
				calls.push(`${plugin.name}.destroy`);
				return plugin.destroy?.();
			},
		}));
		const build = (): WizardMachine<WizardData> =>
			new WizardMachine<WizardData>(
				instance.definition,
				instance.context ?? {},
				instance.initialData,
				{},
				plugins,
			);

		const first = build();
		void first.destroy();
		const second = build();
		await tick();

		// Documented for a plugin under StrictMode: onInit, destroy, onInit.
		// Only the plugin that was registered last gets that. The host awaits
		// each `destroy()` in turn, so every other plugin is destroyed after
		// the second machine has initialised it.
		expect(calls).toEqual([
			"funnel-recorder.onInit",
			"logging.onInit",
			"analytics.onInit",
			"analytics.destroy",
			"funnel-recorder.onInit",
			"logging.onInit",
			"analytics.onInit",
			"logging.destroy",
			"funnel-recorder.destroy",
		]);
		await second.destroy();
	});

	// FINDING-29. The persistence plugin is registered first, so its
	// `destroy()` for the first machine arrives after its `onInit` for the
	// second one, and from then on it saves nothing.
	it("FINDING-29: the progress of the second machine is not saved", async () => {
		const { machine, observe } = buildTwice({ resume: true });
		await tick();
		// Nothing is stored yet.
		expect(observe().savedStep).toBeNull();

		machine.updateField("displayName", "Ada");
		// The move itself is made: a rejection here fails the test.
		await machine.goNext();
		await tick();

		expect(machine.snapshot.currentStepId).toBe("role");
		expect(machine.snapshot.data.displayName).toBe("Ada");
		expectKnownMismatch(
			"FINDING-29: on a synchronous remount, plugins are destroyed after they were initialised again",
			{
				expected: "role",
				observed: null,
				actual: observe().savedStep,
			},
		);
	});

	it("saves the progress when the first machine was destroyed before the second was built", async () => {
		const options: OnboardingOptions = { resume: true };
		const fixture = createOnboardingFixture(options);
		const instance = onboardingFunnel.create(options, fixture);
		const build = (): WizardMachine<WizardData> =>
			new WizardMachine<WizardData>(
				instance.definition,
				instance.context ?? {},
				instance.initialData,
				{},
				instance.plugins,
			);

		await build().destroy();
		const machine = build();
		machine.updateField("displayName", "Ada");
		await machine.goNext();
		await tick();

		expect(fixture.observe?.().savedStep).toBe("role");
		await machine.destroy();
	});
});
