import { markerApplies, markersOf, runnerEnvironment } from "../runners";
import type {
	ActionOutcome,
	AnyScenario,
	DriverAction,
	Environment,
	KnownIssue,
	ObservedState,
	RunnerId,
	ScenarioCreateOptions,
	ScenarioFixture,
	WizardDriver,
} from "../types";
import { deepEqual, format } from "./compare";

type AnyWalkthrough = AnyScenario["walkthroughs"][number];
type AnyStep = AnyWalkthrough["steps"][number];
type AnyExpectation = NonNullable<AnyStep["expect"]>;

/** What a driver factory receives. */
export interface DriverInit {
	scenario: AnyScenario;
	/** The walkthrough's `options`: pass them to `scenario.create()`. */
	createOptions: ScenarioCreateOptions | undefined;
	/**
	 * The fixture of this run, `undefined` when the scenario has none. Pass it
	 * to `scenario.create()` too: a `remount` calls the factory again with the
	 * same fixture.
	 */
	fixture: ScenarioFixture | undefined;
}

/**
 * Builds the wizard under test and a driver for it. The headless factory is
 * `createMachineDriver`; a binding test renders its `ScenarioRunner` here and
 * returns `createDomDriver(scenario, { unmount })`.
 *
 * It is called once per run and once more for every `remount`, after the
 * previous driver was disposed. `dispose()` must take the wizard down.
 */
export type DriverFactory = (
	init: DriverInit,
) => WizardDriver | Promise<WizardDriver>;

export interface RunWalkthroughOptions {
	/**
	 * How long the wizard may take to become idle and an expectation to
	 * become true, in ms (default 1000). Both are polled, so a passing run
	 * never waits this long.
	 */
	timeoutMs?: number;
	/**
	 * How long the mismatch a `knownIssue` marker announces must last before
	 * the step is taken to have failed as announced, in ms (default 15). A
	 * marker certifies a bug as the state the wizard settles in, so the first
	 * read that shows the announced values is not enough: they must be read
	 * again, unchanged, on every read of this window (at least three reads).
	 * `0` accepts the first read. Only a marked step whose announced mismatch
	 * is in the state pays for the window; a marker that announces nothing but
	 * the `result` of the action does not.
	 */
	stableMs?: number;
}

/** The fewest reads a stability window is made of. */
const STABLE_READS = 3;

export interface WalkthroughFailure {
	/** Zero-based index into `walkthrough.steps`. */
	stepIndex: number;
	step: AnyStep;
	/** One line per mismatch. */
	problems: string[];
}

export interface WalkthroughResult {
	scenarioId: string;
	walkthroughId: string;
	environment: Environment;
	/** The runner the walkthrough ran in: what a `knownIssue` marker names. */
	runner: RunnerId;
	passed: boolean;
	/** The first failing step; the run stops there. */
	failure?: WalkthroughFailure;
	/** Steps marked `knownIssue` that failed exactly as announced. */
	knownIssues: Array<WalkthroughFailure & { note: string }>;
	/**
	 * Set when a marker with `stops` ended the walkthrough in this runner:
	 * the index of its step. The steps after it were not run.
	 */
	stoppedAt?: number;
	/**
	 * Set with `stoppedAt`: the indexes of the steps that were not run in this
	 * runner, in order. What the other runners still cover.
	 */
	skipped?: number[];
	/** Full report; empty when the run passed without known issues. */
	message: string;
}

/** Thrown by `assertWalkthrough`; its message is the report. */
export class WalkthroughError extends Error {
	readonly result: WalkthroughResult;

	constructor(result: WalkthroughResult) {
		super(result.message);
		this.name = "WalkthroughError";
		this.result = result;
	}
}

/**
 * One thing that is wrong with a step.
 *
 * `key` names the assertion (see `KnownIssue.observed`) and `observed` is
 * what was found instead of the expected value. A problem without a key is
 * not a mismatch but a broken run: the driver could not act or read, the
 * runner broke the contract, or the walkthrough itself is wrong. No
 * `knownIssue` marker covers those.
 */
