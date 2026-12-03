// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import {
	type AnyScenario,
	type DriverAction,
	getScenario,
	TEST_IDS,
	type WizardDriver,
	walkthroughCases,
} from "../src";
import {
	assertWalkthrough,
	asyncProbeScenario,
	type DriverFactory,
	probeCases,
	probeFailureCases,
	probeScenario,
	runWalkthrough,
} from "../src/testing";
import {
	createDomDriver,
	RunnerContractError,
} from "../src/testing/dom-driver";
import {
	mountVanillaRunner,
	type VanillaRunnerOptions,
} from "./fixtures/vanilla-runner";

type AnyWalkthrough = AnyScenario["walkthroughs"][number];
type AnyStep = AnyWalkthrough["steps"][number];
type AnyOptions = AnyWalkthrough["options"];

// Failing lookups and expectations are polled until a timeout: keep it short.
const FAST = { timeoutMs: 40 };

const newsletter = getScenario("newsletter-signup") as AnyScenario;
const checkout = getScenario("checkout") as AnyScenario;

// Set by the tests that mount a runner themselves. A runner mounted for a
// walkthrough is unmounted by its driver.
let unmount: (() => Promise<void>) | undefined;

afterEach(async () => {
	await unmount?.();
	unmount = undefined;
	document.body.replaceChildren();
});

/** Mounts the reference runner and connects the DOM driver to it. */
const vanilla =
	(
		render: VanillaRunnerOptions["render"],
		driverOptions: Partial<Parameters<typeof createDomDriver>[1]> = {},
	): DriverFactory =>
	({ scenario, createOptions, fixture }) => {
		const mounted = mountVanillaRunner(document.body, scenario, {
			createOptions,
			fixture,
			render,
		});
		// The driver unmounts: at the end of the run and before a remount.
		return createDomDriver(scenario, {
			runner: "vanilla",
			...driverOptions,
			unmount: mounted.unmount,
		});
	};

/**
 * Lets the mounted runner finish what it does on its own: it renders once
 * more when its navigation flags are in. What a test damages after that
 * stays damaged.
 */
const settled = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

/** One gesture and its result, the way the interpreter does an awaited step. */
const perform = async (driver: WizardDriver, action: DriverAction) =>
	driver.settle(await driver.start(action));

const probe = (steps: AnyStep[], options?: object): AnyWalkthrough => ({
	id: "probe",
	title: "Probe walkthrough",
	options: options as AnyOptions,
	steps,
});

describe.each([
	"sync",
	"deferred",
] as const)("walkthroughs through the DOM driver (%s rendering)", (render) => {
	// One test per walkthrough, under its full name: `-t "<scenario> / <walkthrough>"` finds it.
	for (const { name, scenario, walkthrough } of [
		...walkthroughCases("dom"),
		...probeCases("dom"),
	]) {
		it(name, async () => {
			await assertWalkthrough(scenario, walkthrough, vanilla(render));
		});
	}

	for (const { name, scenario, walkthrough, problems } of probeFailureCases(
		"dom",
	)) {
		it(`fails as it must: ${name}`, async () => {
			const result = await runWalkthrough(
				scenario,
				walkthrough,
				vanilla(render),
			);

			expect(result.failure?.problems).toEqual(problems);
		});
	}
});

