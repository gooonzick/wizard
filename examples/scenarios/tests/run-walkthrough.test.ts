import { describe, expect, it } from "vitest";
import {
	type AnyScenario,
	getScenario,
	type ObservedState,
	type WizardDriver,
} from "../src";
import {
	assertWalkthrough,
	asyncProbeScenario,
	createMachineDriver,
	type DriverInit,
	diffExpectation,
	expectKnownMismatch,
	probeScenario,
	runWalkthrough,
	WalkthroughError,
} from "../src/testing";

type AnyWalkthrough = AnyScenario["walkthroughs"][number];
type AnyStep = AnyWalkthrough["steps"][number];
type AnyOptions = AnyWalkthrough["options"];

// A failing expectation is polled until the timeout: keep it short here.
const FAST = { timeoutMs: 20 };

const newsletter = getScenario("newsletter-signup") as AnyScenario;
const checkout = getScenario("checkout") as AnyScenario;

const walkthrough = (
	steps: AnyStep[],
	extra: Partial<AnyWalkthrough> = {},
): AnyWalkthrough => ({
	id: "probe",
	title: "Probe walkthrough",
	steps,
	...extra,
});

const run = (scenario: AnyScenario, steps: AnyStep[], options?: object) =>
	runWalkthrough(
		scenario,
		walkthrough(steps, { options: options as AnyOptions }),
		createMachineDriver,
		FAST,
	);

/** What a driver reports for a wizard that sits idle on `step`. */
const idleState = (step: string): ObservedState => ({
	step,
	completed: false,
	isLastStep: false,
	isValid: true,
	errors: {},
	banner: null,
	progress: 0,
	statuses: {},
	data: {},
	fields: {},
	options: {},
	isLoadingStep: false,
	isEntering: false,
	summary: null,
	work: [],
	unsettled: [],
	flags: [],
});

const toPreferences: AnyStep[] = [
	{ do: "fill", data: { email: "ada@example.com" } },
	{ do: "next" },
];

describe("runWalkthrough fails when the wizard does not do what is expected", () => {
	it("reports a wrong expected step with scenario, walkthrough, step and diff", async () => {
		const result = await run(newsletter, [
			...toPreferences,
			{ do: "next", refused: true, expect: { step: "confirm" } },
		]);

		expect(result.passed).toBe(false);
		expect(result.environment).toBe("machine");
		expect(result.runner).toBe("machine");
		expect(result.failure?.stepIndex).toBe(2);
		expect(result.failure?.problems).toEqual([
			'step: expected "confirm", got "preferences"',
		]);
		expect(result.message).toBe(
			[
				'Scenario "newsletter-signup", walkthrough "probe" (Probe walkthrough) failed in the machine environment:',
				'  step 3 of 3 (index 2): {"do":"next","refused":true}',
				'    - step: expected "confirm", got "preferences"',
			].join("\n"),
		);
	});

	it("stops at the first failing step", async () => {
		const result = await run(newsletter, [
			{ expect: { step: "preferences" } },
			{ do: "fill", data: { email: "ada@example.com" } },
			{ do: "next", expect: { step: "nowhere" } },
		]);

		expect(result.failure?.stepIndex).toBe(0);
	});

	it("fails when a navigation expected to go through is refused", async () => {
		const result = await run(newsletter, [{ do: "next" }]);

		expect(result.passed).toBe(false);
		expect(result.failure?.problems).toEqual([
			'expected "next" to go through, but it was refused: Validation failed',
		]);
	});

	it("fails when a navigation expected to be refused goes through", async () => {
		const result = await run(newsletter, [
			{ do: "fill", data: { email: "ada@example.com" } },
			{ do: "next", refused: true },
		]);

		expect(result.failure?.problems).toEqual([
			'expected "next" to be refused, but it went through',
		]);
	});

	it.each<[string, AnyStep, string]>([
		[
			"completed",
			{ expect: { completed: true } },
			"completed: expected true, got false",
		],
		[
			"isLastStep",
			{ expect: { isLastStep: true } },
			"isLastStep: expected true, got false",
		],
		[
			"isValid",
			{ expect: { isValid: false } },
			"isValid: expected false, got true",
		],
		["progress", { expect: { progress: 50 } }, "progress: expected 50, got 0"],
		[
			"banner",
			{ expect: { banner: "Boom" } },
			'banner: expected "Boom", got null',
		],
		[
			"error keys",
			{ do: "next", refused: true, expect: { errors: ["name"] } },
			'errors: expected ["name"], got ["email"]',
		],
		[
			"no errors",
			{ do: "next", refused: true, expect: { errors: [] } },
			'errors: expected [], got ["email"]',
		],
		[
			"error message",
			{ do: "next", refused: true, expect: { errors: { email: "Required" } } },
			'errors: expected {"email":"Required"}, got {"email":"email is required"}',
		],
		[
			"step status",
			{ expect: { statuses: { preferences: "skipped" } } },
			'statuses.preferences: expected "skipped", got "pristine"',
		],
		[
			"unknown step status",
			{ expect: { statuses: { payment: "pristine" } } },
			'statuses.payment: expected "pristine", got undefined',
		],
		[
			"data",
			{
				do: "fill",
				data: { name: "Ada" },
				expect: { data: { name: "Grace" } },
			},
			'data.name: expected "Grace", got "Ada"',
		],
		[
			"visible fields",
			{ expect: { visibleFields: ["email"] } },
			'visibleFields: expected ["email"], got ["email","name"]',
		],
		[
			"history",
			{ expect: { history: ["email", "preferences"] } },
			'history: expected ["email","preferences"], got ["email"]',
		],
		[
			"visited",
			{ expect: { visited: [] } },
			'visited: expected [], got ["email"]',
		],
		[
			"events",
			{ expect: { events: ["complete"] } },
			'events: expected ["complete"], got ["enter:email"]',
		],
	])("reports a wrong %s", async (_what, step, problem) => {
		const result = await run(newsletter, [step]);

		expect(result.passed).toBe(false);
		expect(result.failure?.problems).toContain(problem);
	});

	it("compares isValid with what the last validation said", async () => {
		// The expectation was accepted and never compared once: a wrong value
		// passed, and a step that stated nothing else was refused.
		const result = await run(newsletter, [
			{ expect: { isValid: true } },
			{ do: "next", refused: true, expect: { isValid: false } },
			{
				do: "fill",
				data: { email: "ada@example.com" },
				expect: { isValid: false },
			},
			{ do: "validate", expect: { isValid: true } },
			{ do: "fill", data: { email: "" } },
			{ do: "validate", expect: { isValid: true } },
		]);

		expect(result.failure?.stepIndex).toBe(5);
		expect(result.failure?.problems).toEqual([
			"isValid: expected true, got false",
		]);
	});

	it("reports every mismatch of a step, not only the first", async () => {
		const result = await run(newsletter, [
			{ expect: { step: "confirm", progress: 100, completed: true } },
		]);

		expect(result.failure?.problems).toHaveLength(3);
	});

	it("fails when the walkthrough fills a field the renderer does not show", async () => {
		const result = await run(checkout, [
			// promoCode is hidden until hasPromoCode is ticked.
			{ do: "fill", data: { promoCode: "WELCOME10" } },
		]);

		expect(result.failure?.problems).toEqual([
			'the driver could not perform "fill": field "promoCode" is not rendered on step "cart": it must be listed in the scenario\'s fields for that step and pass its visibleWhen',
		]);
	});

	it.each<[string, Record<string, unknown>, string]>([
		["a string for a number", { quantity: "2" }, "a finite number or null"],
		["a string for a checkbox", { hasPromoCode: "yes" }, "a boolean"],
	])("fails when the walkthrough fills %s", async (_what, data, expected) => {
		const result = await run(checkout, [{ do: "fill", data }]);

		expect(result.failure?.problems[0]).toContain(`expected ${expected}`);
	});

	it("fails when a date is filled with a day that does not exist", async () => {
		// Headless nothing would object: the machine stores any string. A
		// rendered date input clears this one, so the walkthrough is wrong.
		const result = await run(checkout, [
			{ do: "next" },
			{ do: "fill", data: { shippingMethod: "delivery" } },
			{ do: "next", expect: { step: "delivery-address" } },
			{
				do: "fill",
				data: { deliveryDate: "2026-02-31" },
				expect: { data: { deliveryDate: "2026-02-31" } },
			},
		]);

		expect(result.failure?.stepIndex).toBe(3);
		expect(result.failure?.problems).toEqual([
			'the driver could not perform "fill": cannot fill date field "deliveryDate" with "2026-02-31": expected a calendar date as "YYYY-MM-DD" or ""',
		]);
	});

	it("fails when a radio is filled with a value that is not an option", async () => {
		const result = await run(newsletter, [
			...toPreferences,
			{ do: "fill", data: { frequency: "hourly" } },
		]);

		expect(result.failure?.problems[0]).toContain(
			'cannot fill radio field "frequency" with "hourly"',
		);
	});

	it("waits for an expectation that becomes true later", async () => {
		// A driver whose state changes while the interpreter is polling.
		let reads = 0;
		const lateDriver: WizardDriver = {
			environment: "dom",
			runner: "vanilla",
			start: async () => 1,
			settle: async () => ({ ok: true }),
			read: async () => {
				reads += 1;
				if (reads === 1) {
					throw new Error("not rendered yet");
				}
				return idleState(reads < 4 ? "email" : "preferences");
			},
			idle: async () => {},
			dispose: async () => {},
		};

		const result = await runWalkthrough(
			newsletter,
			walkthrough([{ do: "next", expect: { step: "preferences" } }]),
			() => lateDriver,
		);

		expect(result.passed).toBe(true);
		// One read never succeeded, one found the wizard idle after the mount.
		expect(reads).toBe(4);
	});

	it("reports a state that cannot be read", async () => {
		const brokenDriver: WizardDriver = {
			environment: "dom",
			runner: "vanilla",
			start: async () => 1,
			settle: async () => ({ ok: true }),
			read: async () => {
				throw new Error("no root element");
			},
			idle: async () => {},
			dispose: async () => {},
		};

		const result = await runWalkthrough(
			newsletter,
			walkthrough([{ expect: { step: "email" } }]),
			() => brokenDriver,
			FAST,
		);

		expect(result.failure?.problems).toEqual([
			"the wizard did not become idle after it was mounted",
			"the driver could not read the state: no root element",
		]);
	});

	it("disposes the driver, also after a failure", async () => {
		let disposed = 0;
		const connect = async (init: Parameters<typeof createMachineDriver>[0]) => {
			const driver = await createMachineDriver(init);
			return {
				...driver,
				dispose: async () => {
					disposed += 1;
					await driver.dispose();
				},
			};
		};

		await runWalkthrough(
			newsletter,
			walkthrough([{ expect: { step: "confirm" } }]),
			connect,
			FAST,
		);
		await runWalkthrough(
			newsletter,
			walkthrough([{ expect: { step: "email" } }]),
			connect,
			FAST,
		);

		expect(disposed).toBe(2);
	});
});

