import {
	type StepGuard,
	type WizardDefinition,
	WizardMachine,
	type WizardState,
	WizardStepLoadError,
} from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import type { ScenarioInstance } from "../src";
import { fiftySteps } from "../src/scenarios/scale/fifty-steps";
import { loadError } from "../src/scenarios/scale/fifty-steps/chunks";
import {
	createFiftyStepsFixture,
	type FiftyStepsFixture,
} from "../src/scenarios/scale/fifty-steps/fixture";
import {
	completeAnswers,
	LAZY_IDS,
	QUESTION_IDS,
} from "../src/scenarios/scale/fifty-steps/questions";
import type {
	FiftyStepsOptions,
	QuestionnaireData,
} from "../src/scenarios/scale/fifty-steps/types";

// Dedicated tests of the "fifty-steps" scenario.
//
// What fifty steps cost. A walkthrough has no clock and may not count how
// often a guard is called, so the performance of the catalog's largest wizard
// is measured here, on a `WizardMachine`, in two ways:
//
// - counts, which are exact and never flaky: loader calls, guard calls and
//   state notifications per navigation;
// - wall-clock time against budgets that are two orders of magnitude above
//   what the work takes on a laptop, so they only catch a change of
//   complexity class (or a runaway loop), not a slow CI machine.
//
// And what a walkthrough cannot see of a preload that is still in flight
// when a navigation needs its chunk: how often the wizard notifies, and what
// `machine.preloadStep()` itself answers (a driver's preload never fails, as
// in the bindings). The rest is in the walkthroughs
// "preload-joined-by-navigation", "preload-and-navigation-fail-together" and
// "navigation-joined-by-preload".

const STEPS = QUESTION_IDS.length;

/** Generous on purpose: see the comment at the top. */
const BUDGET_MS = {
	/** Building the definition, the fields, the fixture: 100 times. */
	create100: 2000,
	/** Constructing the machine and entering the first step. */
	construct: 500,
	/** Walking all fifty steps, 45 chunk loads included. */
	walk: 3000,
	/** The same walk on a machine whose chunks are all loaded. */
	walkAgain: 2000,
	/** validateAll over fifty steps, 45 chunk loads included. */
	validateAll: 2000,
	/** 10 000 snapshot reads. */
	snapshots: 2000,
	/** 1000 serialize() + restore() round trips. */
	roundTrips: 3000,
};

const now = (): number => performance.now();

async function timed<R>(work: () => R | Promise<R>): Promise<[R, number]> {
	const start = now();
	const result = await work();
	return [result, now() - start];
}

const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

interface Harness {
	machine: WizardMachine<QuestionnaireData>;
	fixture: FiftyStepsFixture;
	definition: WizardDefinition<QuestionnaireData>;
	/** How often an `enabled` guard of the definition was called. */
	guardCalls: () => number;
	/** `onStateChange` notifications since the last call of `drain()`. */
	drain: () => WizardState<QuestionnaireData>[];
	errors: Error[];
}

/** A machine on the scenario, with its guards counted. */
function build(
	initialData?: QuestionnaireData,
	options: FiftyStepsOptions = {},
): Harness {
	const fixture = createFiftyStepsFixture(options);
	const instance = fiftySteps.create(
		options,
		fixture,
	) as unknown as ScenarioInstance<QuestionnaireData>;
	let calls = 0;
	const steps = Object.fromEntries(
		Object.entries(instance.definition.steps).map(([id, step]) => {
			const guard = step.enabled;
			if (typeof guard !== "function") {
				return [id, step];
			}
			const counted: StepGuard<QuestionnaireData> = (data, ctx) => {
				calls += 1;
				return guard(data, ctx);
			};
			return [id, { ...step, enabled: counted }];
		}),
	);
	const definition = { ...instance.definition, steps };
	let emitted: WizardState<QuestionnaireData>[] = [];
	const errors: Error[] = [];
	const machine = new WizardMachine<QuestionnaireData>(
		definition,
		instance.context ?? {},
		initialData ?? instance.initialData,
		{
			onStateChange: (state) => emitted.push(state),
			onError: (error) => errors.push(error),
		},
	);
	return {
		machine,
		fixture,
		definition,
		guardCalls: () => calls,
		drain: () => {
			const seen = emitted;
			emitted = [];
			return seen;
		},
		errors,
	};
}

