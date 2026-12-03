import { cleanup, render } from "@testing-library/react";
import { type AnyScenario, getScenario } from "@wizardkit/example-scenarios";
import { createDomDriver } from "@wizardkit/example-scenarios/dom";
import { DRAFT_KEY } from "@wizardkit/example-scenarios/scenarios/state/job-application/draft-storage";
import type { JobApplicationFixture } from "@wizardkit/example-scenarios/scenarios/state/job-application/fixture";
import type { JobApplicationOptions } from "@wizardkit/example-scenarios/scenarios/state/job-application/types";
import {
	expectQuietConsole,
	watchConsole,
} from "@wizardkit/example-scenarios/testing";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScenarioRunner } from "../src/scenarios/scenario-runner";

// Dedicated test of the scenario "job-application": a wizard that is
// replaced by another one in the same task, the way a `key` change or a
// route change does it, while a debounced save of the first is still held
// back. A walkthrough's `remount` unmounts, waits and mounts, so it cannot
// state this; `reload-inside-debounce` is the same reload with the wait.

const scenario = getScenario("job-application") as AnyScenario;
// A save is held back for an hour: what is typed is only in the wizard.
const OPTIONS: JobApplicationOptions = { debounceMs: 3_600_000 };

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

const modes = [
	{ mode: "plain", runner: "react", strict: false },
	{ mode: "StrictMode", runner: "react-strict", strict: true },
] as const;

describe.each(
	modes,
)("job-application: a keyed remount inside the debounce window ($mode)", ({
	runner,
	strict,
}) => {
	function openApplication() {
		const fixture = scenario.createFixture?.(OPTIONS) as JobApplicationFixture;
		// Each mount builds its own wizard with its own persistence plugin
		// over the storage of the fixture: one plugin per wizard.
		const page = (key: string): ReactElement => (
			<ScenarioRunner
				key={key}
				scenario={scenario}
				createOptions={OPTIONS}
				fixture={fixture}
			/>
		);
		const view = render(page("first"), { reactStrictMode: strict });
		const stored = (): { fullName: string; email: string } | null => {
			const raw = fixture.storages.local.peek(DRAFT_KEY);
			return raw === null ? null : JSON.parse(raw).state.data;
		};
		const storedName = (): string | null => stored()?.fullName ?? null;
		const nextTask = (): Promise<void> =>
			new Promise((resolve) => setTimeout(resolve, 0));
		return { view, page, stored, storedName, nextTask };
	}

	it("the wizard that replaces another in the same task starts from its pending draft", async () => {
		const { view, page, stored, storedName, nextTask } = openApplication();
		const first = createDomDriver(scenario, { runner });
		await first.settle(
			await first.start({ do: "fill", data: { fullName: "Ada Lovelace" } }),
		);
		expect((await first.read()).data.fullName).toBe("Ada Lovelace");
		// Typed, and not written yet: the debounce holds the save back.
		expect(storedName()).toBeNull();

		// A new key: React attaches the plugin of the second wizard when it
		// commits (a layout effect), and runs the cleanup of the first one
		// afterwards (a passive effect). The plugin of the second wizard
		// starts from what the first one holds back (FINDING-36).
		view.rerender(page("second"));
		const second = createDomDriver(scenario, { runner });
		const shown = (await second.read()).data.fullName;

		expect(shown).toBe("Ada Lovelace");
		expect(storedName()).toBe("Ada Lovelace");
		await nextTask();
		expect((await second.read()).data.fullName).toBe("Ada Lovelace");

		// And the next save of the second wizard keeps it.
		await second.settle(
			await second.start({ do: "fill", data: { email: "ada@example.com" } }),
		);
		// Unmounting writes what the debounce still holds back, at once.
		view.unmount();
		expect(stored()).toMatchObject({
			fullName: "Ada Lovelace",
			email: "ada@example.com",
		});
		await nextTask();
	});

	it("finds the draft when the first wizard is gone before the second is built", async () => {
		const { view, page, nextTask } = openApplication();
		const first = createDomDriver(scenario, { runner });
		await first.settle(
			await first.start({ do: "fill", data: { fullName: "Ada Lovelace" } }),
		);

		// The same reload with a task in between: what a walkthrough does.
		view.rerender(<div />);
		await nextTask();
		view.rerender(page("second"));
		const second = createDomDriver(scenario, { runner });

		await expect
			.poll(async () => (await second.read()).data.fullName)
			.toBe("Ada Lovelace");
	});
});