describe("assertWalkthrough", () => {
	it("throws a WalkthroughError carrying the report", async () => {
		const failing = walkthrough([{ expect: { step: "confirm" } }]);

		const error = await assertWalkthrough(
			newsletter,
			failing,
			createMachineDriver,
			FAST,
		).then(
			() => undefined,
			(reason: unknown) => reason,
		);

		expect(error).toBeInstanceOf(WalkthroughError);
		expect((error as WalkthroughError).message).toContain(
			'step: expected "confirm", got "email"',
		);
		expect((error as WalkthroughError).result.failure?.stepIndex).toBe(0);
	});

	it("resolves with the result of a passing walkthrough", async () => {
		const result = await assertWalkthrough(
			newsletter,
			walkthrough([{ expect: { step: "email" } }]),
			createMachineDriver,
		);

		expect(result).toMatchObject({
			scenarioId: "newsletter-signup",
			walkthroughId: "probe",
			passed: true,
			knownIssues: [],
			message: "",
		});
	});
});

describe("knownIssue", () => {
	const progressIsZero = {
		finding: "FINDING-0: example",
		observed: { progress: 0 },
	};

	it("tolerates the announced mismatch, reports it and carries on", async () => {
		const result = await run(newsletter, [
			{ expect: { progress: 1, step: "email" }, knownIssue: progressIsZero },
			{ expect: { step: "email" } },
		]);

		expect(result.passed).toBe(true);
		expect(result.failure).toBeUndefined();
		expect(result.knownIssues).toHaveLength(1);
		expect(result.knownIssues[0]).toMatchObject({
			stepIndex: 0,
			note: "FINDING-0: example",
			problems: ["progress: expected 1, got 0"],
		});
		expect(result.message).toContain("FINDING-0: example");
	});

	it("fails once the marked step passes, so the marker cannot go stale", async () => {
		const result = await run(newsletter, [
			{ expect: { progress: 0 }, knownIssue: progressIsZero },
		]);

		expect(result.passed).toBe(false);
		expect(result.failure?.problems[0]).toContain(
			"the issue no longer reproduces, remove the marker",
		);
	});

	it("still fails on a later step that is not marked", async () => {
		const result = await run(newsletter, [
			{ expect: { progress: 1 }, knownIssue: progressIsZero },
			{ expect: { step: "confirm" } },
		]);

		expect(result.passed).toBe(false);
		expect(result.failure?.stepIndex).toBe(1);
		expect(result.knownIssues).toHaveLength(1);
	});

	it("fails when another assertion of the step fails too", async () => {
		// The announced mismatch is there, and so is one nobody announced.
		const result = await run(newsletter, [
			{ expect: { progress: 1, step: "confirm" }, knownIssue: progressIsZero },
		]);

		expect(result.passed).toBe(false);
		expect(result.knownIssues).toEqual([]);
		expect(result.failure?.problems).toEqual([
			'step: expected "confirm", got "email"',
			"progress: expected 1, got 0",
			'this step is marked knownIssue ("FINDING-0: example"), which announces exactly {"progress":0}: it failed in another way',
		]);
	});

	it("fails when the assertion fails with another observation", async () => {
		const result = await run(newsletter, [
			{
				expect: { progress: 1 },
				knownIssue: {
					finding: "FINDING-0: example",
					observed: { progress: 50 },
				},
			},
		]);

		expect(result.passed).toBe(false);
		expect(result.failure?.problems[0]).toBe("progress: expected 1, got 0");
	});

	it("fails when the step fails on another assertion than the announced one", async () => {
		const result = await run(newsletter, [
			{
				do: "next",
				// Refused, as expected. What is wrong is the step.
				refused: true,
				expect: { step: "preferences" },
				knownIssue: {
					finding: "FINDING-0: example",
					observed: { result: "ok" },
				},
			},
		]);

		expect(result.passed).toBe(false);
		expect(result.failure?.problems[0]).toBe(
			'step: expected "preferences", got "email"',
		);
	});

	it("fails when the driver could not perform the action", async () => {
		const result = await run(newsletter, [
			{
				// Not a field of this step: nothing was done at all.
				do: "fill",
				data: { frequency: "weekly" },
				knownIssue: progressIsZero,
			},
		]);

		expect(result.passed).toBe(false);
		expect(result.knownIssues).toEqual([]);
		expect(result.failure?.problems[0]).toContain(
			'the driver could not perform "fill"',
		);
	});

	it("does nothing outside its environments: the step must pass there", async () => {
		const domOnly = {
			finding: "FINDING-0: example",
			environments: ["dom" as const],
			observed: { progress: 0 },
		};

		const passing = await run(newsletter, [
			{ expect: { progress: 0 }, knownIssue: domOnly },
		]);
		const failing = await run(newsletter, [
			{ expect: { progress: 1 }, knownIssue: domOnly },
		]);

		expect(passing.passed).toBe(true);
		expect(passing.knownIssues).toEqual([]);
		expect(failing.passed).toBe(false);
		expect(failing.failure?.problems).toEqual(["progress: expected 1, got 0"]);
	});

	it("can announce isValid", async () => {
		const result = await run(newsletter, [
			{
				do: "next",
				refused: true,
				expect: { step: "email", isValid: true },
				knownIssue: {
					finding: "FINDING-0: example",
					observed: { isValid: false },
				},
			},
		]);

		expect(result.passed).toBe(true);
		expect(result.knownIssues[0]?.problems).toEqual([
			"isValid: expected true, got false",
		]);
	});

	/** The headless driver, taken for another runner. */
	const as =
		(runner: WizardDriver["runner"]) =>
		async (init: DriverInit): Promise<WizardDriver> => ({
			...(await createMachineDriver(init)),
			environment: runner === "machine" ? "machine" : "dom",
			runner,
		});
	const runAs = (runner: WizardDriver["runner"], steps: AnyStep[]) =>
		runWalkthrough(newsletter, walkthrough(steps), as(runner), FAST);

	it("can be limited to the bindings: the reference runner must pass", async () => {
		const bindingsOnly = {
			finding: "FINDING-0: example",
			runners: ["bindings" as const],
			observed: { progress: 0 },
		};
		const marked: AnyStep[] = [
			{ expect: { progress: 1 }, knownIssue: bindingsOnly },
		];
		const sound: AnyStep[] = [
			{ expect: { progress: 0 }, knownIssue: bindingsOnly },
		];

		for (const runner of [
			"react",
			"react-strict",
			"vue",
			"svelte-runes",
			"svelte-store",
			"solid",
		] as const) {
			const result = await runAs(runner, marked);
			expect(result.passed, runner).toBe(true);
			expect(result.runner).toBe(runner);
			expect(result.knownIssues, runner).toHaveLength(1);
			// Fixed there: the marker has to go.
			expect(
				(await runAs(runner, sound)).failure?.problems[0],
				runner,
			).toContain("the issue no longer reproduces, remove the marker");
		}
		for (const runner of ["machine", "vanilla"] as const) {
			// Not announced for these two: a failure is a failure…
			const failing = await runAs(runner, marked);
			expect(failing.failure?.problems, runner).toEqual([
				"progress: expected 1, got 0",
			]);
			expect(failing.knownIssues, runner).toEqual([]);
			// …and a pass is a pass.
			expect((await runAs(runner, sound)).passed, runner).toBe(true);
		}
	});

	it("can be limited to one runner in one mode", async () => {
		const strictOnly: AnyStep[] = [
			{
				expect: { progress: 1 },
				knownIssue: {
					finding: "FINDING-0: example",
					runners: ["react-strict"],
					observed: { progress: 0 },
				},
			},
		];

		expect((await runAs("react-strict", strictOnly)).passed).toBe(true);
		expect((await runAs("react", strictOnly)).failure?.problems).toEqual([
			"progress: expected 1, got 0",
		]);
	});

	it("needs the environment and the runner to agree", async () => {
		const marker = (
			environments: Array<"machine" | "dom">,
		): AnyStep["knownIssue"] => ({
			finding: "FINDING-0: example",
			environments,
			runners: ["vanilla", "machine"],
			observed: { progress: 0 },
		});

		expect(
			(
				await runAs("vanilla", [
					{ expect: { progress: 1 }, knownIssue: marker(["dom"]) },
				])
			).passed,
		).toBe(true);
		expect(
			(
				await runAs("machine", [
					{ expect: { progress: 1 }, knownIssue: marker(["dom"]) },
				])
			).failure?.problems,
		).toEqual(["progress: expected 1, got 0"]);
	});

	it("takes several markers with scopes that do not overlap, each with its own observation", async () => {
		// One bug, two faces: the machine reports one thing, a runner another.
		const steps: AnyStep[] = [
			{
				expect: { progress: 1, step: "confirm" },
				knownIssue: [
					{
						finding: "FINDING-0: example",
						environments: ["machine"],
						observed: { progress: 0, step: "email" },
					},
					{
						finding: "FINDING-0: example",
						environments: ["dom"],
						observed: { progress: 0 },
					},
				],
			},
		];

		const headless = await runAs("machine", steps);
		expect(headless.passed).toBe(true);
		expect(headless.knownIssues).toHaveLength(1);

		// The marker for the runners does not announce the wrong step.
		const rendered = await runAs("vue", steps);
		expect(rendered.passed).toBe(false);
		expect(rendered.failure?.problems.at(-1)).toBe(
			'this step is marked knownIssue ("FINDING-0: example"), which announces exactly {"progress":0}: it failed in another way',
		);
	});

	it("refuses two markers that apply in the same runner", async () => {
		const result = await runAs("solid", [
			{
				expect: { progress: 1 },
				knownIssue: [
					{ finding: "FINDING-0: example", observed: { progress: 0 } },
					{
						finding: "FINDING-00: another",
						runners: ["solid"],
						observed: { progress: 0 },
					},
				],
			},
		]);

		expect(result.passed).toBe(false);
		expect(result.knownIssues).toEqual([]);
		expect(result.failure?.problems).toEqual([
			'2 knownIssue markers of this step apply in the runner "solid" ("FINDING-0: example", "FINDING-00: another"): their scopes must not overlap',
		]);
	});

	it("ends the walkthrough where a marker with stops applies, and nowhere else", async () => {
		const steps: AnyStep[] = [
			{ do: "fill", data: { email: "ada@example.com" } },
			{
				do: "next",
				pending: "moving",
				expect: { busy: [], progress: 34 },
				knownIssue: {
					finding: "FINDING-0: example",
					runners: ["react-strict"],
					observed: { progress: 33 },
					stops: true,
				},
			},
			// Wrong on purpose: only a runner that goes on finds out.
			{ do: "await", pending: "moving", expect: { step: "nowhere" } },
		];

		// Where the bug shows the walkthrough ends: the wrong step after it is
		// not reached, and the action left pending is not missed.
		const stopped = await runAs("react-strict", steps);
		expect(stopped.passed).toBe(true);
		expect(stopped.stoppedAt).toBe(1);
		expect(stopped.knownIssues).toHaveLength(1);
		expect(stopped.message).toContain(
			'the walkthrough ends at step 2 of 3 in the runner "react-strict"',
		);
		// What this runner did not cover is in the result and in the report.
		expect(stopped.skipped).toEqual([2]);
		expect(stopped.message).toContain("Not run here: 1 step(s), index 2 to 2");

		// Everywhere else the marker does nothing and the walkthrough goes on.
		const elsewhere = await runAs("react", steps);
		expect(elsewhere.stoppedAt).toBeUndefined();
		expect(elsewhere.skipped).toBeUndefined();
		expect(elsewhere.failure?.stepIndex).toBe(1);
		expect(elsewhere.failure?.problems).toEqual([
			"progress: expected 34, got 33",
		]);
	});

	it("does not end a walkthrough whose stopping step passes: the marker has to go", async () => {
		const result = await runAs("react-strict", [
			{
				expect: { progress: 0 },
				knownIssue: {
					finding: "FINDING-0: example",
					runners: ["react-strict"],
					observed: { progress: 1 },
					stops: true,
				},
			},
			{ expect: { step: "email" } },
		]);

		expect(result.passed).toBe(false);
		expect(result.stoppedAt).toBeUndefined();
		expect(result.failure?.stepIndex).toBe(0);
		expect(result.failure?.problems[0]).toContain(
			"the issue no longer reproduces, remove the marker",
		);
	});

	it("refuses a driver whose runner is not of its environment", async () => {
		await expect(
			runWalkthrough(
				newsletter,
				walkthrough([{ expect: { step: "email" } }]),
				async (init) => ({
					...(await createMachineDriver(init)),
					runner: "react",
				}),
				FAST,
			),
		).rejects.toThrow(
			'the driver says it is the runner "react" in the machine environment: that runner is the dom environment',
		);
	});

	it("covers the result of an action: a dropped move the machine resolves", async () => {
		// `dropped` is where the two environments differ. On the machine a
		// vetoed move resolves, so the probe's marked step passes here, and its
		// marker, which is for the bindings, stays out of it.
		const veto = probeScenario.walkthroughs.find(
			(entry) => entry.id === "plugin-veto",
		) as AnyWalkthrough;

		const result = await runWalkthrough(
			probeScenario,
			veto,
			createMachineDriver,
			FAST,
		);

		expect(result.passed).toBe(true);
		expect(result.knownIssues).toEqual([]);
	});
});

