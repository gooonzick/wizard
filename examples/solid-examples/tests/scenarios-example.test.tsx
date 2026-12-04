import {
	cleanup,
	fireEvent,
	render,
	screen,
	within,
} from "@solidjs/testing-library";
import {
	type AnyScenario,
	scenarios,
	TEST_IDS,
} from "@wizardkit/example-scenarios";
import {
	expectQuietConsole,
	watchConsole,
} from "@wizardkit/example-scenarios/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScenariosExample } from "../src/scenarios/ScenariosExample";

beforeEach(watchConsole);

// The console is restored whatever the unmount does.
afterEach(() => {
	try {
		cleanup();
	} finally {
		expectQuietConsole();
	}
});

const catalog = () => screen.getByRole("navigation", { name: "Scenarios" });
const pick = (scenario: AnyScenario) =>
	within(catalog()).getByRole("button", { name: scenario.title });
const runner = () => screen.getByTestId(TEST_IDS.root);

describe("Scenarios view", () => {
	it("lists every scenario of the registry", () => {
		render(() => <ScenariosExample />);

		expect(scenarios.length).toBeGreaterThan(0);
		expect(within(catalog()).getAllByRole("button")).toHaveLength(
			scenarios.length,
		);
		for (const scenario of scenarios) {
			expect(pick(scenario)).toBeTruthy();
			expect(within(catalog()).getByText(scenario.summary)).toBeTruthy();
		}
	});

	it("mounts the first scenario, then the one the user picks", () => {
		render(() => <ScenariosExample />);

		expect(runner().getAttribute("data-scenario")).toBe(scenarios[0]?.id);

		for (const scenario of scenarios) {
			fireEvent.click(pick(scenario));

			expect(runner().getAttribute("data-scenario")).toBe(scenario.id);
			expect(pick(scenario).getAttribute("aria-pressed")).toBe("true");
		}
	});

	it("remounts the runner with a fresh wizard on Restart", () => {
		render(() => <ScenariosExample />);
		const first = runner();
		const initialData = screen.getByTestId(TEST_IDS.data).textContent;

		// Any field of the first step will do: the restarted wizard must not
		// keep what was typed into the previous one.
		const input = within(first).getAllByTestId<HTMLInputElement>(
			TEST_IDS.fieldInput,
		)[0] as HTMLInputElement;
		fireEvent.input(input, { target: { value: "ada@example.com" } });
		expect(screen.getByTestId(TEST_IDS.data).textContent).not.toBe(initialData);

		fireEvent.click(screen.getByRole("button", { name: "Restart" }));

		expect(runner()).not.toBe(first);
		expect(screen.getByTestId(TEST_IDS.data).textContent).toBe(initialData);
	});
});