interface Problem {
	key?: string;
	observed?: unknown;
	message: string;
}

/** An action started with `pending` and not awaited yet. */
interface PendingAction {
	handle: number;
	/** The `do` of the step that started it, for the report. */
	action: string;
}

interface Run {
	scenario: AnyScenario;
	connect: DriverFactory;
	init: DriverInit;
	driver: WizardDriver;
	pending: Map<string, PendingAction>;
	timeoutMs: number;
	stableMs: number;
}

/**
 * Runs one walkthrough against a freshly created driver and reports the
 * outcome without throwing.
 *
 * Every step makes its gesture, compares how the action ended with
 * `refused` / `dropped`, then waits until the wizard is idle (or as busy as
 * `expect.busy` says) and `expect` holds. A wizard that does not get there
 * before the timeout fails the step. The run stops at the first failing step.
 */
export async function runWalkthrough(
	scenario: AnyScenario,
	walkthrough: AnyWalkthrough,
	connect: DriverFactory,
	options: RunWalkthroughOptions = {},
): Promise<WalkthroughResult> {
	const fixture = scenario.createFixture?.(walkthrough.options);
	const init: DriverInit = {
		scenario,
		createOptions: walkthrough.options,
		fixture,
	};

	let run: Run | undefined;
	try {
		run = {
			scenario,
			connect,
			init,
			driver: await connect(init),
			pending: new Map(),
			timeoutMs: options.timeoutMs ?? 1000,
			stableMs: options.stableMs ?? 15,
		};
		if (runnerEnvironment(run.driver.runner) !== run.driver.environment) {
			throw new Error(
				`the driver says it is the runner "${run.driver.runner}" in the ${run.driver.environment} environment: that runner is the ${runnerEnvironment(run.driver.runner)} environment`,
			);
		}
		const result: WalkthroughResult = {
			scenarioId: scenario.id,
			walkthroughId: walkthrough.id,
			environment: run.driver.environment,
			runner: run.driver.runner,
			passed: true,
			knownIssues: [],
			message: "",
		};
		const fail = (stepIndex: number, problems: string[]): void => {
			result.passed = false;
			result.failure = {
				stepIndex,
				step: walkthrough.steps[stepIndex] as AnyStep,
				problems,
			};
		};

		// The wizard starts working the moment it is built: the initial step is
		// entered asynchronously. Nothing is done to it before that has ended,
		// unless the first step says it wants to look at exactly that.
		const first = walkthrough.steps[0];
		if (first && first.expect?.busy === undefined) {
			const problems = await quiesce(run, [], undefined, run.timeoutMs);
			if (problems.length > 0) {
				fail(0, [
					"the wizard did not become idle after it was mounted",
					...problems.map((problem) => problem.message),
				]);
			}
		}

		for (const [stepIndex, step] of walkthrough.steps.entries()) {
			if (!result.passed) {
				break;
			}
			const verdict = await runStep(run, step);
			if (verdict.knownIssue) {
				result.knownIssues.push({
					stepIndex,
					step,
					problems: verdict.problems,
					note: verdict.knownIssue.finding,
				});
				if (verdict.knownIssue.stops) {
					// The bug leaves this runner in a state the rest of the
					// walkthrough is not written for.
					result.stoppedAt = stepIndex;
					result.skipped = walkthrough.steps
						.map((_step, index) => index)
						.slice(stepIndex + 1);
					break;
				}
			} else if (verdict.problems.length > 0) {
				fail(stepIndex, verdict.problems);
			}
		}

		if (
			result.passed &&
			result.stoppedAt === undefined &&
			run.pending.size > 0
		) {
			fail(walkthrough.steps.length - 1, [
				`the walkthrough ended while ${names(run.pending.keys())} was still pending: collect every action started with "pending" with { do: "await", pending: "<name>" }`,
			]);
		}

		// A gate that is held or released and that no mock ever waits at or
		// passes is a misspelling: the overlap the walkthrough meant to stage
		// was a serial run.
		const unreached =
			result.passed && result.stoppedAt === undefined
				? (fixture?.gates?.unreached?.() ?? [])
				: [];
		if (unreached.length > 0) {
			fail(walkthrough.steps.length - 1, [
				`the walkthrough holds or releases ${unreached.length === 1 ? "a gate" : "gates"} that no mock of the scenario ever reached with gates.pass(): ${names(unreached)}. A gate nobody passes holds nothing back: check the spelling against the mocks, or remove the hold`,
			]);
		}

		result.message = formatReport(result, walkthrough);
		return result;
	} finally {
		try {
			await run?.driver.dispose();
		} finally {
			await fixture?.dispose?.();
		}
	}
}

