import {
	createWizard,
	patchData,
	type ValidationSummary,
	type WizardData,
	type WizardDefinition,
	WizardMachine,
	type WizardStepDefinition,
	WizardValidationError,
} from "@wizardkit/core";
import { describe, expect, it, vi } from "vitest";
import {
	type AnyScenario,
	createGates,
	createRunnerController,
	type FieldSpec,
	getScenario,
	type RunnerBinding,
} from "../src";
import { asyncProbeScenario } from "../src/testing";
import { assertFieldValue } from "../src/testing/field-values";
import { trackWork } from "../src/work";

const newsletter = getScenario("newsletter-signup") as AnyScenario;

/** Lets every pending microtask run. */
const flush = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

describe("createGates", () => {
	it("lets a call through an open gate at once", async () => {
		const gates = createGates();

		await expect(gates.pass("slots")).resolves.toBeUndefined();
		expect(gates.waiting()).toEqual([]);
	});

	it("holds calls at a closed gate until it is released", async () => {
		const gates = createGates(["slots"]);
		const passed: string[] = [];

		void gates.pass("slots").then(() => passed.push("first"));
		void gates.pass("slots").then(() => passed.push("second"));
		void gates.pass("prices").then(() => passed.push("prices"));
		await flush();

		expect(passed).toEqual(["prices"]);
		expect(gates.waiting()).toEqual(["slots"]);

		gates.release("slots");
		await flush();

		expect(passed).toEqual(["prices", "first", "second"]);
		expect(gates.waiting()).toEqual([]);
		// Released means open: later calls pass too, until it is held again.
		await expect(gates.pass("slots")).resolves.toBeUndefined();
		gates.hold("slots");
		void gates.pass("slots");
		expect(gates.waiting()).toEqual(["slots"]);
	});
	it("remembers the gates that were held or released and that no call reached", async () => {
		const gates = createGates(["slots", "slots"]);
		gates.hold("prices");
		gates.release("booking");
		// Passing an open gate reaches it too.
		await gates.pass("booking");
		void gates.pass("stock");

		expect(gates.unreached?.()).toEqual(["prices", "slots"]);

		void gates.pass("prices");
		expect(gates.unreached?.()).toEqual(["slots"]);
		void gates.pass("slots");
		expect(gates.unreached?.()).toEqual([]);
	});
});

