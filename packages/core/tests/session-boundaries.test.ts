import { describe, expect, it, vi } from "vitest";
import { WizardDestroyedError, WizardValidationError } from "../src/errors";
import { resolveTransition } from "../src/machine/transitions";
import {
	type WizardEvents,
	WizardMachine,
	type WizardSerializedState,
} from "../src/machine/wizard-machine";
import type { WizardPlugin } from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";
import type { WizardStepDefinition } from "../src/types/step";
import { clearSpies, createGatedFlow, tick } from "./operation-fixtures";

/**
 * FINDING-39: every call into user code is a possible session boundary.
 *
 * The operation model protects a new session from an old *promise*: an
 * operation checks where it stands after every `await`. These tests are about
 * the other way in: user code that the machine calls **synchronously** (an
 * event listener, a field watcher, an updater, the synchronous part of a hook
 * or a plugin) and that ends the session, or changes the data, before the
 * call returns. The machine then resumes on the very next line, with no
 * `await` in between, and must look again before it writes, announces or asks
 * anything further.
 *
 * The shape of every test here: the callback acts while the outer call of
 * the machine is still on the stack.
 */

type Data = { x: number; note: string };

interface Deferred<V = void> {
	promise: Promise<V>;
	resolve(value: V): void;
	reject(error: Error): void;
}

function deferred<V = void>(): Deferred<V> {
	let resolve!: (value: V) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<V>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	promise.catch(() => {});
	return { promise, resolve, reject };
}

const INITIAL: Data = { x: 0, note: "" };

const SAVED: WizardSerializedState<Data> = {
	version: 1,
	currentStepId: "a",
	data: { x: 0, note: "restored" },
	isValid: true,
	isCompleted: false,
	stepStatuses: { a: "active", b: "pristine", c: "pristine" },
	visitedSteps: ["a"],
	history: ["a"],
};

interface Built {
	machine: WizardMachine<Data>;
	/** Every call of user code, in order. */
	calls: string[];
	errors: Error[];
	pluginErrors: Error[];
}

/**
 * A wizard `a → b → c` whose hooks and events are recorded. `listeners` are
 * called with the machine, so that a listener can act on it while the machine
 * is calling it.
 */
function build(
	options: {
		steps?: Partial<
			Record<"a" | "b" | "c", Partial<WizardStepDefinition<Data>>>
		>;
		definition?: Partial<WizardDefinition<Data>>;
		listeners?: {
			[K in keyof WizardEvents<Data>]?: (
				machine: WizardMachine<Data>,
				...args: Parameters<NonNullable<WizardEvents<Data>[K]>>
			) => void;
		};
		plugins?: (
			machine: () => WizardMachine<Data>,
			calls: string[],
		) => WizardPlugin<Data>[];
	} = {},
): Built {
	const calls: string[] = [];
	const errors: Error[] = [];
	const pluginErrors: Error[] = [];
	let machine!: WizardMachine<Data>;
	const listeners = options.listeners ?? {};

	const step = (
		id: "a" | "b" | "c",
		next: string | undefined,
		previous: string | undefined,
	): WizardStepDefinition<Data> => ({
		id,
		...(next ? { next: { type: "static", to: next } as const } : {}),
		...(previous
			? { previous: { type: "static", to: previous } as const }
			: {}),
		validate: () => {
			calls.push(`validate:${id}`);
			return { valid: true };
		},
		onSubmit: () => {
			calls.push(`onSubmit:${id}`);
		},
		onLeave: () => {
			calls.push(`onLeave:${id}`);
		},
		onEnter: () => {
			calls.push(`onEnter:${id}`);
		},
		...options.steps?.[id],
	});

	const definition: WizardDefinition<Data> = {
		id: "session-boundaries",
		initialStepId: "a",
		steps: {
			a: step("a", "b", undefined),
			b: step("b", "c", "a"),
			c: step("c", undefined, "b"),
		},
		onComplete: () => {
			calls.push("definition.onComplete");
		},
		...options.definition,
	};

	const events: WizardEvents<Data> = {
		onStateChange: (state) => {
			// Not recorded: too many of them. A listener can still act.
			listeners.onStateChange?.(machine, state);
		},
		onStepEnter: (stepId, data) => {
			calls.push(`event.onStepEnter:${stepId}`);
			listeners.onStepEnter?.(machine, stepId, data);
		},
		onStepLeave: (stepId, data) => {
			calls.push(`event.onStepLeave:${stepId}`);
			listeners.onStepLeave?.(machine, stepId, data);
		},
		onValidation: (result) => {
			calls.push(`event.onValidation:${result.valid}`);
			listeners.onValidation?.(machine, result);
		},
		onSubmit: (stepId, data) => {
			calls.push(`event.onSubmit:${stepId}`);
			listeners.onSubmit?.(machine, stepId, data);
		},
		onComplete: (data) => {
			calls.push(`event.onComplete:${data.x}`);
			listeners.onComplete?.(machine, data);
		},
		onReset: () => {
			calls.push("event.onReset");
			listeners.onReset?.(machine);
		},
		onError: (error) => {
			errors.push(error);
			listeners.onError?.(machine, error);
		},
		onDataChange: (prev, next, changed) => {
			calls.push(`event.onDataChange:${changed.join(",")}`);
			listeners.onDataChange?.(machine, prev, next, changed);
		},
	};

	const witness: WizardPlugin<Data> = {
		name: "witness",
		onError: (error) => {
			pluginErrors.push(error as Error);
		},
		afterTransition: (event) => {
			calls.push(
				`plugin.afterTransition:${event.fromStepId}>${event.toStepId}`,
			);
		},
		onComplete: (data) => {
			calls.push(`plugin.onComplete:${data.x}`);
		},
		onReset: () => {
			calls.push("plugin.onReset");
		},
		onDataChange: (_prev, _next, changed) => {
			calls.push(`plugin.onDataChange:${changed.join(",")}`);
		},
	};

	machine = new WizardMachine<Data>(definition, {}, { ...INITIAL }, events, [
		...(options.plugins?.(() => machine, calls) ?? []),
		witness,
	]);
	return { machine, calls, errors, pluginErrors };
}

type Ender = "reset" | "restore" | "cancel" | "destroy";
const ENDERS: Ender[] = ["reset", "restore", "cancel", "destroy"];

/** Ends the session from inside a callback of the machine. */
function end(machine: WizardMachine<Data>, how: Ender): void {
	if (how === "reset") {
		machine.reset();
	} else if (how === "restore") {
		machine.restore(SAVED);
	} else if (how === "cancel") {
		// No cancel handler: the cancel resets before it returns.
		void machine.cancel();
	} else {
		void machine.destroy();
	}
}

/** A listener that acts once, the first time it is called after `arm()`. */
function once<A extends unknown[]>(
	act: (...args: A) => void,
): { listener: (...args: A) => void; arm(): void; fired(): boolean } {
	let armed = false;
	let fired = false;
	return {
		listener: (...args) => {
			if (armed && !fired) {
				fired = true;
				act(...args);
			}
		},
		arm: () => {
			armed = true;
		},
		fired: () => fired,
	};
}