/**
 * Runs a walkthrough and throws a `WalkthroughError` when it fails. The
 * message names the scenario, the walkthrough, the step and every mismatch,
 * so it reads well as a test failure in any test runner.
 */
export async function assertWalkthrough(
	scenario: AnyScenario,
	walkthrough: AnyWalkthrough,
	connect: DriverFactory,
	options?: RunWalkthroughOptions,
): Promise<WalkthroughResult> {
	const result = await runWalkthrough(scenario, walkthrough, connect, options);
	if (!result.passed) {
		throw new WalkthroughError(result);
	}
	return result;
}

interface StepVerdict {
	/** Empty when the step passed. */
	problems: string[];
	/** Set when the step failed exactly as this `knownIssue` announces. */
	knownIssue?: KnownIssue;
}

async function runStep(run: Run, step: AnyStep): Promise<StepVerdict> {
	const runner = run.driver.runner;
	const markers = markersOf(step).filter((candidate) =>
		markerApplies(candidate, runner),
	);
	if (markers.length > 1) {
		// Two announcements for one run: neither could be held to "exactly".
		return {
			problems: [
				`${markers.length} knownIssue markers of this step apply in the runner "${runner}" (${markers.map((marker) => `"${marker.finding}"`).join(", ")}): their scopes must not overlap`,
			],
		};
	}
	const marker = markers[0];

	const problems = await act(run, step);
	const broken = problems.some((problem) => problem.key === undefined);
	let settling: Settling | undefined;

	if (!broken) {
		// What must be running when the expectation is looked at.
		let busy: string[] | undefined = step.expect?.busy;
		if (busy === undefined && run.pending.size === 0) {
			busy = [];
		}
		if (busy === undefined && step.expect) {
			problems.push({
				message: `${names(run.pending.keys())} ${run.pending.size === 1 ? "is" : "are"} still pending: an expectation that is checked meanwhile must say what is running in "busy"`,
			});
		} else if (busy !== undefined) {
			// After a wrong ending the state will not converge: read it once for
			// the report. A marked step still waits, so that everything the
			// marker does not announce gets the time to become right.
			const patience = problems.length > 0 && !marker ? 0 : run.timeoutMs;
			const acted = [...problems];
			if (marker) {
				settling = {
					announced: (found) => announces(marker, [...acted, ...found]),
					stableMs: run.stableMs,
					lapsed: false,
				};
			}
			problems.push(
				...(await quiesce(run, busy, step.expect, patience, settling)),
			);
		}
	}

	const messages = problems.map((problem) => problem.message);
	if (!marker) {
		return { problems: messages };
	}
	// The announced values were read, and then they were gone: a state the
	// wizard passed through, not the one it settled in.
	const passing = settling?.lapsed
		? [
				`the mismatch the marker announces, ${format(marker.observed)}, was read and did not last: a marker certifies the state the wizard settles in, not one it passes through`,
			]
		: [];
	if (problems.length === 0) {
		return {
			problems: [
				`this step is marked knownIssue ("${marker.finding}") but it passed: the issue no longer reproduces, remove the marker`,
				...passing,
			],
		};
	}
	if (announces(marker, problems)) {
		return { problems: messages, knownIssue: marker };
	}
	return {
		problems: [
			...messages,
			`this step is marked knownIssue ("${marker.finding}"), which announces exactly ${format(marker.observed)}: it failed in another way`,
			...passing,
		],
	};
}