describe("fifty-steps: what the wizard does, counted", () => {
	it("builds fifty steps without fetching a chunk", async () => {
		const { machine, fixture, definition } = build();
		await tick();

		expect(Object.keys(definition.steps)).toHaveLength(STEPS);
		expect(LAZY_IDS).toHaveLength(45);
		expect(fixture.loads).toEqual({});
		expect(machine.snapshot.progress).toMatchObject({
			totalSteps: 50,
			// Four steps are behind the personal data guard.
			enabledSteps: 46,
			completedSteps: 0,
			percentage: 0,
		});
		await machine.destroy();
	});

	it("fetches each chunk once in a full walk, and none in a second walk", async () => {
		const { machine, fixture, errors } = build(completeAnswers());
		await tick();

		for (let step = 1; step < STEPS; step++) {
			await machine.goNext();
		}
		expect(machine.snapshot.currentStepId).toBe("q50");
		expect(fixture.loads).toEqual(
			Object.fromEntries(LAZY_IDS.map((id) => [id, 1])),
		);

		// Back to the start and through again: every chunk is cached.
		machine.reset();
		await tick();
		for (let step = 1; step < STEPS; step++) {
			await machine.goNext();
		}
		await machine.submit();

		expect(machine.snapshot.isCompleted).toBe(true);
		expect(machine.snapshot.progress.percentage).toBe(100);
		expect(Object.values(fixture.loads).every((count) => count === 1)).toBe(
			true,
		);
		expect(fixture.submitted).toHaveLength(1);
		expect(errors).toEqual([]);
		await machine.destroy();
	});

	it("notifies a fixed number of times per navigation, however long the wizard", async () => {
		const { machine, drain } = build(completeAnswers());
		await tick();
		drain();

		const perMove: number[] = [];
		for (let step = 1; step < STEPS; step++) {
			await machine.goNext();
			perMove.push(drain().length);
		}

		// q01 → q02, a lazy step that is entered for the first time: the
		// validation of q01, the spinner on, the spinner off, the move.
		expect(perMove[0]).toBe(4);
		// q10 → q11, a step without a chunk: the validation and the move.
		expect(perMove[9]).toBe(2);
		// Nothing grows with the position in the wizard.
		expect(Math.max(...perMove)).toBe(4);
		expect(new Set(perMove)).toEqual(new Set([2, 4]));

		// A second visit of a lazy step is as cheap as an eager one.
		await machine.goPrevious();
		drain();
		await machine.goNext();
		expect(drain()).toHaveLength(2);
		await machine.destroy();
	});

	it("evaluates the guards a bounded number of times per navigation", async () => {
		const { machine, guardCalls } = build(completeAnswers());
		await tick();
		// Reading the snapshot is not free either, so it is part of the count:
		// one read per move, as a binding does.
		const before = guardCalls();
		for (let step = 1; step < STEPS; step++) {
			await machine.goNext();
			void machine.snapshot;
		}
		const perMove = (guardCalls() - before) / (STEPS - 1);

		// Four steps have a guard. A move evaluates each of them once to
		// refresh the statuses, plus the guard of the step it goes to: 4.2 per
		// move on average. Ten per move would mean that something evaluates
		// the whole list more than twice.
		expect(perMove).toBeGreaterThan(0);
		expect(perMove).toBeLessThan(10);
		await machine.destroy();
	});

	it("keeps the progress object until the state changes", async () => {
		const { machine } = build(completeAnswers());
		await tick();

		const first = machine.snapshot;
		const second = machine.snapshot;
		// A snapshot is a new frozen object, its progress is cached.
		expect(second).not.toBe(first);
		expect(second.progress).toBe(first.progress);
		expect(Object.isFrozen(first.progress)).toBe(true);

		await machine.goNext();
		expect(machine.snapshot.progress).not.toBe(first.progress);
		expect(machine.snapshot.progress.completedSteps).toBe(1);
		await machine.destroy();
	});

	it("validates all fifty steps with one request per chunk", async () => {
		const { machine, fixture, drain, errors } = build(completeAnswers());
		await tick();
		drain();

		const summary = await machine.validateAll();

		expect(summary.valid).toBe(true);
		expect(summary.steps.map((step) => step.stepId)).toEqual(QUESTION_IDS);
		expect(fixture.loads).toEqual(
			Object.fromEntries(LAZY_IDS.map((id) => [id, 1])),
		);
		// A dry run: nothing is notified, nothing is reported.
		expect(drain()).toEqual([]);
		expect(errors).toEqual([]);

		// The second run finds every chunk in the cache.
		await machine.validateAll();
		expect(Object.values(fixture.loads).every((count) => count === 1)).toBe(
			true,
		);
		await machine.destroy();
	});
});