const settled = (operation: Promise<unknown>): Promise<string> =>
	operation.then(
		() => "resolved",
		(error: Error) => `rejected: ${error.name}`,
	);

/** The listeners the machine calls before a `goNext()` has left its step. */
const SITES_BEFORE_THE_COMMIT = [
	"onValidation",
	"onStateChange",
	"onSubmit",
	"onStepLeave",
] as const;

describe("a listener ends the session under a move that is being made (FINDING-39.1)", () => {
	for (const site of SITES_BEFORE_THE_COMMIT) {
		for (const how of ENDERS) {
			it(`goNext(): ${how}() from ${site} leaves nothing of the move`, async () => {
				const trigger = once((machine: WizardMachine<Data>) =>
					end(machine, how),
				);
				const built = build({ listeners: { [site]: trigger.listener } });
				await tick();
				built.calls.length = 0;

				trigger.arm();
				expect(await settled(built.machine.goNext())).toBe("resolved");
				await tick();

				expect(trigger.fired()).toBe(true);
				expect(built.machine.isDestroyed).toBe(how === "destroy");
				// The move of the session that is over was not committed.
				expect(built.machine.snapshot.currentStepId).toBe("a");
				expect(built.machine.history).toEqual(["a"]);
				expect(built.machine.visited).toEqual(["a"]);
				expect(built.machine.snapshot.stepStatuses).toEqual({
					a: "active",
					b: "pristine",
					c: "pristine",
				});
				expect(built.machine.isBusy).toBe(false);
				// Nothing of the target ran, and nobody was told of a move.
				expect(built.calls).not.toContain("onEnter:b");
				expect(built.calls).not.toContain("event.onStepEnter:b");
				expect(built.calls).not.toContain("plugin.afterTransition:a>b");
				expect(built.errors).toEqual([]);
				expect(built.pluginErrors).toEqual([]);
				if (site !== "onStepLeave") {
					expect(built.calls).not.toContain("onLeave:a");
					expect(built.calls).not.toContain("event.onStepLeave:a");
				}
				if (site === "onValidation" || site === "onStateChange") {
					expect(built.calls).not.toContain("onSubmit:a");
				}
			});
		}

		it(`goNext(): updateField() from ${site} drops the move, the data was not validated`, async () => {
			const trigger = once((machine: WizardMachine<Data>) =>
				machine.updateField("x", 7),
			);
			const built = build({ listeners: { [site]: trigger.listener } });
			await tick();
			built.calls.length = 0;

			trigger.arm();
			expect(await settled(built.machine.goNext())).toBe("resolved");
			await tick();

			expect(built.machine.snapshot.currentStepId).toBe("a");
			expect(built.machine.snapshot.data.x).toBe(7);
			expect(built.machine.history).toEqual(["a"]);
			expect(built.machine.snapshot.stepStatuses.a).toBe("active");
			expect(built.machine.isBusy).toBe(false);
			expect(built.calls).not.toContain("onEnter:b");
			expect(built.calls).not.toContain("event.onStepEnter:b");
			expect(built.errors).toEqual([]);

			// The same call again validates the data as it is now, and moves.
			await built.machine.goNext();
			expect(built.machine.snapshot.currentStepId).toBe("b");
		});
	}

	it("goNext(): a reset() from onStepLeave that starts a move of its own: the abandoned move does not touch the new one's history", async () => {
		let replacement: Promise<void> | undefined;
		const trigger = once((machine: WizardMachine<Data>) => {
			machine.reset();
			// Started while the abandoned goNext() is still on the stack.
			replacement = machine.goTo("c", { skipValidation: true });
		});
		const built = build({ listeners: { onStepLeave: trigger.listener } });
		await tick();

		trigger.arm();
		expect(await settled(built.machine.goNext())).toBe("resolved");
		await replacement;
		await tick();

		expect(built.machine.snapshot.currentStepId).toBe("c");
		expect(built.machine.history).toEqual(["a", "c"]);
		expect(built.machine.visited).toEqual(["a", "c"]);
		expect(built.machine.snapshot.stepStatuses).toEqual({
			a: "visited",
			b: "pristine",
			c: "active",
		});
		expect(built.calls).not.toContain("onEnter:b");
		expect(built.machine.isBusy).toBe(false);
	});

	for (const how of ENDERS) {
		it(`goTo(): ${how}() from onStepLeave leaves nothing of the move`, async () => {
			const trigger = once((machine: WizardMachine<Data>) => end(machine, how));
			const built = build({ listeners: { onStepLeave: trigger.listener } });
			await tick();

			trigger.arm();
			expect(await settled(built.machine.goTo("c"))).toBe("resolved");
			await tick();

			expect(built.machine.snapshot.currentStepId).toBe("a");
			expect(built.machine.history).toEqual(["a"]);
			expect(built.calls).not.toContain("onEnter:c");
			expect(built.errors).toEqual([]);
		});

		it(`goPrevious(): ${how}() from onStepLeave leaves nothing of the move`, async () => {
			const trigger = once((machine: WizardMachine<Data>) => end(machine, how));
			const built = build({ listeners: { onStepLeave: trigger.listener } });
			await tick();
			await built.machine.goNext();
			await built.machine.goNext();
			const historyBefore = built.machine.history;
			built.calls.length = 0;

			trigger.arm();
			expect(await settled(built.machine.goPrevious())).toBe("resolved");
			await tick();

			// A destroyed machine keeps the state it was destroyed in; the
			// others are back on the first step. Nowhere is the wizard on `b`
			// by the abandoned move.
			if (how === "destroy") {
				expect(built.machine.snapshot.currentStepId).toBe("c");
				expect(built.machine.history).toEqual(historyBefore);
			} else {
				expect(built.machine.snapshot.currentStepId).toBe("a");
				expect(built.machine.history).toEqual(["a"]);
			}
			expect(built.calls).not.toContain("onEnter:b");
			expect(built.calls).not.toContain("plugin.afterTransition:c>b");
			expect(built.errors).toEqual([]);
		});
	}

	it("goPrevious(): a write from onStepLeave drops nothing, the move validated nothing", async () => {
		const trigger = once((machine: WizardMachine<Data>) =>
			machine.updateField("x", 3),
		);
		const built = build({ listeners: { onStepLeave: trigger.listener } });
		await tick();
		await built.machine.goNext();

		trigger.arm();
		await built.machine.goPrevious();
		expect(built.machine.snapshot.currentStepId).toBe("a");
		expect(built.machine.snapshot.data.x).toBe(3);
	});

	for (const how of ENDERS) {
		it(`submit(): ${how}() from the onSubmit event keeps the wizard from completing`, async () => {
			const trigger = once((machine: WizardMachine<Data>) => end(machine, how));
			const built = build({ listeners: { onSubmit: trigger.listener } });
			await tick();
			await built.machine.goNext();
			await built.machine.goNext();
			built.calls.length = 0;

			trigger.arm();
			expect(await settled(built.machine.submit())).toBe("resolved");
			await tick();

			expect(built.machine.snapshot.isCompleted).toBe(false);
			expect(built.calls).not.toContain("definition.onComplete");
			expect(built.calls.filter((call) => call.includes("onComplete"))).toEqual(
				[],
			);
			expect(built.errors).toEqual([]);
		});
	}

	it("a lazy target: reset() from the announcement of the load leaves nothing of the move", async () => {
		const chunk = deferred<Record<string, never>>();
		const trigger = once((machine: WizardMachine<Data>) => machine.reset());
		const built = build({
			steps: { b: { load: () => chunk.promise } },
			listeners: {
				onStateChange: (machine, state) => {
					if (state.isLoadingStep) {
						trigger.listener(machine);
					}
				},
			},
		});
		await tick();

		trigger.arm();
		const moving = settled(built.machine.goNext());
		await tick();
		expect(trigger.fired()).toBe(true);
		chunk.resolve({});
		expect(await moving).toBe("resolved");
		await tick();

		expect(built.machine.snapshot.currentStepId).toBe("a");
		expect(built.machine.history).toEqual(["a"]);
		expect(built.calls).not.toContain("onEnter:b");
	});
});

