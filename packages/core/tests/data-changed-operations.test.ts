import { describe, expect, it, vi } from "vitest";
import {
	type WizardEvents,
	WizardMachine,
} from "../src/machine/wizard-machine";
import type { WizardPlugin } from "../src/plugins/types";
import type { ValidationResult } from "../src/types/base";
import type { WizardDefinition } from "../src/types/definition";
import type { WizardStepDefinition } from "../src/types/step";
import { createEventSpies } from "./fixtures";
import { tick } from "./operation-fixtures";

/**
 * FINDING-8: a navigation or a submit that validates is decided on the data
 * its validator was given. When the data changes before the operation has
 * left the step or completed the wizard, it is dropped at its next step:
 *
 * - no user code runs with data nobody validated: not `onSubmit`, not
 *   `onLeave`, not a `beforeTransition` plugin, not `onComplete`, and no event
 *   of those;
 * - the last point at which a change drops a completion is the call of
 *   `definition.onComplete`: once the handler has been called, the wizard is
 *   completed when it answers (FINDING-39, decision A; see
 *   `completion-boundary.test.ts`);
 * - the wizard stays where it is, is free at once, and nobody is told: the
 *   promise resolves, as for a superseded operation, and `onError` hears
 *   nothing;
 * - the same call made again starts from the validator, with the data as it
 *   is then.
 */

type Phase =
	| "validate"
	| "onSubmit"
	| "resolver"
	| "beforeTransition"
	| "onLeave"
	| "lazyTarget"
	| "onEnter"
	| "onComplete";

type Data = { name: string; note: string };

interface Flow {
	machine: WizardMachine<Data>;
	events: Required<WizardEvents<Data>>;
	pluginOnError: ReturnType<typeof vi.fn>;
	/**
	 * Every call of user code that has (or may have) a side effect, as
	 * `"<hook>:<step>=<data.name it was given>"`. Resolvers and guards are not
	 * listed: the machine also calls them to compute progress.
	 */
	calls: string[];
	/** From now on the gated phase waits; returns how to let it go. */
	hold(): { release(): void; fail(error: Error): void };
}

/**
 * A wizard `a → b → c` (with `previous` transitions) in which every hook is
 * recorded and ONE phase can be made to wait. A name of `"invalid"` fails
 * the validator of every step.
 */