describe("a wizard that is still working", () => {
	const booked = { topic: "repair", slot: "09:00" };

	it("is not looked at before the first step has been entered", async () => {
		// The welcome service answers after 20 ms. Without waiting for it the
		// first check would see a wizard that nobody has welcomed yet.
		const result = await runWalkthrough(
			asyncProbeScenario,
			walkthrough(
				[{ expect: { step: "intro", fixture: { welcomed: true } } }],
				{ options: { latencyMs: 20 } as AnyOptions },
			),
			createMachineDriver,
		);

		expect(result.passed).toBe(true);
	});

	it("fails when a gated onEnter of the first step never ends", async () => {
		const result = await run(
			asyncProbeScenario,
			[{ expect: { step: "intro" } }],
			{ hold: ["welcome"] },
		);

		expect(result.failure?.stepIndex).toBe(0);
		expect(result.failure?.problems).toEqual([
			"the wizard did not become idle after it was mounted",
			'busy: expected [], got ["onEnter:intro"]',
			// The library says so itself now (FINDING-4).
			'flags: expected [], got ["isEntering"]: nothing is supposed to run and these busy flags of the library are on',
		]);
	});

	it("fails when a lazy first step never loads", async () => {
		// The machine reports a state change when the load STARTS. Taking that
		// for "entered" would let the walkthrough begin on a step that is not
		// there yet.
		const result = await run(
			asyncProbeScenario,
			[{ do: "fill", data: { topic: "repair" } }],
			{ lazyIntro: true, hold: ["load:intro"] },
		);

		expect(result.failure?.stepIndex).toBe(0);
		expect(result.failure?.problems).toEqual([
			"the wizard did not become idle after it was mounted",
			'busy: expected [], got ["load:intro"]',
			'flags: expected [], got ["isEntering","isLoadingStep"]: nothing is supposed to run and these busy flags of the library are on',
		]);
	});

	it("does not accept a state that a late error is about to change", async () => {
		const result = await runWalkthrough(
			asyncProbeScenario,
			walkthrough(
				[
					{ expect: { step: "intro", banner: null } },
					{ do: "reset", expect: { step: "intro", banner: null } },
				],
				{
					options: {
						failWelcomeAfterReset: true,
						latencyMs: 20,
					} as AnyOptions,
				},
			),
			createMachineDriver,
		);

		expect(result.failure?.stepIndex).toBe(1);
		expect(result.failure?.problems).toEqual([
			'banner: expected null, got "The welcome service is down"',
		]);
	});

	it("fails an awaited action that does not settle", async () => {
		const result = await runWalkthrough(
			asyncProbeScenario,
			walkthrough([{ do: "fill", data: booked }, { do: "next" }], {
				options: { hold: ["check"] } as AnyOptions,
			}),
			(init) => createMachineDriver(init, { timeoutMs: 30 }),
			FAST,
		);

		expect(result.failure?.problems).toEqual([
			'the driver could not perform "next": the action did not settle within 30 ms: start it with "pending" when the walkthrough means to go on while it runs (still running: ["validate:intro"])',
		]);
	});

	it("says what is still running when the wizard is expected to be idle", async () => {
		const result = await run(
			asyncProbeScenario,
			[
				{ do: "fill", data: booked },
				{ do: "next", pending: "first", expect: { step: "intro", busy: [] } },
			],
			{ hold: ["check"] },
		);

		expect(result.failure?.problems).toEqual([
			'busy: expected [], got ["first","validate:intro"]',
			'flags: expected [], got ["isBusy"]: nothing is supposed to run and these busy flags of the library are on',
		]);
	});

	it("needs the exact list of what is running", async () => {
		const result = await run(
			asyncProbeScenario,
			[
				{ do: "fill", data: booked },
				{
					do: "next",
					pending: "first",
					expect: { step: "intro", busy: ["first"] },
				},
			],
			{ hold: ["check"] },
		);

		expect(result.failure?.problems).toEqual([
			'busy: expected ["first"], got ["first","validate:intro"]',
		]);
	});

	it("needs to be told what is running while an action is pending", async () => {
		const result = await run(
			asyncProbeScenario,
			[
				{ do: "fill", data: booked },
				{ do: "next", pending: "first", expect: { step: "intro" } },
			],
			{ hold: ["check"] },
		);

		expect(result.failure?.problems).toEqual([
			'"first" is still pending: an expectation that is checked meanwhile must say what is running in "busy"',
		]);
	});

	it("judges each of two overlapping actions by its own result", async () => {
		const steps = (first: AnyStep, second: AnyStep): AnyStep[] => [
			{ do: "fill", data: booked },
			{ do: "next", pending: "first" },
			{ do: "next", pending: "second" },
			{ do: "release", gate: "check" },
			second,
			first,
		];
		const options = { hold: ["check"] };

		const right = await run(
			asyncProbeScenario,
			steps(
				{ do: "await", pending: "first", expect: { step: "details" } },
				{ do: "await", pending: "second", refused: true },
			),
			options,
		);
		const swapped = await run(
			asyncProbeScenario,
			steps(
				{ do: "await", pending: "first", refused: true },
				{ do: "await", pending: "second" },
			),
			options,
		);

		expect(right.passed).toBe(true);
		expect(swapped.failure?.stepIndex).toBe(4);
		expect(swapped.failure?.problems).toEqual([
			'expected "next" to go through, but it was refused: Navigation already in progress',
		]);
	});

	it("fails a walkthrough that never collects an action it left pending", async () => {
		const result = await run(asyncProbeScenario, [
			{ do: "fill", data: booked },
			{ do: "next", pending: "first" },
		]);

		expect(result.failure?.problems).toEqual([
			'the walkthrough ended while "first" was still pending: collect every action started with "pending" with { do: "await", pending: "<name>" }',
		]);
	});

	it.each<[string, AnyStep[], string]>([
		[
			"awaits a name nothing is pending under",
			[{ do: "await", pending: "nothing" }],
			'no action is pending under the name "nothing"',
		],
		[
			"uses a pending name twice",
			[
				{ do: "validateAll", pending: "check" },
				{ do: "validateAll", pending: "check" },
			],
			'an action is already pending under the name "check"',
		],
		[
			"resets to data the scenario does not declare",
			[{ do: "reset", to: "nowhere" }],
			'scenario "runner-probe-async" has no reset data named "nowhere"',
		],
		[
			"preloads a step the scenario does not have",
			[{ do: "preload", step: "nowhere" }],
			'scenario "runner-probe-async" has no step "nowhere" to preload',
		],
	])("fails a walkthrough that %s", async (_what, steps, message) => {
		const result = await run(asyncProbeScenario, steps);

		expect(result.passed).toBe(false);
		expect(result.failure?.problems.join("\n")).toContain(message);
	});
});