describe("a listener ends the session after the step has been left (FINDING-39.1)", () => {
	for (const how of ENDERS) {
		it(`${how}() from the onStepEnter event of the target: no guard is asked and no plugin is told`, async () => {
			const guard = vi.fn(() => true);
			const trigger = once((machine: WizardMachine<Data>) => end(machine, how));
			const built = build({
				steps: { c: { enabled: guard } },
				listeners: {
					onStepEnter: (machine, stepId) => {
						if (stepId === "b") {
							trigger.listener(machine);
						}
					},
				},
			});
			await tick();

			trigger.arm();
			const moving = settled(built.machine.goNext());
			// The guards of a reset are asked for the session that follows; the
			// abandoned move asks none of its own.
			guard.mockClear();
			expect(await moving).toBe("resolved");
			const asked = guard.mock.calls.length;
			await tick();

			expect(trigger.fired()).toBe(true);
			expect(built.calls).not.toContain("plugin.afterTransition:a>b");
			expect(built.errors).toEqual([]);
			if (how === "destroy") {
				expect(asked).toBe(0);
				expect(guard).not.toHaveBeenCalled();
			} else {
				expect(built.machine.snapshot.currentStepId).toBe("a");
				expect(built.machine.history).toEqual(["a"]);
			}
		});
	}

	it("reset() from the state change that announces the move: afterTransition is not dispatched", async () => {
		const trigger = once((machine: WizardMachine<Data>) => machine.reset());
		const built = build({
			listeners: {
				onStateChange: (machine, state) => {
					if (state.currentStepId === "b") {
						trigger.listener(machine);
					}
				},
			},
		});
		await tick();

		trigger.arm();
		expect(await settled(built.machine.goNext())).toBe("resolved");
		await tick();

		expect(built.machine.snapshot.currentStepId).toBe("a");
		expect(built.calls).not.toContain("plugin.afterTransition:a>b");
	});
});

describe("the entry of the first step (FINDING-39.1)", () => {
	for (const how of ["reset", "restore", "destroy"] as const) {
		it(`${how}() from its onStepEnter event: the entry that is over asks no guard and announces nothing`, async () => {
			const guard = vi.fn(() => true);
			const states: string[] = [];
			const trigger = once((machine: WizardMachine<Data>) => end(machine, how));
			const built = build({
				steps: { c: { enabled: guard } },
				listeners: {
					onStepEnter: (machine) => trigger.listener(machine),
					onStateChange: (_machine, state) => {
						states.push(state.currentStepId);
					},
				},
			});
			await tick();
			built.calls.length = 0;
			guard.mockClear();
			states.length = 0;

			// reset() enters the first step again; the listener ends that
			// session from inside the entry.
			trigger.arm();
			built.machine.reset();
			await tick();

			expect(trigger.fired()).toBe(true);
			if (how === "destroy") {
				// One state change (the reset), then silence.
				expect(states).toEqual(["a"]);
				expect(guard).not.toHaveBeenCalled();
			} else {
				// The session that follows enters the step once more, on its own.
				expect(
					built.calls.filter((call) => call === "event.onStepEnter:a"),
				).toHaveLength(how === "reset" ? 2 : 1);
			}
			expect(built.errors).toEqual([]);
		});
	}
});