describe("fifty-steps: a preload that is still in flight", () => {
	it("notifies nobody for the preload, and four times for the navigation that joins it", async () => {
		const { machine, fixture, drain, errors } = build(completeAnswers(), {
			hold: ["load:q02"],
		});
		await tick();
		drain();

		const preloading = machine.preloadStep("q02");
		await tick();
		// Background work: no flag, no notification, the wizard is free.
		expect(machine.snapshot.isLoadingStep).toBe(false);
		expect(machine.isBusy).toBe(false);
		expect(drain()).toEqual([]);

		const moving = machine.goNext();
		await tick();
		// The navigation needs the same chunk in the foreground.
		expect(machine.snapshot.isLoadingStep).toBe(true);
		expect(machine.snapshot.currentStepId).toBe("q01");
		expect(machine.isBusy).toBe(true);
		expect(fixture.loads).toEqual({ q02: 1 });

		fixture.gates.release("load:q02");
		await Promise.all([preloading, moving]);

		expect(machine.snapshot.currentStepId).toBe("q02");
		expect(machine.snapshot.isLoadingStep).toBe(false);
		expect(fixture.loads).toEqual({ q02: 1 });
		expect(errors).toEqual([]);
		// The validation of q01, the spinner on, the spinner off, the move.
		expect(drain().map((state) => state.isLoadingStep)).toEqual([
			false,
			true,
			false,
			false,
		]);
		await machine.destroy();
	});

	it("rejects the preload with the error object the navigation reports", async () => {
		const { machine, fixture, errors } = build(completeAnswers(), {
			hold: ["load:q02"],
			failLoads: { q02: 1 },
		});
		await tick();

		const preloading = machine.preloadStep("q02");
		const moving = machine.goNext();
		// Neither rejection may go unhandled while the other is awaited.
		const outcomes = Promise.allSettled([preloading, moving]);
		await tick();
		fixture.gates.release("load:q02");
		const [preloaded, moved] = await outcomes;

		expect(preloaded.status).toBe("rejected");
		expect(moved.status).toBe("rejected");
		const failure = (moved as PromiseRejectedResult).reason;
		expect(failure).toBeInstanceOf(WizardStepLoadError);
		expect((failure as Error).message).toBe(loadError("q02"));
		// One attempt, one error object, one report.
		expect((preloaded as PromiseRejectedResult).reason).toBe(failure);
		expect(errors).toEqual([failure]);
		expect(fixture.loads).toEqual({ q02: 1 });
		expect(machine.snapshot.currentStepId).toBe("q01");
		expect(machine.snapshot.isLoadingStep).toBe(false);
		expect(machine.isBusy).toBe(false);

		// The failure is not cached: the next attempt asks again.
		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("q02");
		expect(fixture.loads).toEqual({ q02: 2 });
		await machine.destroy();
	});
});

// `process` is read through `globalThis`: this package has no Node types.
const onCI = Boolean(
	(globalThis as { process?: { env?: { CI?: string } } }).process?.env?.CI,
);

