import { cleanup, render, waitFor } from "@testing-library/react";
import {
	type AnyScenario,
	getScenario,
	type ScenarioFixture,
} from "@wizardkit/example-scenarios";
import {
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
	const { unmount, rerender } = render(
		<ScenarioRunner key="first" scenario={scenario} fixture={fixture} />,
		{ reactStrictMode },
	);
	return {
		unmount,
		/** A new `key`: React builds a second runner and drops the first. */
		remount: (): void =>
			rerender(
				<ScenarioRunner key="second" scenario={scenario} fixture={fixture} />,
			),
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

	// `useWizard` documents that a plugin sees onInit, destroy, onInit under
	// StrictMode, and asks it to release in destroy() what onInit acquired.
	// That holds for every plugin, whatever its place: destroy() has called
	// every plugin when it returns, although an effect cleanup cannot wait
	// for what they return, and React builds the second wizard in the same
	// task (FINDING-29).
	it("StrictMode: every plugin is destroyed before it is initialised again, in reverse order", async () => {
		const { callsOf, lifecycle } = mountPaywall(true);
		await settled();

		// Twice built, once destroyed: nothing else was called.
		expect(lifecycle()).toEqual([
			...PLUGINS.map((name) => `${name}.onInit`),
			...[...PLUGINS].reverse().map((name) => `${name}.destroy`),
			...PLUGINS.map((name) => `${name}.onInit`),
		]);
		for (const plugin of PLUGINS) {
			expect(callsOf(plugin), plugin).toEqual(["onInit", "destroy", "onInit"]);
		}
	});
});

// A runner that is replaced by another one under a new `key`. Each runner
// calls the scenario's `create()` and so has plugin objects of its own; what
// they share is the fixture, where the plugins note their calls. React
// renders the second runner, and builds its wizard, before the cleanup of
// the first one runs. (One set of plugin objects under a new `key` is
// tested in `packages/react/tests/plugin-remount.test.tsx`.)
describe.each([
	{ mode: "plain", strict: false },
	{ mode: "StrictMode", strict: true },
])("paywall-step: a keyed remount ($mode)", ({ strict }) => {
	it("has destroyed every plugin of the first wizard once the second is on screen", async () => {
		const { remount, lifecycle } = mountPaywall(strict);
		await settled();
		const before = lifecycle().length;

		remount();
		await settled();

		const after = lifecycle().slice(before);
		// The first wizard: torn down once, in reverse order.
		expect(after.filter((call) => call.endsWith(".destroy")).slice(-3)).toEqual(
			[...PLUGINS].reverse().map((name) => `${name}.destroy`),
		);
		// Every wizard that was built and is not on screen has been destroyed.
		const inits = lifecycle().filter((call) => call.endsWith(".onInit"));
		const destroys = lifecycle().filter((call) => call.endsWith(".destroy"));
		expect(inits.length - destroys.length).toBe(PLUGINS.length);
	});
});