describe("events are not delivered to, or after, a session that is over (FINDING-39.2)", () => {
	for (const how of ["reset", "destroy"] as const) {
		it(`a completion: ${how}() from the state change that announces it stops the delivery`, async () => {
			const trigger = once((machine: WizardMachine<Data>) => end(machine, how));
			const built = build({
				definition: {
					initialStepId: "c",
				},
				listeners: {
					onStateChange: (machine, state) => {
						if (state.isCompleted) {
							trigger.listener(machine);
						}
					},
				},
			});
			await tick();
			built.machine.updateField("x", 5);
			built.calls.length = 0;

			trigger.arm();
			expect(await settled(built.machine.submit())).toBe("resolved");
			await tick();

			expect(trigger.fired()).toBe(true);
			expect(built.calls).toContain("definition.onComplete");
			// Neither the plugin nor the event of the session that is over.
			expect(
				built.calls.filter((call) => call.startsWith("event.onComplete")),
			).toEqual([]);
			expect(
				built.calls.filter((call) => call.startsWith("plugin.onComplete")),
			).toEqual([]);
			expect(built.errors).toEqual([]);
		});
	}

	it("a completion: a plugin that resets in its onComplete is the last one told", async () => {
		const built = build({
			definition: { initialStepId: "c" },
			plugins: (machine, calls) => [
				{
					name: "resets",
					onComplete: () => {
						calls.push("resets.onComplete");
						machine().reset();
					},
				},
			],
		});
		await tick();
		built.calls.length = 0;

		await built.machine.submit();
		await tick();

		expect(built.calls).toContain("resets.onComplete");
		expect(
			built.calls.filter((call) => call.startsWith("plugin.onComplete")),
		).toEqual([]);
		expect(
			built.calls.filter((call) => call.startsWith("event.onComplete")),
		).toEqual([]);
	});

	for (const how of ENDERS) {
		it(`validate(): ${how}() from onValidation makes the verdict unavailable`, async () => {
			const states = vi.fn();
			const trigger = once((machine: WizardMachine<Data>) => end(machine, how));
			const built = build({
				listeners: {
					onValidation: trigger.listener,
					onStateChange: (_machine, state) => states(state.isValid),
				},
			});
			await tick();

			trigger.arm();
			const verdict = await built.machine.validate();

			expect(verdict).toEqual({
				valid: false,
				errors: { general: "Validation error occurred" },
			});
			expect(built.errors).toEqual([]);
		});

		it(`validate(): ${how}() from the state change that announces the verdict makes it unavailable`, async () => {
			const trigger = once((machine: WizardMachine<Data>) => end(machine, how));
			const built = build({ listeners: { onStateChange: trigger.listener } });
			await tick();

			trigger.arm();
			expect(await built.machine.validate()).toEqual({
				valid: false,
				errors: { general: "Validation error occurred" },
			});
		});
	}

	it("validate(): a throwing onValidation is reported, and a reset() from that report stops the announcement", async () => {
		const states: boolean[] = [];
		const trigger = once((machine: WizardMachine<Data>) => machine.reset());
		const built = build({
			listeners: {
				onValidation: () => {
					throw new Error("listener broke");
				},
				onError: (machine) => trigger.listener(machine),
				onStateChange: (_machine, state) => {
					states.push(state.isValid);
				},
			},
		});
		await tick();
		states.length = 0;
		built.calls.length = 0;

		trigger.arm();
		const verdict = await built.machine.validate();

		expect(built.errors.map((error) => error.message)).toEqual([
			"listener broke",
		]);
		expect(verdict).toEqual({
			valid: false,
			errors: { general: "Validation error occurred" },
		});
		await tick();
		// Two state changes, both of the session that follows: the reset and
		// the entry of its first step. The verdict of the session that is
		// over is not announced into it.
		expect(states).toEqual([true, true]);
	});

	for (const how of ENDERS) {
		it(`a refused move: ${how}() from the state change that announces the "error" mark is not followed by a report`, async () => {
			const trigger = once((machine: WizardMachine<Data>) => end(machine, how));
			const built = build({
				steps: {
					a: { validate: () => ({ valid: false, errors: { x: "no" } }) },
				},
				listeners: {
					onStateChange: (machine, state) => {
						if (state.stepStatuses.a === "error") {
							trigger.listener(machine);
						}
					},
				},
			});
			await tick();

			trigger.arm();
			expect(await settled(built.machine.goNext())).toBe("resolved");
			await tick();

			expect(trigger.fired()).toBe(true);
			expect(built.errors).toEqual([]);
			expect(built.pluginErrors).toEqual([]);
		});
	}

	it("a refused move without an ender is still refused and reported once", async () => {
		const built = build({
			steps: { a: { validate: () => ({ valid: false, errors: { x: "no" } }) } },
		});
		await tick();

		await expect(built.machine.goNext()).rejects.toBeInstanceOf(
			WizardValidationError,
		);
		expect(built.errors).toHaveLength(1);
		expect(built.machine.snapshot.stepStatuses.a).toBe("error");
	});

	for (const how of ["reset", "destroy"] as const) {
		it(`an error: ${how}() from onError keeps it from the plugins of the session that follows`, async () => {
			const trigger = once((machine: WizardMachine<Data>) => end(machine, how));
			const built = build({
				steps: {
					a: {
						onSubmit: () => {
							throw new Error("request failed");
						},
					},
				},
				listeners: { onError: (machine) => trigger.listener(machine) },
			});
			await tick();

			trigger.arm();
			await settled(built.machine.goNext());
			await tick();

			expect(built.errors.map((error) => error.message)).toEqual([
				"request failed",
			]);
			expect(built.pluginErrors).toEqual([]);
		});
	}

	it("reset(): a destroy() from its state change is not followed by onReset, a plugin's onReset or an entry", async () => {
		const trigger = once((machine: WizardMachine<Data>) => {
			void machine.destroy();
		});
		const built = build({ listeners: { onStateChange: trigger.listener } });
		await tick();
		built.calls.length = 0;

		trigger.arm();
		built.machine.reset();
		await tick();

		expect(built.machine.isDestroyed).toBe(true);
		expect(built.calls).toEqual([]);
	});

	it("reset(): a reset() from its state change takes over, the first step is entered once", async () => {
		const trigger = once((machine: WizardMachine<Data>) => machine.reset());
		const built = build({ listeners: { onStateChange: trigger.listener } });
		await tick();
		built.calls.length = 0;

		trigger.arm();
		built.machine.reset();
		await tick();

		expect(built.calls.filter((call) => call === "event.onReset")).toHaveLength(
			1,
		);
		expect(
			built.calls.filter((call) => call === "plugin.onReset"),
		).toHaveLength(1);
		expect(built.calls.filter((call) => call === "onEnter:a")).toHaveLength(1);
		expect(
			built.calls.filter((call) => call === "event.onStepEnter:a"),
		).toHaveLength(1);
	});

	it("reset(): a destroy() from onReset is not followed by a plugin's onReset or an entry", async () => {
		const trigger = once((machine: WizardMachine<Data>) => {
			void machine.destroy();
		});
		const built = build({
			listeners: { onReset: (machine) => trigger.listener(machine) },
		});
		await tick();
		built.calls.length = 0;

		trigger.arm();
		built.machine.reset();
		await tick();

		expect(built.calls).toEqual(["event.onReset"]);
	});

	it("restore(): a reset() from its state change is not followed by the validation of the restored step", async () => {
		const trigger = once((machine: WizardMachine<Data>) => machine.reset());
		const built = build({
			listeners: {
				onStateChange: (machine, state) => {
					if (state.data.note === "restored") {
						trigger.listener(machine);
					}
				},
			},
		});
		await tick();
		built.calls.length = 0;

		trigger.arm();
		built.machine.restore(SAVED);
		await tick();

		expect(trigger.fired()).toBe(true);
		expect(built.calls).not.toContain("validate:a");
		expect(built.calls).not.toContain("event.onValidation:true");
	});

	it("cancel(): a destroy() from the reset it ends with is not followed by the report of a failed handler", async () => {
		const trigger = once((machine: WizardMachine<Data>) => {
			void machine.destroy();
		});
		const built = build({
			definition: {
				onCancel: () => {
					throw new Error("cleanup failed");
				},
			},
			listeners: { onReset: (machine) => trigger.listener(machine) },
		});
		await tick();

		trigger.arm();
		expect(await settled(built.machine.cancel())).toBe("resolved");
		await tick();

		expect(built.machine.isDestroyed).toBe(true);
		expect(built.errors).toEqual([]);
	});

	it("clearHistory(): a destroy() from its state change is not followed by a guard", async () => {
		const guard = vi.fn(() => true);
		const trigger = once((machine: WizardMachine<Data>) => {
			void machine.destroy();
		});
		const built = build({
			steps: { c: { enabled: guard } },
			listeners: { onStateChange: trigger.listener },
		});
		await tick();
		guard.mockClear();

		trigger.arm();
		built.machine.clearHistory();
		await tick();

		expect(guard).not.toHaveBeenCalled();
	});
});