/** How the poll of a marked step decides that the announced mismatch has settled. */
interface Settling {
	/** Whether what was read is exactly what the marker announces. */
	announced: (found: Problem[]) => boolean;
	stableMs: number;
	/** Set by the poll: the announced mismatch was read and then was gone. */
	lapsed: boolean;
}

/**
 * Whether the problems are exactly the mismatches the marker announces:
 * the same assertions, each with the announced observation, and nothing
 * else.
 */
function announces(marker: KnownIssue, problems: Problem[]): boolean {
	const announced = Object.entries(marker.observed);
	return (
		problems.length === announced.length &&
		announced.every(([key, observed]) =>
			problems.some(
				(problem) =>
					problem.key === key && deepEqual(problem.observed, observed),
			),
		)
	);
}

/** Performs the action of a step and judges how it ended. */
async function act(run: Run, step: AnyStep): Promise<Problem[]> {
	if (step.do === undefined) {
		return [];
	}
	try {
		switch (step.do) {
			case "release":
			case "hold": {
				const gates = run.init.fixture?.gates;
				if (!gates) {
					throw new Error(
						`scenario "${run.scenario.id}" has no gates: its createFixture() must return a fixture with "gates"`,
					);
				}
				gates[step.do](step.gate);
				return [];
			}
			case "remount": {
				// A reload: whatever was pending is gone with the old page, and
				// with it the outcome of a click. The step says which ones it
				// means to lose, so that none is lost by accident.
				const abandons = step.abandons ?? [];
				const kept = [...run.pending.keys()].filter(
					(name) => !abandons.includes(name),
				);
				const unknown = abandons.filter((name) => !run.pending.has(name));
				if (kept.length > 0) {
					throw new Error(
						`the remount would drop ${names(kept)}, still pending, and its outcome with it: collect it first with { do: "await", pending: "<name>" }, or name it in "abandons"`,
					);
				}
				if (unknown.length > 0) {
					throw new Error(
						`the remount abandons ${names(unknown)}, and no action is pending under that name`,
					);
				}
				run.pending.clear();
				await run.driver.dispose();
				run.driver = await run.connect(run.init);
				return [];
			}
			case "await": {
				const started = run.pending.get(step.pending);
				if (!started) {
					throw new Error(
						`no action is pending under the name "${step.pending}"`,
					);
				}
				const outcome = await run.driver.settle(started.handle);
				run.pending.delete(step.pending);
				return judge(run, step, started.action, outcome);
			}
			default: {
				const name = "pending" in step ? step.pending : undefined;
				if (name !== undefined && run.pending.has(name)) {
					throw new Error(
						`an action is already pending under the name "${name}"`,
					);
				}
				const handle = await run.driver.start(step as DriverAction);
				if (name !== undefined) {
					run.pending.set(name, { handle, action: step.do });
					return [];
				}
				return judge(run, step, step.do, await run.driver.settle(handle));
			}
		}
	} catch (error) {
		return [
			{
				message: `the driver could not perform "${step.do}": ${describe(error)}`,
			},
		];
	}
}

