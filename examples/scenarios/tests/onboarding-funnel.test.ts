import { type WizardData, WizardMachine } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { onboardingFunnel } from "../src/scenarios/state/onboarding-funnel";
import { createOnboardingFixture } from "../src/scenarios/state/onboarding-funnel/fixture";
import type { OnboardingOptions } from "../src/scenarios/state/onboarding-funnel/types";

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

	/** The plugins of the funnel, each noting its `onInit` and its `destroy`. */
	function recordedPlugins(options: OnboardingOptions = {}) {
		const fixture = createOnboardingFixture(options);
		const instance = onboardingFunnel.create(options, fixture);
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
		return { calls, build };
	}

	const LIVES = [
		"funnel-recorder.onInit",
		"logging.onInit",
		"analytics.onInit",
		// Every plugin is torn down for the first machine, in reverse order...
		"analytics.destroy",
		"logging.destroy",
		"funnel-recorder.destroy",
		// ...before any of them is initialised for the second.
		"funnel-recorder.onInit",
		"logging.onInit",
		"analytics.onInit",
	];

	// Documented for a plugin under StrictMode: onInit, destroy, onInit. Every
	// plugin gets that, whatever its place in the list: `destroy()` has called
	// every plugin when it returns (FINDING-29).
	it("destroys every plugin for the first machine before the second one initialises it", async () => {
		const { calls, build } = recordedPlugins();

		const first = build();
		void first.destroy();
		const second = build();
		await tick();

		expect(calls).toEqual(LIVES);
		await second.destroy();
	});

	// The order of a keyed remount in React: the new component renders, and
	// builds its wizard, before the cleanup of the old one runs. The second
	// machine takes the plugins over: the first one tears them down first.
	it("does the same when the second machine is built before the first is destroyed", async () => {
		const { calls, build } = recordedPlugins();

		const first = build();
		const second = build();
		void first.destroy();
		await tick();

		expect(calls).toEqual(LIVES);
		await second.destroy();
	});

	// The persistence plugin is registered first, where its `destroy()` for
	// the first machine used to arrive after its `onInit` for the second
	// (FINDING-29).
	it("saves the progress of the second machine", async () => {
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
		expect(observe().savedStep).toBe("role");
		await machine.destroy();
	});

	it("reports no drop-off for the machine that is open, and times its steps", async () => {
		const { fixture, machine, observe } = buildTwice({ resume: true });
		await tick();
		fixture.clock.advance(1500);
		machine.updateField("displayName", "Ada");
		await machine.goNext();
		fixture.clock.advance(500);

		expect(observe()).toMatchObject({
			dropOffs: [],
			currentStep: "role",
			stepTimings: { welcome: 1500, role: 500 },
		});
		await machine.destroy();
		expect(observe().dropOffs).toEqual(["role:500"]);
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