describe("a write and the session (FINDING-39.7)", () => {
	for (const how of ENDERS) {
		it(`updateData(): an updater that calls ${how}() writes nothing`, async () => {
			const watcher = vi.fn();
			const states = vi.fn();
			const built = build({
				listeners: { onStateChange: (_machine, state) => states(state.data.x) },
			});
			built.machine.watchField("x", watcher);
			await tick();
			built.calls.length = 0;
			states.mockClear();

			built.machine.updateData((data) => {
				end(built.machine, how);
				return { ...data, x: 42 };
			});
			await tick();

			expect(built.machine.snapshot.data.x).toBe(0);
			expect(states).not.toHaveBeenCalledWith(42);
			expect(watcher).not.toHaveBeenCalled();
			expect(
				built.calls.filter((call) => call.includes("onDataChange")),
			).toEqual([]);
		});
	}

	const WRITES: Array<{
		name: string;
		write(machine: WizardMachine<Data>): void;
	}> = [
		{ name: "updateField()", write: (machine) => machine.updateField("x", 1) },
		{
			name: "updateData()",
			write: (machine) => machine.updateData((data) => ({ ...data, x: 1 })),
		},
		{
			name: "setData()",
			write: (machine) => machine.setData({ x: 1, note: "" }),
		},
	];

	for (const write of WRITES) {
		for (const how of ENDERS) {
			it(`${write.name}: ${how}() from its state change stops the data notifications`, async () => {
				const watcher = vi.fn();
				const trigger = once((machine: WizardMachine<Data>) =>
					end(machine, how),
				);
				const built = build({
					listeners: {
						onStateChange: (machine, state) => {
							if (state.data.x === 1) {
								trigger.listener(machine);
							}
						},
					},
				});
				built.machine.watchField("x", watcher);
				await tick();
				built.calls.length = 0;

				trigger.arm();
				write.write(built.machine);
				await tick();

				expect(trigger.fired()).toBe(true);
				expect(watcher).not.toHaveBeenCalled();
				expect(
					built.calls.filter((call) => call.includes("onDataChange")),
				).toEqual([]);
			});

			it(`${write.name}: ${how}() from onDataChange stops the watchers and the plugins`, async () => {
				const watcher = vi.fn();
				const trigger = once((machine: WizardMachine<Data>) =>
					end(machine, how),
				);
				const built = build({
					listeners: { onDataChange: (machine) => trigger.listener(machine) },
				});
				built.machine.watchField("x", watcher);
				await tick();
				built.calls.length = 0;

				trigger.arm();
				write.write(built.machine);
				await tick();

				expect(watcher).not.toHaveBeenCalled();
				expect(
					built.calls.filter((call) => call.startsWith("plugin.onDataChange")),
				).toEqual([]);
			});
		}
	}

	it("a watcher that destroys the machine is the last one called", async () => {
		const built = build();
		const second = vi.fn();
		built.machine.watchField("x", () => {
			void built.machine.destroy();
		});
		built.machine.watchField("x", second);
		await tick();
		built.calls.length = 0;

		built.machine.updateField("x", 1);
		await tick();

		expect(second).not.toHaveBeenCalled();
		expect(
			built.calls.filter((call) => call.startsWith("plugin.onDataChange")),
		).toEqual([]);
	});

	it("watchField() on a destroyed machine registers nothing and returns a disposer that does nothing", async () => {
		const built = build();
		const before = vi.fn();
		const disposeBefore = built.machine.watchField("x", before);
		await built.machine.destroy();

		const late = vi.fn();
		const dispose = built.machine.watchField("x", late);
		built.machine.updateField("x", 1);
		expect(late).not.toHaveBeenCalled();
		expect(before).not.toHaveBeenCalled();
		expect(() => dispose()).not.toThrow();
		expect(() => dispose()).not.toThrow();
		// A disposer handed out before the destroy does nothing either.
		expect(() => disposeBefore()).not.toThrow();
	});
});