describe("the fixture of a run", () => {
	it("is created once, given to every mount and disposed at the end", async () => {
		const log: string[] = [];
		const fixtures: unknown[] = [];
		const scenario: AnyScenario = {
			...asyncProbeScenario,
			createFixture: (options) => {
				log.push("createFixture");
				const fixture = asyncProbeScenario.createFixture?.(options) ?? {};
				return {
					...fixture,
					dispose: () => {
						log.push("dispose");
					},
				};
			},
		};
		const connect = async (init: DriverInit) => {
			log.push("mount");
			fixtures.push(init.fixture);
			const driver = await createMachineDriver(init);
			return {
				...driver,
				dispose: async () => {
					log.push("unmount");
					await driver.dispose();
				},
			};
		};

		const result = await runWalkthrough(
			scenario,
			walkthrough([
				{ expect: { step: "intro" } },
				{ do: "remount", expect: { step: "intro" } },
			]),
			connect,
			FAST,
		);

		expect(result.passed).toBe(true);
		expect(log).toEqual([
			"createFixture",
			"mount",
			"unmount",
			"mount",
			"unmount",
			"dispose",
		]);
		expect(fixtures[0]).toBeDefined();
		expect(fixtures[1]).toBe(fixtures[0]);
	});

	it("is disposed when the wizard cannot be mounted", async () => {
		let disposed = 0;
		const scenario: AnyScenario = {
			...newsletter,
			createFixture: () => ({
				dispose: () => {
					disposed += 1;
				},
			}),
		};

		await expect(
			runWalkthrough(scenario, walkthrough([]), () => {
				throw new Error("cannot mount");
			}),
		).rejects.toThrow("cannot mount");
		expect(disposed).toBe(1);
	});

	describe("a remount with an action still pending", () => {
		const reload = (remount: AnyStep) =>
			run(
				asyncProbeScenario,
				[
					{ do: "fill", data: { topic: "repair", slot: "09:00" } },
					{ do: "next", pending: "first" },
					remount,
				],
				{ hold: ["check"] },
			);

		it("drops the actions the step says it abandons", async () => {
			const result = await reload({
				do: "remount",
				abandons: ["first"],
				expect: { step: "intro", data: { topic: "" } },
			});

			expect(result.passed).toBe(true);
		});

		it("fails when the step does not name the action it would drop", async () => {
			const result = await reload({
				do: "remount",
				expect: { step: "intro", data: { topic: "" } },
			});

			expect(result.failure?.stepIndex).toBe(2);
			expect(result.failure?.problems).toEqual([
				'the driver could not perform "remount": the remount would drop "first", still pending, and its outcome with it: collect it first with { do: "await", pending: "<name>" }, or name it in "abandons"',
			]);
		});

		it("fails when the step abandons an action that is not pending", async () => {
			const result = await reload({
				do: "remount",
				abandons: ["first", "second"],
			});

			expect(result.failure?.problems).toEqual([
				'the driver could not perform "remount": the remount abandons "second", and no action is pending under that name',
			]);
		});
	});

	it.each<[string, AnyStep, string]>([
		[
			"a gate",
			{ do: "release", gate: "anything" },
			'scenario "newsletter-signup" has no gates',
		],
		[
			"an observation",
			{ expect: { fixture: { calls: 1 } } },
			'the expectation checks "fixture", but the scenario\'s fixture has no observe()',
		],
	])("fails a step that needs %s the scenario does not have", async (_what, step, message) => {
		const result = await run(newsletter, [step]);

		expect(result.passed).toBe(false);
		expect(result.failure?.problems.join("\n")).toContain(message);
	});

	it("reports what the fixture recorded when it is not what was expected", async () => {
		const result = await run(asyncProbeScenario, [
			{ expect: { step: "intro", fixture: { checks: 1, submitted: [] } } },
		]);

		expect(result.failure?.problems).toEqual([
			"fixture.checks: expected 1, got 0",
		]);
	});
});

