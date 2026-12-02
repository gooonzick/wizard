import { mount, type VueWrapper } from "@vue/test-utils";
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
import ScenarioRunner from "@/scenarios/scenario-runner.vue";

// Every walkthrough of the scenario catalog, performed on the Vue runner the
// way a user would: the DOM driver types, clicks and reads nothing but the
// `data-testid` contract. It polls with real timers: no fake timers here.

let wrapper: VueWrapper | undefined;

// Vue reports its warnings (`[Vue warn]: …`) and unhandled component errors
// on the console and nowhere else, so anything written there fails the test.
beforeEach(watchConsole);

// The console is restored whatever the unmount does: a throw before
// `expectQuietConsole()` would leave it silenced for every later test.
afterEach(() => {
	try {
		unmount();
	} finally {
		expectQuietConsole();
	}
});

/** Unmounts the runner, if one is mounted. Safe to call twice. */
function unmount(): void {
	wrapper?.unmount();
	wrapper = undefined;
}

// The catalog, then the two runner probes: every kind of control with a
// value, a plugin that vetoes, a cancel handler that throws, and everything
// that takes time (gates, overlapping actions, lazy steps, a remount).
const cases = [...walkthroughCases("dom"), ...probeCases("dom")];

describe("scenario walkthroughs through the Vue ScenarioRunner", () => {
	it("has walkthroughs to run", () => {
		expect(cases.length).toBeGreaterThan(0);
	});

	// Called again for every `remount` of a walkthrough, after the driver has
	// unmounted the previous runner. Attached to the document: the driver
	// looks the runner up in `document.body`.
	const connect: DriverFactory = ({ scenario, createOptions, fixture }) => {
		wrapper = mount(ScenarioRunner, {
			props: { scenario, createOptions, fixture },
			attachTo: document.body,
		});
		return createDomDriver(scenario, { runner: "vue", unmount });
	};

	// One test per walkthrough, under its full name: `-t "<scenario> / <walkthrough>"` finds it.
	for (const { name, scenario, walkthrough } of cases) {
		it(name, async () => {
			await assertWalkthrough(scenario, walkthrough, connect);
		});
	}

	// Walkthroughs that are wrong about the wizard and must fail: a runner
	// that shows an idle wizard too early, or an error too late, lets them
	// pass.
	for (const { name, scenario, walkthrough, problems } of probeFailureCases("dom")) {
		it(`fails as it must: ${name}`, async () => {
			const result = await runWalkthrough(scenario, walkthrough, connect);

			expect(result.failure?.problems).toEqual(problems);
		});
	}
});

describe("the Vue ScenarioRunner", () => {
	it("reads its props once per mount", async () => {
		const newsletter = getScenario("newsletter-signup") as AnyScenario;
		const checkout = getScenario("checkout") as AnyScenario;
		const create = vi.fn(newsletter.create);
		const createOther = vi.fn(checkout.create);
		const createOptions = { latencyMs: 0 };
		const mounted = mount(ScenarioRunner, {
			props: { scenario: { ...newsletter, create }, createOptions },
			attachTo: document.body,
		});
		wrapper = mounted;

		// Changing a prop does not rebuild the wizard, and another scenario does
		// not get its id and fields around it.
		await mounted.setProps({ createOptions: { latencyMs: 5 } });
		await mounted.setProps({ scenario: { ...checkout, create: createOther } });

		expect(create).toHaveBeenCalledTimes(1);
		expect(create).toHaveBeenCalledWith(createOptions, undefined);
		expect(createOther).not.toHaveBeenCalled();
		// The driver checks `data-scenario` and the rendered fields.
		await expect(createDomDriver(newsletter, { runner: "vue" }).read()).resolves.toMatchObject({
			step: "email",
		});
	});

	it("passes the fixture of a run to the scenario", () => {
		const newsletter = getScenario("newsletter-signup") as AnyScenario;
		const create = vi.fn(newsletter.create);
		const fixture = {};

		wrapper = mount(ScenarioRunner, {
			props: { scenario: { ...newsletter, create }, fixture },
			attachTo: document.body,
		});

		expect(create).toHaveBeenCalledTimes(1);
		expect(create.mock.calls[0]?.[1]).toBe(fixture);
	});
});