describe("trackWork", () => {
	type Data = { name: string };

	const build = (
		definition = createWizard<Data>("tracked")
			.step("a", (step) => step.next("b"))
			.step("b", (step) => step)
			.build(),
	) => {
		const onChange = vi.fn();
		const tracked = trackWork(
			{ definition, initialData: { name: "" } },
			onChange,
		);
		return { ...tracked, onChange, steps: tracked.instance.definition.steps };
	};

	it("reports a function that returned a promise until the promise settles", async () => {
		let release: () => void = () => {};
		const { running, steps, onChange } = build(
			createWizard<Data>("tracked")
				.step("a", (step) =>
					step.onEnter(
						() =>
							new Promise<void>((resolve) => {
								release = resolve;
							}),
					),
				)
				.build(),
		);

		const entering = steps.a?.onEnter?.({ name: "" }, {});

		expect(running()).toEqual(["onEnter:a"]);
		expect(onChange).toHaveBeenCalledTimes(1);

		release();
		await entering;
		await flush();

		expect(running()).toEqual([]);
		expect(onChange).toHaveBeenCalledTimes(2);
	});

	it("hands the library exactly what the function returned", async () => {
		const answer = Promise.resolve({ valid: true });
		const { steps, running } = build(
			createWizard<Data>("tracked")
				.step("a", (step) =>
					step
						.validate(() => answer)
						.enabled((data) => data.name !== "")
						.nextWhen([{ when: () => true, to: "a" }]),
				)
				.build(),
		);
		const step = steps.a;

		// The promise itself, not a copy: the library's timing is untouched.
		expect(step?.validate?.({ name: "" }, {})).toBe(answer);
		// A synchronous guard stays synchronous: `isLastStep` depends on it.
		expect(
			typeof step?.enabled === "function" && step.enabled({ name: "x" }, {}),
		).toBe(true);
		expect(
			step?.next?.type === "conditional" &&
				step.next.branches[0]?.when({ name: "" }, {}),
		).toBe(true);
		expect(running()).toEqual(["validate:a"]);
		await flush();
		expect(running()).toEqual([]);
	});

	it("stops reporting a function whose promise rejects, and does not swallow it", async () => {
		const { steps, running } = build(
			createWizard<Data>("tracked")
				.step("a", (step) =>
					step.onLeave(() => Promise.reject(new Error("no"))),
				)
				.build(),
		);

		await expect(steps.a?.onLeave?.({ name: "" }, {})).rejects.toThrow("no");
		await flush();

		expect(running()).toEqual([]);
	});

	it("names every kind of scenario code", async () => {
		const pending = (): Promise<never> => new Promise(() => {});
		const { instance, running } = build({
			id: "tracked",
			initialStepId: "a",
			steps: {
				a: {
					id: "a",
					validate: pending,
					onEnter: pending,
					onLeave: pending,
					onSubmit: pending,
					enabled: pending,
					next: { type: "resolver", resolve: pending },
					previous: {
						type: "conditional",
						branches: [{ when: pending, to: "a" }],
					},
					load: pending,
				},
			},
			onComplete: pending,
			onCancel: pending,
		});
		const { steps, onComplete, onCancel } = instance.definition;
		const step = steps.a;
		const data = { name: "" };

		void step?.validate?.(data, {});
		void step?.onEnter?.(data, {});
		void step?.onLeave?.(data, {});
		void step?.onSubmit?.(data, {});
		void (typeof step?.enabled === "function" && step.enabled(data, {}));
		void (step?.next?.type === "resolver" && step.next.resolve(data, {}));
		void (
			step?.previous?.type === "conditional" &&
			step.previous.branches[0]?.when(data, {})
		);
		void step?.load?.();
		void onComplete?.(data, {});
		void onCancel?.(data, {});
		// Twice is still one label.
		void step?.validate?.(data, {});

		expect(running()).toEqual([
			"enabled:a",
			"load:a",
			"next:a",
			"onCancel",
			"onComplete",
			"onEnter:a",
			"onLeave:a",
			"onSubmit:a",
			"previous:a",
			"validate:a",
		]);
	});

	it("watches the hooks a lazy step loads, also behind a default export", async () => {
		const pending = (): Promise<never> => new Promise(() => {});
		const { steps, running } = build({
			id: "tracked",
			initialStepId: "a",
			steps: {
				a: { id: "a", load: async () => ({ validate: pending }) },
				b: { id: "b", load: async () => ({ default: { onEnter: pending } }) },
			},
		});

		const loaded = (await steps.a?.load?.()) as { validate: typeof pending };
		const module = (await steps.b?.load?.()) as {
			default: { onEnter: typeof pending };
		};
		await flush();
		expect(running()).toEqual([]);

		void loaded.validate();
		void module.default.onEnter();

		expect(running()).toEqual(["onEnter:b", "validate:a"]);
	});

	// The library must see through a watched definition what it sees through
	// the scenario's own: each case runs bare and tracked and compares.
	describe("is equivalent to the bare definition", () => {
		type AnyStepDefinition = WizardStepDefinition<Data>;
		const context = {};
		const data: Data = { name: "" };

		/** The same steps, bare and watched, and what is running in the second. */
		const both = (steps: Record<string, AnyStepDefinition>) => {
			const definition = { id: "tracked", initialStepId: "a", steps };
			const tracked = build(definition);
			return { bare: steps, tracked: tracked.steps, running: tracked.running };
		};

		it("returns the very value a synchronous function returned", () => {
			const verdict = { valid: true };
			const transition = { type: "static", to: "b" } as const;
			const { bare, tracked, running } = both({
				a: {
					id: "a",
					validate: () => verdict,
					enabled: () => false,
					next: transition,
				},
			});

			expect(tracked.a?.validate?.(data, context)).toBe(
				bare.a?.validate?.(data, context),
			);
			expect(tracked.a?.validate?.(data, context)).toBe(verdict);
			const enabled = tracked.a?.enabled;
			expect(typeof enabled === "function" && enabled(data, context)).toBe(
				false,
			);
			// What is no function is handed on as it is.
			expect(tracked.a?.next).toBe(transition);
			expect(running()).toEqual([]);
		});

		it("throws what a function threw, where it threw: at once, not as a rejection", () => {
			const boom = new Error("boom");
			const fail = (): never => {
				throw boom;
			};
			const { bare, tracked, running } = both({
				a: { id: "a", validate: fail, onEnter: fail, load: fail },
			});

			for (const steps of [bare, tracked]) {
				expect(() => steps.a?.validate?.(data, context)).toThrow(boom);
				expect(() => steps.a?.onEnter?.(data, context)).toThrow(boom);
				// A loader too: it is not turned into an async function.
				expect(() => steps.a?.load?.()).toThrow(boom);
			}
			expect(running()).toEqual([]);
		});

		it("returns the very promise a hook returned, fulfilled or rejected", async () => {
			const entered = Promise.resolve();
			const refused = Promise.reject(new Error("refused"));
			refused.catch(() => {});
			const { bare, tracked } = both({
				a: { id: "a", onEnter: () => entered, onLeave: () => refused },
			});

			expect(tracked.a?.onEnter?.(data, context)).toBe(entered);
			expect(tracked.a?.onEnter?.(data, context)).toBe(
				bare.a?.onEnter?.(data, context),
			);
			expect(tracked.a?.onLeave?.(data, context)).toBe(refused);
			await expect(tracked.a?.onLeave?.(data, context)).rejects.toThrow(
				"refused",
			);
		});

		it("hands on the patch an onSubmit returns: the very object, and the very promise of one", async () => {
			// What `onSubmit` returns is a patch the library applies: a harness
			// that swallowed it, or wrapped it, would change what the wizard does.
			const patch = patchData({ name: "from the server" });
			const later = patchData({ name: "from the server, later" });
			const promised = Promise.resolve(later);
			const { bare, tracked } = both({
				a: { id: "a", onSubmit: () => patch },
				b: { id: "b", onSubmit: () => promised },
			});

			expect(tracked.a?.onSubmit?.(data, context)).toBe(patch);
			expect(tracked.a?.onSubmit?.(data, context)).toBe(
				bare.a?.onSubmit?.(data, context),
			);
			expect(tracked.b?.onSubmit?.(data, context)).toBe(promised);
			await expect(tracked.b?.onSubmit?.(data, context)).resolves.toBe(later);
		});

		it("calls a function with the receiver the library used", async () => {
			// The library calls `skeleton.load()`: a loader may read its step.
			const receivers: unknown[] = [];
			const steps: Record<string, AnyStepDefinition> = {
				a: {
					id: "a",
					meta: { title: "First" },
					load(this: AnyStepDefinition) {
						receivers.push(this?.id, this?.meta?.title);
						return Promise.resolve({});
					},
					validate(this: AnyStepDefinition) {
						receivers.push(this?.id);
						return { valid: true };
					},
				},
			};
			const { bare, tracked } = both(steps);

			await bare.a?.load?.();
			bare.a?.validate?.(data, context);
			await tracked.a?.load?.();
			tracked.a?.validate?.(data, context);

			expect(receivers).toEqual(["a", "First", "a", "a", "First", "a"]);
		});

		it("settles a loader's promise the way the loader did", async () => {
			const failure = new Error("chunk failed");
			const { bare, tracked, running } = both({
				a: { id: "a", load: () => Promise.reject(failure) },
				// Not an object: the library refuses it, the harness hands it on.
				b: { id: "b", load: (() => "nothing") as never },
			});

			await expect(bare.a?.load?.()).rejects.toBe(failure);
			await expect(tracked.a?.load?.()).rejects.toBe(failure);
			expect(tracked.b?.load?.()).toBe("nothing");
			await flush();
			expect(running()).toEqual([]);
		});

		it("keeps and watches a hook that lives on a prototype", async () => {
			const waiting = (): Promise<never> => new Promise(() => {});
			class Implementation {
				validate(): Promise<never> {
					return waiting();
				}
			}
			class Step {
				readonly id = "b";
				onEnter(): Promise<never> {
					return waiting();
				}
			}
			const { bare, tracked, running } = both({
				a: { id: "a", load: async () => new Implementation() },
				b: new Step(),
			});

			const loaded = {
				bare: (await bare.a?.load?.()) as Implementation,
				tracked: (await tracked.a?.load?.()) as Implementation,
			};
			for (const implementation of [loaded.bare, loaded.tracked]) {
				// Found where the library looks, not owned: a spread drops it.
				expect(typeof implementation.validate).toBe("function");
				expect(Object.hasOwn(implementation, "validate")).toBe(false);
				expect(implementation).toBeInstanceOf(Implementation);
			}
			for (const steps of [bare, tracked]) {
				expect(typeof steps.b?.onEnter).toBe("function");
				expect(Object.keys(steps.b ?? {})).toEqual(["id"]);
				expect(steps.b).toBeInstanceOf(Step);
			}

			void loaded.tracked.validate();
			void tracked.b?.onEnter?.(data, context);
			expect(running()).toEqual(["onEnter:b", "validate:a"]);
			// The scenario's own classes are untouched.
			expect(Object.hasOwn(Implementation.prototype, "validate")).toBe(true);
			void loaded.bare.validate();
			expect(running()).toEqual(["onEnter:b", "validate:a"]);
		});

		it("keeps a module namespace a module namespace", async () => {
			const implementation = { validate: () => ({ valid: true }) };
			const helper = (): string => "named export";
			const { bare, tracked } = both({
				a: {
					id: "a",
					load: async () => ({ default: implementation, helper }),
				},
				// A `default` that is no object is a named export like any other.
				b: {
					id: "b",
					load: (async () => ({ default: "text", validate: helper })) as never,
				},
			});

			type Module = { default: typeof implementation; helper: typeof helper };
			const modules = [
				(await bare.a?.load?.()) as Module,
				(await tracked.a?.load?.()) as Module,
			];
			for (const module of modules) {
				expect(Object.keys(module)).toEqual(["default", "helper"]);
				expect(module.helper).toBe(helper);
				expect(module.default.validate()).toEqual({ valid: true });
			}
			const plain = (await tracked.b?.load?.()) as {
				default: string;
				validate: typeof helper;
			};
			expect(plain.default).toBe("text");
			expect(plain.validate()).toBe("named export");
		});

		it("gives a machine the same wizard: a lazy step that reads `this` and validates on its prototype", async () => {
			class Strict {
				validate(values: Data) {
					return values.name === ""
						? { valid: false, errors: { name: "name is required" } }
						: { valid: true };
				}
			}
			const outcome = async (watched: boolean) => {
				const loadedFor: unknown[] = [];
				const instance = {
					definition: {
						id: "lazy",
						initialStepId: "a",
						steps: {
							a: {
								id: "a",
								next: { type: "static", to: "b" },
								load(this: { id?: string }) {
									loadedFor.push(this?.id);
									return Promise.resolve(new Strict());
								},
							},
							b: { id: "b" },
						},
					} as WizardDefinition<Data>,
					initialData: { name: "" },
				};
				const { definition } = watched
					? trackWork(instance, () => {}).instance
					: instance;
				const machine = new WizardMachine<Data>(definition, {}, { name: "" });
				const refusal = await machine.goNext().then(
					() => "went through",
					(error: Error) => error.name,
				);
				const result = {
					refusal,
					step: machine.snapshot.currentStepId,
					errors: machine.snapshot.validationErrors,
					loadedFor,
				};
				await machine.destroy();
				return result;
			};

			const bare = await outcome(false);
			expect(bare).toEqual({
				refusal: "WizardValidationError",
				step: "a",
				errors: { name: "name is required" },
				loadedFor: ["a"],
			});
			expect(await outcome(true)).toEqual(bare);
		});
	});

	it("leaves the scenario's own definition alone", () => {
		const instance = newsletter.create();
		const steps = { ...instance.definition.steps };

		const tracked = trackWork(instance, () => {});

		expect(instance.definition.steps).toEqual(steps);
		expect(tracked.instance.definition).not.toBe(instance.definition);
		expect(tracked.instance.initialData).toBe(instance.initialData);
	});
});

