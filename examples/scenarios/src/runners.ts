import type {
	Environment,
	KnownIssue,
	RunnerId,
	RunnerScope,
	Walkthrough,
	WalkthroughStep,
} from "./types";

/** Every runner, with the environment it is. From a record, so none is missed. */
const ENVIRONMENT_OF: Record<RunnerId, Environment> = {
	machine: "machine",
	vanilla: "dom",
	react: "dom",
	"react-strict": "dom",
	vue: "dom",
	"svelte-runes": "dom",
	"svelte-store": "dom",
	solid: "dom",
};

/** Every runner a walkthrough can run in. */
export const RUNNER_IDS = Object.keys(ENVIRONMENT_OF) as RunnerId[];

/** The environment a runner is: `"machine"` for the headless driver, `"dom"` for the rest. */
export function runnerEnvironment(runner: RunnerId): Environment {
	return ENVIRONMENT_OF[runner];
}

/** Whether the runner is on a real binding: not the machine, not the vanilla reference runner. */
function isBindingRunner(runner: RunnerId): boolean {
	return runner !== "machine" && runner !== "vanilla";
}

function inScope(scope: RunnerScope, runner: RunnerId): boolean {
	return scope === "bindings" ? isBindingRunner(runner) : scope === runner;
}

/** Whether a `knownIssue` marker applies in the given runner. */
export function markerApplies(marker: KnownIssue, runner: RunnerId): boolean {
	return (
		(marker.environments?.includes(runnerEnvironment(runner)) ?? true) &&
		(marker.runners?.some((scope) => inScope(scope, runner)) ?? true)
	);
}

/** The markers of a step, as a list. */
export function markersOf(
	step: Pick<WalkthroughStep<Record<string, unknown>>, "knownIssue">,
): KnownIssue[] {
	const { knownIssue } = step;
	if (knownIssue === undefined) {
		return [];
	}
	return Array.isArray(knownIssue) ? knownIssue : [knownIssue];
}

/**
 * Where a walkthrough ends early: for every runner in which a marker with
 * `stops` applies, the index of the first such step. The steps after it are
 * not run in that runner.
 */
export function stoppedRunners(
	walkthrough: Pick<
		Walkthrough<Record<string, unknown>>,
		"environments" | "steps"
	>,
): Partial<Record<RunnerId, number>> {
	const stopped: Partial<Record<RunnerId, number>> = {};
	for (const [index, step] of walkthrough.steps.entries()) {
		for (const marker of markersOf(step)) {
			if (!marker.stops) {
				continue;
			}
			for (const runner of walkthroughRunners(walkthrough)) {
				if (stopped[runner] === undefined && markerApplies(marker, runner)) {
					stopped[runner] = index;
				}
			}
		}
	}
	return stopped;
}

/** The runners a walkthrough runs in, by its `environments`. */
export function walkthroughRunners(
	walkthrough: Pick<Walkthrough<Record<string, unknown>>, "environments">,
): RunnerId[] {
	return RUNNER_IDS.filter(
		(runner) =>
			walkthrough.environments?.includes(runnerEnvironment(runner)) ?? true,
	);
}