describe("the DOM driver fails when the wizard does not do what is expected", () => {
	it("reports a wrong expected step", async () => {
		const result = await runWalkthrough(
			newsletter,
			probe([
				{ do: "fill", data: { email: "ada@example.com" } },
				{ do: "next", expect: { step: "confirm" } },
			]),
			vanilla("deferred"),
			FAST,
		);

		expect(result.passed).toBe(false);
		expect(result.environment).toBe("dom");
		expect(result.runner).toBe("vanilla");
		expect(result.message).toBe(
			[
				'Scenario "newsletter-signup", walkthrough "probe" (Probe walkthrough) failed in the dom environment (runner "vanilla"):',
				'  step 2 of 2 (index 1): {"do":"next"}',
				'    - step: expected "confirm", got "preferences"',
			].join("\n"),
		);
	});

	it("reports a refusal with the errors the runner shows", async () => {
		const result = await runWalkthrough(
			newsletter,
			probe([{ do: "next" }]),
			vanilla("sync"),
			FAST,
		);

		expect(result.failure?.problems).toEqual([
			'expected "next" to go through, but it was refused: validation errors {"email":"email is required"}',
		]);
	});

	it("reports a refusal with the banner the runner shows", async () => {
		const result = await runWalkthrough(
			newsletter,
			probe([{ do: "previous" }]),
			vanilla("sync"),
			FAST,
		);

		expect(result.failure?.problems).toEqual([
			'expected "previous" to go through, but it was refused: No previous step available',
		]);
	});

	it("reports wrong data, errors, statuses and progress read from the DOM", async () => {
		const result = await runWalkthrough(
			checkout,
			probe([
				{ do: "fill", data: { quantity: 0 } },
				{
					do: "next",
					refused: true,
					expect: {
						data: { quantity: 1 },
						errors: [],
						statuses: { cart: "active" },
						progress: 25,
						visibleFields: ["quantity"],
						banner: "Boom",
						isLastStep: true,
						completed: true,
					},
				},
			]),
			vanilla("deferred"),
			FAST,
		);

		expect(result.failure?.problems).toEqual([
			"completed: expected true, got false",
			"isLastStep: expected true, got false",
			"progress: expected 25, got 0",
			'banner: expected "Boom", got null',
			'errors: expected [], got ["quantity"]',
			'statuses.cart: expected "active", got "error"',
			"data.quantity: expected 1, got 0",
			'field "quantity" shows: expected 1, got 0',
			'visibleFields: expected ["quantity"], got ["quantity","hasPromoCode"]',
		]);
	});

	it("reports what the binding derives: its loading and navigation slices", async () => {
		const result = await runWalkthrough(
			newsletter,
			probe([
				{
					expect: {
						loading: { isNavigating: true },
						navigation: { isLastStep: true, canGoPrevious: true },
						summary: { valid: true },
						options: { email: ["a"] },
					},
				},
			]),
			vanilla("sync"),
			FAST,
		);

		expect(result.failure?.problems).toEqual([
			'options.email: expected ["a"], got undefined',
			'summary: expected {"valid":true}, got null',
			"loading.isNavigating: expected true, got false",
			"navigation.isLastStep: expected true, got false",
			"navigation.canGoPrevious: expected true, got false",
		]);
	});

	it("refuses an expectation that checks nothing a runner can show", async () => {
		// History and events are headless-only. Skipped in silence, this step
		// would pass in every runner without having looked at anything.
		const result = await runWalkthrough(
			newsletter,
			probe([{ expect: { history: ["nowhere"], events: ["nothing"] } }]),
			vanilla("sync"),
			FAST,
		);

		expect(result.passed).toBe(false);
		expect(result.failure?.problems).toEqual([
			'the expectation {"history":["nowhere"],"events":["nothing"]} checks nothing in the dom environment: state something both environments can see, or restrict the walkthrough with "environments"',
		]);
	});

	it("checks what both can see and leaves out what only the machine can", async () => {
		const result = await runWalkthrough(
			newsletter,
			probe([{ expect: { step: "email", history: ["nowhere"] } }]),
			vanilla("sync"),
			FAST,
		);

		expect(result.passed).toBe(true);
	});

	it("refuses to fill a field the scenario does not declare on the step", async () => {
		const result = await runWalkthrough(
			newsletter,
			probe([{ do: "fill", data: { frequency: "weekly" } }]),
			vanilla("sync"),
			FAST,
		);

		expect(result.failure?.problems).toEqual([
			'the driver could not perform "fill": field "frequency" is not listed in the scenario\'s fields for step "email"',
		]);
	});

	it("cannot go back several steps: the runners have no control for it", async () => {
		const result = await runWalkthrough(
			newsletter,
			probe([{ do: "back", steps: 1 }]),
			vanilla("sync"),
			FAST,
		);

		expect(result.failure?.problems[0]).toContain(
			'"back" is a headless-only action',
		);
	});

	it("refuses to fill a declared field that is hidden", async () => {
		const result = await runWalkthrough(
			checkout,
			probe([{ do: "fill", data: { promoCode: "WELCOME10" } }]),
			vanilla("sync", FAST),
			FAST,
		);

		expect(result.failure?.problems[0]).toContain(
			'no [data-testid="field-input"][data-field="promoCode"] is rendered on step "cart"',
		);
	});

	it("refuses a value the control cannot hold, before it types anything", async () => {
		// A date input clears "2026-02-31". Written anyway, the driver would
		// wait for a value the data will never hold.
		const typed: string[] = [];
		const record = (event: Event): void => {
			const control = event.target as HTMLInputElement;
			if (control.type === "date") {
				typed.push(control.value);
			}
		};
		document.body.addEventListener("input", record);

		try {
			const result = await runWalkthrough(
				checkout,
				probe([
					{ do: "next" },
					{ do: "fill", data: { shippingMethod: "delivery" } },
					{ do: "next", expect: { step: "delivery-address" } },
					{ do: "fill", data: { deliveryDate: "2026-02-31" } },
				]),
				vanilla("sync"),
				FAST,
			);

			expect(result.failure?.stepIndex).toBe(3);
			expect(result.failure?.problems).toEqual([
				'the driver could not perform "fill": cannot fill date field "deliveryDate" with "2026-02-31": expected a calendar date as "YYYY-MM-DD" or ""',
			]);
			expect(typed).toEqual([]);
		} finally {
			document.body.removeEventListener("input", record);
		}
	});
});

