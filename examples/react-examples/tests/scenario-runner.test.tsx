import { cleanup, render, waitFor } from "@testing-library/react";
import type { WizardData, WizardPlugin } from "@wizardkit/core";
import {
	type AnyScenario,
	GOTO_OPTIONS,
	getScenario,
	TEST_IDS,
	walkthroughCases,
} from "@wizardkit/example-scenarios";
import { createDomDriver } from "@wizardkit/example-scenarios/dom";
import {
	assertWalkthrough,
	type DriverFactory,
	expectKnownMismatch,
	expectQuietConsole,
	probeCases,
	probeFailureCases,
	runWalkthrough,
	watchConsole,
} from "@wizardkit/example-scenarios/testing";
import type { ReactElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ScenarioRunner } from "../src/scenarios/scenario-runner";

// The DOM driver waits for the DOM the way a user does, outside `act`. With
// the act environment on, React would warn about every update it sees.
// React reports a missing `act`, a bad prop or a broken hook on the console
// and nowhere else, so anything written there fails the test.
beforeEach(() => {
	(
		globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
	).IS_REACT_ACT_ENVIRONMENT = false;
	watchConsole();
});

// The console is restored whatever the unmount does: a throw before
// `expectQuietConsole()` would leave it silenced for every later test.
afterEach(() => {
	try {
		cleanup();
	} finally {
		expectQuietConsole();
	}
});

// The bindings claim StrictMode safety, so everything runs in both modes.
// `reactStrictMode` wraps the element in <StrictMode> and keeps the wrapper
// on `rerender`.
// The driver is told which of the two it runs in: a `knownIssue` marker can
// name `"react-strict"` alone.
const modes = [
	{
		mode: "plain",
		runner: "react",
		mount: (ui: ReactElement) => render(ui),
	},
	{
		mode: "StrictMode",
		runner: "react-strict",
		mount: (ui: ReactElement) => render(ui, { reactStrictMode: true }),
	},
] as const;