function judge(
	run: Run,
	step: AnyStep,
	action: string,
	outcome: ActionOutcome,
): Problem[] {
	const refused = "refused" in step && step.refused === true;
	const dropped = "dropped" in step && step.dropped === true;
	// A dropped move is the one ending that differs between the two: the
	// machine resolves (with an outcome other than "done"), a binding must
	// resolve false.
	const expectRefusal =
		refused || (dropped && run.driver.environment === "dom");

	// Headless, the machine says what became of a navigation or a submit.
	if (outcome.ok && !expectRefusal && outcome.outcome !== undefined) {
		if (dropped && outcome.outcome === "done") {
			return [
				{
					key: "result",
					observed: "ok",
					message: `expected "${action}" to be dropped, but the machine resolved "done": the move was made`,
				},
			];
		}
		if (!dropped && outcome.outcome !== "done") {
			return [
				{
					key: "result",
					observed: "dropped",
					message: `expected "${action}" to go through, but the machine resolved "${outcome.outcome}": the move was not made`,
				},
			];
		}
	}

	if (outcome.ok && expectRefusal) {
		return [
			{
				key: "result",
				observed: "ok",
				message: dropped
					? `expected "${action}" to be reported as a move that was not made, but it went through`
					: `expected "${action}" to be refused, but it went through`,
			},
		];
	}
	if (!outcome.ok && !expectRefusal) {
		return [
			{
				key: "result",
				observed: "refused",
				message: `expected "${action}" to go through, but it was refused: ${outcome.reason}`,
			},
		];
	}
	return [];
}

/**
 * Polls the driver until the wizard is as busy as `busy` says and the
 * expectation holds, or the timeout expires. Returns what is still wrong.
 *
 * With `settling` (a marked step) the poll also ends when the mismatch the
 * marker announces has settled: read on every read of a window of
 * `stableMs`, at least `STABLE_READS` times. The first read that shows it
 * proves nothing, a wizard may be on its way through that state. The window
 * is finished even when the timeout expires inside it.
 */
async function quiesce(
	run: Run,
	busy: string[],
	expectation: AnyExpectation | undefined,
	timeoutMs: number,
	settling?: Settling,
): Promise<Problem[]> {
	const deadline = Date.now() + timeoutMs;
	// The reads in a row that showed the announced mismatch, and since when.
	let since: number | undefined;
	let reads = 0;
	for (;;) {
		let problems: Problem[];
		try {
			const observed = await run.driver.read();
			const observation = run.init.fixture?.observe?.();
			if (observation) {
				observed.fixture = observation;
			}
			problems = [
				...checkBusy(busy, observed, run.pending),
				...(expectation ? checkExpectation(expectation, observed) : []),
			];
		} catch (error) {
			problems = [
				{ message: `the driver could not read the state: ${describe(error)}` },
			];
		}
		const now = Date.now();
		if (problems.length > 0 && settling?.announced(problems)) {
			since ??= now;
			reads += 1;
			if (
				settling.stableMs <= 0 ||
				(now - since >= settling.stableMs && reads >= STABLE_READS)
			) {
				return problems;
			}
		} else {
			if (since !== undefined && settling) {
				settling.lapsed = true;
			}
			since = undefined;
			reads = 0;
			if (problems.length === 0 || now >= deadline) {
				return problems;
			}
		}
		await run.driver.idle();
	}
}

/**
 * What is running, compared with what the step says must be running. Three
 * things, each a problem of its own, so that a marker for one cannot excuse
 * another:
 *
 * - `busy`: the names of the pending actions that have not settled plus the
 *   scenario code in flight, against the list the step states;
 * - `flags`: the library's busy flags that are on although nothing is
 *   supposed to run;
 * - an action that has not settled and that the walkthrough did not start
 *   with `pending`. That is never something a wizard does: the harness lost
 *   track of an action, and no marker covers it.
 */