describe("the DOM driver waits for a wizard that is still working", () => {
	it("does not accept a state that an error is about to change", async () => {
		// The welcome service fails after the reset, a moment later. reset()
		// has returned by then, and "first step, no banner" is true until the
		// error arrives: a driver that polled for it would pass too early.
		const result = await runWalkthrough(
			asyncProbeScenario,
			probe(
				[
					{ expect: { step: "intro", banner: null } },
					{ do: "reset", expect: { step: "intro", banner: null } },
				],
				{ failWelcomeAfterReset: true, latencyMs: 20 },
			),
			vanilla("deferred"),
		);

		expect(result.failure?.stepIndex).toBe(1);
		expect(result.failure?.problems).toEqual([
			'banner: expected null, got "The welcome service is down"',
		]);
	});

	it("fails when the wizard never finishes entering its first step", async () => {
		const result = await runWalkthrough(
			asyncProbeScenario,
			probe([{ expect: { step: "intro" } }], { hold: ["welcome"] }),
			vanilla("sync"),
			FAST,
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
		const result = await runWalkthrough(
			asyncProbeScenario,
			probe([{ do: "fill", data: { topic: "repair" } }], {
				lazyIntro: true,
				hold: ["load:intro"],
			}),
			vanilla("deferred"),
			FAST,
		);

		expect(result.failure?.problems).toEqual([
			"the wizard did not become idle after it was mounted",
			'busy: expected [], got ["load:intro"]',
			'flags: expected [], got ["isEntering","isLoadingStep"]: nothing is supposed to run and these busy flags of the library are on',
		]);
	});

	it("fails an awaited action that does not settle", async () => {
		const result = await runWalkthrough(
			asyncProbeScenario,
			probe(
				[
					{ do: "fill", data: { topic: "repair", slot: "09:00" } },
					{ do: "next" },
				],
				{ hold: ["check"] },
			),
			vanilla("sync", FAST),
			FAST,
		);

		expect(result.failure?.problems).toEqual([
			'the driver could not perform "next": action 1 (next) did not settle within 40 ms: its entry in the action log is still "pending". Start it with "pending" when the walkthrough means to go on while it runs.',
		]);
	});

	it("tells two overlapping clicks apart", async () => {
		// The first click is still validating when the second is refused. One
		// "last result" on the runner could not say which of them that was.
		const result = await runWalkthrough(
			asyncProbeScenario,
			probe(
				[
					{ do: "fill", data: { topic: "repair", slot: "09:00" } },
					{
						do: "next",
						pending: "first",
						expect: { busy: ["first", "validate:intro"] },
					},
					{
						do: "next",
						pending: "second",
						expect: { busy: ["first", "validate:intro"] },
					},
					{ do: "release", gate: "check" },
					// Swapped on purpose: the second was refused, the first moved.
					{ do: "await", pending: "second" },
					{ do: "await", pending: "first", refused: true },
				],
				{ hold: ["check"] },
			),
			vanilla("deferred"),
			FAST,
		);

		expect(result.failure?.stepIndex).toBe(4);
		expect(result.failure?.problems[0]).toContain(
			'expected "next" to go through, but it was refused',
		);
	});

	it("needs to be told what is running while an action is pending", async () => {
		const result = await runWalkthrough(
			asyncProbeScenario,
			probe(
				[
					{ do: "fill", data: { topic: "repair", slot: "09:00" } },
					{ do: "next", pending: "first", expect: { step: "intro" } },
				],
				{ hold: ["check"] },
			),
			vanilla("sync"),
			FAST,
		);

		expect(result.failure?.problems).toEqual([
			'"first" is still pending: an expectation that is checked meanwhile must say what is running in "busy"',
		]);
	});

	it("fails a walkthrough that never collects an action it left pending", async () => {
		const result = await runWalkthrough(
			asyncProbeScenario,
			probe([
				{ do: "fill", data: { topic: "repair", slot: "09:00" } },
				{ do: "next", pending: "first" },
			]),
			vanilla("sync"),
			FAST,
		);

		expect(result.failure?.problems).toEqual([
			'the walkthrough ended while "first" was still pending: collect every action started with "pending" with { do: "await", pending: "<name>" }',
		]);
	});
});

describe("the DOM driver does not take a broken binding for a refusal", () => {
	const mountBroken =
		(patchBinding: VanillaRunnerOptions["patchBinding"]): DriverFactory =>
		({ scenario, createOptions, fixture }) => {
			const mounted = mountVanillaRunner(document.body, scenario, {
				createOptions,
				fixture,
				patchBinding,
			});
			return createDomDriver(scenario, {
				runner: "vanilla",
				...FAST,
				unmount: mounted.unmount,
			});
		};

	it("fails when navigation rejects, even where a refusal is expected", async () => {
		// Navigation of a binding never rejects. A runner that caught the
		// rejection would report this as "refused", and the step would pass.
		const result = await runWalkthrough(
			newsletter,
			probe([{ do: "next", refused: true, expect: { step: "email" } }]),
			mountBroken(() => ({
				goNext: () => Promise.reject(new TypeError("goNext exploded")),
			})),
			FAST,
		);

		expect(result.passed).toBe(false);
		expect(result.failure?.problems).toEqual([
			'the driver could not perform "next": action 1 (next) broke the binding contract: goNext() rejected with TypeError: goNext exploded: a binding\'s navigation and submit() never reject, they resolve false',
		]);
	});

	it.each([
		["nothing", undefined, "undefined"],
		["a truthy value", "yes", '"yes"'],
	])("fails when navigation resolves %s instead of a boolean", async (_what, value, shown) => {
		const result = await runWalkthrough(
			newsletter,
			probe([{ do: "previous", refused: true }]),
			mountBroken(() => ({ goPrevious: () => Promise.resolve(value) })),
			FAST,
		);

		expect(result.failure?.problems).toEqual([
			`the driver could not perform "previous": action 1 (previous) broke the binding contract: goPrevious() resolved ${shown}: a binding resolves true when the wizard moved and false when it did not`,
		]);
	});

	it("fails when submit() rejects", async () => {
		const result = await runWalkthrough(
			newsletter,
			probe([
				{ do: "fill", data: { email: "ada@example.com" } },
				{ do: "next" },
				{ do: "fill", data: { frequency: "weekly" } },
				{ do: "next", expect: { step: "confirm", isLastStep: true } },
				{ do: "next", refused: true },
			]),
			mountBroken(() => ({
				submit: () => Promise.reject(new Error("submit exploded")),
			})),
			FAST,
		);

		expect(result.failure?.stepIndex).toBe(4);
		expect(result.failure?.problems[0]).toContain(
			"action 3 (submit) broke the binding contract: submit() rejected with Error: submit exploded",
		);
	});

	it("still takes a rejected cancel() for a refusal: a cancel handler threw", async () => {
		const result = await runWalkthrough(
			newsletter,
			probe([{ do: "cancel", refused: true, expect: { step: "email" } }]),
			mountBroken(() => ({
				cancel: () => Promise.reject(new Error("the handler threw")),
			})),
			FAST,
		);

		expect(result.passed).toBe(true);
	});

	it("fails when reset() returns something", async () => {
		const driver = await mountBroken(() => ({
			reset: () => Promise.resolve(),
		}))({ scenario: newsletter, createOptions: undefined, fixture: undefined });
		unmount = () => driver.dispose();

		await expect(perform(driver, { do: "reset" })).rejects.toThrow(
			"action 1 (reset) broke the binding contract: reset() returned a promise: a binding's reset() returns nothing",
		);
	});

	it("fails every later read once an action has broken the contract", async () => {
		const driver = await mountBroken(() => ({
			goNext: () => Promise.reject(new Error("goNext exploded")),
		}))({ scenario: newsletter, createOptions: undefined, fixture: undefined });
		unmount = () => driver.dispose();

		await expect(perform(driver, { do: "next" })).rejects.toThrow(
			RunnerContractError,
		);
		await expect(driver.read()).rejects.toThrow(
			"action 1 (next) broke the binding contract",
		);
	});

	it("does not let a knownIssue marker cover a broken binding", async () => {
		const result = await runWalkthrough(
			newsletter,
			probe([
				{
					do: "next",
					refused: true,
					knownIssue: {
						finding: "FINDING-0: example",
						observed: { result: "ok" },
					},
				},
			]),
			mountBroken(() => ({
				goNext: () => Promise.reject(new Error("goNext exploded")),
			})),
			FAST,
		);

		expect(result.passed).toBe(false);
		expect(result.knownIssues).toEqual([]);
		expect(result.failure?.problems[1]).toContain("it failed in another way");
	});
});

describe("a knownIssue marker covers the announced mismatch and nothing else", () => {
	// The bug these tests mark is reproduced by patching the reference runner:
	// a binding that reports a vetoed move as made, which is what the bindings
	// did until FINDING-2 was fixed. The finding number is a placeholder.
	const EXAMPLE_FINDING =
		"FINDING-0: a runner reports a vetoed move as a move that was made";
	const unmarkedVetoStep = probeScenario.walkthroughs.find(
		(walkthrough) => walkthrough.id === "plugin-veto",
	)?.steps[0] as AnyStep;
	const vetoStep = {
		...unmarkedVetoStep,
		knownIssue: {
			finding: EXAMPLE_FINDING,
			environments: ["dom"],
			observed: { result: "ok" },
		},
	} as AnyStep;

	/** The reference runner with the bug: every Next resolves `true`. */
	const buggy: DriverFactory = ({ scenario, createOptions, fixture }) => {
		const mounted = mountVanillaRunner(document.body, scenario, {
			createOptions,
			fixture,
			patchBinding: (binding) => ({
				goNext: () => Promise.resolve(binding.goNext()).then(() => true),
			}),
		});
		return createDomDriver(scenario, {
			runner: "vanilla",
			...FAST,
			unmount: mounted.unmount,
		});
	};

	it("fails as announced on a runner that has the bug", async () => {
		const result = await runWalkthrough(
			probeScenario,
			probe([vetoStep]),
			buggy,
			FAST,
		);

		expect(result.passed).toBe(true);
		expect(result.knownIssues).toHaveLength(1);
		expect(result.knownIssues[0]?.problems).toEqual([
			'expected "next" to be reported as a move that was not made, but it went through',
		]);
	});

	it("fails when the button does nothing: the driver could not act", async () => {
		const result = await runWalkthrough(
			probeScenario,
			probe([vetoStep]),
			({ scenario }) => {
				const mounted = mountVanillaRunner(document.body, scenario);
				// A runner whose primary button has lost its handler.
				const deaden = (): void => {
					const button = document.body.querySelector(
						`[data-testid="${TEST_IDS.primary}"]:not([data-dead])`,
					);
					if (button) {
						const dead = button.cloneNode(true) as HTMLElement;
						dead.setAttribute("data-dead", "");
						button.replaceWith(dead);
					}
				};
				const observer = new MutationObserver(deaden);
				observer.observe(document.body, { childList: true, subtree: true });
				deaden();
				return createDomDriver(scenario, {
					runner: "vanilla",
					...FAST,
					unmount: async () => {
						observer.disconnect();
						await mounted.unmount();
					},
				});
			},
			FAST,
		);

		expect(result.passed).toBe(false);
		expect(result.knownIssues).toEqual([]);
		expect(result.failure?.problems).toEqual([
			'the driver could not perform "next": clicked [data-testid="primary"] but no action was logged: every contract button adds a [data-testid="action"] entry when it is clicked',
			`this step is marked knownIssue ("${EXAMPLE_FINDING}"), which announces exactly {"result":"ok"}: it failed in another way`,
		]);
	});

	it("fails when the wizard moves although the move was vetoed", async () => {
		// The same step on a wizard without the plugin: the result is "ok", as
		// the marker announces, but the wizard is on another step.
		const withoutPlugins: AnyScenario = {
			...probeScenario,
			create: (options, fixture) => ({
				...probeScenario.create(options, fixture),
				plugins: undefined,
			}),
		};

		const result = await runWalkthrough(
			withoutPlugins,
			probe([vetoStep]),
			buggy,
			FAST,
		);

		expect(result.passed).toBe(false);
		expect(result.knownIssues).toEqual([]);
		expect(result.failure?.problems).toEqual(
			expect.arrayContaining([
				'expected "next" to be reported as a move that was not made, but it went through',
				'step: expected "form", got "summary"',
				expect.stringContaining("it failed in another way"),
			]),
		);
	});

	it("fails once the bug is fixed, and needs only the marker removed", async () => {
		// The reference runner reports a vetoed move as it is documented to.
		const marked = await runWalkthrough(
			probeScenario,
			probe([vetoStep]),
			vanilla("sync", FAST),
			FAST,
		);
		const cleaned = await runWalkthrough(
			probeScenario,
			probe([unmarkedVetoStep]),
			vanilla("sync", FAST),
			FAST,
		);

		expect(marked.failure?.problems).toEqual([
			`this step is marked knownIssue ("${EXAMPLE_FINDING}") but it passed: the issue no longer reproduces, remove the marker`,
		]);
		expect(cleaned.passed).toBe(true);
	});
});

describe("the DOM driver detects a runner that breaks the contract", () => {
	const driverFor = (scenario: AnyScenario) =>
		createDomDriver(scenario, { runner: "vanilla", ...FAST });

	/** Mounts the reference runner, then lets the test damage what it rendered. */
	const mount = async (scenario: AnyScenario): Promise<HTMLElement> => {
		unmount = mountVanillaRunner(document.body, scenario).unmount;
		await settled();
		return document.body.querySelector(
			`[data-testid="${TEST_IDS.root}"]`,
		) as HTMLElement;
	};

	const byTestId = <E extends HTMLElement = HTMLElement>(testId: string): E =>
		document.body.querySelector(`[data-testid="${testId}"]`) as E;

	it("reads a healthy runner", async () => {
		await mount(checkout);

		await expect(driverFor(checkout).read()).resolves.toMatchObject({
			step: "cart",
			completed: false,
			isLastStep: false,
			errors: {},
			banner: null,
			progress: 0,
			data: { quantity: 1, hasPromoCode: false },
			fields: { quantity: 1, hasPromoCode: false },
			options: {},
			isLoadingStep: false,
			isEntering: false,
			summary: null,
			work: [],
			unsettled: [],
			flags: [],
			runner: {
				loading: {
					isValidating: false,
					isSubmitting: false,
					isNavigating: false,
					isLoadingStep: false,
					isEntering: false,
				},
				navigation: { isFirstStep: true, isLastStep: false },
			},
		});
	});

	it("needs a root element", async () => {
		await expect(driverFor(newsletter).read()).rejects.toThrow(
			RunnerContractError,
		);
		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'no [data-testid="scenario-runner"] element is rendered',
		);
	});

	it("needs exactly one root element", async () => {
		document.body.append((await mount(newsletter)).cloneNode(true));

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'2 [data-testid="scenario-runner"] elements are rendered',
		);
	});

	it("checks which scenario the runner renders", async () => {
		await mount(newsletter);

		await expect(driverFor(checkout).read()).rejects.toThrow(
			'the runner renders scenario "newsletter-signup", expected "checkout"',
		);
	});

	it.each([
		["data-step", "has no data-step attribute"],
		["data-completed", "has no data-completed attribute"],
		["data-work", "has no data-work attribute"],
	])("needs %s on the root", async (name, message) => {
		(await mount(newsletter)).removeAttribute(name);

		await expect(driverFor(newsletter).read()).rejects.toThrow(message);
	});

	it.each([
		[TEST_IDS.primary],
		[TEST_IDS.previous],
		[TEST_IDS.reset],
		[TEST_IDS.cancel],
		[TEST_IDS.validate],
		[TEST_IDS.progress],
		[TEST_IDS.loading],
		[TEST_IDS.navigation],
		[TEST_IDS.data],
	])("needs the %s element", async (testId) => {
		await mount(newsletter);
		byTestId(testId).remove();

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			`expected exactly one [data-testid="${testId}"], found 0`,
		);
	});

	it("needs the data dump to be JSON", async () => {
		await mount(newsletter);
		byTestId(TEST_IDS.data).textContent = "[object Object]";

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			"must contain JSON.stringify(data)",
		);
	});

	it("needs every visible field, in the scenario's order", async () => {
		await mount(newsletter);
		byTestId(TEST_IDS.fieldInput).remove();

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'step "email" must render the fields ["email","name"] in this order, but renders ["name"]',
		);
	});

	it("needs the declared kind on every control", async () => {
		await mount(newsletter);
		byTestId(TEST_IDS.fieldInput).setAttribute("data-kind", "text");

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'control of field "email" has data-kind="text", expected "email"',
		);
	});

	it("needs controls that show the wizard data", async () => {
		await mount(newsletter);
		byTestId<HTMLInputElement>(TEST_IDS.fieldInput).value = "stale";

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'the control of field "email" shows "stale" but the wizard data holds ""',
		);
	});

	it("needs controls that write to the wizard data", async () => {
		await mount(newsletter);
		// A control without a handler: typing changes nothing.
		const input = byTestId(TEST_IDS.fieldInput);
		input.replaceWith(input.cloneNode(true));

		await expect(
			perform(driverFor(newsletter), {
				do: "fill",
				data: { email: "ada@example.com" },
			}),
		).rejects.toThrow(
			'field "email" was set to "ada@example.com" but the wizard data holds ""',
		);
	});

	it("needs contract buttons that are enabled", async () => {
		await mount(newsletter);
		byTestId<HTMLButtonElement>(TEST_IDS.primary).disabled = true;

		await expect(
			perform(driverFor(newsletter), { do: "next" }),
		).rejects.toThrow(
			'[data-testid="primary"] is disabled; contract buttons must stay enabled',
		);
	});

	it("needs every button to log the action it starts", async () => {
		await mount(newsletter);
		// A button whose click does nothing.
		const button = byTestId(TEST_IDS.previous);
		button.replaceWith(button.cloneNode(true));

		await expect(
			perform(driverFor(newsletter), { do: "previous" }),
		).rejects.toThrow(
			'clicked [data-testid="previous"] but no action was logged',
		);
	});

	it("needs a step button for the goTo target", async () => {
		await mount(newsletter);

		await expect(
			perform(driverFor(newsletter), { do: "goTo", step: "nowhere" }),
		).rejects.toThrow(
			'expected exactly one [data-testid="step"][data-step-id="nowhere"], found 0',
		);
	});

	it("needs goTo options that reflect their state", async () => {
		await mount(newsletter);
		const option = byTestId(TEST_IDS.gotoOption);
		option.replaceWith(option.cloneNode(true));

		await expect(
			perform(driverFor(newsletter), {
				do: "goTo",
				step: "confirm",
				options: { skipValidation: true },
			}),
		).rejects.toThrow(
			'[data-testid="goto-option"] must reflect its state in data-checked: expected "true", got "false"',
		);
	});
});