describe("the headless driver's dispose()", () => {
	// A plugin whose destroy() waits for something that never answers: the
	// persistence plugin does, for a write queued behind one that is held.
	const stuck: AnyScenario = {
		...newsletter,
		create: (options) => ({
			...newsletter.create(options),
			plugins: [{ name: "stuck", destroy: () => new Promise<void>(() => {}) }],
		}),
	};
	const connect = (init: DriverInit) =>
		createMachineDriver(init, { timeoutMs: 30 });

	it("fails when the machine is not destroyed in time, instead of hanging", async () => {
		const driver = await connect({
			scenario: stuck,
			createOptions: undefined,
			fixture: undefined,
		});

		await expect(driver.dispose()).rejects.toThrow(
			"the wizard was not destroyed within 30 ms: a plugin's destroy() is waiting for something that does not answer",
		);
	});

	it("fails a walkthrough that remounts such a wizard", async () => {
		const result = await runWalkthrough(
			stuck,
			walkthrough([{ do: "remount", expect: { step: "email" } }]),
			connect,
			FAST,
		);

		expect(result.passed).toBe(false);
		expect(result.failure?.problems).toEqual([
			'the driver could not perform "remount": the wizard was not destroyed within 30 ms: a plugin\'s destroy() is waiting for something that does not answer, for example a write queued behind a held gate (still running: []). Release the gate before the remount or the end of the walkthrough',
		]);
	});

	it("still takes down a wizard whose plugins answer", async () => {
		const result = await runWalkthrough(
			newsletter,
			walkthrough([{ do: "remount", expect: { step: "email" } }]),
			connect,
			FAST,
		);

		expect(result.passed).toBe(true);
	});
});

