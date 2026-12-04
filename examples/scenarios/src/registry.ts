import { asyncScenarios } from "./scenarios/async";
import { basicScenarios } from "./scenarios/basic";
import { branchingScenarios } from "./scenarios/branching";
import { scaleScenarios } from "./scenarios/scale";
import { stateScenarios } from "./scenarios/state";
import type { AnyScenario, Environment, ScenarioGroup } from "./types";

/**
 * The catalog, group by group. Adding a scenario only touches its group's
 * `scenarios/<group>/index.ts`; nothing here changes.
 */
export const scenarioGroups: ReadonlyArray<{
	id: ScenarioGroup;
	title: string;
	scenarios: AnyScenario[];
}> = [
	{ id: "basic", title: "Basic", scenarios: basicScenarios },
	{ id: "branching", title: "Branching", scenarios: branchingScenarios },
	{ id: "async", title: "Async", scenarios: asyncScenarios },
	{ id: "state", title: "State and plugins", scenarios: stateScenarios },
	{ id: "scale", title: "Scale and navigation", scenarios: scaleScenarios },
];

/** Every scenario, in catalog order. */
export const scenarios: AnyScenario[] = scenarioGroups.flatMap(
	(group) => group.scenarios,
);

export function getScenario(id: string): AnyScenario | undefined {
	return scenarios.find((scenario) => scenario.id === id);
}

export interface WalkthroughCase {
	/** `<scenario id> / <walkthrough id>`: a readable test name. */
	name: string;
	scenario: AnyScenario;
	walkthrough: AnyScenario["walkthroughs"][number];
}

/**
 * Every walkthrough that can run in `environment`, flattened for
 * `it.each(walkthroughCases("dom"))("$name", …)`. `from` defaults to the
 * whole catalog.
 */
export function walkthroughCases(
	environment: Environment,
	from: readonly AnyScenario[] = scenarios,
): WalkthroughCase[] {
	return from.flatMap((scenario) =>
		scenario.walkthroughs
			.filter(
				(walkthrough) =>
					walkthrough.environments?.includes(environment) ?? true,
			)
			.map((walkthrough) => ({
				name: `${scenario.id} / ${walkthrough.id}`,
				scenario,
				walkthrough,
			})),
	);
}