describe("the DOM driver does not read a broken runner as a valid state", () => {
	const driverFor = (scenario: AnyScenario) =>
		createDomDriver(scenario, { runner: "vanilla", ...FAST });

	const mount = async (scenario: AnyScenario): Promise<HTMLElement> => {
		unmount = mountVanillaRunner(document.body, scenario).unmount;
		await settled();
		return document.body.querySelector(
			`[data-testid="${TEST_IDS.root}"]`,
		) as HTMLElement;
	};

	const byTestId = <E extends HTMLElement = HTMLElement>(testId: string): E =>
		document.body.querySelector(`[data-testid="${testId}"]`) as E;

	it("needs data-completed to be true or false", async () => {
		// "typo" is not "true", so it would satisfy `completed: false`.
		(await mount(newsletter)).setAttribute("data-completed", "typo");

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'[data-testid="scenario-runner"] has data-completed="typo", expected "true" or "false"',
		);
	});

	it("needs data-valid to be true or false", async () => {
		(await mount(newsletter)).removeAttribute("data-valid");

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'[data-testid="scenario-runner"] has no data-valid attribute',
		);
	});

	it("needs the options a field declares, and distinct ones where they are computed", async () => {
		await mount(asyncProbeScenario);
		const driver = driverFor(asyncProbeScenario);
		await perform(driver, { do: "fill", data: { topic: "repair" } });
		// `slot` computes its options from the data: the driver cannot know
		// them, but it knows that no option comes twice.
		const slot = document.body.querySelectorAll<HTMLSelectElement>(
			`select[data-testid="${TEST_IDS.fieldInput}"]`,
		)[1] as HTMLSelectElement;
		slot.append(slot.options[1]?.cloneNode(true) as Node);

		await expect(driver.read()).rejects.toThrow(
			'select field "slot" must render options with distinct, non-empty values, but renders ["09:00","10:30","09:00"]',
		);
	});

	it("needs data-work to be a list of labels", async () => {
		(await mount(newsletter)).setAttribute("data-work", "none");

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'data-work of [data-testid="scenario-runner"] must be JSON, got: none',
		);
	});

	it("needs one step button per step", async () => {
		await mount(newsletter);
		// Two buttons with one id: the second status would replace the first.
		const duplicate = byTestId(TEST_IDS.step).cloneNode(true) as HTMLElement;
		duplicate.setAttribute("data-status", "completed");
		byTestId(TEST_IDS.step).after(duplicate);

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'step "email" has more than one [data-testid="step"] button',
		);
	});

	it("needs a step button for the current step", async () => {
		(await mount(newsletter)).setAttribute("data-step", "nowhere");

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'the current step "nowhere" has no [data-testid="step"] button',
		);
	});

	it("needs one control per field", async () => {
		await mount(newsletter);
		// Two inputs for one field: only the first would be read.
		const input = byTestId(TEST_IDS.fieldInput);
		input.after(input.cloneNode(true));

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'field "email" must render exactly one control, found 2',
		);
	});

	it("needs one radio per option, in order", async () => {
		await mount(checkout);
		const driver = driverFor(checkout);
		await perform(driver, { do: "next" });
		byTestId(TEST_IDS.fieldInput).remove();

		await expect(driver.read()).rejects.toThrow(
			'radio field "shippingMethod" must render one control per option ["delivery","pickup"], in this order, but renders ["pickup"]',
		);
	});

	it("needs a select that offers the placeholder and the field's options", async () => {
		await mount(asyncProbeScenario);
		byTestId<HTMLSelectElement>(TEST_IDS.fieldInput).options[2]?.remove();

		await expect(driverFor(asyncProbeScenario).read()).rejects.toThrow(
			'select field "topic" must offer the placeholder and the options ["repair","advice"], in this order, but offers ["","repair"]',
		);
	});

	it("needs a progress that is a number", async () => {
		await mount(newsletter);
		byTestId(TEST_IDS.progress).setAttribute("data-percentage", "half");

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'[data-testid="progress"] has data-percentage="half", expected a number',
		);
	});

	it("needs at most one banner", async () => {
		await mount(newsletter);
		const driver = driverFor(newsletter);
		await perform(driver, { do: "previous" });
		const banner = byTestId(TEST_IDS.errorBanner);
		banner.after(banner.cloneNode(true));

		await expect(driver.read()).rejects.toThrow(
			'expected at most one [data-testid="error-banner"], found 2',
		);
	});

	it.each([
		[TEST_IDS.loading, "data-is-navigating"],
		[TEST_IDS.navigation, "data-is-last-step"],
	])("needs true or false in every flag of %s", async (testId, name) => {
		await mount(newsletter);
		byTestId(testId).setAttribute(name, "");

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			`[data-testid="${testId}"] has ${name}="", expected "true" or "false"`,
		);
	});

	it("needs a preload button per step", async () => {
		await mount(newsletter);
		byTestId(TEST_IDS.preload).remove();

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'expected one [data-testid="preload"] button per step ["email","preferences","confirm"], in this order, found ["preferences","confirm"]',
		);
	});

	it("needs both validate-all buttons", async () => {
		await mount(newsletter);
		byTestId(TEST_IDS.validateAll).remove();

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'expected exactly one [data-testid="validate-all"][data-update-statuses="false"], found 0',
		);
	});

	it("needs a button for the reset data a walkthrough names", async () => {
		await mount(asyncProbeScenario);
		const driver = driverFor(asyncProbeScenario);
		await driver.read();
		byTestId(TEST_IDS.resetTo).remove();

		await expect(
			perform(driver, { do: "reset", to: "template" }),
		).rejects.toThrow(
			'expected exactly one [data-testid="reset-to"][data-preset="template"], found 0',
		);
	});
});