describe("loops stop calling user code once the session is over (FINDING-39.3)", () => {
	const unavailable = {
		valid: false,
		steps: [],
		firstInvalidStepId: null,
		invalidStepIds: [],
	};

	for (const how of ENDERS) {
		it(`validateAll(): ${how}() while the first validator works: the second is not called`, async () => {
			const gate = deferred();
			const second = vi.fn(() => ({ valid: true }));
			const built = build({
				steps: {
					a: {
						validate: async () => {
							await gate.promise;
							return { valid: true };
						},
					},
					b: { validate: second },
				},
			});
			await tick();

			const summary = built.machine.validateAll({ updateStatuses: true });
			await tick();
			end(built.machine, how);
			second.mockClear();
			gate.resolve();

			expect(await summary).toEqual(unavailable);
			expect(second).not.toHaveBeenCalled();
		});
	}

	it("validateAll(): destroy() while a guard answers: no further guard, no load, no validator", async () => {
		const gate = deferred<boolean>();
		const later = vi.fn(() => true);
		const load = vi.fn(async () => ({}));
		const built = build({
			steps: {
				a: { enabled: () => gate.promise },
				b: { enabled: later, load },
				c: { enabled: later },
			},
		});
		await tick();
		later.mockClear();

		const summary = built.machine.validateAll();
		await tick();
		await built.machine.destroy();
		later.mockClear();
		built.calls.length = 0;
		gate.resolve(true);

		expect(await summary).toEqual(unavailable);
		expect(later).not.toHaveBeenCalled();
		expect(load).not.toHaveBeenCalled();
		expect(built.calls).toEqual([]);
	});

	it("validateAll(): destroy() from the state change of its marks makes the summary unavailable", async () => {
		const trigger = once((machine: WizardMachine<Data>) => {
			void machine.destroy();
		});
		const built = build({
			steps: { b: { validate: () => ({ valid: false, errors: { x: "no" } }) } },
			listeners: {
				onStateChange: (machine, state) => {
					if (state.stepStatuses.b === "error") {
						trigger.listener(machine);
					}
				},
			},
		});
		await tick();

		trigger.arm();
		expect(await built.machine.validateAll({ updateStatuses: true })).toEqual(
			unavailable,
		);
	});

	it("a conditional transition: destroy() while the first branch answers: the second is not asked", async () => {
		const gate = deferred<boolean>();
		const second = vi.fn(() => true);
		const built = build({
			steps: {
				a: {
					next: {
						type: "conditional",
						branches: [
							{ when: () => gate.promise, to: "b" },
							{ when: second, to: "c" },
						],
					},
				},
			},
		});
		await tick();
		second.mockClear();

		const moving = settled(built.machine.goNext());
		await tick();
		await built.machine.destroy();
		second.mockClear();
		gate.resolve(false);

		expect(await moving).toBe("resolved");
		await tick();
		expect(second).not.toHaveBeenCalled();
		expect(built.machine.snapshot.currentStepId).toBe("a");
	});

	it("resolveTransition(): the optional stop predicate ends a conditional transition between two branches", async () => {
		let stop = false;
		const second = vi.fn(() => true);
		const target = await resolveTransition<Data>(
			{
				type: "conditional",
				branches: [
					{
						when: () => {
							stop = true;
							return false;
						},
						to: "b",
					},
					{ when: second, to: "c" },
				],
			},
			{ ...INITIAL },
			{},
			() => stop,
		);

		expect(target).toBeNull();
		expect(second).not.toHaveBeenCalled();
	});

	it("skipping disabled steps: destroy() while the guard of the target answers: the walk goes no further", async () => {
		const gate = deferred<boolean>();
		const resolver = vi.fn(() => "c");
		const built = build({
			steps: {
				b: {
					enabled: () => gate.promise,
					next: { type: "resolver", resolve: resolver },
				},
			},
		});
		await tick();

		const moving = settled(built.machine.goNext());
		await tick();
		await built.machine.destroy();
		resolver.mockClear();
		gate.resolve(false);

		expect(await moving).toBe("resolved");
		await tick();
		expect(resolver).not.toHaveBeenCalled();
	});

	it("goPrevious(): destroy() while the guard of a history entry answers: the entry before it is not asked", async () => {
		const gate = deferred<boolean>();
		let waiting = false;
		const earlier = vi.fn(() => true);
		const built = build({
			steps: {
				a: { enabled: earlier },
				b: { enabled: () => (waiting ? gate.promise : true) },
			},
		});
		await tick();
		await built.machine.goNext();
		await built.machine.goNext();
		expect(built.machine.history).toEqual(["a", "b", "c"]);

		waiting = true;
		const moving = settled(built.machine.goPrevious());
		await tick();
		await built.machine.destroy();
		earlier.mockClear();
		gate.resolve(false);

		expect(await moving).toBe("resolved");
		await tick();
		expect(earlier).not.toHaveBeenCalled();
	});

	it("getAvailableSteps(): destroy() while a guard answers: the guards after it are not asked", async () => {
		const gate = deferred<boolean>();
		const later = vi.fn(() => true);
		const built = build({
			steps: { a: { enabled: () => gate.promise }, c: { enabled: later } },
		});
		await tick();

		const asking = built.machine.getAvailableSteps();
		await tick();
		await built.machine.destroy();
		later.mockClear();
		gate.resolve(true);

		expect(await asking).toEqual([]);
		expect(later).not.toHaveBeenCalled();
	});

	it("getAvailableSteps(): a reset() meanwhile lets it finish, about the one data object it started with", async () => {
		const gate = deferred<boolean>();
		const seen: number[] = [];
		const built = build({
			steps: {
				a: { enabled: () => gate.promise },
				c: {
					enabled: (data) => {
						seen.push(data.x);
						return data.x === 9;
					},
				},
			},
		});
		await tick();
		built.machine.updateField("x", 9);
		await tick();
		seen.length = 0;

		const asking = built.machine.getAvailableSteps();
		await tick();
		built.machine.reset();
		await tick();
		seen.length = 0;
		gate.resolve(true);

		expect(await asking).toEqual(["a", "b", "c"]);
		expect(seen).toEqual([9]);
	});

	it("canSubmit(): destroy() while the validator works: the transition is not asked", async () => {
		const gate = deferred();
		const resolver = vi.fn(() => null);
		const built = build({
			steps: {
				a: {
					validate: async () => {
						await gate.promise;
						return { valid: true };
					},
					next: { type: "resolver", resolve: resolver },
				},
			},
		});
		await tick();

		const asking = built.machine.canSubmit();
		await tick();
		await built.machine.destroy();
		resolver.mockClear();
		gate.resolve();

		expect(await asking).toBe(false);
		expect(resolver).not.toHaveBeenCalled();
	});

	it("the guards of a refresh: a guard that destroys the machine is the last one asked", async () => {
		let destroyNow = false;
		const later = vi.fn(() => true);
		let machine!: WizardMachine<Data>;
		const built = build({
			steps: {
				b: {
					enabled: () => {
						if (destroyNow) {
							void machine.destroy();
						}
						return true;
					},
				},
				c: { enabled: later },
			},
		});
		machine = built.machine;
		await tick();
		later.mockClear();

		destroyNow = true;
		built.machine.clearHistory();
		await tick();

		expect(later).not.toHaveBeenCalled();
	});
});

describe("the dynamic reads of a destroyed machine call no user code (FINDING-39.3)", () => {
	it("getNextStepId(), getPreviousStepId(), getAvailableSteps() and canNavigateToStep() answer 'none'", async () => {
		const guard = vi.fn(() => true);
		const resolver = vi.fn(() => "b");
		const built = build({
			steps: {
				a: { next: { type: "resolver", resolve: resolver } },
				b: { enabled: guard },
			},
		});
		await tick();
		await built.machine.goNext();
		await built.machine.destroy();
		guard.mockClear();
		resolver.mockClear();

		await expect(built.machine.getNextStepId()).resolves.toBeNull();
		await expect(built.machine.getPreviousStepId()).resolves.toBeNull();
		await expect(built.machine.getAvailableSteps()).resolves.toEqual([]);
		await expect(built.machine.canNavigateToStep("b")).resolves.toBe(false);
		expect(guard).not.toHaveBeenCalled();
		expect(resolver).not.toHaveBeenCalled();
	});

	it("the snapshot of a destroyed machine asks no transition and no guard, and keeps what it said", async () => {
		const resolver = vi.fn(() => null);
		const built = build({
			steps: { a: { next: { type: "resolver", resolve: resolver } } },
		});
		await tick();
		expect(built.machine.snapshot.progress.isLastStep).toBe(true);
		await built.machine.destroy();
		resolver.mockClear();

		expect(built.machine.snapshot.progress.isLastStep).toBe(true);
		expect(built.machine.snapshot.progress.isLastStep).toBe(true);
		expect(resolver).not.toHaveBeenCalled();
	});

	it("a snapshot nobody read before the destroy says 'not the last step' without asking", async () => {
		const resolver = vi.fn(() => null);
		// No `onStateChange` listener: nothing reads the snapshot on its own.
		const machine = new WizardMachine<Data>(
			{
				id: "never-read",
				initialStepId: "a",
				steps: {
					a: { id: "a", next: { type: "resolver", resolve: resolver } },
				},
			},
			{},
			{ ...INITIAL },
		);
		machine.updateField("x", 1);
		await machine.destroy();

		expect(machine.snapshot.progress.isLastStep).toBe(false);
		expect(machine.snapshot.progress.isLastStep).toBe(false);
		expect(resolver).not.toHaveBeenCalled();
	});
});