function createFlow(
	gate: Phase,
	options: {
		events?: Partial<WizardEvents<Data>>;
		tweak?: (definition: WizardDefinition<Data>) => void;
	} = {},
): Flow {
	const calls: string[] = [];
	let current:
		| {
				promise: Promise<void>;
				resolve(): void;
				reject(error: Error): void;
				derived: Map<string, Promise<unknown>>;
		  }
		| undefined;

	const reach = async (phase: Phase, label: string): Promise<void> => {
		calls.push(label);
		if (phase === gate && current) {
			await current.promise;
		}
	};

	const step = (
		id: string,
		next: string | undefined,
		previous: string | undefined,
	): WizardStepDefinition<Data> => {
		const definition: WizardStepDefinition<Data> = {
			id,
			validate: async (data): Promise<ValidationResult> => {
				await reach("validate", `validate:${id}=${data.name}`);
				return data.name === "invalid"
					? { valid: false, errors: { name: "invalid" } }
					: { valid: true };
			},
			onSubmit: (data) => reach("onSubmit", `onSubmit:${id}=${data.name}`),
			onLeave: (data) => reach("onLeave", `onLeave:${id}=${data.name}`),
			onEnter: (data) =>
				// The entry of the initial step belongs to the constructor.
				id === "a" ? undefined : reach("onEnter", `onEnter:${id}=${data.name}`),
		};
		if (previous) {
			definition.previous = { type: "static", to: previous };
		}
		if (next) {
			definition.next =
				gate === "resolver"
					? {
							type: "resolver",
							// One promise per hold: the machine also peeks at the
							// resolver for `progress` and drops that promise.
							resolve: () => {
								const held = current;
								if (!held) {
									return next;
								}
								let derived = held.derived.get(id) as
									| Promise<string>
									| undefined;
								if (!derived) {
									derived = held.promise.then(() => next);
									derived.catch(() => {});
									held.derived.set(id, derived);
								}
								return derived;
							},
						}
					: { type: "static", to: next };
		}
		if (gate === "lazyTarget" && id === "b") {
			definition.load = async () => {
				await reach("lazyTarget", `load:${id}`);
				return {};
			};
		}
		return definition;
	};

	const definition: WizardDefinition<Data> = {
		id: `data-changed-${gate}`,
		initialStepId: "a",
		steps: {
			a: step("a", "b", undefined),
			b: step("b", "c", "a"),
			c: step("c", undefined, "b"),
		},
		onComplete: (data) => reach("onComplete", `onComplete=${data.name}`),
	};
	options.tweak?.(definition);

	const pluginOnError = vi.fn();
	const plugin: WizardPlugin<Data> = {
		name: "witness",
		onError: pluginOnError,
		beforeTransition: async (event) => {
			await reach(
				"beforeTransition",
				`beforeTransition:${event.fromStepId}>${event.toStepId}=${event.data.name}`,
			);
			return undefined;
		},
		afterTransition: (event) => {
			calls.push(`afterTransition:${event.fromStepId}>${event.toStepId}`);
		},
	};
	// A second plugin, asked after the first: it must not be asked about a
	// move that is dropped while the first one was answering.
	const second: WizardPlugin<Data> = {
		name: "second",
		beforeTransition: (event) => {
			calls.push(
				`second.beforeTransition:${event.fromStepId}>${event.toStepId}=${event.data.name}`,
			);
			return undefined;
		},
	};

	const events = { ...createEventSpies<Data>(), ...options.events };
	const machine = new WizardMachine<Data>(
		definition,
		{},
		{ name: "ada", note: "" },
		events,
		[plugin, second],
	);

	return {
		machine,
		events,
		pluginOnError,
		calls,
		hold() {
			let resolve!: () => void;
			let reject!: (error: Error) => void;
			const promise = new Promise<void>((res, rej) => {
				resolve = res;
				reject = rej;
			});
			promise.catch(() => {});
			current = { promise, resolve, reject, derived: new Map() };
			const held = current;
			return {
				release: () => {
					if (current === held) {
						current = undefined;
					}
					resolve();
				},
				fail: (error) => {
					if (current === held) {
						current = undefined;
					}
					reject(error);
				},
			};
		},
	};
}

const outcomeOf = (operation: Promise<unknown>): Promise<string> =>
	operation.then(
		() => "resolved",
		(error: Error) => `rejected: ${error.name}`,
	);

function clearSpies(flow: Flow): void {
	for (const spy of Object.values(flow.events)) {
		vi.mocked(spy).mockClear();
	}
	flow.pluginOnError.mockClear();
	flow.calls.length = 0;
}

/** The distinct `data.name` values the recorded user code was given. */
function namesSeen(flow: Flow): string[] {
	return [
		...new Set(
			flow.calls
				.filter((call) => call.includes("="))
				.map((call) => call.slice(call.indexOf("=") + 1)),
		),
	];
}

/** Walks an idle wizard to its last step, `c`. */
async function goToLastStep(flow: Flow): Promise<void> {
	await flow.machine.goNext();
	await flow.machine.goNext();
	expect(flow.machine.snapshot.currentStepId).toBe("c");
}

interface Scenario {
	name: string;
	/** The phases in which a data change must drop the operation. */
	phases: Phase[];
	from: string;
	arrange(flow: Flow): Promise<void>;
	start(flow: Flow): Promise<unknown>;
	/** Where the wizard is once the operation went through. */
	arrived(flow: Flow): boolean;
}

