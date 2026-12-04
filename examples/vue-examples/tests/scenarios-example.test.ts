import { mount, type VueWrapper } from "@vue/test-utils";
import {
	scenarioGroups,
	scenarios,
	TEST_IDS,
} from "@wizardkit/example-scenarios";
import {
	expectQuietConsole,
	watchConsole,
} from "@wizardkit/example-scenarios/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import ScenariosExample from "@/scenarios/scenarios-example.vue";

let wrapper: VueWrapper | undefined;

beforeEach(watchConsole);

// The console is restored whatever the unmount does.
afterEach(() => {
	try {
		wrapper?.unmount();
		wrapper = undefined;
	} finally {
		expectQuietConsole();
	}
});

const mountView = (): VueWrapper => {
	wrapper = mount(ScenariosExample, { attachTo: document.body });
	return wrapper;
};

const runners = (view: VueWrapper) =>
	view.findAll(`[data-testid="${TEST_IDS.root}"]`);

const entry = (view: VueWrapper, scenarioId: string) =>
	view.get(`[data-scenario-id="${scenarioId}"]`);

describe("Scenarios view", () => {
	it("lists every registry scenario under its group", () => {
		const view = mountView();

		expect(
			view
				.findAll("[data-scenario-id]")
				.map((button) => button.attributes("data-scenario-id")),
		).toEqual(scenarios.map((scenario) => scenario.id));

		for (const group of scenarioGroups) {
			const headings = view
				.findAll("h2")
				.filter((heading) => heading.text() === group.title);
			expect(headings).toHaveLength(group.scenarios.length > 0 ? 1 : 0);

			for (const scenario of group.scenarios) {
				const section = entry(view, scenario.id).element.closest("section");
				expect(section?.querySelector("h2")?.textContent?.trim()).toBe(
					group.title,
				);
				const text = entry(view, scenario.id).text();
				expect(text).toContain(scenario.title);
				expect(text).toContain(scenario.summary);
				for (const feature of scenario.features) {
					expect(text).toContain(feature);
				}
			}
		}
	});

	it("mounts the first scenario, then whichever one is picked", async () => {
		const view = mountView();

		expect(runners(view)).toHaveLength(1);
		expect(runners(view)[0]?.attributes("data-scenario")).toBe(
			scenarios[0]?.id,
		);

		// Last to first, so that every pick changes the selection.
		for (const scenario of [...scenarios].reverse()) {
			await entry(view, scenario.id).trigger("click");

			expect(runners(view)).toHaveLength(1);
			expect(runners(view)[0]?.attributes("data-scenario")).toBe(scenario.id);
			expect(entry(view, scenario.id).attributes("aria-pressed")).toBe("true");
		}
	});

	it("gives a fresh runner when the scenario changes and on Restart", async () => {
		const view = mountView();
		const option = () => view.get(`[data-testid="${TEST_IDS.gotoOption}"]`);
		const leaveATrace = async () => {
			await option().setValue(true);
			expect(option().attributes("data-checked")).toBe("true");
		};
		const expectFreshRunner = (previous: Element | undefined) => {
			expect(runners(view)).toHaveLength(1);
			expect(runners(view)[0]?.element).not.toBe(previous);
			expect(view.findAll(`[data-testid="${TEST_IDS.action}"]`)).toHaveLength(0);
			expect(option().attributes("data-checked")).toBe("false");
		};

		await leaveATrace();
		let previous = runners(view)[0]?.element;
		await view.get("[data-scenario-restart]").trigger("click");
		expectFreshRunner(previous);

		const other = scenarios.find(
			(scenario) => scenario.id !== scenarios[0]?.id,
		);
		if (other) {
			await leaveATrace();
			previous = runners(view)[0]?.element;
			await entry(view, other.id).trigger("click");
			expectFreshRunner(previous);
			expect(runners(view)[0]?.attributes("data-scenario")).toBe(other.id);
		}
	});
});
