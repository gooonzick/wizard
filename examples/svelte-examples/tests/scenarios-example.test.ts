import { cleanup, render, screen } from "@testing-library/svelte";
import { scenarios, TEST_IDS } from "@wizardkit/example-scenarios";
import {
	expectQuietConsole,
	watchConsole,
} from "@wizardkit/example-scenarios/testing";
import { tick } from "svelte";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import ScenariosExample from "../src/scenarios/ScenariosExample.svelte";

beforeEach(watchConsole);

// The console is restored whatever the unmount does.
afterEach(() => {
	try {
		cleanup();
	} finally {
		expectQuietConsole();
	}
});

const runner = (): HTMLElement => screen.getByTestId(TEST_IDS.root);
const option = (testId: string, attribute: string, value: string) => {
	const found = screen
		.getAllByTestId(testId)
		.find((element) => element.getAttribute(attribute) === value);
	if (!found) {
		throw new Error(`no [data-testid="${testId}"][${attribute}="${value}"]`);
	}
	return found;
};

describe("Scenarios view", () => {
	it("lists every scenario of the registry", () => {
		render(ScenariosExample);

		const listed = screen.getAllByTestId("scenario-option");

		expect(
			listed.map((element) => element.getAttribute("data-scenario-id")),
		).toEqual(scenarios.map((scenario) => scenario.id));
		for (const [index, scenario] of scenarios.entries()) {
			expect(listed[index]?.textContent).toContain(scenario.title);
			expect(listed[index]?.textContent).toContain(scenario.summary);
			for (const feature of scenario.features) {
				expect(listed[index]?.textContent).toContain(feature);
			}
		}
	});

	it("mounts the selected scenario in a fresh runner", async () => {
		render(ScenariosExample);
		const [first, second] = scenarios;
		if (!first || !second) {
			throw new Error("the registry needs at least two scenarios");
		}

		expect(runner().getAttribute("data-scenario")).toBe(first.id);
		expect(option("api-option", "data-api", "runes").ariaSelected).toBe("true");

		option("scenario-option", "data-scenario-id", second.id).click();
		await tick();

		expect(runner().getAttribute("data-scenario")).toBe(second.id);
		expect(
			option("scenario-option", "data-scenario-id", second.id).ariaPressed,
		).toBe("true");
	});

	it("remounts the runner when the API changes or on Restart", async () => {
		render(ScenariosExample);
		const mounted = runner();

		option("api-option", "data-api", "store").click();
		await tick();

		const onStore = runner();
		expect(onStore).not.toBe(mounted);
		expect(option("api-option", "data-api", "store").ariaSelected).toBe("true");

		screen.getByTestId("restart").click();
		await tick();

		expect(runner()).not.toBe(onStore);
		expect(screen.queryAllByTestId(TEST_IDS.action)).toHaveLength(0);
	});
});