describe("walkthrough options", () => {
	it("passes them to scenario.create()", async () => {
		const toReview: AnyStep[] = [
			{ do: "next" },
			{ do: "fill", data: { shippingMethod: "pickup" } },
			{ do: "next" },
			{ do: "fill", data: { pickupPoint: "airport" } },
			{ do: "next" },
			{ do: "fill", data: { paymentMethod: "wallet" } },
			{ do: "next" },
			{ do: "fill", data: { acceptTerms: true } },
		];

		const reliable = await runWalkthrough(
			checkout,
			walkthrough([...toReview, { do: "next" }]),
			createMachineDriver,
			FAST,
		);
		const failing = await runWalkthrough(
			checkout,
			walkthrough([...toReview, { do: "next" }], {
				options: { failOrderTimes: 1 } as AnyWalkthrough["options"],
			}),
			createMachineDriver,
			FAST,
		);

		expect(reliable.passed).toBe(true);
		expect(failing.failure?.problems).toEqual([
			'expected "next" to go through, but it was refused: The order service is unavailable. Try again.',
		]);
	});
});

describe("diffExpectation", () => {
	const observed: ObservedState = {
		...idleState("cart"),
		statuses: { cart: "active" },
		data: {
			quantity: 2,
			tags: ["a", "b"],
			address: { city: "London" },
			colour: "red",
		},
		fields: { quantity: 3, colour: "" },
		options: { colour: ["green", "blue"] },
	};
	const headless: ObservedState = {
		...observed,
		headless: {
			history: ["cart"],
			visited: ["cart"],
			events: [],
			isBusy: false,
		},
	};

	it("accepts an expectation that holds", () => {
		expect(
			diffExpectation(
				{
					step: "cart",
					errors: [],
					data: { tags: ["a", "b"], address: { city: "London" } },
				},
				observed,
			),
		).toEqual([]);
	});

	it("compares data deeply", () => {
		expect(
			diffExpectation({ data: { address: { city: "Paris" } } }, observed),
		).toEqual([
			'data.address: expected {"city":"Paris"}, got {"city":"London"}',
		]);
		expect(diffExpectation({ data: { tags: ["a"] } }, observed)).toHaveLength(
			1,
		);
	});

	it("treats an undefined property like a missing one", () => {
		expect(
			diffExpectation({ step: "cart", data: { missing: undefined } }, observed),
		).toEqual([]);
	});

	it("checks that a rendered control shows the expected value", () => {
		expect(diffExpectation({ data: { quantity: 2 } }, observed)).toEqual([
			'field "quantity" shows: expected 2, got 3',
		]);
	});

	it("expects a choice the field does not offer to be shown as nothing chosen", () => {
		expect(diffExpectation({ data: { colour: "red" } }, observed)).toEqual([]);
		expect(
			diffExpectation(
				{ data: { colour: "red" } },
				{ ...observed, fields: { colour: "red" } },
			),
		).toEqual(['field "colour" shows: expected "", got "red"']);
	});

	it("checks what only the machine can show when the driver provides it", () => {
		expect(
			diffExpectation(
				{ history: ["cart", "shipping"], isBusy: true },
				headless,
			),
		).toEqual([
			'history: expected ["cart","shipping"], got ["cart"]',
			"isBusy: expected true, got false",
		]);
	});

	it("refuses an expectation that checks nothing where it runs", () => {
		// Headless-only assertions, read by a driver that is not headless.
		expect(
			diffExpectation(
				{ history: ["cart"], visited: ["cart"], events: [] },
				observed,
			),
		).toEqual([
			'the expectation {"history":["cart"],"visited":["cart"],"events":[]} checks nothing in the dom environment: state something both environments can see, or restrict the walkthrough with "environments"',
		]);
		// Runner-only assertions, read by the headless driver.
		expect(
			diffExpectation({ loading: { isNavigating: true } }, headless),
		).toEqual([
			'the expectation {"loading":{"isNavigating":true}} checks nothing in the machine environment: state something both environments can see, or restrict the walkthrough with "environments"',
		]);
		expect(diffExpectation({}, headless)).toHaveLength(1);
	});

	it("leaves out what the other environment sees when something is shared", () => {
		expect(
			diffExpectation(
				{
					step: "cart",
					history: ["elsewhere"],
					loading: { isNavigating: true },
				},
				observed,
			),
		).toEqual([]);
	});
});

