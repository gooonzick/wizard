import { describe, expect, it } from "vitest";
import {
	type AnyScenario,
	type DedicatedTest,
	fieldOptions,
	type RunnerId,
	scenarioGroups,
	scenarios,
	walkthroughCases,
} from "../src";
import {
	markerApplies,
	markersOf,
	RUNNER_IDS,
	stoppedRunners,
	walkthroughRunners,
} from "../src/runners";
import {
	assertWalkthrough,
	createMachineDriver,
	probeCases,
	probeFailureCases,
	probeScenarios,
	runWalkthrough,
} from "../src/testing";
import { assertFieldValue } from "../src/testing/field-values";

// The package compiles without Node types, as the example apps do, so the
// test files are found with Vite's glob import instead of `node:fs`.
declare global {
	interface ImportMeta {
		glob: (
			pattern: string,
			options: { query: "?raw"; import: "default"; eager: true },
		) => Record<string, string>;
	}
}

/**
 * Every test file of the example workspaces, by its path relative to
 * `examples/`: what `DedicatedTest.file` names.
 */
const testFiles = new Map(
	Object.entries(
		import.meta.glob("../../*/tests/**/*.test.{ts,tsx}", {
			query: "?raw",
			import: "default",
			eager: true,
		}),
	).map(([path, source]) => [
		// Vite names the files next to this one "./<file>".
		path.replace(/^\.\//, "scenarios/tests/").replace(/^(\.\.\/)+/, ""),
		source,
	]),
);

/**
 * What is wrong with the `dedicatedTests` a scenario declares: every entry
 * names features the scenario claims, says why no walkthrough covers them
 * and points at a test file that exists and is about this scenario.
 */
function dedicatedTestProblems(
	scenario: AnyScenario,
	files: ReadonlyMap<string, string>,
): string[] {
	const problems: string[] = [];
	for (const dedicated of scenario.dedicatedTests ?? []) {
		if (dedicated.features.length === 0) {
			problems.push(`${dedicated.file}: names no feature`);
		}
		for (const feature of dedicated.features) {
			if (!scenario.features.includes(feature)) {
				problems.push(
					`${dedicated.file}: "${feature}" is not among the scenario's features`,
				);
			}
		}
		if (dedicated.why.trim() === "") {
			problems.push(`${dedicated.file}: does not say why`);
		}
		const source = files.get(dedicated.file);
		if (source === undefined) {
			problems.push(
				`${dedicated.file}: no such test file under examples/*/tests`,
			);
		} else if (!source.includes(scenario.id)) {
			problems.push(`${dedicated.file}: does not mention "${scenario.id}"`);
		}
	}
	return problems;
}

const KEBAB_CASE = /^[a-z0-9]+(-[a-z0-9]+)*$/;

type AnyWalkthrough = AnyScenario["walkthroughs"][number];
type AnyStep = AnyWalkthrough["steps"][number];

/**
 * What is wrong with the way a walkthrough uses `pending`, gates, reset data
 * and steps: every action left pending is collected, exactly once, and a
 * wizard that is looked at meanwhile says what is running.
 */
function pendingProblems(
	scenario: Pick<AnyScenario, "createFixture">,
	instance: { definition: { steps: object }; resets?: object },
	walkthrough: AnyWalkthrough,
): string[] {
	const problems: string[] = [];
	const pending = new Set<string>();
	for (const [index, step] of walkthrough.steps.entries()) {
		const where = `${walkthrough.id}, step ${index} (${JSON.stringify(step.do)})`;
		const needsFixture = (): void => {
			if (typeof scenario.createFixture !== "function") {
				problems.push(`${where}: the scenario has no createFixture()`);
			}
		};
		if (step.do === "await") {
			if (!pending.delete(step.pending)) {
				problems.push(`${where}: nothing is pending as "${step.pending}"`);
			}
		} else if (step.do === "remount") {
			// A reload drops what is pending: the step names every action whose
			// outcome it means to lose, and nothing else.
			const abandons = step.abandons ?? [];
			for (const name of pending) {
				if (!abandons.includes(name)) {
					problems.push(
						`${where}: would drop "${name}", still pending: await it first or name it in "abandons"`,
					);
				}
			}
			for (const name of abandons) {
				if (!pending.has(name)) {
					problems.push(`${where}: abandons "${name}", which is not pending`);
				}
			}
			pending.clear();
		} else if (step.do === "release" || step.do === "hold") {
			needsFixture();
		} else {
			if (
				step.do === "reset" &&
				step.to !== undefined &&
				!Object.hasOwn(instance.resets ?? {}, step.to)
			) {
				problems.push(`${where}: no reset data named "${step.to}"`);
			}
			if (
				step.do === "preload" &&
				!Object.hasOwn(instance.definition.steps, step.step)
			) {
				problems.push(`${where}: no step "${step.step}" to preload`);
			}
			// Every action that can be started with `pending`, `preload` included.
			if (step.do !== undefined && "pending" in step) {
				if (step.pending !== undefined) {
					if (pending.has(step.pending)) {
						problems.push(`${where}: "${step.pending}" is already pending`);
					}
					pending.add(step.pending);
				}
			}
		}
		if (step.expect?.fixture !== undefined) {
			needsFixture();
		}
		if (pending.size > 0 && step.expect && step.expect.busy === undefined) {
			// A wizard that is looked at while it works says what runs.
			problems.push(`${where}: looks at a wizard at work without "busy"`);
		}
	}
	for (const name of pending) {
		problems.push(`${walkthrough.id}: "${name}" is never awaited`);
	}
	return problems;
}

const HEADLESS_KEYS = ["history", "visited", "events", "isBusy"];
const RUNNER_KEY = /^(loading|navigation)\./;

/**
 * What is wrong with the `knownIssue` markers of a walkthrough: each names a
 * finding, applies somewhere the walkthrough runs, announces only what can be
 * found there, and no two markers of a step apply in the same runner.
 */
function markerProblems(walkthrough: AnyWalkthrough): string[] {
	const problems: string[] = [];
	const runners = walkthroughRunners(walkthrough);
	for (const [index, step] of walkthrough.steps.entries()) {
		const where = `${walkthrough.id}, step ${index}`;
		const markers = markersOf(step);
		for (const marker of markers) {
			const applies = runners.filter((runner) => markerApplies(marker, runner));
			if (!/^FINDING-\d+: \S/.test(marker.finding)) {
				problems.push(
					`${where}: "${marker.finding}" does not name a finding of the log ("FINDING-<n>: …")`,
				);
			}
			if (applies.length === 0) {
				problems.push(
					`${where}: the marker "${marker.finding}" applies in no runner of the walkthrough`,
				);
			}
			const keys = Object.keys(marker.observed);
			if (keys.length === 0) {
				problems.push(`${where}: the marker announces nothing`);
			}
			for (const key of keys) {
				if (
					HEADLESS_KEYS.includes(key) &&
					applies.some((runner) => runner !== "machine")
				) {
					problems.push(
						`${where}: "${key}" is only asserted headless, and the marker also applies in ${applies.filter((runner) => runner !== "machine").join(", ")}`,
					);
				}
				if (RUNNER_KEY.test(key) && applies.includes("machine")) {
					problems.push(
						`${where}: "${key}" is only asserted in a runner, and the marker also applies headless`,
					);
				}
				if (
					key === "flags" &&
					applies.includes("machine") &&
					applies.some((runner) => runner !== "machine")
				) {
					problems.push(
						`${where}: "flags" names other flags headless than in a runner, and the marker applies in both`,
					);
				}
			}
			if (marker.stops && index === walkthrough.steps.length - 1) {
				problems.push(`${where}: "stops" on the last step does nothing`);
			}
		}
		for (const runner of RUNNER_IDS) {
			const applying = markers.filter((marker) =>
				markerApplies(marker, runner),
			);
			if (applying.length > 1) {
				problems.push(
					`${where}: ${applying.length} markers apply in the runner "${runner}"`,
				);
			}
		}
	}
	// Markers with "stops" end the walkthrough runner by runner. Each of them
	// may leave runners that go on, and together they may leave none: the
	// steps after the last stop would then be written for nobody.
	const stops = Object.entries(stoppedRunners(walkthrough)) as Array<
		[RunnerId, number]
	>;
	if (runners.length > 0 && stops.length === runners.length) {
		const last = Math.max(...stops.map(([, index]) => index));
		if (last < walkthrough.steps.length - 1) {
			problems.push(
				`${walkthrough.id}, step ${last + 1}: no runner reaches this step or any after it: markers with "stops" end the walkthrough in every runner (${stops.map(([runner, index]) => `${runner} at step ${index}`).join(", ")})`,
			);
		}
	}
	return problems;
}

describe("registry", () => {
	it("has the five groups and at least the pilot scenarios", () => {
		expect(scenarioGroups.map((group) => group.id)).toEqual([
			"basic",
			"branching",
			"async",
			"state",
			"scale",
		]);
		expect(scenarios.map((scenario) => scenario.id)).toEqual(
			expect.arrayContaining(["newsletter-signup", "checkout"]),
		);
	});

	it("is the catalog of the plan: 24 scenarios, in order, each in the folder of its id", () => {
		// The table of docs/superpowers/plans/2026-12-02-example-scenarios.md.
		const planned: Record<string, string[]> = {
			basic: ["newsletter-signup", "feedback-form", "schema-registration"],
			branching: [
				"checkout",
				"insurance-quote",
				"loan-application",
				"skip-logic-survey",
				"support-triage",
				"eligibility-screener",
			],
			async: [
				"appointment-booking",
				"identity-verification",
				"payment-confirmation",
				"workspace-onboarding",
				"flight-check-in",
			],
			state: [
				"job-application",
				"server-draft",
				"onboarding-funnel",
				"paywall-step",
				"price-calculator",
				"product-configurator",
			],
			scale: ["fifty-steps", "url-synced", "review-and-edit", "nested-wizard"],
		};

		expect(
			Object.fromEntries(
				scenarioGroups.map((group) => [
					group.id,
					group.scenarios.map((scenario) => scenario.id),
				]),
			),
		).toEqual(planned);
		expect(scenarios).toHaveLength(24);

		// One folder per scenario, and no folder that is not registered.
		const folders = Object.keys(
			import.meta.glob("../src/scenarios/*/*/index.ts", {
				query: "?raw",
				import: "default",
				eager: true,
			}),
		)
			.map((path) => path.split("/").slice(-3, -1).join("/"))
			.sort();
		expect(folders).toEqual(
			scenarios.map((scenario) => `${scenario.group}/${scenario.id}`).sort(),
		);
	});

	it("runs every scenario in both environments", () => {
		for (const scenario of scenarios) {
			expect(
				walkthroughCases("machine", [scenario]).length,
				scenario.id,
			).toBeGreaterThan(0);
			expect(
				walkthroughCases("dom", [scenario]).length,
				scenario.id,
			).toBeGreaterThan(0);
		}
	});

	it("has unique kebab-case scenario ids", () => {
		const ids = scenarios.map((scenario) => scenario.id);
		expect(new Set(ids).size).toBe(ids.length);
		for (const id of ids) {
			expect(id).toMatch(KEBAB_CASE);
		}
	});

	it("registers every scenario in the group it declares", () => {
		for (const group of scenarioGroups) {
			for (const scenario of group.scenarios) {
				expect(scenario.group, scenario.id).toBe(group.id);
			}
		}
	});

	it("finds the test files a scenario can name as dedicated tests", () => {
		expect([...testFiles.keys()]).toEqual(
			expect.arrayContaining([
				"scenarios/tests/run-walkthrough.test.ts",
				"react-examples/tests/scenario-runner.test.tsx",
				"vue-examples/tests/scenario-runner.test.ts",
			]),
		);
	});

	it("checks the dedicated tests a scenario declares", () => {
		const files = new Map([
			["scenarios/tests/url-synced.test.ts", 'getScenario("url-synced")'],
			["scenarios/tests/other.test.ts", 'getScenario("checkout")'],
		]);
		const scenario = (
			dedicatedTests: AnyScenario["dedicatedTests"],
		): AnyScenario => ({
			...(scenarios[0] as AnyScenario),
			id: "url-synced",
			features: ["RouterContext", "WizardMachine.goTo"],
			dedicatedTests,
		});
		const entry: DedicatedTest = {
			features: ["RouterContext"],
			file: "scenarios/tests/url-synced.test.ts",
			why: "The runner has no address bar.",
		};

		expect(dedicatedTestProblems(scenario([entry]), files)).toEqual([]);
		expect(dedicatedTestProblems(scenario(undefined), files)).toEqual([]);
		expect(
			dedicatedTestProblems(
				scenario([
					{ ...entry, file: "scenarios/tests/missing.test.ts" },
					{ ...entry, file: "scenarios/tests/other.test.ts" },
					{ ...entry, features: ["deep link"] },
					{ ...entry, features: [], why: " " },
				]),
				files,
			),
		).toEqual([
			"scenarios/tests/missing.test.ts: no such test file under examples/*/tests",
			'scenarios/tests/other.test.ts: does not mention "url-synced"',
			'scenarios/tests/url-synced.test.ts: "deep link" is not among the scenario\'s features',
			"scenarios/tests/url-synced.test.ts: names no feature",
			"scenarios/tests/url-synced.test.ts: does not say why",
		]);
	});

	it("follows every action that is left pending, a preload included", () => {
		const fixtureless = { createFixture: undefined };
		const instance = {
			definition: { steps: { intro: {}, lazy: {} } },
			resets: { demo: {} },
		};
		const problems = (steps: AnyWalkthrough["steps"]): string[] =>
			pendingProblems(fixtureless, instance, {
				id: "probe",
				title: "Probe",
				steps,
			});

		// A preload in flight that a later step collects.
		expect(
			problems([
				{
					do: "preload",
					step: "lazy",
					pending: "chunk",
					expect: { busy: ["chunk"] },
				},
				{ do: "await", pending: "chunk" },
			]),
		).toEqual([]);
		expect(
			problems([
				{ do: "preload", step: "lazy", pending: "chunk" },
				{ do: "preload", step: "missing", pending: "chunk" },
				{ do: "next", pending: "move", expect: { step: "intro" } },
				{ do: "await", pending: "other" },
				{ do: "reset", to: "missing" },
				{ do: "release", gate: "slow" },
			]),
		).toEqual([
			'probe, step 1 ("preload"): no step "missing" to preload',
			'probe, step 1 ("preload"): "chunk" is already pending',
			'probe, step 2 ("next"): looks at a wizard at work without "busy"',
			'probe, step 3 ("await"): nothing is pending as "other"',
			'probe, step 4 ("reset"): no reset data named "missing"',
			'probe, step 5 ("release"): the scenario has no createFixture()',
			'probe: "chunk" is never awaited',
			'probe: "move" is never awaited',
		]);
		// A reload takes what was pending with it, when it says so.
		expect(
			problems([
				{ do: "preload", step: "lazy", pending: "chunk" },
				{ do: "remount", abandons: ["chunk"] },
			]),
		).toEqual([]);
		expect(
			problems([
				{ do: "preload", step: "lazy", pending: "chunk" },
				{ do: "remount" },
				{ do: "next", pending: "move" },
				{ do: "remount", abandons: ["move", "chunk"] },
			]),
		).toEqual([
			'probe, step 1 ("remount"): would drop "chunk", still pending: await it first or name it in "abandons"',
			'probe, step 3 ("remount"): abandons "chunk", which is not pending',
		]);
	});

	it("checks the scope and the keys of every knownIssue marker", () => {
		const problems = (
			steps: AnyWalkthrough["steps"],
			environments?: AnyWalkthrough["environments"],
		): string[] =>
			markerProblems({ id: "probe", title: "Probe", steps, environments });
		const finding = "FINDING-0: example";

		expect(
			problems([
				{
					do: "next",
					expect: { step: "a", events: [], loading: { isNavigating: true } },
					// One bug, seen differently by the machine and by the bindings.
					knownIssue: [
						{ finding, environments: ["machine"], observed: { events: ["x"] } },
						{
							finding,
							runners: ["bindings"],
							observed: { "loading.isNavigating": false },
							stops: true,
						},
					],
				},
				{ expect: { step: "a" } },
			]),
		).toEqual([]);

		expect(
			problems([
				{
					expect: { step: "a" },
					knownIssue: [
						{ finding: "see the log", observed: {} },
						{ finding, environments: ["dom"], observed: { step: "b" } },
						{ finding, runners: ["react-strict"], observed: { step: "c" } },
					],
				},
				{
					expect: { step: "a" },
					knownIssue: {
						finding,
						observed: { events: [], "navigation.canGoNext": true },
					},
				},
				{
					expect: { step: "a" },
					knownIssue: { finding, observed: { step: "b" }, stops: true },
				},
				{
					expect: { step: "a" },
					knownIssue: {
						finding,
						runners: ["solid"],
						observed: { step: "b" },
						stops: true,
					},
				},
			]),
		).toEqual([
			'probe, step 0: "see the log" does not name a finding of the log ("FINDING-<n>: …")',
			"probe, step 0: the marker announces nothing",
			'probe, step 0: 2 markers apply in the runner "vanilla"',
			'probe, step 0: 2 markers apply in the runner "react"',
			'probe, step 0: 3 markers apply in the runner "react-strict"',
			'probe, step 0: 2 markers apply in the runner "vue"',
			'probe, step 0: 2 markers apply in the runner "svelte-runes"',
			'probe, step 0: 2 markers apply in the runner "svelte-store"',
			'probe, step 0: 2 markers apply in the runner "solid"',
			'probe, step 1: "events" is only asserted headless, and the marker also applies in vanilla, react, react-strict, vue, svelte-runes, svelte-store, solid',
			'probe, step 1: "navigation.canGoNext" is only asserted in a runner, and the marker also applies headless',
			'probe, step 3: "stops" on the last step does nothing',
			'probe, step 3: no runner reaches this step or any after it: markers with "stops" end the walkthrough in every runner (machine at step 2, vanilla at step 2, react at step 2, react-strict at step 2, vue at step 2, svelte-runes at step 2, svelte-store at step 2, solid at step 2)',
		]);

		// Two markers that each leave runners going, and together leave none:
		// one stops the machine, the other every runner on a page.
		const stop = (scope: Partial<AnyStep["knownIssue"] & object>): AnyStep => ({
			expect: { step: "a" },
			knownIssue: { finding, observed: { step: "b" }, stops: true, ...scope },
		});
		expect(
			problems([
				stop({ environments: ["machine"] }),
				{ expect: { step: "a" } },
				stop({ environments: ["dom"] }),
				{ expect: { step: "a" } },
				{ expect: { step: "a" } },
			]),
		).toEqual([
			'probe, step 3: no runner reaches this step or any after it: markers with "stops" end the walkthrough in every runner (machine at step 0, vanilla at step 2, react at step 2, react-strict at step 2, vue at step 2, svelte-runes at step 2, svelte-store at step 2, solid at step 2)',
		]);
		// Disjoint stops that leave one runner going are fine.
		expect(
			problems([
				stop({ environments: ["machine"] }),
				stop({ runners: ["bindings"] }),
				{ expect: { step: "a" } },
			]),
		).toEqual([]);
		// A marker for the busy flags names the flags of one environment.
		expect(
			problems([
				{
					expect: { step: "a" },
					knownIssue: { finding, observed: { flags: ["isBusy"] } },
				},
			]),
		).toEqual([
			'probe, step 0: "flags" names other flags headless than in a runner, and the marker applies in both',
		]);

		// A marker for the bindings on a walkthrough that only runs headless.
		expect(
			problems(
				[
					{
						expect: { step: "a" },
						knownIssue: {
							finding,
							runners: ["bindings"],
							observed: { step: "b" },
						},
					},
				],
				["machine"],
			),
		).toEqual([
			'probe, step 0: the marker "FINDING-0: example" applies in no runner of the walkthrough',
		]);
	});

	it("keeps the runner probes out of the catalog", () => {
		for (const probe of probeScenarios) {
			expect(scenarios).not.toContain(probe);
			expect(scenarios.map((scenario) => scenario.id)).not.toContain(probe.id);
		}
	});
});

// A probe is a scenario like any other, so it passes the same checks.
describe.each(
	[...scenarios, ...probeScenarios].map(
		(scenario) => [scenario.id, scenario] as const,
	),
)("scenario %s", (_id, scenario: AnyScenario) => {
	it("has at least one walkthrough, with unique kebab-case ids", () => {
		const ids = scenario.walkthroughs.map((walkthrough) => walkthrough.id);
		expect(ids.length).toBeGreaterThan(0);
		expect(new Set(ids).size).toBe(ids.length);
		for (const id of ids) {
			expect(id).toMatch(KEBAB_CASE);
		}
		for (const walkthrough of scenario.walkthroughs) {
			expect(walkthrough.steps.length, walkthrough.id).toBeGreaterThan(0);
			expect(walkthrough.environments ?? ["machine"]).not.toHaveLength(0);
		}
	});

	it("can be run by the generic runner: at least one walkthrough is not headless-only", () => {
		// Every scenario is listed in the Scenarios view of the example apps,
		// so the runners must be held to at least one path through it.
		expect(walkthroughCases("dom", [scenario]).length).toBeGreaterThan(0);
	});

	it("names a test file for every feature it leaves to dedicated tests", () => {
		expect(dedicatedTestProblems(scenario, testFiles)).toEqual([]);
	});

	it("collects every action it leaves pending and only uses what it declares", () => {
		const instance = scenario.create();
		for (const walkthrough of scenario.walkthroughs) {
			expect(pendingProblems(scenario, instance, walkthrough)).toEqual([]);
		}
	});

	it("marks known issues where they can show, one marker per runner", () => {
		for (const walkthrough of scenario.walkthroughs) {
			expect(markerProblems(walkthrough)).toEqual([]);
		}
	});

	it("declares fields only for steps of the definition", () => {
		const { definition } = scenario.create();
		expect(Object.keys(definition.steps)).toEqual(
			expect.arrayContaining(Object.keys(scenario.fields)),
		);
	});

	it("declares fields the initial data can fill", () => {
		const { initialData, context } = scenario.create();
		for (const [stepId, fields] of Object.entries(scenario.fields)) {
			const names = fields.map((field) => field.name);
			expect(new Set(names).size, `duplicate field on ${stepId}`).toBe(
				names.length,
			);
			for (const field of fields) {
				const where = `${stepId}.${field.name}`;
				expect(initialData, where).toHaveProperty(field.name);
				if (field.kind === "select" || field.kind === "radio") {
					const values = fieldOptions(field, initialData, context).map(
						(option) => option.value,
					);
					// Options that depend on the data may start empty.
					if (typeof field.options !== "function") {
						expect(values.length, where).toBeGreaterThan(0);
					}
					expect(new Set(values).size, where).toBe(values.length);
					expect(values, where).not.toContain("");
				}
				// The initial value must be one the control can show. A radio
				// group may start with nothing selected.
				const initial = initialData[field.name];
				if (!(field.kind === "radio" && initial === "")) {
					expect(
						() =>
							assertFieldValue(
								field,
								initial,
								fieldOptions(field, initialData, context).map(
									(option) => option.value,
								),
							),
						where,
					).not.toThrow();
				}
			}
		}
	});

	it("only walks to steps and fills fields that exist", () => {
		const { definition } = scenario.create();
		const fieldNames = new Set(
			Object.values(scenario.fields).flatMap((fields) =>
				fields.map((field) => field.name),
			),
		);
		for (const walkthrough of scenario.walkthroughs) {
			for (const step of walkthrough.steps) {
				if (step.do === "back") {
					// The runners have no goBack control.
					expect(walkthrough.environments, walkthrough.id).toEqual(["machine"]);
				}
				if (step.do === "goTo") {
					expect(definition.steps, walkthrough.id).toHaveProperty([step.step]);
				}
				if (step.do === "fill") {
					for (const name of Object.keys(step.data)) {
						expect(fieldNames.has(name), `${walkthrough.id}: ${name}`).toBe(
							true,
						);
					}
				}
			}
		}
	});

	it("creates independent instances", () => {
		const first = scenario.create();
		const second = scenario.create();

		expect(second.definition).not.toBe(first.definition);
		expect(second.initialData).not.toBe(first.initialData);
		expect(second.initialData).toEqual(first.initialData);
		if (first.context !== undefined) {
			expect(second.context).not.toBe(first.context);
		}
		for (const plugin of first.plugins ?? []) {
			expect(second.plugins).not.toContain(plugin);
		}

		for (const data of Object.values(first.resets ?? {})) {
			expect(Object.values(second.resets ?? {})).not.toContain(data);
		}
		if (scenario.createFixture) {
			expect(scenario.createFixture()).not.toBe(scenario.createFixture());
		}

		// Changing one instance's data must not leak into the next one.
		const before = structuredClone(second.initialData);
		for (const key of Object.keys(first.initialData)) {
			first.initialData[key] = "changed";
		}
		expect(second.initialData).toEqual(before);
		expect(scenario.create().initialData).toEqual(before);
	});
});

describe("walkthroughs on WizardMachine", () => {
	// One test per walkthrough, under its full name: `-t "<scenario> / <walkthrough>"` finds it.
	for (const { name, scenario, walkthrough } of [
		...walkthroughCases("machine"),
		...probeCases("machine"),
	]) {
		it(name, async () => {
			const result = await assertWalkthrough(
				scenario,
				walkthrough,
				createMachineDriver,
			);
			if (result.knownIssues.length > 0) {
				console.warn(result.message);
			}
		});
	}
});

describe("walkthroughs that must fail on WizardMachine", () => {
	// One test per walkthrough, under its full name: `-t "<scenario> / <walkthrough>"` finds it.
	for (const { name, scenario, walkthrough, problems } of probeFailureCases(
		"machine",
	)) {
		it(name, async () => {
			const result = await runWalkthrough(
				scenario,
				walkthrough,
				createMachineDriver,
			);

			expect(result.failure?.problems).toEqual(problems);
		});
	}
});