describe("createRunnerController", () => {
	const binding = (overrides: Partial<RunnerBinding> = {}): RunnerBinding => ({
		goNext: async () => true,
		goPrevious: async () => false,
		goTo: async () => true,
		submit: async () => true,
		reset: () => {},
		cancel: async () => {},
		validate: async () => {},
		updateData: () => {},
		validateAll: async (): Promise<ValidationSummary> => ({
			valid: true,
			steps: [],
			invalidStepIds: [],
			firstInvalidStepId: null,
		}),
		preloadStep: async () => {},
		...overrides,
	});
	const states = (controller: ReturnType<typeof createRunnerController>) =>
		controller
			.getSnapshot()
			.actions.map(({ id, kind, state }) => `${id}:${kind}:${state}`);

	it("builds the wizard once, with the options and the fixture it was given", () => {
		const create = vi.fn(newsletter.create);
		const options = { latencyMs: 3 };
		const fixture = {};

		const controller = createRunnerController(
			{ ...newsletter, create },
			options,
			fixture,
		);

		expect(create).toHaveBeenCalledTimes(1);
		expect(create).toHaveBeenCalledWith(options, fixture);
		expect(controller.steps).toEqual([
			{ id: "email", title: "Your email" },
			{ id: "preferences", title: "Preferences" },
			{ id: "confirm", title: "Confirm" },
		]);
		expect(controller.resets).toEqual([]);
		expect(controller.getSnapshot()).toEqual({
			banner: null,
			actions: [],
			work: [],
			summary: null,
		});
	});

	it("logs each action by itself: pending first, then how it ended", async () => {
		const controller = createRunnerController(newsletter);
		let finish: (moved: boolean) => void = () => {};
		const buttons = controller.buttons(
			binding({
				goNext: () =>
					new Promise<boolean>((resolve) => {
						finish = resolve;
					}),
			}),
		);

		buttons.primary("next");
		buttons.previous();
		expect(states(controller)).toEqual([
			"1:next:pending",
			"2:previous:pending",
		]);

		await flush();
		// The second click has ended. The first is still on its way.
		expect(states(controller)).toEqual([
			"1:next:pending",
			"2:previous:refused",
		]);

		finish(true);
		await flush();
		expect(states(controller)).toEqual(["1:next:ok", "2:previous:refused"]);
	});

	it("calls what the primary button shows", async () => {
		const goNext = vi.fn(async () => true);
		const submit = vi.fn(async () => true);
		const controller = createRunnerController(newsletter);
		const buttons = controller.buttons(binding({ goNext, submit }));

		buttons.primary("submit");
		buttons.primary("next");
		await flush();

		expect(states(controller)).toEqual(["1:submit:ok", "2:next:ok"]);
		expect(submit).toHaveBeenCalledTimes(1);
		expect(goNext).toHaveBeenCalledTimes(1);
	});

	it.each<
		[
			string,
			Partial<RunnerBinding>,
			(
				b: ReturnType<ReturnType<typeof createRunnerController>["buttons"]>,
			) => void,
			string,
		]
	>([
		[
			"navigation that rejects",
			{ goNext: () => Promise.reject(new RangeError("boom")) },
			(buttons) => buttons.primary("next"),
			"goNext() rejected with RangeError: boom: a binding's navigation and submit() never reject, they resolve false",
		],
		[
			"submit() that rejects",
			{ submit: () => Promise.reject(new Error("boom")) },
			(buttons) => buttons.primary("submit"),
			"submit() rejected with Error: boom: a binding's navigation and submit() never reject, they resolve false",
		],
		[
			"navigation that resolves nothing",
			{ goTo: async () => undefined },
			(buttons) => buttons.step("email", {}),
			"goTo() resolved undefined: a binding resolves true when the wizard moved and false when it did not",
		],
		[
			"navigation that returns no promise",
			{ goPrevious: () => 1 },
			(buttons) => buttons.previous(),
			"goPrevious() resolved 1: a binding resolves true when the wizard moved and false when it did not",
		],
		[
			"navigation that throws",
			{
				goNext: () => {
					throw new Error("boom");
				},
			},
			(buttons) => buttons.primary("next"),
			"goNext() threw Error: boom",
		],
		[
			"reset() that returns a promise",
			{ reset: () => Promise.resolve() },
			(buttons) => buttons.reset(),
			"reset() returned a promise: a binding's reset() returns nothing",
		],
		[
			"validateAll() that resolves no summary",
			{ validateAll: async () => true },
			(buttons) => buttons.validateAll(true),
			"validateAll() resolved true: it resolves a ValidationSummary",
		],
		[
			"preloadStep() that rejects",
			{ preloadStep: () => Promise.reject(new Error("boom")) },
			(buttons) => buttons.preload("email"),
			"preloadStep() rejected with Error: boom: a binding's preloadStep() never rejects",
		],
	])("records %s as an error, not as a refusal", async (_what, broken, press, message) => {
		const controller = createRunnerController(newsletter);

		press(controller.buttons(binding(broken)));
		await flush();

		expect(controller.getSnapshot().actions).toEqual([
			expect.objectContaining({ id: 1, state: "error", error: message }),
		]);
	});

	it("takes a rejected cancel() for a refusal: a cancel handler threw", async () => {
		const controller = createRunnerController(newsletter);
		const buttons = controller.buttons(
			binding({ cancel: () => Promise.reject(new Error("stay")) }),
		);

		buttons.cancel();
		controller.buttons(binding()).cancel();
		await flush();

		expect(states(controller)).toEqual(["1:cancel:refused", "2:cancel:ok"]);
	});

	it("takes validate() for done when it resolves, whatever it found", async () => {
		const controller = createRunnerController(newsletter);

		controller.buttons(binding()).validate();
		controller
			.buttons(
				binding({ validate: () => Promise.reject(new Error("aborted")) }),
			)
			.validate();
		await flush();

		expect(states(controller)).toEqual(["1:validate:ok", "2:validate:refused"]);
	});

	it("takes a rejected validateAll() for a refusal, as it does for validate(): the wizard was aborted", async () => {
		// A binding's validateAll() rejects with WizardAbortError on an aborted
		// wizard. That was recorded as a broken contract once, and a walkthrough
		// that pressed "Validate all" there failed in every runner while the
		// headless driver called the same click refused.
		const controller = createRunnerController(newsletter);

		controller
			.buttons(
				binding({ validateAll: () => Promise.reject(new Error("aborted")) }),
			)
			.validateAll(false);
		await flush();

		expect(controller.getSnapshot().actions).toEqual([
			{ id: 1, kind: "validateAll", state: "refused" },
		]);
		expect(controller.getSnapshot().summary).toBeNull();
	});

	it("writes the dependent fields of the scenario through the binding", () => {
		const updateData = vi.fn();
		const scenario: AnyScenario = {
			...newsletter,
			create: (options, fixture) => ({
				...newsletter.create(options, fixture),
				derive: (data, changedFields) =>
					changedFields.includes("email")
						? { name: String(data.email).split("@")[0], frequency: "weekly" }
						: undefined,
			}),
		};
		const controller = createRunnerController(scenario);
		const before = { email: "", name: "", frequency: "weekly" };

		// No binding yet: nothing to write with, and nothing breaks.
		controller.onDataChange(before, { ...before, email: "a@b.c" }, ["email"]);
		controller.buttons(binding({ updateData }));

		// Nothing depends on the changed field.
		controller.onDataChange(before, { ...before, name: "Ada" }, ["name"]);
		expect(updateData).not.toHaveBeenCalled();

		controller.onDataChange(before, { ...before, email: "ada@b.c" }, ["email"]);
		expect(updateData).toHaveBeenCalledTimes(1);
		// Only what the data does not hold yet: `frequency` is "weekly" already.
		const updater = updateData.mock.calls[0]?.[0] as (
			data: WizardData,
		) => WizardData;
		expect(updater({ ...before, email: "ada@b.c" })).toEqual({
			email: "ada@b.c",
			name: "ada",
			frequency: "weekly",
		});

		// The write comes back as a data change. It holds everything: no loop.
		controller.onDataChange(
			{ ...before, email: "ada@b.c" },
			{ ...before, email: "ada@b.c", name: "ada" },
			["email"],
		);
		expect(updateData).toHaveBeenCalledTimes(1);
	});

	it("keeps the last validateAll summary and passes the option on", async () => {
		const summary: ValidationSummary = {
			valid: false,
			steps: [],
			invalidStepIds: ["email"],
			firstInvalidStepId: "email",
		};
		const validateAll = vi.fn(async () => summary);
		const controller = createRunnerController(newsletter);

		controller.buttons(binding({ validateAll })).validateAll(true);
		await flush();

		expect(validateAll).toHaveBeenCalledWith({ updateStatuses: true });
		expect(controller.getSnapshot().summary).toBe(summary);
	});

	it("resets to a copy of the named data, and to nothing without a name", () => {
		const reset = vi.fn();
		const controller = createRunnerController(asyncProbeScenario);
		const buttons = controller.buttons(binding({ reset }));
		const template = controller.instance.resets?.template;

		buttons.reset();
		buttons.resetTo("template");
		buttons.resetTo("nowhere");

		expect(controller.resets).toEqual(["template"]);
		expect(reset).toHaveBeenNthCalledWith(1);
		expect(reset.mock.calls[1]?.[0]).toEqual(template);
		expect(reset.mock.calls[1]?.[0]).not.toBe(template);
		expect(states(controller)).toEqual([
			"1:reset:ok",
			"2:reset:ok",
			"3:reset:error",
		]);
	});

	it("shows an error in the banner until the next action starts", async () => {
		const controller = createRunnerController(newsletter);

		controller.onError(new WizardValidationError({ email: "required" }));
		expect(controller.getSnapshot().banner).toBeNull();

		controller.onError(new Error("The service is down"));
		expect(controller.getSnapshot().banner).toBe("The service is down");

		controller.buttons(binding()).preload("email");
		expect(controller.getSnapshot().banner).toBeNull();
	});

	it("tells its listeners in a microtask, once for a burst of changes", async () => {
		const controller = createRunnerController(newsletter);
		const listener = vi.fn();
		const unsubscribe = controller.subscribe(listener);
		const before = controller.getSnapshot();

		controller.onError(new Error("one"));
		controller.onError(new Error("two"));

		// Never inside the call: a framework may be rendering.
		expect(listener).not.toHaveBeenCalled();
		expect(controller.getSnapshot()).not.toBe(before);
		await flush();
		expect(listener).toHaveBeenCalledTimes(1);
		expect(controller.getSnapshot()).toBe(controller.getSnapshot());

		unsubscribe();
		controller.onError(new Error("three"));
		await flush();
		expect(listener).toHaveBeenCalledTimes(1);
	});

	it("lists the scenario code that is running", async () => {
		const fixture = asyncProbeScenario.createFixture?.({ hold: ["check"] });
		const controller = createRunnerController(
			asyncProbeScenario,
			{ hold: ["check"] },
			fixture,
		);
		const data: WizardData = { topic: "repair", slot: "09:00" };

		void controller.instance.definition.steps.intro?.validate?.(data, {});
		expect(controller.getSnapshot().work).toEqual(["validate:intro"]);

		fixture?.gates?.release("check");
		await flush();
		expect(controller.getSnapshot().work).toEqual([]);
	});
});