describe("the DOM driver holds every runner to the finer rules", () => {
	const driverFor = (scenario: AnyScenario) =>
		createDomDriver(scenario, { runner: "vanilla", ...FAST });

	const mount = async (scenario: AnyScenario): Promise<void> => {
		unmount = mountVanillaRunner(document.body, scenario).unmount;
		await settled();
	};

	const byTestId = <E extends HTMLElement = HTMLElement>(testId: string): E =>
		document.body.querySelector(`[data-testid="${testId}"]`) as E;

	it("needs a number control that keeps what was typed into it", async () => {
		await mount(checkout);
		// A runner that writes the canonical text back after every keystroke,
		// as a one-way `value` binding does.
		const canonicalise = (): void => {
			const control = byTestId<HTMLInputElement>(TEST_IDS.fieldInput);
			control.value = String(Number(control.value));
		};
		document.body.addEventListener("input", canonicalise);

		try {
			await expect(
				perform(driverFor(checkout), { do: "fill", data: { quantity: 2 } }),
			).rejects.toThrow(
				'"2.0" was typed into the number field "quantity" and the runner replaced it with "2": a runner must not overwrite a control\'s text while it already means the data value (2)',
			);
		} finally {
			document.body.removeEventListener("input", canonicalise);
		}
	});

	it("types a number the way a user does, then leaves its canonical text", async () => {
		await mount(checkout);
		const typed: string[] = [];
		const record = (event: Event): void => {
			typed.push((event.target as HTMLInputElement).value);
		};
		document.body.addEventListener("input", record);

		try {
			const driver = driverFor(checkout);
			await perform(driver, { do: "fill", data: { quantity: 2.5 } });
			await perform(driver, { do: "fill", data: { quantity: null } });
			await perform(driver, { do: "fill", data: { quantity: -3 } });

			expect(typed).toEqual(["2.50", "2.5", "", "-3.0", "-3"]);
			expect((await driver.read()).fields).toMatchObject({ quantity: -3 });
		} finally {
			document.body.removeEventListener("input", record);
		}
	});

	it.each([
		["a missing status", null],
		["a status that is no status", "undefined"],
	])("needs the raw status on every step button: %s", async (_name, status) => {
		await mount(newsletter);
		const button = byTestId(TEST_IDS.step);
		if (status === null) {
			button.removeAttribute("data-status");
		} else {
			button.setAttribute("data-status", status);
		}

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			`the button of step "email" has data-status=${JSON.stringify(status)}: it must be state.stepStatuses["email"]`,
		);
	});

	it("needs every validation error exactly once", async () => {
		await mount(newsletter);
		const driver = driverFor(newsletter);
		await perform(driver, { do: "next" });
		const error = byTestId(TEST_IDS.validationError);
		error.after(error.cloneNode(true));

		await expect(driver.read()).rejects.toThrow(
			'the validation error of "email" is rendered more than once',
		);
	});

	it("needs the primary button to read what it does", async () => {
		await mount(newsletter);
		byTestId(TEST_IDS.primary).textContent = "Continue";

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'the primary button has data-action="next" and must read "Next", but reads "Continue"',
		);
	});

	it("needs a known action on the primary button", async () => {
		await mount(newsletter);
		byTestId(TEST_IDS.primary).setAttribute("data-action", "finish");

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'[data-testid="primary"] has data-action="finish", expected "next" or "submit"',
		);
	});

	it("needs goTo checkboxes that show the state they report", async () => {
		await mount(newsletter);
		const driver = driverFor(newsletter);
		await driver.read();
		// Ticked on screen, while the runner still says "false".
		byTestId<HTMLInputElement>(TEST_IDS.gotoOption).checked = true;

		await expect(driver.read()).rejects.toThrow(
			'the goTo option "skipValidation" is ticked but its data-checked is "false"',
		);
	});

	it("needs one goTo checkbox per option", async () => {
		await mount(newsletter);
		const option = byTestId(TEST_IDS.gotoOption);
		option.after(option.cloneNode(true));

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'expected 3 [data-testid="goto-option"] checkboxes, one per goTo option, found 4',
		);
	});

	it("needs a freshly mounted runner: no action logged, no option ticked", async () => {
		await mount(newsletter);
		const first = driverFor(newsletter);
		await perform(first, { do: "reset" });

		// The first driver started that action; a new one meets a used runner.
		await expect(first.read()).resolves.toMatchObject({ step: "email" });
		await expect(driverFor(newsletter).read()).rejects.toThrow(
			"a freshly mounted runner must have an empty action log, but 1 action(s) are logged",
		);
	});

	it("needs every goTo option unticked on mount", async () => {
		await mount(newsletter);
		byTestId(TEST_IDS.gotoOption).setAttribute("data-checked", "true");

		await expect(driverFor(newsletter).read()).rejects.toThrow(
			'a freshly mounted runner must have every goTo option unticked, but "skipValidation" has data-checked="true"',
		);
	});

	it("needs exactly one logged action per click", async () => {
		await mount(newsletter);
		// A click that starts two actions.
		byTestId(TEST_IDS.previous).addEventListener("click", () =>
			byTestId(TEST_IDS.reset).click(),
		);

		await expect(
			perform(driverFor(newsletter), { do: "previous" }),
		).rejects.toThrow(
			"the action log has 2 entries, but the driver started 1 action(s)",
		);
	});

	it("needs the logged action to be the one the button stands for", async () => {
		await mount(newsletter);
		const driver = driverFor(newsletter);
		await driver.read();
		// A Back button that resets instead.
		const button = byTestId(TEST_IDS.previous);
		const impostor = button.cloneNode(true) as HTMLElement;
		impostor.addEventListener("click", () => byTestId(TEST_IDS.reset).click());
		button.replaceWith(impostor);

		await expect(perform(driver, { do: "previous" })).rejects.toThrow(
			'clicked [data-testid="previous"] and action 1 was logged as "reset", expected "previous"',
		);
	});

	it.each([
		[
			"data-action-id",
			"7",
			"the action log must number its entries 1, 2, 3, … in order",
		],
		["data-action-kind", "jump", 'action 1 has data-action-kind="jump"'],
		["data-action-state", "done", 'action 1 has data-action-state="done"'],
	])("needs a well-formed action log: %s", async (name, value, message) => {
		await mount(newsletter);
		const driver = driverFor(newsletter);
		await perform(driver, { do: "reset" });
		byTestId(TEST_IDS.action).setAttribute(name, value);

		await expect(driver.read()).rejects.toThrow(message);
	});

	it("needs a settled action to stay settled", async () => {
		await mount(newsletter);
		const driver = driverFor(newsletter);
		await perform(driver, { do: "previous" });
		byTestId(TEST_IDS.action).setAttribute("data-action-state", "ok");

		await expect(driver.read()).rejects.toThrow(
			'action 1 (previous) had settled as "refused" and now reads "ok": a settled action never changes',
		);
	});
});