describe("fifty-steps: what the wizard costs, timed", () => {
	it("stays within the budgets", async () => {
		const [, create100] = await timed(() => {
			for (let run = 0; run < 100; run++) {
				fiftySteps.create();
			}
		});

		const [harness, construct] = await timed(async () => {
			const built = build(completeAnswers());
			await tick();
			return built;
		});
		const { machine } = harness;

		const [, walk] = await timed(async () => {
			for (let step = 1; step < STEPS; step++) {
				await machine.goNext();
			}
		});
		expect(machine.snapshot.currentStepId).toBe("q50");

		machine.reset();
		await tick();
		const [, walkAgain] = await timed(async () => {
			for (let step = 1; step < STEPS; step++) {
				await machine.goNext();
			}
		});

		const fresh = build(completeAnswers());
		await tick();
		const [summary, validateAll] = await timed(() =>
			fresh.machine.validateAll(),
		);
		expect(summary.valid).toBe(true);

		const [, snapshots] = await timed(() => {
			let percentage = 0;
			for (let read = 0; read < 10_000; read++) {
				percentage += machine.snapshot.progress.percentage;
			}
			return percentage;
		});

		const [, roundTrips] = await timed(() => {
			for (let trip = 0; trip < 1000; trip++) {
				machine.restore(machine.serialize());
			}
		});
		// restore() validates the restored step in the background.
		await tick();
		expect(machine.snapshot.currentStepId).toBe("q50");

		const measured = {
			create100,
			construct,
			walk,
			walkAgain,
			validateAll,
			snapshots,
			roundTrips,
		};
		for (const [what, budget] of Object.entries(BUDGET_MS)) {
			expect(
				measured[what as keyof typeof BUDGET_MS],
				`${what} took too long (ms)`,
			).toBeLessThan(budget);
		}
		await machine.destroy();
		await fresh.machine.destroy();
	});

	// Not on CI: the suites run there side by side with coverage on, and the
	// ratio of two wall-clock times went past its bound in one run of three
	// (664 against 600) with nothing changed. The counts above (notifications
	// and guard calls per navigation) and the budgets hold there; this
	// comparison is for a quiet machine.
	it.skipIf(onCI)(
		"walks ten times as many steps in far less than a hundred times as long",
		async () => {
			// The same kind of wizard at two sizes: linear, one validator per step,
			// a guard on every tenth step. The best of five runs each, so that a
			// busy machine does not decide the result.
			const best = async (steps: number): Promise<number> => {
				let fastest = Number.POSITIVE_INFINITY;
				for (let run = 0; run < 5; run++) {
					const machine = new WizardMachine(linear(steps), {}, { answer: "x" });
					await tick();
					const [, elapsed] = await timed(async () => {
						for (let step = 1; step < steps; step++) {
							await machine.goNext();
						}
					});
					expect(machine.snapshot.currentStepId).toBe(`s${steps}`);
					fastest = Math.min(fastest, elapsed);
					await machine.destroy();
				}
				return fastest;
			};

			const fifty = await best(50);
			const fiveHundred = await best(500);

			// Every move copies the status map and reads the progress, so one move
			// costs time in proportion to the number of steps and a whole walk
			// grows with its square: ten times the steps, about a hundred times
			// the work (measured: 60 to 90 times). A cubic walk would be a
			// thousand times. The short walk takes a fraction of a millisecond,
			// so it is counted as half a millisecond at least.
			expect(fiveHundred / Math.max(fifty, 0.5)).toBeLessThan(600);
			// And in absolute terms: 500 moves through 500 steps.
			expect(fiveHundred).toBeLessThan(5000);
		},
	);
});

type Answer = { answer: string };

/** `s1 → s2 → … → s<count>`, every step validated, every tenth guarded. */
function linear(count: number): WizardDefinition<Answer> {
	const steps: WizardDefinition<Answer>["steps"] = {};
	for (let number = 1; number <= count; number++) {
		const id = `s${number}`;
		steps[id] = {
			id,
			...(number < count
				? { next: { type: "static", to: `s${number + 1}` } }
				: {}),
			...(number % 10 === 0 ? { enabled: (data) => data.answer !== "" } : {}),
			validate: (data) => ({ valid: data.answer !== "" }),
		};
	}
	return { id: `linear-${count}`, initialStepId: "s1", steps };
}