describe("assertFieldValue", () => {
	const options = [
		{ value: "a", label: "A" },
		{ value: "b", label: "B" },
	];
	const field = (spec: object) => spec as FieldSpec<WizardData>;
	const byKind = {
		text: field({ kind: "text", name: "f", label: "F" }),
		email: field({ kind: "email", name: "f", label: "F" }),
		password: field({ kind: "password", name: "f", label: "F" }),
		textarea: field({ kind: "textarea", name: "f", label: "F" }),
		date: field({ kind: "date", name: "f", label: "F" }),
		number: field({ kind: "number", name: "f", label: "F" }),
		checkbox: field({ kind: "checkbox", name: "f", label: "F" }),
		select: field({ kind: "select", name: "f", label: "F", options }),
		radio: field({ kind: "radio", name: "f", label: "F", options }),
	};

	const offered = ["a", "b"];

	it.each<[keyof typeof byKind, unknown]>([
		["text", ""],
		["text", "Ada Lovelace"],
		["email", "ada@example.com"],
		["password", " spaces are kept "],
		["textarea", "one\ntwo"],
		["date", ""],
		["date", "2026-12-24"],
		["date", "2024-02-29"],
		["date", "0099-01-01"],
		["number", 0],
		["number", -2.5],
		["number", null],
		["checkbox", false],
		["select", ""],
		["select", "b"],
		["radio", "a"],
	])("accepts %s: %j", (kind, value) => {
		expect(() => assertFieldValue(byKind[kind], value, offered)).not.toThrow();
	});

	it.each<[keyof typeof byKind, unknown, string]>([
		["text", 1, "a string"],
		["text", "one\ntwo", "a string without line breaks"],
		["password", "one\rtwo", "a string without line breaks"],
		["email", " ada@example.com", "a string without a blank at either end"],
		["textarea", "one\r\ntwo", 'a string without "\\r"'],
		["date", "2026-02-31", 'a calendar date as "YYYY-MM-DD" or ""'],
		["date", "2025-02-29", 'a calendar date as "YYYY-MM-DD" or ""'],
		["date", "24.12.2026", 'a calendar date as "YYYY-MM-DD" or ""'],
		["date", "2026-13-01", 'a calendar date as "YYYY-MM-DD" or ""'],
		["date", "0000-01-01", 'a calendar date as "YYYY-MM-DD" or ""'],
		["date", 20261224, "a string"],
		["number", "2", "a finite number or null"],
		["number", Number.NaN, "a finite number or null"],
		["number", Number.POSITIVE_INFINITY, "a finite number or null"],
		["checkbox", "yes", "a boolean"],
		["select", "c", 'one of ["a","b",""]'],
		["radio", "", 'one of ["a","b"]'],
	])("refuses %s: %j", (kind, value, expected) => {
		expect(() => assertFieldValue(byKind[kind], value, offered)).toThrow(
			`expected ${expected}`,
		);
	});

	it("takes the options a field offers at the moment from its caller", () => {
		// A field whose options depend on the data or on the context: what it
		// offers now is for the driver to say.
		expect(() => assertFieldValue(byKind.select, "b", ["a"])).toThrow(
			'expected one of ["a",""]',
		);
		expect(() => assertFieldValue(byKind.radio, "c", ["c"])).not.toThrow();
	});
});
