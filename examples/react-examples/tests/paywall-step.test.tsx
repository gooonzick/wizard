import { cleanup, render, waitFor } from "@testing-library/react";
import {
	type AnyScenario,
	getScenario,
	type ScenarioFixture,
} from "@wizardkit/example-scenarios";
import {
	expectKnownMismatch,
	expectQuietConsole,
	watchConsole,
} from "@wizardkit/example-scenarios/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScenarioRunner } from "../src/scenarios/scenario-runner";

// Dedicated test of the scenario "paywall-step": when React initialises and
// destroys the plugins of a wizard. StrictMode builds the wizard twice, so
// no walkthrough shared with the other runners can state it.

const PLUGINS = ["usage-meter", "paywall", "audit-log"];

beforeEach(() => {
	(
		globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
	).IS_REACT_ACT_ENVIRONMENT = false;
	watchConsole();
});

afterEach(() => {
	try {
		cleanup();
	} finally {
		expectQuietConsole();
	}
});

/** A fixture of the scenario and the lifecycle calls its plugins recorded. */
function mountPaywall(reactStrictMode: boolean) {
	const scenario = getScenario("paywall-step") as AnyScenario;
	const fixture = scenario.createFixture?.() as ScenarioFixture;
	const lifecycle = (): string[] =>
		(fixture.observe?.().lifecycle ?? []) as string[];
	const { unmount } = render(
		<ScenarioRunner scenario={scenario} fixture={fixture} />,
		{ reactStrictMode },
	);
	return {
		unmount,
		lifecycle,
		/** The calls one plugin received, as `onInit` / `destroy`. */
		callsOf: (plugin: string): string[] =>
			lifecycle()
				.filter((call) => call.startsWith(`${plugin}.`))
				.map((call) => call.slice(plugin.length + 1)),
	};
}

/** Lets the destroy() the cleanup started run to its end. */
const settled = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 20));

describe("paywall-step: the plugins' onInit and destroy in React", () => {
	it("initialises each plugin once, and destroys them in reverse order on unmount", async () => {
		const { unmount, lifecycle } = mountPaywall(false);

		expect(lifecycle()).toEqual(PLUGINS.map((name) => `${name}.onInit`));

		unmount();

		await waitFor(() => {
			expect(lifecycle().slice(PLUGINS.length)).toEqual(
				[...PLUGINS].reverse().map((name) => `${name}.destroy`),
			);
		});
	});

	it("StrictMode initialises every plugin twice and destroys it once", async () => {
		const { callsOf } = mountPaywall(true);
		await settled();

		for (const plugin of PLUGINS) {
			expect([...callsOf(plugin)].sort(), plugin).toEqual([
				"destroy",
				"onInit",
				"onInit",
			]);
		}
	});

	it("StrictMode: the plugin registered last is destroyed before it is initialised again", async () => {
		const { callsOf } = mountPaywall(true);
		await settled();

		expect(callsOf("audit-log")).toEqual(["onInit", "destroy", "onInit"]);
	});

	// FINDING-29. `useWizard` documents that a plugin sees onInit, destroy,
	// onInit under StrictMode, and asks it to release in destroy() what
	// onInit acquired. That holds for the plugin registered last only. The
	// machine awaits each destroy() before it calls the next one, an effect
	// cleanup cannot wait, and React builds the second wizard in the same
	// task: every other plugin gets its destroy() after its second onInit,
	// while it serves the wizard on screen.
	it("FINDING-29: StrictMode destroys every plugin but the last after it initialised it again", async () => {
		const { callsOf, lifecycle } = mountPaywall(true);
		await settled();

		// Twice built, once destroyed: nothing else was called.
		expect(lifecycle()).toHaveLength(PLUGINS.length * 3);
		const documented = ["onInit", "destroy", "onInit"];
		const destroyedLate = ["onInit", "onInit", "destroy"];
		expectKnownMismatch(
			"FINDING-29: on a synchronous remount, plugins are destroyed after they were initialised again",
			{
				expected: {
					"usage-meter": documented,
					paywall: documented,
					"audit-log": documented,
				},
				observed: {
					"usage-meter": destroyedLate,
					paywall: destroyedLate,
					"audit-log": documented,
				},
				actual: Object.fromEntries(
					PLUGINS.map((plugin) => [plugin, callsOf(plugin)]),
				),
			},
		);
	});
});