describe("a knownIssue marker certifies the state the wizard settles in", () => {
	const marked: AnyStep[] = [
		{
			expect: { progress: 1 },
			knownIssue: { finding: "FINDING-0: example", observed: { progress: 0 } },
		},
	];

	/**
	 * A driver whose `progress` is what `at(read)` says: read 1 is the look
	 * after the mount, read 2 the first look of the marked step.
	 */
	const scripted = (at: (read: number) => number) => {
		const seen = { reads: 0 };
		const driver: WizardDriver = {
			environment: "dom",
			runner: "vanilla",
			start: async () => 1,
			settle: async () => ({ ok: true }),
			read: async () => {
				seen.reads += 1;
				return { ...idleState("email"), progress: at(seen.reads) };
			},
			idle: () => new Promise((resolve) => setTimeout(resolve, 1)),
			dispose: async () => {},
		};
		return { seen, driver };
	};
	const runScripted = (
		driver: WizardDriver,
		steps: AnyStep[] = marked,
		options: { timeoutMs?: number; stableMs?: number } = {},
	) =>
		runWalkthrough(newsletter, walkthrough(steps), () => driver, {
			timeoutMs: 200,
			...options,
		});

	it("does not take a first glimpse of the announced value for the bug", async () => {
		// The announced wrong value on the first read of the step, the right
		// one from the next read on: a state in passing.
		const { driver } = scripted((read) => (read === 2 ? 0 : 1));

		const result = await runScripted(driver);

		expect(result.passed).toBe(false);
		expect(result.knownIssues).toEqual([]);
		expect(result.failure?.problems).toEqual([
			'this step is marked knownIssue ("FINDING-0: example") but it passed: the issue no longer reproduces, remove the marker',
			'the mismatch the marker announces, {"progress":0}, was read and did not last: a marker certifies the state the wizard settles in, not one it passes through',
		]);
	});

	it("does not take it for the bug when another wrong value follows", async () => {
		const { driver } = scripted((read) => (read === 2 ? 0 : 5));

		const result = await runScripted(driver, marked, { timeoutMs: 30 });

		expect(result.knownIssues).toEqual([]);
		expect(result.failure?.problems).toEqual([
			"progress: expected 1, got 5",
			'this step is marked knownIssue ("FINDING-0: example"), which announces exactly {"progress":0}: it failed in another way',
			'the mismatch the marker announces, {"progress":0}, was read and did not last: a marker certifies the state the wizard settles in, not one it passes through',
		]);
	});

	it("accepts the announced value once it has lasted the window, on at least three reads", async () => {
		const { seen, driver } = scripted(() => 0);
		const started = Date.now();

		const result = await runScripted(
			driver,
			[
				{
					expect: { progress: 1 },
					knownIssue: {
						finding: "FINDING-0: example",
						observed: { progress: 0 },
					},
				},
			],
			{ stableMs: 15 },
		);

		expect(result.passed).toBe(true);
		expect(result.knownIssues).toHaveLength(1);
		// The look after the mount, then the window.
		expect(seen.reads).toBeGreaterThanOrEqual(1 + 3);
		expect(Date.now() - started).toBeGreaterThanOrEqual(15);
	});

	it("accepts a wizard that passes through another state and settles in the announced one", async () => {
		const { driver } = scripted((read) => (read < 5 ? 7 : 0));

		const result = await runScripted(driver);

		expect(result.passed).toBe(true);
		expect(result.knownIssues).toHaveLength(1);
	});

	it("finishes the window when the timeout expires inside it", async () => {
		// Announced from the first read on, with a timeout shorter than the
		// window: the step is not accepted before the window is over.
		const { seen, driver } = scripted(() => 0);

		const result = await runScripted(driver, marked, {
			timeoutMs: 2,
			stableMs: 20,
		});

		expect(result.passed).toBe(true);
		expect(seen.reads).toBeGreaterThanOrEqual(1 + 3);
	});

	it("takes the first read with stableMs: 0", async () => {
		const { seen, driver } = scripted(() => 0);

		const result = await runScripted(driver, marked, { stableMs: 0 });

		expect(result.passed).toBe(true);
		expect(seen.reads).toBe(2);
	});

	it("does not wait for a marker that announces only how the action ended", async () => {
		// The result of an action is a fact, not a state on its way.
		const { seen, driver } = scripted(() => 0);

		const result = await runScripted(driver, [
			{
				do: "next",
				refused: true,
				expect: { step: "email" },
				knownIssue: {
					finding: "FINDING-0: example",
					observed: { result: "ok" },
				},
			},
		]);

		expect(result.passed).toBe(true);
		expect(result.knownIssues).toHaveLength(1);
		expect(seen.reads).toBe(2);
	});

	it("still samples a wizard at work: gated work stays what the step says", async () => {
		// The marked step looks at a wizard whose validator waits at a gate.
		const result = await runWalkthrough(
			asyncProbeScenario,
			walkthrough(
				[
					{ do: "fill", data: { topic: "repair", slot: "09:00" } },
					{
						do: "next",
						pending: "first",
						expect: { busy: ["first", "validate:intro"], progress: 50 },
						knownIssue: {
							finding: "FINDING-0: example",
							observed: { progress: 0 },
						},
					},
					{ do: "release", gate: "check" },
					{ do: "await", pending: "first" },
				],
				{ options: { hold: ["check"] } as AnyOptions },
			),
			createMachineDriver,
		);

		expect(result.failure).toBeUndefined();
		expect(result.knownIssues).toHaveLength(1);
	});
});

