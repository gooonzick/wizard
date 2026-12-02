import { cleanup, render } from "@solidjs/testing-library";
import {
	type AnyScenario,
	getScenario,
	type ScenarioCreateOptions,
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
import { createSignal } from "solid-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScenarioRunner } from "../src/scenarios/ScenarioRunner";

// The driver polls the DOM with real timers: no fake timers in this file.

// Solid reports its development warnings on the console and the bindings log
// an error nobody handles, so anything written there fails the test.
beforeEach(watchConsole);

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

/**
 * Mounts the runner and connects the DOM driver to it. Called again for
 * every `remount` of a walkthrough, after the driver has unmounted the
 * previous runner.
 */
const connect: DriverFactory = ({ scenario, createOptions, fixture }) => {
	// `render` attaches to document.body, where Solid listens for the events
	// it delegates (click, input).
	const { unmount } = render(() => (
		<ScenarioRunner
			scenario={scenario}
			createOptions={createOptions}
			fixture={fixture}
		/>
	));
	return createDomDriver(scenario, { runner: "solid", unmount });
};

describe("scenario walkthroughs through the Solid ScenarioRunner", () => {
	// The catalog, then the two runner probes. Solid assigns `value` and
	// `checked` instead of controlling them, and a `<select>` gets its value
	// before its options exist: the first probe starts every kind of control
	// with a value and changes the data under it, the second replaces the
	// options under a chosen value, and the driver checks on every read that
	// each control shows the wizard data.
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
});

describe("the Solid ScenarioRunner", () => {
	it("reads its props once per mount", async () => {
		const newsletter = getScenario("newsletter-signup") as AnyScenario;
		const checkout = getScenario("checkout") as AnyScenario;
		const create = vi.fn(newsletter.create);
		const createOther = vi.fn(checkout.create);
		const createOptions = { latencyMs: 0 };
		const [scenario, setScenario] = createSignal<AnyScenario>({
			...newsletter,
			create,
		});
		const [options, setOptions] =
			createSignal<ScenarioCreateOptions>(createOptions);
		render(() => (
			<ScenarioRunner scenario={scenario()} createOptions={options()} />
		));

		// Changing a prop does not rebuild the wizard, and another scenario does
		// not get its id and fields around it.
		setOptions({ latencyMs: 5 });
		setScenario({ ...checkout, create: createOther });

		expect(create).toHaveBeenCalledTimes(1);
		expect(create).toHaveBeenCalledWith(createOptions, undefined);
		expect(createOther).not.toHaveBeenCalled();
		// The driver checks `data-scenario` and the rendered fields.
		await expect(
			createDomDriver(newsletter, { runner: "solid" }).read(),
		).resolves.toMatchObject({
			step: "email",
		});
	});

	it("passes the fixture of a run to the scenario", () => {
		const newsletter = getScenario("newsletter-signup") as AnyScenario;
		const create = vi.fn(newsletter.create);
		const fixture = {};

		render(() => (
			<ScenarioRunner scenario={{ ...newsletter, create }} fixture={fixture} />
		));

		expect(create).toHaveBeenCalledTimes(1);
		expect(create.mock.calls[0]?.[1]).toBe(fixture);
	});
});
