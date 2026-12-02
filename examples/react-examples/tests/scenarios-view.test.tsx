import {
	cleanup,
	fireEvent,
	render,
	screen,
	waitFor,
} from "@testing-library/react";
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
import { App } from "../src/App";
import { ScenariosView } from "../src/scenarios/scenarios-view";

// The wizard settles its actions outside `act`; `waitFor` polls for the DOM.
beforeEach(() => {
	(
		globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
	).IS_REACT_ACT_ENVIRONMENT = false;
	watchConsole();
});

/**
 * The storage of the jsdom window the tests run in.
 *
 * Not the global `localStorage`: Node 25 and later define one of their own,
 * which is `undefined` unless Node was started with `--localstorage-file`,
 * and in Vitest's jsdom environment it hides the one of the window, also
 * behind `window.localStorage`. Vitest exposes the JSDOM instance as the
 * global `jsdom`, and its window still has the real thing.
 */
function browserStorage(kind: "localStorage" | "sessionStorage"): Storage {
	const { jsdom } = globalThis as { jsdom?: { window: Window } };
	return (jsdom?.window ?? window)[kind];
}

// The other examples of the app keep their state in the browser's storage.
//
// The console is restored whatever happens before: a throw that skipped
// `expectQuietConsole()` would leave it silenced for every later test.
afterEach(() => {
	try {
		cleanup();
		browserStorage("localStorage").clear();
		browserStorage("sessionStorage").clear();
	} finally {
		expectQuietConsole();
	}
});

const runner = (): HTMLElement => screen.getByTestId(TEST_IDS.root);
const option = (id: string): HTMLElement => {
	const found = screen
		.getAllByTestId("scenario-option")
		.find((element) => element.getAttribute("data-scenario-id") === id);
	if (!found) {
		throw new Error(`no list entry for scenario "${id}"`);
	}
	return found;
};

describe("Scenarios view", () => {
	it("lists every scenario of the registry, group by group", () => {
		render(<ScenariosView />);

		expect(
			screen
				.getAllByTestId("scenario-option")
				.map((element) => element.getAttribute("data-scenario-id")),
		).toEqual(scenarios.map((scenario) => scenario.id));

		for (const scenario of scenarios) {
			const text = option(scenario.id).textContent ?? "";
			expect(text).toContain(scenario.title);
			expect(text).toContain(scenario.summary);
			for (const feature of scenario.features) {
				expect(text).toContain(feature);
			}
		}

		const headings = screen
			.getAllByRole("heading", { level: 2 })
			.map((heading) => heading.textContent);
		for (const group of scenarioGroups) {
			if (group.scenarios.length > 0) {
				expect(headings).toContain(group.title);
			}
		}
	});

	it("mounts the runner of the selected scenario", async () => {
		render(<ScenariosView />);

		expect(runner().getAttribute("data-scenario")).toBe(scenarios[0]?.id);

		for (const scenario of [...scenarios].reverse()) {
			fireEvent.click(option(scenario.id));

			await waitFor(() => {
				expect(runner().getAttribute("data-scenario")).toBe(scenario.id);
			});
			expect(option(scenario.id).getAttribute("aria-pressed")).toBe("true");
		}
	});

	it("gives the runner a fresh wizard on Restart and on a scenario change", async () => {
		render(<ScenariosView />);
		const [first, second] = scenarios;
		if (!first || !second) {
			throw new Error("the catalog needs two scenarios for this test");
		}
		// Any action leaves a trace in the runner's action log: here, a reset.
		const logged = (): number =>
			screen.queryAllByTestId(TEST_IDS.action).length;
		const resetOnce = async (): Promise<void> => {
			fireEvent.click(screen.getByTestId(TEST_IDS.reset));
			await waitFor(() => {
				expect(logged()).toBe(1);
			});
		};

		await resetOnce();
		fireEvent.click(screen.getByRole("button", { name: "Restart" }));
		await waitFor(() => {
			expect(logged()).toBe(0);
		});

		await resetOnce();
		fireEvent.click(option(second.id));
		fireEvent.click(option(first.id));
		await waitFor(() => {
			expect(logged()).toBe(0);
		});
		expect(runner().getAttribute("data-scenario")).toBe(first.id);
	});
});

describe("App", () => {
	it("opens the Scenarios view from its tab", async () => {
		render(<App />);

		fireEvent.click(screen.getByRole("button", { name: "Scenarios" }));

		await waitFor(() => {
			expect(runner().getAttribute("data-scenario")).toBe(scenarios[0]?.id);
		});
	});
});