function checkBusy(
	expected: string[],
	observed: ObservedState,
	pending: Map<string, PendingAction>,
): Problem[] {
	const named = new Set<number>();
	const running: string[] = [];
	for (const [name, started] of pending) {
		named.add(started.handle);
		if (observed.unsettled.includes(started.handle)) {
			running.push(name);
		}
	}
	const others = observed.unsettled.filter((handle) => !named.has(handle));
	const actual = [...running, ...observed.work].sort();
	const wanted = [...expected].sort();

	const problems: Problem[] = [];
	if (!deepEqual(wanted, actual)) {
		problems.push({
			key: "busy",
			observed: actual,
			message: `busy: expected ${format(wanted)}, got ${format(actual)}`,
		});
	}
	if (wanted.length === 0 && observed.flags.length > 0) {
		const flags = [...observed.flags].sort();
		problems.push({
			key: "flags",
			observed: flags,
			message: `flags: expected [], got ${format(flags)}: nothing is supposed to run and these busy flags of the library are on`,
		});
	}
	if (others.length > 0) {
		problems.push({
			message: `${others.length} action(s) the walkthrough did not start with "pending" have not settled (handle ${others.join(", ")}): the harness lost track of an action`,
		});
	}
	return problems;
}

/**
 * Compares an expectation with an observed state. Returns one line per
 * mismatch; an empty list means the expectation holds.
 */
export function diffExpectation(
	expectation: AnyExpectation,
	observed: ObservedState,
): string[] {
	return checkExpectation(expectation, observed).map(
		(problem) => problem.message,
	);
}

function checkExpectation(
	expectation: AnyExpectation,
	observed: ObservedState,
): Problem[] {
	const problems: Problem[] = [];
	// Assertions that could be checked here. `busy` is checked by the caller.
	let applicable = expectation.busy === undefined ? 0 : 1;
	const check = (
		key: string,
		expected: unknown,
		actual: unknown,
		label = key,
	): void => {
		applicable += 1;
		if (!deepEqual(expected, actual)) {
			problems.push({
				key,
				observed: actual,
				message: `${label}: expected ${format(expected)}, got ${format(actual)}`,
			});
		}
	};

	if (expectation.step !== undefined) {
		check("step", expectation.step, observed.step);
	}
	if (expectation.completed !== undefined) {
		check("completed", expectation.completed, observed.completed);
	}
	if (expectation.isLastStep !== undefined) {
		check("isLastStep", expectation.isLastStep, observed.isLastStep);
	}
	if (expectation.isValid !== undefined) {
		check("isValid", expectation.isValid, observed.isValid);
	}
	if (expectation.progress !== undefined) {
		check("progress", expectation.progress, observed.progress);
	}
	if (expectation.banner !== undefined) {
		check("banner", expectation.banner, observed.banner);
	}
	if (expectation.isLoadingStep !== undefined) {
		check("isLoadingStep", expectation.isLoadingStep, observed.isLoadingStep);
	}
	if (expectation.isEntering !== undefined) {
		check("isEntering", expectation.isEntering, observed.isEntering);
	}

	if (Array.isArray(expectation.errors)) {
		check(
			"errors",
			[...expectation.errors].sort(),
			Object.keys(observed.errors).sort(),
		);
	} else if (expectation.errors !== undefined) {
		check("errors", expectation.errors, observed.errors);
	}

	for (const [stepId, status] of Object.entries(expectation.statuses ?? {})) {
		check(`statuses.${stepId}`, status, observed.statuses[stepId]);
	}

	for (const [name, value] of Object.entries(expectation.data ?? {})) {
		check(`data.${name}`, value, observed.data[name]);
		// A rendered control must show the value the data holds. A select or a
		// radio group cannot show a value it has no option for.
		if (name in observed.fields) {
			const offered = observed.options[name];
			const shown =
				offered !== undefined && !offered.includes(value as string)
					? ""
					: value;
			check(
				`field.${name}`,
				shown,
				observed.fields[name],
				`field "${name}" shows`,
			);
		}
	}

	if (expectation.visibleFields !== undefined) {
		check(
			"visibleFields",
			expectation.visibleFields,
			Object.keys(observed.fields),
		);
	}

	for (const [name, values] of Object.entries(expectation.options ?? {})) {
		check(`options.${name}`, values, observed.options[name]);
	}

	if (expectation.summary === null) {
		check("summary", null, observed.summary);
	} else if (expectation.summary !== undefined) {
		if (observed.summary === null) {
			check("summary", expectation.summary, null);
		} else {
			const summary: Record<string, unknown> = { ...observed.summary };
			for (const [key, value] of Object.entries(expectation.summary)) {
				check(`summary.${key}`, value, summary[key]);
			}
		}
	}

	if (expectation.fixture !== undefined) {
		if (observed.fixture === undefined) {
			problems.push({
				message:
					'the expectation checks "fixture", but the scenario\'s fixture has no observe()',
			});
			applicable += 1;
		} else {
			for (const [key, value] of Object.entries(expectation.fixture)) {
				check(`fixture.${key}`, value, observed.fixture[key]);
			}
		}
	}

	// Headless-only observations.
	const headless = observed.headless;
	if (headless) {
		if (expectation.history !== undefined) {
			check("history", expectation.history, headless.history);
		}
		if (expectation.visited !== undefined) {
			check("visited", expectation.visited, headless.visited);
		}
		if (expectation.events !== undefined) {
			check("events", expectation.events, headless.events);
		}
		if (expectation.isBusy !== undefined) {
			check("isBusy", expectation.isBusy, headless.isBusy);
		}
	}

	// Runner-only observations: what the binding derives.
	const runner = observed.runner;
	if (runner) {
		const loading: Record<string, unknown> = { ...runner.loading };
		for (const [flag, value] of Object.entries(expectation.loading ?? {})) {
			check(`loading.${flag}`, value, loading[flag]);
		}
		const navigation: Record<string, unknown> = { ...runner.navigation };
		for (const [flag, value] of Object.entries(expectation.navigation ?? {})) {
			check(`navigation.${flag}`, value, navigation[flag]);
		}
	}

	if (applicable === 0) {
		// A step that states only what the other environment can see would
		// pass here having checked nothing.
		problems.push({
			message: `the expectation ${format(expectation)} checks nothing in the ${headless ? "machine" : "dom"} environment: state something both environments can see, or restrict the walkthrough with "environments"`,
		});
	}

	return problems;
}