const SCENARIOS: Scenario[] = [
	{
		name: "goNext()",
		phases: [
			"validate",
			"onSubmit",
			"resolver",
			"lazyTarget",
			"beforeTransition",
			"onLeave",
		],
		from: "a",
		arrange: async () => {},
		start: (flow) => flow.machine.goNext(),
		arrived: (flow) => flow.machine.snapshot.currentStepId === "b",
	},
	{
		name: 'goTo("c")',
		phases: ["validate", "beforeTransition", "onLeave"],
		from: "a",
		arrange: async () => {},
		start: (flow) => flow.machine.goTo("c"),
		arrived: (flow) => flow.machine.snapshot.currentStepId === "c",
	},
	{
		name: "goNext() on the last step",
		phases: ["validate", "onSubmit"],
		from: "c",
		arrange: goToLastStep,
		start: (flow) => flow.machine.goNext(),
		arrived: (flow) => flow.machine.snapshot.isCompleted,
	},
	{
		name: "submit() on the last step",
		phases: ["validate", "onSubmit"],
		from: "c",
		arrange: goToLastStep,
		start: (flow) => flow.machine.submit(),
		arrived: (flow) => flow.machine.snapshot.isCompleted,
	},
];

describe("data that changes while an operation is deciding (FINDING-8)", () => {
	for (const scenario of SCENARIOS) {
		for (const phase of scenario.phases) {
			it(`${scenario.name}: a change while it waits in ${phase} drops it`, async () => {
				const flow = createFlow(phase);
				await tick();
				await scenario.arrange(flow);
				const statusBefore = flow.machine.snapshot.stepStatuses[scenario.from];

				const held = flow.hold();
				const pending = outcomeOf(scenario.start(flow));
				await tick();
				expect(flow.machine.isBusy).toBe(true);
				// Up to here everything ran on the data that was validated.
				expect(namesSeen(flow)).toEqual(["ada"]);

				flow.machine.updateField("name", "typed meanwhile");
				clearSpies(flow);
				held.release();

				// Dropped like a superseded operation: it resolves, nobody is told.
				expect(await pending).toBe("resolved");
				await tick();
				expect(flow.machine.isBusy).toBe(false);
				expect(flow.machine.snapshot.currentStepId).toBe(scenario.from);
				expect(flow.machine.snapshot.isCompleted).toBe(false);
				expect(flow.machine.snapshot.stepStatuses[scenario.from]).toBe(
					statusBefore,
				);
				expect(flow.machine.snapshot.data.name).toBe("typed meanwhile");
				// Nothing ran with the data nobody validated, and nothing was
				// announced.
				expect(flow.calls).toEqual([]);
				expect(flow.events.onSubmit).not.toHaveBeenCalled();
				expect(flow.events.onStepLeave).not.toHaveBeenCalled();
				expect(flow.events.onStepEnter).not.toHaveBeenCalled();
				expect(flow.events.onComplete).not.toHaveBeenCalled();
				expect(flow.events.onError).not.toHaveBeenCalled();
				expect(flow.pluginOnError).not.toHaveBeenCalled();

				// The same call again starts over, with the data as it is now.
				await scenario.start(flow);
				expect(scenario.arrived(flow)).toBe(true);
				expect(flow.calls[0]).toBe(`validate:${scenario.from}=typed meanwhile`);
				expect(namesSeen(flow)).toEqual(["typed meanwhile"]);
			});
		}
	}

	it("goNext(): a change during the onEnter of the target comes after the move and does not undo it", async () => {
		const flow = createFlow("onEnter");
		await tick();
		const held = flow.hold();
		const pending = outcomeOf(flow.machine.goNext());
		await tick();
		expect(flow.machine.snapshot.currentStepId).toBe("b");

		flow.machine.updateField("name", "typed on the new step");
		held.release();
		expect(await pending).toBe("resolved");
		expect(flow.machine.snapshot.currentStepId).toBe("b");
		expect(flow.machine.snapshot.stepStatuses.a).toBe("completed");
		expect(flow.events.onStepEnter).toHaveBeenCalledWith(
			"b",
			expect.objectContaining({ name: "typed on the new step" }),
		);
		expect(flow.calls).toContain("afterTransition:a>b");
	});

	it("a change before the validator is called is what the validator sees: nothing is dropped", async () => {
		// The current step is lazy: goNext() loads it, then validates.
		let arrive!: () => void;
		const seen: string[] = [];
		const machine = new WizardMachine<Data>(
			{
				id: "lazy-current",
				initialStepId: "a",
				steps: {
					a: { id: "a", next: { type: "static", to: "b" } },
					b: {
						id: "b",
						next: { type: "static", to: "c" },
						load: () =>
							new Promise((resolve) => {
								arrive = () =>
									resolve({
										validate: (data: Data) => {
											seen.push(data.name);
											return { valid: true };
										},
									});
							}),
					},
					c: { id: "c" },
				},
			},
			{},
			{ name: "ada", note: "" },
		);
		await tick();
		await machine.goTo("b", { skipLifecycle: true });

		const moving = machine.goNext(); // waits for the chunk of "b"
		await tick();
		machine.updateField("name", "typed during the load");
		arrive();
		await moving;
		expect(seen).toEqual(["typed during the load"]);
		expect(machine.snapshot.currentStepId).toBe("c");
	});

	const unvalidated: Array<{
		name: string;
		start(flow: Flow): Promise<unknown>;
		landsOn: string;
	}> = [
		{
			name: "goPrevious()",
			start: (flow) => flow.machine.goPrevious(),
			landsOn: "b",
		},
		{
			name: "goBack(2)",
			start: (flow) => flow.machine.goBack(2),
			landsOn: "a",
		},
		{
			name: 'goTo("a", { skipValidation: true })',
			start: (flow) => flow.machine.goTo("a", { skipValidation: true }),
			landsOn: "a",
		},
	];
	for (const { name, start, landsOn } of unvalidated) {
		for (const phase of ["beforeTransition", "onLeave"] as const) {
			it(`${name} validates nothing, so a change while it waits in ${phase} does not drop it`, async () => {
				const flow = createFlow(phase);
				await tick();
				await goToLastStep(flow);

				const held = flow.hold();
				const pending = outcomeOf(start(flow));
				await tick();
				flow.machine.updateField("name", "typed meanwhile");
				held.release();
				expect(await pending).toBe("resolved");
				expect(flow.machine.snapshot.currentStepId).toBe(landsOn);
				expect(flow.machine.snapshot.data.name).toBe("typed meanwhile");
			});
		}
	}

	it("the validator said no and the data changed: the move is dropped, not refused for a value that is gone", async () => {
		const flow = createFlow("validate");
		await tick();
		flow.machine.updateField("name", "invalid");
		const held = flow.hold();
		const pending = outcomeOf(flow.machine.goNext());
		await tick();

		flow.machine.updateField("name", "corrected");
		clearSpies(flow);
		held.release();
		expect(await pending).toBe("resolved");
		// No error next to a field that no longer holds the refused value, no
		// "error" mark, no report.
		expect(flow.machine.snapshot.currentStepId).toBe("a");
		expect(flow.machine.snapshot.isValid).toBe(true);
		expect(flow.machine.snapshot.validationErrors).toBeUndefined();
		expect(flow.machine.snapshot.stepStatuses.a).toBe("active");
		expect(flow.events.onValidation).not.toHaveBeenCalled();
		expect(flow.events.onError).not.toHaveBeenCalled();

		await flow.machine.goNext();
		expect(flow.machine.snapshot.currentStepId).toBe("b");
	});

	it("the validator threw and the data changed: the exception is reported, the move is dropped", async () => {
		const flow = createFlow("validate");
		await tick();
		const held = flow.hold();
		const pending = outcomeOf(flow.machine.goNext());
		await tick();

		flow.machine.updateField("name", "typed meanwhile");
		clearSpies(flow);
		const down = new Error("The service is down");
		held.fail(down);
		expect(await pending).toBe("resolved");
		expect(flow.events.onError).toHaveBeenCalledTimes(1);
		expect(flow.events.onError).toHaveBeenCalledWith(down);
		expect(flow.machine.snapshot.currentStepId).toBe("a");
		expect(flow.machine.snapshot.isValid).toBe(true);
		expect(flow.machine.snapshot.validationErrors).toBeUndefined();
		expect(flow.machine.snapshot.stepStatuses.a).toBe("active");
	});

	it("a hook that fails after the data changed fails for a move that is dropped anyway: nobody is told (FINDING-39.4)", async () => {
		const flow = createFlow("onSubmit");
		await tick();
		const held = flow.hold();
		const pending = outcomeOf(flow.machine.goNext());
		await tick();

		flow.machine.updateField("name", "typed meanwhile");
		held.fail(new Error("The request failed"));
		// Like an invalid verdict about data that is gone: dropped quietly.
		expect(await pending).toBe("resolved");
		expect(flow.events.onError).not.toHaveBeenCalled();
		expect(flow.pluginOnError).not.toHaveBeenCalled();
		expect(flow.machine.snapshot.currentStepId).toBe("a");
		expect(flow.machine.isBusy).toBe(false);
	});

	it("a plugin that says no after the data changed: the move was outdated before it was vetoed, and is not made either way", async () => {
		let answer!: (allow: boolean) => void;
		const asked: string[] = [];
		const machine = new WizardMachine<Data>(
			{
				id: "veto-after-change",
				initialStepId: "a",
				steps: {
					a: { id: "a", next: { type: "static", to: "b" } },
					b: { id: "b" },
				},
			},
			{},
			{ name: "ada", note: "" },
			undefined,
			[
				{
					name: "licence",
					beforeTransition: () =>
						new Promise<boolean>((resolve) => {
							answer = resolve;
						}),
				},
				{
					name: "audit",
					beforeTransition: (event) => {
						asked.push(event.toStepId);
						return undefined;
					},
				},
			],
		);
		await tick();
		for (const allow of [false, true]) {
			const moving = machine.goNext();
			await tick();
			machine.updateField("name", `changed (${allow})`);
			answer(allow);
			await moving;
			expect(machine.snapshot.currentStepId).toBe("a");
		}
		// The plugin registered after it is not asked about a dropped move.
		expect(asked).toEqual([]);
	});

	it("a dependent field written by onDataChange is part of the write before it, not a change during the move", async () => {
		const flow = createFlow("validate", {
			events: {
				onDataChange: (_previous, next, changed) => {
					if (changed.includes("name")) {
						flow.machine.updateField("note", `for ${next.name}`);
					}
				},
			},
		});
		await tick();
		flow.machine.updateField("name", "grace");
		expect(flow.machine.snapshot.data.note).toBe("for grace");
		await flow.machine.goNext();
		expect(flow.machine.snapshot.currentStepId).toBe("b");
	});

	it("a write that changes nothing is not a change", async () => {
		const flow = createFlow("validate");
		await tick();
		const held = flow.hold();
		const pending = outcomeOf(flow.machine.goNext());
		await tick();

		flow.machine.updateField("name", "ada"); // the value it holds
		flow.machine.updateData((data) => ({ ...data })); // the same fields
		flow.machine.updateData((data) => data); // in place, nothing touched
		held.release();
		expect(await pending).toBe("resolved");
		expect(flow.machine.snapshot.currentStepId).toBe("b");
	});

	for (const [name, write] of [
		[
			"updateData()",
			(machine: WizardMachine<Data>) =>
				machine.updateData((data) => ({ ...data, note: "added" })),
		],
		[
			"setData()",
			(machine: WizardMachine<Data>) =>
				machine.setData({ name: "ada", note: "added" }),
		],
	] as const) {
		it(`${name} counts like updateField()`, async () => {
			const flow = createFlow("validate");
			await tick();
			const held = flow.hold();
			const pending = outcomeOf(flow.machine.goNext());
			await tick();
			write(flow.machine);
			held.release();
			expect(await pending).toBe("resolved");
			expect(flow.machine.snapshot.currentStepId).toBe("a");
		});
	}

	it("a change that is taken back is a change all the same: the validator answered for a moment that is gone", async () => {
		const flow = createFlow("onSubmit");
		await tick();
		const held = flow.hold();
		const pending = outcomeOf(flow.machine.goNext());
		await tick();
		flow.machine.updateField("name", "grace");
		flow.machine.updateField("name", "ada");
		held.release();
		expect(await pending).toBe("resolved");
		expect(flow.machine.snapshot.currentStepId).toBe("a");
	});

	it("a hook that writes wizard data drops its own operation", async () => {
		// A hook has no way to write data that the machine could tell from the
		// user typing. What a hook learns belongs in the context, or is written
		// by the onEnter of the next step.
		const flow = createFlow("validate", {
			tweak: (definition) => {
				definition.steps.a.onSubmit = () => {
					flow.machine.updateField("note", "written by onSubmit");
				};
			},
		});
		await tick();
		await flow.machine.goNext();
		expect(flow.machine.snapshot.currentStepId).toBe("a");
		expect(flow.events.onStepLeave).not.toHaveBeenCalled();
	});

	it("the onEnter of the target may write data: the step has been left by then", async () => {
		const flow = createFlow("validate", {
			tweak: (definition) => {
				definition.steps.b.onEnter = () => {
					flow.machine.updateField("note", "loaded by onEnter");
				};
			},
		});
		await tick();
		await flow.machine.goNext();
		expect(flow.machine.snapshot.currentStepId).toBe("b");
		expect(flow.machine.snapshot.data.note).toBe("loaded by onEnter");
		// And the next move is decided on that data.
		await flow.machine.goNext();
		expect(flow.machine.snapshot.currentStepId).toBe("c");
	});

	it("submit(): a change during onComplete does not take the completion back, and the handler runs once (FINDING-39, decision A)", async () => {
		const flow = createFlow("onComplete");
		await tick();
		await goToLastStep(flow);

		const held = flow.hold();
		const pending = outcomeOf(flow.machine.submit());
		await tick();
		flow.machine.updateField("name", "typed meanwhile");
		held.release();
		expect(await pending).toBe("resolved");
		// The handler was called: the wizard is completed when it answers.
		expect(flow.machine.snapshot.isCompleted).toBe(true);
		expect(flow.events.onComplete).toHaveBeenCalledTimes(1);
		// Everybody is handed the payload that was validated.
		expect(flow.calls.filter((call) => call.startsWith("onComplete"))).toEqual([
			"onComplete=ada",
		]);
		expect(flow.events.onComplete).toHaveBeenCalledWith(
			expect.objectContaining({ name: "ada" }),
		);

		// No second attempt: a completed wizard refuses the submit.
		expect(await outcomeOf(flow.machine.submit())).toBe(
			"rejected: WizardNavigationError",
		);
		expect(flow.calls.filter((call) => call.startsWith("onComplete"))).toEqual([
			"onComplete=ada",
		]);
	});

	it("a standalone validate() is not an operation: its answer is written although the data moved on", async () => {
		const flow = createFlow("validate");
		await tick();
		flow.machine.updateField("name", "invalid");
		const held = flow.hold();
		const checking = flow.machine.validate();
		await tick();
		flow.machine.updateField("name", "corrected");
		held.release();
		// `isValid` is what the last validation said. It follows the
		// validation, not the data.
		expect(await checking).toEqual({
			valid: false,
			errors: { name: "invalid" },
		});
		expect(flow.machine.snapshot.isValid).toBe(false);
	});

	it("a reset during the wait supersedes; a change after it belongs to the new session", async () => {
		const flow = createFlow("validate");
		await tick();
		const held = flow.hold();
		const pending = outcomeOf(flow.machine.goNext());
		await tick();
		flow.machine.reset();
		flow.machine.updateField("name", "new session");
		held.release();
		expect(await pending).toBe("resolved");
		await tick();
		expect(flow.machine.snapshot.currentStepId).toBe("a");
		expect(flow.machine.isBusy).toBe(false);
		await flow.machine.goNext();
		expect(flow.machine.snapshot.currentStepId).toBe("b");
	});
});