describe("the runner probe fails on a runner that gets its subject wrong", () => {
	const walkthrough = (scenario: AnyScenario, id: string): AnyWalkthrough => {
		const found = scenario.walkthroughs.find((entry) => entry.id === id);
		if (!found) {
			throw new Error(`the probe has no walkthrough "${id}"`);
		}
		return found;
	};

	it("notices a wizard that was built without the scenario's plugins", async () => {
		const withoutPlugins: AnyScenario = {
			...probeScenario,
			create: (options, fixture) => ({
				...probeScenario.create(options, fixture),
				plugins: undefined,
			}),
		};

		const result = await runWalkthrough(
			withoutPlugins,
			walkthrough(probeScenario, "plugin-veto"),
			vanilla("sync"),
			FAST,
		);

		expect(result.failure?.stepIndex).toBe(0);
		expect(result.failure?.problems).toContain(
			'step: expected "form", got "summary"',
		);
	});

	it("notices controls that do not show the data they start with", async () => {
		// A runner that mounts empty controls: here, one that was given no data.
		const result = await runWalkthrough(
			probeScenario,
			walkthrough(probeScenario, "controls-follow-data"),
			({ scenario }) => {
				const mounted = mountVanillaRunner(document.body, scenario);
				const blank = (): void => {
					for (const control of document.body.querySelectorAll<HTMLInputElement>(
						`input[data-testid="${TEST_IDS.fieldInput}"][data-kind="text"]`,
					)) {
						control.value = "";
					}
				};
				const observer = new MutationObserver(blank);
				observer.observe(document.body, { childList: true, subtree: true });
				blank();
				return createDomDriver(scenario, {
					runner: "vanilla",
					...FAST,
					unmount: async () => {
						observer.disconnect();
						await mounted.unmount();
					},
				});
			},
			FAST,
		);

		expect(result.failure?.stepIndex).toBe(0);
		expect(result.failure?.problems).toEqual([
			"the wizard did not become idle after it was mounted",
			'the driver could not read the state: the control of field "name" shows "" but the wizard data holds "Ada"',
		]);
	});

	it("notices a cancel whose error never reaches the banner", async () => {
		const result = await runWalkthrough(
			probeScenario,
			walkthrough(probeScenario, "cancel-refused"),
			({ scenario }) => {
				const mounted = mountVanillaRunner(document.body, scenario);
				// A runner whose banner never shows.
				const observer = new MutationObserver(() => {
					document.body
						.querySelector(`[data-testid="${TEST_IDS.errorBanner}"]`)
						?.remove();
				});
				observer.observe(document.body, { childList: true, subtree: true });
				return createDomDriver(scenario, {
					runner: "vanilla",
					...FAST,
					unmount: async () => {
						observer.disconnect();
						await mounted.unmount();
					},
				});
			},
			FAST,
		);

		expect(result.failure?.stepIndex).toBe(2);
		expect(result.failure?.problems).toContain(
			'banner: expected "The draft could not be discarded", got null',
		);
	});

	it("notices a runner that does not pass the fixture on", async () => {
		// The wizard gets a fixture of its own: the gate the walkthrough opens
		// is not the one its service waits at.
		const result = await runWalkthrough(
			asyncProbeScenario,
			walkthrough(asyncProbeScenario, "gated-entry"),
			({ scenario, createOptions }) => {
				const mounted = mountVanillaRunner(document.body, scenario, {
					createOptions,
				});
				return createDomDriver(scenario, {
					runner: "vanilla",
					...FAST,
					unmount: mounted.unmount,
				});
			},
			FAST,
		);

		expect(result.failure?.stepIndex).toBe(0);
		expect(result.failure?.problems).toContain(
			'fixture.waiting: expected ["welcome"], got []',
		);
	});

	it("notices a runner that keeps its wizard across a remount", async () => {
		// A factory that does not unmount: the reload finds the old page.
		const result = await runWalkthrough(
			asyncProbeScenario,
			walkthrough(asyncProbeScenario, "remount-keeps-draft"),
			({ scenario, createOptions, fixture }) => {
				const mounted = mountVanillaRunner(
					document.body.appendChild(document.createElement("div")),
					scenario,
					{ createOptions, fixture },
				);
				const previous = unmount;
				unmount = async () => {
					await previous?.();
					await mounted.unmount();
				};
				return createDomDriver(scenario, { runner: "vanilla", ...FAST });
			},
			FAST,
		);

		expect(result.failure?.stepIndex).toBe(3);
		expect(result.failure?.problems).toEqual([
			'the driver could not read the state: 2 [data-testid="scenario-runner"] elements are rendered; the driver needs exactly one (unmount the previous runner)',
		]);
	});
});