describe("what is running: three separate problems", () => {
	const state = (
		change: Partial<ObservedState>,
	): (() => Promise<ObservedState>) => {
		let reads = 0;
		return async () => {
			reads += 1;
			// The look after the mount finds an idle wizard.
			return reads === 1
				? idleState("email")
				: { ...idleState("email"), ...change };
		};
	};
	const driverWith = (read: () => Promise<ObservedState>): WizardDriver => ({
		environment: "dom",
		runner: "vanilla",
		start: async () => 1,
		settle: async () => ({ ok: true }),
		read,
		idle: async () => {},
		dispose: async () => {},
	});
	const check = (change: Partial<ObservedState>, step: AnyStep) =>
		runWalkthrough(
			newsletter,
			walkthrough([step]),
			() => driverWith(state(change)),
			FAST,
		);
	const finding = "FINDING-0: example";

	it("reports work, flags and an action nobody owns one by one", async () => {
		const result = await check(
			{ work: ["onEnter:email"], flags: ["isNavigating"], unsettled: [7] },
			{ expect: { step: "email" } },
		);

		expect(result.failure?.problems).toEqual([
			'busy: expected [], got ["onEnter:email"]',
			'flags: expected [], got ["isNavigating"]: nothing is supposed to run and these busy flags of the library are on',
			'1 action(s) the walkthrough did not start with "pending" have not settled (handle 7): the harness lost track of an action',
		]);
	});

	it("does not let a marker for a missing work label excuse a flag that is stuck", async () => {
		const stuck = { work: ["onEnter:email"], flags: ["isNavigating"] };
		const result = await check(stuck, {
			expect: { step: "email" },
			knownIssue: { finding, observed: { busy: ["onEnter:email"] } },
		});

		expect(result.passed).toBe(false);
		expect(result.knownIssues).toEqual([]);
		expect(result.failure?.problems.at(-1)).toContain(
			"it failed in another way",
		);

		// Announced as well, the flag is part of the known issue.
		const announced = await check(stuck, {
			expect: { step: "email" },
			knownIssue: {
				finding,
				environments: ["dom"],
				observed: { busy: ["onEnter:email"], flags: ["isNavigating"] },
			},
		});
		expect(announced.passed).toBe(true);
		expect(announced.knownIssues).toHaveLength(1);
	});

	it("never lets a marker excuse an action nobody owns", async () => {
		// Work that is missing, as announced, and an unsettled action the
		// walkthrough never started with "pending".
		// (A step that states "busy" is the first look at the wizard, so the
		// driver shows the unowned action from its first read on.)
		const result = await runWalkthrough(
			newsletter,
			walkthrough([
				{
					expect: { step: "email", busy: ["onEnter:email"] },
					knownIssue: { finding, observed: { busy: [] } },
				},
			]),
			() => driverWith(async () => ({ ...idleState("email"), unsettled: [7] })),
			FAST,
		);

		expect(result.passed).toBe(false);
		expect(result.knownIssues).toEqual([]);
		expect(result.failure?.problems).toEqual([
			'busy: expected ["onEnter:email"], got []',
			'1 action(s) the walkthrough did not start with "pending" have not settled (handle 7): the harness lost track of an action',
			'this step is marked knownIssue ("FINDING-0: example"), which announces exactly {"busy":[]}: it failed in another way',
		]);
	});
});

describe("a gate that no mock reaches", () => {
	it("fails a walkthrough that holds a misspelled gate from the start", async () => {
		// The validator of the probe waits at "check". Nothing waits at "chekc",
		// so the move this walkthrough meant to hold back simply goes through.
		const result = await run(
			asyncProbeScenario,
			[
				{ do: "fill", data: { topic: "repair", slot: "09:00" } },
				{ do: "next" },
			],
			{ hold: ["chekc"] },
		);

		expect(result.passed).toBe(false);
		expect(result.failure?.stepIndex).toBe(1);
		expect(result.failure?.problems).toEqual([
			'the walkthrough holds or releases a gate that no mock of the scenario ever reached with gates.pass(): "chekc". A gate nobody passes holds nothing back: check the spelling against the mocks, or remove the hold',
		]);
	});

	it("fails a walkthrough that holds or releases one in a step", async () => {
		const result = await run(asyncProbeScenario, [
			{ do: "hold", gate: "chekc" },
			{ do: "fill", data: { topic: "repair", slot: "09:00" } },
			{ do: "next" },
			{ do: "release", gate: "cheque" },
		]);

		expect(result.failure?.problems).toEqual([
			'the walkthrough holds or releases gates that no mock of the scenario ever reached with gates.pass(): "chekc", "cheque". A gate nobody passes holds nothing back: check the spelling against the mocks, or remove the hold',
		]);
	});

	it("accepts a gate a mock passed at any time of the run, held or not", async () => {
		const result = await run(asyncProbeScenario, [
			{ do: "fill", data: { topic: "repair", slot: "09:00" } },
			{ do: "next" },
			// Released after the validator went through the open gate.
			{ do: "release", gate: "check" },
		]);

		expect(result.failure).toBeUndefined();
	});
});

describe("expectKnownMismatch", () => {
	const pin = (actual: unknown) => () =>
		expectKnownMismatch("FINDING-0: example", {
			expected: { saved: "role", writes: 1 },
			observed: { saved: null, writes: 0 },
			actual,
		});

	it("passes while the library produces exactly the recorded wrong value", () => {
		expect(pin({ saved: null, writes: 0 })).not.toThrow();
	});

	it("fails once the expected value is produced, and says what to change", () => {
		expect(pin({ saved: "role", writes: 1 })).toThrow(
			'FINDING-0: example no longer reproduces: got the expected {"saved":"role","writes":1} where the recorded wrong value was {"saved":null,"writes":0}. The bug is fixed: replace this expectKnownMismatch() with a plain assertion of the expected value',
		);
	});

	it("fails on any third value: another face of the bug, or a broken set-up", () => {
		expect(pin({ saved: "profile", writes: 1 })).toThrow(
			'FINDING-0: example: got {"saved":"profile","writes":1}, which is neither the expected {"saved":"role","writes":1} nor the recorded wrong value {"saved":null,"writes":0}',
		);
		// A value that is not there at all is a third value too.
		expect(pin(undefined)).toThrow("which is neither the expected");
	});

	it("refuses a pin that pins nothing, and one that names no finding", () => {
		expect(() =>
			expectKnownMismatch("FINDING-0", {
				expected: [1],
				observed: [1],
				actual: [1],
			}),
		).toThrow("this pins nothing");
		expect(() =>
			expectKnownMismatch("see the log", {
				expected: 1,
				observed: 2,
				actual: 2,
			}),
		).toThrow('"see the log" does not name a finding of the log');
	});
});