describe("a failure of an operation whose data has changed is dropped (FINDING-39.4)", () => {
	it("goNext(): the data changes while the resolver works, then the resolver fails: nobody is told", async () => {
		// The wizard also asks the resolver when its snapshot is read (the
		// progress); only the navigation is handed the request that fails.
		const request = deferred<string>();
		let forTheMove = false;
		const built = build({
			steps: {
				a: {
					next: {
						type: "resolver",
						resolve: () => {
							if (forTheMove) {
								forTheMove = false;
								return request.promise;
							}
							return "b";
						},
					},
				},
			},
		});
		await tick();

		forTheMove = true;
		const moving = settled(built.machine.goNext());
		await tick();
		expect(forTheMove).toBe(false);
		built.machine.updateField("x", 1);
		request.reject(new Error("old request"));

		expect(await moving).toBe("resolved");
		await tick();
		expect(built.errors).toEqual([]);
		expect(built.pluginErrors).toEqual([]);
		expect(built.machine.snapshot.currentStepId).toBe("a");
	});

	for (const phase of [
		"onSubmit",
		"beforeTransition",
		"onLeave",
		"lazyTarget",
	] as const) {
		it(`goNext(): the data changes while it waits in ${phase}, then the request fails: nobody is told`, async () => {
			const flow = createGatedFlow(phase);
			await tick();
			const held = flow.hold();
			const moving = settled(flow.machine.goNext());
			await tick();
			expect(flow.machine.isBusy).toBe(true);

			flow.machine.updateField("name", "typed meanwhile");
			clearSpies(flow);
			held.fail(new Error("old request"));

			expect(await moving).toBe("resolved");
			await tick();
			expect(flow.events.onError).not.toHaveBeenCalled();
			expect(flow.pluginOnError).not.toHaveBeenCalled();
			expect(flow.machine.snapshot.currentStepId).toBe("a");
			expect(flow.machine.snapshot.stepStatuses.a).toBe("active");
			expect(flow.machine.isBusy).toBe(false);
		});

		it(`goNext(): the request fails in ${phase} and the data is what was validated: reported and rejected`, async () => {
			const flow = createGatedFlow(phase);
			await tick();
			const held = flow.hold();
			const moving = settled(flow.machine.goNext());
			await tick();
			clearSpies(flow);
			held.fail(new Error("request failed"));

			expect(await moving).toMatch(/^rejected/);
			expect(flow.events.onError).toHaveBeenCalledTimes(1);
			expect(flow.machine.snapshot.currentStepId).toBe("a");
		});
	}

	it("submit(): the data changes while onSubmit works, then it fails: nobody is told", async () => {
		const flow = createGatedFlow("onSubmit");
		await tick();
		await flow.machine.goNext();
		await flow.machine.goNext();
		const held = flow.hold();
		const submitting = settled(flow.machine.submit());
		await tick();

		flow.machine.updateField("name", "typed meanwhile");
		clearSpies(flow);
		held.fail(new Error("old request"));

		expect(await submitting).toBe("resolved");
		expect(flow.events.onError).not.toHaveBeenCalled();
		expect(flow.machine.snapshot.isCompleted).toBe(false);
	});

	it("after the step has been left: an edit during the onEnter of the target does not hide that the entry failed", async () => {
		const flow = createGatedFlow("onEnter");
		await tick();
		const held = flow.hold();
		const moving = settled(flow.machine.goNext());
		await tick();
		expect(flow.machine.snapshot.currentStepId).toBe("b");

		flow.machine.updateField("name", "typed on the new step");
		clearSpies(flow);
		held.fail(new Error("entry failed"));

		expect(await moving).toBe("rejected: Error");
		expect(flow.events.onError).toHaveBeenCalledTimes(1);
		expect(flow.events.onError).toHaveBeenCalledWith(
			expect.objectContaining({ message: "entry failed" }),
		);
	});

	it("a refusal the operation raised itself stays a refusal when the report of it changes the data", async () => {
		const trigger = once((machine: WizardMachine<Data>) =>
			machine.updateField("x", 1),
		);
		const built = build({
			steps: { a: { validate: () => ({ valid: false, errors: { x: "no" } }) } },
			listeners: { onError: (machine) => trigger.listener(machine) },
		});
		await tick();

		trigger.arm();
		await expect(built.machine.goNext()).rejects.toBeInstanceOf(
			WizardValidationError,
		);
		expect(built.errors).toHaveLength(1);
	});
});

describe("cancel() from inside its own handler (FINDING-39.6)", () => {
	it("definition.onCancel that returns machine.cancel(): the cancel ends, the handler ran once", async () => {
		const handler = vi.fn();
		let machine!: WizardMachine<Data>;
		const built = build({
			definition: {
				onCancel: () => {
					handler();
					return machine.cancel();
				},
			},
		});
		machine = built.machine;
		await tick();
		built.machine.updateField("x", 4);

		expect(await settled(built.machine.cancel())).toBe("resolved");
		expect(handler).toHaveBeenCalledTimes(1);
		expect(built.machine.isBusy).toBe(false);
		expect(built.machine.snapshot.data.x).toBe(0);
		expect(built.calls).toContain("event.onReset");
	});

	it("the onCancel event that awaits machine.cancel() in its first statement: the same", async () => {
		const handler = vi.fn();
		let machine!: WizardMachine<Data>;
		machine = new WizardMachine<Data>(
			{ id: "w", initialStepId: "a", steps: { a: { id: "a" } } },
			{},
			{ ...INITIAL },
			{
				onCancel: async () => {
					handler();
					await machine.cancel();
				},
			},
		);
		await tick();

		expect(await settled(machine.cancel())).toBe("resolved");
		expect(handler).toHaveBeenCalledTimes(1);
		expect(machine.isBusy).toBe(false);
	});

	it("a cancel() from anywhere else still joins the pending one", async () => {
		const gate = deferred();
		const handler = vi.fn(() => gate.promise);
		const built = build({ definition: { onCancel: handler } });
		await tick();

		const first = built.machine.cancel();
		const second = built.machine.cancel();
		expect(second).toBe(first);
		gate.resolve();
		await first;
		expect(handler).toHaveBeenCalledTimes(1);
	});

	it("on a destroyed machine cancel() still rejects", async () => {
		const built = build();
		await built.machine.destroy();
		await expect(built.machine.cancel()).rejects.toBeInstanceOf(
			WizardDestroyedError,
		);
	});
});

describe("a lazy load that answers after destroy() (FINDING-39.8)", () => {
	it("does not change what currentStep returns", async () => {
		const chunk = deferred<{ validate: () => { valid: boolean } }>();
		const built = build({ steps: { a: { load: () => chunk.promise } } });
		await tick();
		await built.machine.destroy();
		const before = built.machine.currentStep;

		chunk.resolve({ validate: () => ({ valid: true }) });
		await tick();

		expect(built.machine.currentStep).toBe(before);
	});

	it("is kept across an ordinary reset()", async () => {
		const chunk = deferred<{ onLeave: () => void }>();
		const loadedLeave = vi.fn();
		const built = build({ steps: { b: { load: () => chunk.promise } } });
		await tick();

		const moving = settled(built.machine.goNext());
		await tick();
		built.machine.reset();
		chunk.resolve({ onLeave: loadedLeave });
		expect(await moving).toBe("resolved");
		await tick();

		// The load is not started a second time: the chunk is there.
		await built.machine.goNext();
		expect(built.machine.snapshot.currentStepId).toBe("b");
		await built.machine.goNext();
		expect(loadedLeave).toHaveBeenCalledTimes(1);
	});
});