describe("DOM driver options", () => {
	it("runs every operation through the wrap hook", async () => {
		const wrapped: string[] = [];
		let depth = 0;
		const connect = vanilla("deferred", {
			wrap: async (operation) => {
				depth += 1;
				try {
					return await operation();
				} finally {
					depth -= 1;
					wrapped.push("done");
				}
			},
		});

		const result = await runWalkthrough(
			newsletter,
			probe([
				{ do: "fill", data: { email: "ada@example.com" } },
				{ do: "next", expect: { step: "preferences" } },
			]),
			connect,
		);

		expect(result.passed).toBe(true);
		// fill, next, its result and at least one read.
		expect(wrapped.length).toBeGreaterThanOrEqual(4);
		expect(depth).toBe(0);
	});

	it("unmounts the runner when it is disposed, once", async () => {
		let unmounts = 0;
		const mounted = mountVanillaRunner(document.body, newsletter);
		const driver = createDomDriver(newsletter, {
			runner: "vanilla",
			unmount: async () => {
				unmounts += 1;
				await mounted.unmount();
			},
		});

		await driver.dispose();
		await driver.dispose();

		expect(unmounts).toBe(1);
		expect(document.body.childElementCount).toBe(0);
	});

	it("looks for the runner inside the given container only", async () => {
		const inside = document.createElement("div");
		const outside = document.createElement("div");
		document.body.append(inside, outside);
		const first = mountVanillaRunner(inside, newsletter);
		const second = mountVanillaRunner(outside, newsletter);
		unmount = async () => {
			await first.unmount();
			await second.unmount();
		};

		const driver = createDomDriver(newsletter, {
			runner: "vanilla",
			container: inside,
			...FAST,
		});
		await perform(driver, { do: "fill", data: { email: "ada@example.com" } });

		expect((await driver.read()).data).toMatchObject({
			email: "ada@example.com",
		});
		expect(
			(
				await createDomDriver(newsletter, {
					runner: "vanilla",
					container: outside,
				}).read()
			).data,
		).toMatchObject({ email: "" });
	});
});