describe.each(modes)("scenario walkthroughs ($mode)", ({ runner, mount }) => {
	// The catalog, then the two runner probes: every kind of control with a
	// value, a plugin that vetoes, a cancel handler that throws, and
	// everything that takes time (gates, overlapping actions, lazy steps, a
	// remount).
	// Called again for every `remount` of a walkthrough, after the driver has
	// unmounted the previous runner.
	const connect: DriverFactory = ({ scenario, createOptions, fixture }) => {
		const { unmount } = mount(
			<ScenarioRunner
				scenario={scenario}
				createOptions={createOptions}
				fixture={fixture}
			/>,
		);
		return createDomDriver(scenario, { runner, unmount });
	};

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

describe.each(modes)("ScenarioRunner ($mode)", ({ mode, runner, mount }) => {
	const newsletter = getScenario("newsletter-signup") as AnyScenario;
	const root = (): HTMLElement =>
		document.body.querySelector(
			`[data-testid="${TEST_IDS.root}"]`,
		) as HTMLElement;

	it("reads its props once per mount", async () => {
		const create = vi.fn(newsletter.create);
		const scenario: AnyScenario = { ...newsletter, create };
		const createOptions = { latencyMs: 0 };
		const checkout = getScenario("checkout") as AnyScenario;
		const createOther = vi.fn(checkout.create);

		const { rerender } = mount(
			<ScenarioRunner scenario={scenario} createOptions={createOptions} />,
		);
		// Changing a prop does not rebuild the wizard…
		rerender(
			<ScenarioRunner scenario={scenario} createOptions={{ latencyMs: 5 }} />,
		);
		// …and another scenario does not get its id and fields around it.
		rerender(
			<ScenarioRunner
				scenario={{ ...checkout, create: createOther }}
				createOptions={createOptions}
			/>,
		);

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

	it("gives a plugin one onInit per manager", () => {
		const calls: string[] = [];
		const plugin: WizardPlugin<WizardData> = {
			name: "lifecycle-probe",
			onInit: () => {
				calls.push("onInit");
			},
			destroy: () => {
				calls.push("destroy");
			},
		};
		const scenario: AnyScenario = {
			...newsletter,
			create: (options) => ({
				...newsletter.create(options),
				plugins: [plugin],
			}),
		};

		mount(<ScenarioRunner scenario={scenario} />);

		// StrictMode mounts, unmounts and mounts again. The binding destroys
		// its first manager and builds a second one from the same definition,
		// context and plugin objects, so a plugin with state of its own has to
		// survive `onInit`, `destroy`, `onInit` (documented on `useWizard`).
		expect(calls).toEqual(
			mode === "StrictMode" ? ["onInit", "destroy", "onInit"] : ["onInit"],
		);
	});

	it("passes the fixture of a run to the scenario", () => {
		const create = vi.fn(newsletter.create);
		const fixture = {};

		mount(
			<ScenarioRunner scenario={{ ...newsletter, create }} fixture={fixture} />,
		);

		expect(create).toHaveBeenCalledTimes(1);
		expect(create.mock.calls[0]?.[1]).toBe(fixture);
	});

	it("logs each action of its buttons under its own id", async () => {
		mount(<ScenarioRunner scenario={newsletter} />);
		const click = (testId: string): void =>
			root().querySelector<HTMLElement>(`[data-testid="${testId}"]`)?.click();
		const log = (): string[] =>
			Array.from(
				root().querySelectorAll(`[data-testid="${TEST_IDS.action}"]`),
				(entry) =>
					[
						entry.getAttribute("data-action-id"),
						entry.getAttribute("data-action-kind"),
						entry.getAttribute("data-action-state"),
					].join(":"),
			);

		// There is no step before the first one.
		click(TEST_IDS.previous);
		await waitFor(() => {
			expect(log()).toEqual(["1:previous:refused"]);
		});
		click(TEST_IDS.reset);

		await waitFor(() => {
			expect(log()).toEqual(["1:previous:refused", "2:reset:ok"]);
		});
	});

	// FINDING-3. Back and Reset in one task: the reset supersedes the Back
	// before the wizard has found out that there is no step to go back to.
	// The machine drops the Back without a word (it used to report "No
	// previous step available" into the session after the reset), and the
	// binding takes a call that resolved for a move that was made.
	it("FINDING-3: a Back that a Reset supersedes in the same task is logged as a move that was made", async () => {
		mount(<ScenarioRunner scenario={newsletter} />);
		const click = (testId: string): void =>
			root().querySelector<HTMLElement>(`[data-testid="${testId}"]`)?.click();
		const log = (): string[] =>
			Array.from(
				root().querySelectorAll(`[data-testid="${TEST_IDS.action}"]`),
				(entry) =>
					[
						entry.getAttribute("data-action-id"),
						entry.getAttribute("data-action-kind"),
						entry.getAttribute("data-action-state"),
					].join(":"),
			);

		click(TEST_IDS.previous);
		click(TEST_IDS.reset);

		await waitFor(() => {
			expect(log()).toHaveLength(2);
			expect(log().filter((entry) => entry.endsWith(":pending"))).toEqual([]);
		});
		expect(root().getAttribute("data-step")).toBe("email");
		expect(
			root().querySelector(`[data-testid="${TEST_IDS.errorBanner}"]`),
		).toBeNull();
		expectKnownMismatch(
			"FINDING-3: a binding's navigation resolves true after a reset superseded it",
			{
				expected: ["1:previous:refused", "2:reset:ok"],
				observed: ["1:previous:ok", "2:reset:ok"],
				actual: log(),
			},
		);
	});

	it("starts with no action logged and every goTo option unticked", () => {
		mount(<ScenarioRunner scenario={newsletter} />);

		expect(
			root().querySelectorAll(`[data-testid="${TEST_IDS.action}"]`),
		).toHaveLength(0);
		expect(root().getAttribute("data-work")).toBe("[]");
		const primary = root().querySelector(`[data-testid="${TEST_IDS.primary}"]`);
		expect(primary?.getAttribute("data-action")).toBe("next");
		expect(primary?.textContent).toBe("Next");
		const options = Array.from(
			root().querySelectorAll<HTMLInputElement>(
				`[data-testid="${TEST_IDS.gotoOption}"]`,
			),
		);
		expect(options.map((option) => option.getAttribute("data-option"))).toEqual(
			[...GOTO_OPTIONS],
		);
		for (const option of options) {
			expect(option.checked).toBe(false);
			expect(option.getAttribute("data-checked")).toBe("false");
		}
	});
});