describe("a callback that starts the next phase directly (FINDING-39.9)", () => {
	for (const how of ENDERS) {
		it(`goNext(): ${how}() from the onSubmit event: the transition of the session that is over is not resolved`, async () => {
			const resolver = vi.fn(() => "b");
			const trigger = once((machine: WizardMachine<Data>) => end(machine, how));
			const built = build({
				steps: { a: { next: { type: "resolver", resolve: resolver } } },
				listeners: { onSubmit: trigger.listener },
			});
			await tick();

			let after = -1;
			trigger.arm();
			const moving = settled(built.machine.goNext());
			// Synchronous up to here: the listener has acted. What a reset asks
			// for its own progress comes later and is not counted.
			after = resolver.mock.calls.length;
			resolver.mockClear();
			expect(await moving).toBe("resolved");

			expect(trigger.fired()).toBe(true);
			expect(after).toBeGreaterThanOrEqual(0);
			if (how === "destroy") {
				expect(resolver).not.toHaveBeenCalled();
			}
			expect(built.machine.snapshot.currentStepId).toBe("a");
			expect(built.calls).not.toContain("onLeave:a");
		});
	}

	it("validate(): a lazy step whose load ends in a reset is not validated for the session that is over", async () => {
		const chunk = deferred<{ validate: () => { valid: boolean } }>();
		const loaded = vi.fn(() => ({ valid: true }));
		const trigger = once((machine: WizardMachine<Data>) => machine.reset());
		const built = build({
			steps: { a: { load: () => chunk.promise, validate: undefined } },
			listeners: {
				onStateChange: (machine, state) => {
					if (!state.isLoadingStep) {
						trigger.listener(machine);
					}
				},
			},
		});
		await tick();

		const validating = built.machine.validate();
		await tick();
		trigger.arm();
		chunk.resolve({ validate: loaded });

		expect(await validating).toEqual({
			valid: false,
			errors: { general: "Validation error occurred" },
		});
		expect(trigger.fired()).toBe(true);
	});
});

describe("a lazy load that fails inside validate() (FINDING-39, kept behaviour)", () => {
	it("writes the failed verdict once: a validate() that a newer one overtook publishes nothing", async () => {
		const chunk = deferred<Record<string, never>>();
		const verdicts: boolean[] = [];
		const built = build({
			steps: { b: { load: () => chunk.promise } },
			listeners: {
				onValidation: (_machine, result) => {
					verdicts.push(result.valid);
				},
			},
		});
		await tick();
		await built.machine.goTo("b", {
			skipValidation: true,
			skipLifecycle: true,
		});

		const older = built.machine.validate();
		const newer = built.machine.validate();
		await tick();
		chunk.reject(new Error("chunk gone"));

		const failed = { valid: false, errors: { general: "Failed to load step" } };
		expect(await older).toEqual(failed);
		expect(await newer).toEqual(failed);
		// Published by the latest validation only, and reported once.
		expect(verdicts).toEqual([false]);
		expect(built.machine.snapshot.validationErrors).toEqual(failed.errors);
		expect(built.errors).toHaveLength(1);
	});

	it("is not published into a session that a reset() began from the report of the failure", async () => {
		const chunk = deferred<Record<string, never>>();
		const verdicts: boolean[] = [];
		const trigger = once((machine: WizardMachine<Data>) => machine.reset());
		const built = build({
			steps: { b: { load: () => chunk.promise } },
			listeners: {
				onValidation: (_machine, result) => {
					verdicts.push(result.valid);
				},
				onError: (machine) => trigger.listener(machine),
			},
		});
		await tick();
		await built.machine.goTo("b", {
			skipValidation: true,
			skipLifecycle: true,
		});

		const validating = built.machine.validate();
		await tick();
		trigger.arm();
		chunk.reject(new Error("chunk gone"));

		expect(await validating).toEqual({
			valid: false,
			errors: { general: "Validation error occurred" },
		});
		await tick();
		expect(trigger.fired()).toBe(true);
		expect(verdicts).toEqual([]);
		expect(built.machine.snapshot.currentStepId).toBe("a");
		expect(built.machine.snapshot.isValid).toBe(true);
	});
});

describe("how an operation ended: one precedence (FINDING-39.10)", () => {
	/**
	 * The outcome is internal until the bindings are told (FINDING-2 and 3);
	 * it is read here from the private `runOperation`, the way the bindings
	 * reach into the machine.
	 */
	function outcomes(machine: WizardMachine<Data>): string[] {
		const seen: string[] = [];
		const target = machine as unknown as {
			runOperation(kind: string, body: unknown): Promise<string>;
		};
		const original = target.runOperation.bind(machine);
		target.runOperation = async (kind, body) => {
			const outcome = await original(kind, body);
			seen.push(outcome);
			return outcome;
		};
		return seen;
	}

	it("a plugin that says no after the data changed: the move is outdated, not vetoed", async () => {
		const built = build({
			plugins: (machine) => [
				{
					name: "writes-and-vetoes",
					beforeTransition: () => {
						machine().updateField("x", 1);
						return false;
					},
				},
			],
		});
		await tick();
		const seen = outcomes(built.machine);

		await built.machine.goNext();
		expect(seen).toEqual(["outdated"]);
	});

	it("a plugin that says no after a reset: the move is superseded, not vetoed", async () => {
		const built = build({
			plugins: (machine) => [
				{
					name: "resets-and-vetoes",
					beforeTransition: () => {
						machine().reset();
						return false;
					},
				},
			],
		});
		await tick();
		const seen = outcomes(built.machine);

		await built.machine.goNext();
		expect(seen).toEqual(["superseded"]);
	});

	it("a plugin that says no and nothing else happened: vetoed", async () => {
		const built = build({
			plugins: () => [{ name: "vetoes", beforeTransition: () => false }],
		});
		await tick();
		const seen = outcomes(built.machine);

		await built.machine.goNext();
		expect(seen).toEqual(["vetoed"]);
	});

	it("a move that was made and then reset from the state change that announced it: superseded", async () => {
		const trigger = once((machine: WizardMachine<Data>) => machine.reset());
		const built = build({
			listeners: {
				onStateChange: (machine, state) => {
					if (state.currentStepId === "b") {
						trigger.listener(machine);
					}
				},
			},
		});
		await tick();
		const seen = outcomes(built.machine);

		trigger.arm();
		await built.machine.goNext();
		expect(seen).toEqual(["superseded"]);
	});

	it("after the step has been left, an edit does not make the move outdated: done", async () => {
		const built = build({
			steps: {
				b: {
					onEnter: () => {
						built.machine.updateField("x", 2);
					},
				},
			},
		});
		await tick();
		const seen = outcomes(built.machine);

		await built.machine.goNext();
		expect(seen).toEqual(["done"]);
		expect(built.machine.snapshot.currentStepId).toBe("b");
	});
});
