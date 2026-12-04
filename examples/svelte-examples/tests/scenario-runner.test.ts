import { cleanup, render } from "@testing-library/svelte";
import {
	type AnyScenario,
	getScenario,
	walkthroughCases,
} from "@wizardkit/example-scenarios";
import { createDomDriver } from "@wizardkit/example-scenarios/dom";
import {
	assertWalkthrough,
	type DriverFactory,
	expectQuietConsole,
	probeCases,
	probeFailureCases,
	runWalkthrough,
	watchConsole,
} from "@wizardkit/example-scenarios/testing";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ScenarioRunner from "../src/scenarios/ScenarioRunner.svelte";
import ScenarioRunnerStore from "../src/scenarios/ScenarioRunnerStore.svelte";

// Real timers only: the driver polls.

// Svelte reports its development warnings on the console and the bindings
// log an error nobody handles, so anything written there fails the test.
beforeEach(watchConsole);

// The `svelteTesting()` plugin in vitest.config.ts unmounts the runner after
// each test anyway. Doing it here first puts the unmount under the watch.
//
// The console is restored whatever the unmount does: a throw before
// `expectQuietConsole()` would leave it silenced for every later test.
afterEach(() => {
	try {
		cleanup();
	} finally {
		expectQuietConsole();
	}
});

describe.each([
	{ api: "runes API", runner: "svelte-runes", Runner: ScenarioRunner },
	{ api: "store API", runner: "svelte-store", Runner: ScenarioRunnerStore },
] as const)("scenario runner, $api", ({ runner, Runner }) => {
	// Called again for every `remount` of a walkthrough, after the driver has
	// unmounted the previous runner.
	const connect: DriverFactory = ({ scenario, createOptions, fixture }) => {
		const { unmount } = render(Runner, {
			props: { scenario, createOptions, fixture },
		});
		return createDomDriver(scenario, { runner, unmount });
	};

	// The catalog, then the two runner probes: every kind of control with a
	// value, a plugin that vetoes, a cancel handler that throws, and
	// everything that takes time (gates, overlapping actions, lazy steps, a
	// remount).
	// One test per walkthrough, under its full name: `-t "<scenario> / <walkthrough>"` finds it.
	for (const { name, scenario, walkthrough } of [
		...walkthroughCases("dom"),
		...probeCases("dom"),
	]) {
		it(name, async () => {
			await assertWalkthrough(scenario, walkthrough, connect);
		});
	}

	// Walkthroughs that are wrong about the wizard and must fail: a runner
	// that shows an idle wizard too early, or an error too late, lets them
	// pass.
	for (const { name, scenario, walkthrough, problems } of probeFailureCases(
		"dom",
	)) {
		it(`fails as it must: ${name}`, async () => {
			const result = await runWalkthrough(scenario, walkthrough, connect);

			expect(result.failure?.problems).toEqual(problems);
		});
	}

	it("reads its props once per mount", async () => {
		const newsletter = getScenario("newsletter-signup") as AnyScenario;
		const checkout = getScenario("checkout") as AnyScenario;
		const create = vi.fn(newsletter.create);
		const createOther = vi.fn(checkout.create);
		const createOptions = { latencyMs: 0 };
		const { rerender } = render(Runner, {
			props: { scenario: { ...newsletter, create }, createOptions },
		});

		// Changing a prop does not rebuild the wizard, and another scenario does
		// not get its id and fields around it.
		await rerender({ createOptions: { latencyMs: 5 } });
		await rerender({ scenario: { ...checkout, create: createOther } });

		expect(create).toHaveBeenCalledTimes(1);
		expect(create).toHaveBeenCalledWith(createOptions, undefined);
		expect(createOther).not.toHaveBeenCalled();
		// The driver checks `data-scenario` and the rendered fields.
		await expect(
			createDomDriver(newsletter, { runner }).read(),
		).resolves.toMatchObject({
			step: "email",
		});
	});

	it("passes the fixture of a run to the scenario", () => {
		const newsletter = getScenario("newsletter-signup") as AnyScenario;
		const create = vi.fn(newsletter.create);
		const fixture = {};

		render(Runner, { props: { scenario: { ...newsletter, create }, fixture } });

		expect(create).toHaveBeenCalledTimes(1);
		expect(create.mock.calls[0]?.[1]).toBe(fixture);
	});
});