function names(values: Iterable<string>): string {
	return [...values].map((value) => `"${value}"`).join(", ");
}

function describe(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function formatReport(
	result: WalkthroughResult,
	walkthrough: AnyWalkthrough,
): string {
	const lines: string[] = [];
	const total = walkthrough.steps.length;
	const describeStep = (entry: WalkthroughFailure): string[] => [
		`  step ${entry.stepIndex + 1} of ${total} (index ${entry.stepIndex}): ${format(withoutExpect(entry.step))}`,
		...entry.problems.map((problem) => `    - ${problem}`),
	];

	if (result.failure) {
		lines.push(
			`Scenario "${result.scenarioId}", walkthrough "${result.walkthroughId}" (${walkthrough.title}) failed in the ${result.environment} environment${result.runner === result.environment ? "" : ` (runner "${result.runner}")`}:`,
			...describeStep(result.failure),
		);
	}
	if (result.knownIssues.length > 0) {
		lines.push(
			`Scenario "${result.scenarioId}", walkthrough "${result.walkthroughId}": known issues, failing as announced:`,
		);
		for (const issue of result.knownIssues) {
			lines.push(`  ${issue.note}`, ...describeStep(issue));
		}
		if (result.stoppedAt !== undefined) {
			const skipped = result.skipped ?? [];
			lines.push(
				`  the walkthrough ends at step ${result.stoppedAt + 1} of ${total} in the runner "${result.runner}": the marker of that step says the rest cannot run with this bug. Not run here: ${skipped.length} step(s), index ${skipped[0]} to ${skipped[skipped.length - 1]}`,
			);
		}
	}
	return lines.join("\n");
}

/** The action part of a step, for the report (the diff shows the rest). */
function withoutExpect(step: AnyStep): Record<string, unknown> {
	const { expect: _expect, knownIssue: _knownIssue, ...action } = step;
	return "do" in action && action.do !== undefined
		? action
		: { do: "(check only)" };
}
