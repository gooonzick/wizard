import { describe, expect, it, vi } from "vitest";
import { createWizard } from "../src/builders/create-wizard";
import { DATA_PATCH, patchData } from "../src/machine/data-patch";
import {
	type WizardEvents,
	WizardMachine,
} from "../src/machine/wizard-machine";
import type { WizardPlugin } from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";
import type { SubmitHandler, WizardStepDefinition } from "../src/types/step";
import { tick } from "./operation-fixtures";

/**
 * FINDING-39, decision B: `onSubmit` may return a partial data patch, made
 * with `patchData()` (decision 24: a plain object it returns is ignored).
 *
 * A move is dropped when the data changes while it is being decided, and the
 * machine cannot tell a hook's own write from the user typing. The supported
 * way for `onSubmit` to store what its request produced (the id of the record
 * it created) is to **return** it: the machine first makes sure that the data
 * it validated is still what the wizard holds, then applies the patch as a
 * write of the operation itself and goes on with the result.
 */

type Data = { name: string; orderId: string | null; note: string };

const INITIAL: Data = { name: "ada", orderId: null, note: "" };

function deferred<V = void>() {
	let resolve!: (value: V) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<V>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	promise.catch(() => {});
	return { promise, resolve, reject };
}

interface Built {
	machine: WizardMachine<Data>;
	calls: string[];
	errors: Error[];
	validate: ReturnType<typeof vi.fn>;
}

function build(
	onSubmit: SubmitHandler<Data>,
	options: {
		steps?: Partial<
			Record<"a" | "b" | "c", Partial<WizardStepDefinition<Data>>>
		>;
		definition?: Partial<WizardDefinition<Data>>;
		events?: (machine: () => WizardMachine<Data>) => WizardEvents<Data>;
		plugins?: (machine: () => WizardMachine<Data>) => WizardPlugin<Data>[];
		initialStepId?: "a" | "c";
	} = {},
): Built {
	const calls: string[] = [];
	const errors: Error[] = [];
	const validate = vi.fn(() => ({ valid: true }));
	let machine!: WizardMachine<Data>;
	const extra = options.events?.(() => machine) ?? {};
	const submitStep = options.initialStepId ?? "a";

	const definition: WizardDefinition<Data> = {
		id: "onsubmit-patch",
		initialStepId: submitStep,
		steps: {
			a: {
				id: "a",
				next: { type: "static", to: "b" },
				...(submitStep === "a" ? { validate, onSubmit } : {}),
				onLeave: (data) => {
					calls.push(`onLeave:a orderId=${data.orderId}`);
				},
				...options.steps?.a,
			},
			b: {
				id: "b",
				next: { type: "static", to: "c" },
				previous: { type: "static", to: "a" },
				onEnter: (data) => {
					calls.push(`onEnter:b orderId=${data.orderId}`);
				},
				...options.steps?.b,
			},
			c: {
				id: "c",
				previous: { type: "static", to: "b" },
				...(submitStep === "c" ? { validate, onSubmit } : {}),
				...options.steps?.c,
			},
		},
		...options.definition,
	};

	machine = new WizardMachine<Data>(
		definition,
		{},
		{ ...INITIAL },
		{
			...extra,
			onSubmit: (stepId, data) => {
				calls.push(`event.onSubmit:${stepId} orderId=${data.orderId}`);
				extra.onSubmit?.(stepId, data);
			},
			onDataChange: (prev, next, changed) => {
				calls.push(`event.onDataChange:${changed.join(",")}`);
				extra.onDataChange?.(prev, next, changed);
			},
			onError: (error) => {
				errors.push(error);
				extra.onError?.(error);
			},
		},
		[
			...(options.plugins?.(() => machine) ?? []),
			{
				name: "witness",
				onDataChange: (_prev, next, changed) => {
					calls.push(
						`plugin.onDataChange:${changed.join(",")} orderId=${next.orderId}`,
					);
				},
				beforeTransition: (event) => {
					calls.push(`plugin.beforeTransition orderId=${event.data.orderId}`);
					return undefined;
				},
			},
		],
	);
	return { machine, calls, errors, validate };
}

const settled = (operation: Promise<unknown>): Promise<string> =>
	operation.then(
		() => "resolved",
		(error: Error) => `rejected: ${error.message}`,
	);

describe("onSubmit returns a patch (FINDING-39, decision B)", () => {
	for (const [kind, handler] of [
		["a synchronous", () => patchData({ orderId: "ord-1" })],
		["an asynchronous", async () => patchData({ orderId: "ord-1" })],
	] as Array<[string, SubmitHandler<Data>]>) {
		it(`${kind} onSubmit: the patch is in the data, everybody is told, and the wizard moves on`, async () => {
			const built = build(handler);
			const watcher = vi.fn();
			built.machine.watchField("orderId", watcher);
			await tick();
			built.calls.length = 0;

			await built.machine.goNext();
			await tick();

			expect(built.machine.snapshot.currentStepId).toBe("b");
			expect(built.machine.snapshot.data).toEqual({
				name: "ada",
				orderId: "ord-1",
				note: "",
			});
			// One write, announced like any other, before anything else of
			// the move; the rest of the move works on the result.
			expect(built.calls).toEqual([
				"event.onDataChange:orderId",
				"plugin.onDataChange:orderId orderId=ord-1",
				"event.onSubmit:a orderId=ord-1",
				"plugin.beforeTransition orderId=ord-1",
				"onLeave:a orderId=ord-1",
				"onEnter:b orderId=ord-1",
			]);
			expect(watcher).toHaveBeenCalledTimes(1);
			expect(watcher).toHaveBeenCalledWith("ord-1", null);
			expect(built.errors).toEqual([]);
			// The step is not validated a second time for the patch.
			expect(built.validate).toHaveBeenCalledTimes(1);
		});
	}

	it("the transition and the guards are resolved against the data with the patch", async () => {
		const built = build(() => patchData({ orderId: "ord-1" }), {
			steps: {
				a: {
					next: {
						type: "resolver",
						resolve: (data) => (data.orderId ? "b" : "c"),
					},
				},
				b: { enabled: (data) => data.orderId === "ord-1" },
			},
		});
		await tick();

		await built.machine.goNext();
		expect(built.machine.snapshot.currentStepId).toBe("b");
	});

	it("submit() on the last step: onComplete is handed the data with the patch", async () => {
		const completed = vi.fn();
		const event = vi.fn();
		const built = build(async () => patchData({ orderId: "ord-9" }), {
			initialStepId: "c",
			definition: { onComplete: completed },
			events: () => ({ onComplete: event }),
		});
		await tick();

		await built.machine.submit();

		expect(built.machine.snapshot.isCompleted).toBe(true);
		expect(completed).toHaveBeenCalledWith(
			{ name: "ada", orderId: "ord-9", note: "" },
			expect.anything(),
		);
		expect(event).toHaveBeenCalledWith({
			name: "ada",
			orderId: "ord-9",
			note: "",
		});
		expect(built.machine.snapshot.data.orderId).toBe("ord-9");
	});

	it("the user types while onSubmit works: the move is dropped and the patch is not applied", async () => {
		const gate = deferred<Partial<Data>>();
		const built = build(async () => patchData(await gate.promise));
		await tick();
		built.calls.length = 0;

		const moving = settled(built.machine.goNext());
		await tick();
		built.machine.updateField("name", "typed meanwhile");
		built.calls.length = 0;
		gate.resolve({ orderId: "ord-1" });

		expect(await moving).toBe("resolved");
		await tick();
		expect(built.machine.snapshot.currentStepId).toBe("a");
		expect(built.machine.snapshot.data).toEqual({
			name: "typed meanwhile",
			orderId: null,
			note: "",
		});
		expect(built.calls).toEqual([]);
		expect(built.errors).toEqual([]);
		expect(built.machine.isBusy).toBe(false);
	});

	it("a new id on every attempt does not keep the wizard from moving: the dropped attempt is followed by one that goes through", async () => {
		let attempt = 0;
		const gates = [deferred(), deferred()];
		const built = build(async () => {
			const mine = attempt++;
			await gates[mine].promise;
			return patchData({ orderId: `ord-${mine + 1}` });
		});
		await tick();

		const first = settled(built.machine.goNext());
		await tick();
		built.machine.updateField("name", "typed meanwhile");
		gates[0].resolve();
		expect(await first).toBe("resolved");
		expect(built.machine.snapshot.currentStepId).toBe("a");

		const second = settled(built.machine.goNext());
		await tick();
		gates[1].resolve();
		expect(await second).toBe("resolved");
		expect(built.machine.snapshot.currentStepId).toBe("b");
		expect(built.machine.snapshot.data.orderId).toBe("ord-2");
	});

	it("an onSubmit that fails applies nothing", async () => {
		const built = build(async () => {
			throw new Error("the server said no");
		});
		await tick();
		built.calls.length = 0;

		expect(await settled(built.machine.goNext())).toBe(
			"rejected: the server said no",
		);
		expect(built.machine.snapshot.currentStepId).toBe("a");
		expect(built.machine.snapshot.data).toEqual(INITIAL);
		expect(built.calls).toEqual([]);
		expect(built.errors.map((error) => error.message)).toEqual([
			"the server said no",
		]);
	});

	it("a reset() while onSubmit works: the patch is not applied to the session that follows", async () => {
		const gate = deferred<Partial<Data>>();
		const built = build(async () => patchData(await gate.promise));
		await tick();

		const moving = settled(built.machine.goNext());
		await tick();
		built.machine.reset();
		built.calls.length = 0;
		gate.resolve({ orderId: "ord-1" });

		expect(await moving).toBe("resolved");
		await tick();
		expect(built.machine.snapshot.data.orderId).toBeNull();
		expect(built.calls).toEqual([]);
	});

	it("a patch that changes nothing is no write", async () => {
		const built = build(() => patchData({ orderId: null }));
		await tick();
		built.calls.length = 0;

		await built.machine.goNext();
		expect(built.machine.snapshot.currentStepId).toBe("b");
		expect(built.calls.filter((call) => call.includes("onDataChange"))).toEqual(
			[],
		);
	});

	it("a dependent field that onDataChange derives from the patch is part of the same write", async () => {
		const built = build(() => patchData({ orderId: "ord-1" }), {
			events: (machine) => ({
				onDataChange: (_prev, next, changed) => {
					if (changed.includes("orderId")) {
						machine().updateField("note", `order ${next.orderId}`);
					}
				},
			}),
		});
		await tick();

		await built.machine.goNext();
		expect(built.machine.snapshot.currentStepId).toBe("b");
		expect(built.machine.snapshot.data).toEqual({
			name: "ada",
			orderId: "ord-1",
			note: "order ord-1",
		});
	});

	it("a reset() from the announcement of the patch ends the move", async () => {
		const built = build(() => patchData({ orderId: "ord-1" }), {
			events: (machine) => ({
				onDataChange: (_prev, _next, changed) => {
					if (changed.includes("orderId")) {
						machine().reset();
					}
				},
			}),
		});
		await tick();
		built.calls.length = 0;

		expect(await settled(built.machine.goNext())).toBe("resolved");
		await tick();
		expect(built.machine.snapshot.currentStepId).toBe("a");
		expect(built.machine.snapshot.data).toEqual(INITIAL);
		expect(
			built.calls.filter((call) => call.startsWith("event.onSubmit")),
		).toEqual([]);
		expect(built.calls.filter((call) => call.startsWith("onLeave"))).toEqual(
			[],
		);
	});

	for (const [name, value] of [
		["undefined", undefined],
		["null", null],
		["a number", 3],
		["a string", "ok"],
		["true", true],
		["an array", [{ orderId: "ord-1" }]],
		["an object that is not a plain one", new Map([["orderId", "ord-1"]])],
		// What 1.x ignored is still ignored: the response of a request that a
		// handler hands back writes nothing (decision 24).
		["a plain object with fields of the data", { orderId: "ord-1" }],
		["a promise of such an object", Promise.resolve({ orderId: "ord-1" })],
	] as Array<[string, unknown]>) {
		it(`a return value that is no patch is ignored: ${name}`, async () => {
			const built = build((() => value) as unknown as SubmitHandler<Data>);
			await tick();
			built.calls.length = 0;

			await built.machine.goNext();
			expect(built.machine.snapshot.currentStepId).toBe("b");
			expect(built.machine.snapshot.data).toEqual(INITIAL);
			expect(
				built.calls.filter((call) => call.includes("onDataChange")),
			).toEqual([]);
		});
	}

	it("a write from the hook itself is still a change of the data: the move is dropped", async () => {
		let machine!: WizardMachine<Data>;
		const built = build(async () => {
			machine.updateField("orderId", "written directly");
		});
		machine = built.machine;
		await tick();

		expect(await settled(built.machine.goNext())).toBe("resolved");
		expect(built.machine.snapshot.currentStepId).toBe("a");
		expect(built.machine.snapshot.data.orderId).toBe("written directly");
	});

	for (const [name, plugin] of [
		[
			"beforeTransition",
			(machine: () => WizardMachine<Data>): WizardPlugin<Data> => ({
				name: "writes",
				beforeTransition: () => {
					machine().updateField("note", "from the plugin");
					return undefined;
				},
			}),
		],
	] as Array<
		[string, (machine: () => WizardMachine<Data>) => WizardPlugin<Data>]
	>) {
		it(`the patch does not make the rest of the move writable: a write from ${name} drops it`, async () => {
			const built = build(() => patchData({ orderId: "ord-1" }), {
				plugins: (machine) => [plugin(machine)],
			});
			await tick();

			expect(await settled(built.machine.goNext())).toBe("resolved");
			expect(built.machine.snapshot.currentStepId).toBe("a");
			// The patch was applied before the plugin was asked, and stays.
			expect(built.machine.snapshot.data.orderId).toBe("ord-1");
		});
	}

	it("a write from the validator, a guard, a resolver or onLeave drops the move as before", async () => {
		for (const where of ["validate", "resolver", "guard", "onLeave"] as const) {
			let machine!: WizardMachine<Data>;
			let armed = false;
			const write = () => {
				if (armed) {
					armed = false;
					machine.updateField("note", `from ${where}`);
				}
			};
			const built = build(() => patchData({ orderId: "ord-1" }), {
				steps: {
					a: {
						...(where === "validate"
							? {
									validate: async () => {
										await Promise.resolve();
										write();
										return { valid: true };
									},
								}
							: {}),
						...(where === "resolver"
							? {
									next: {
										type: "resolver",
										resolve: async () => {
											write();
											return "b";
										},
									},
								}
							: {}),
						...(where === "onLeave" ? { onLeave: write } : {}),
					},
					b:
						where === "guard"
							? {
									enabled: async () => {
										write();
										return true;
									},
								}
							: {},
				},
			});
			machine = built.machine;
			await tick();

			armed = true;
			expect(await settled(built.machine.goNext())).toBe("resolved");
			expect(built.machine.snapshot.currentStepId, where).toBe("a");
			expect(built.machine.snapshot.data.note, where).toBe(`from ${where}`);
		}
	});
});

describe("a lazily loaded onSubmit returns a patch (FINDING-39, decision B)", () => {
	function lazy(
		skeleton: SubmitHandler<Data> | undefined,
		loaded: SubmitHandler<Data>,
	): WizardMachine<Data> {
		return new WizardMachine<Data>(
			{
				id: "lazy-patch",
				initialStepId: "a",
				steps: {
					a: {
						id: "a",
						next: { type: "static", to: "b" },
						...(skeleton ? { onSubmit: skeleton } : {}),
						load: async () => ({ onSubmit: loaded }),
					},
					b: { id: "b" },
				},
			},
			{},
			{ ...INITIAL },
		);
	}

	it("the patch of the loaded onSubmit is applied", async () => {
		const machine = lazy(undefined, async () =>
			patchData({ orderId: "ord-lazy" }),
		);
		await tick();

		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.snapshot.data.orderId).toBe("ord-lazy");
	});

	it("the skeleton and the loaded onSubmit both return one: merged, the loaded one last, in one write", async () => {
		const changes: string[][] = [];
		const seenByLoaded: Array<string | null> = [];
		const machine = lazy(
			() => patchData({ orderId: "from the skeleton", note: "skeleton" }),
			(data) => {
				seenByLoaded.push(data.orderId);
				return patchData({ orderId: "from the chunk" });
			},
		);
		machine.watchField("orderId", (value) => changes.push([String(value)]));
		await tick();

		await machine.goNext();
		expect(machine.snapshot.data).toEqual({
			name: "ada",
			orderId: "from the chunk",
			note: "skeleton",
		});
		expect(changes).toEqual([["from the chunk"]]);
		// Both parts are handed the data that was validated.
		expect(seenByLoaded).toEqual([null]);
	});
});

describe("the type of onSubmit (FINDING-39, decision B)", () => {
	it("a builder step accepts a handler that returns nothing, a patch, or a promise of either", () => {
		const definition = createWizard<Data>("typed")
			.step("a", (step) => step.onSubmit(() => {}).next("b"))
			.step("b", (step) =>
				step.onSubmit(async () => patchData({ orderId: "ord-1" })).next("c"),
			)
			.step("c", (step) => step.onSubmit(() => patchData({ note: "done" })))
			.build();
		expect(Object.keys(definition.steps)).toEqual(["a", "b", "c"]);

		const handler: SubmitHandler<Data> = async (data) =>
			data.orderId ? undefined : patchData({ orderId: "new" });
		expect(typeof handler).toBe("function");

		const wrongField: SubmitHandler<Data> = () =>
			// @ts-expect-error a patch can only hold fields of the data
			patchData({ orderID: "typo" });
		const wrongType: SubmitHandler<Data> = () =>
			// @ts-expect-error and only values of their types
			patchData({ orderId: 1 });
		// @ts-expect-error a plain object is no patch: it would be ignored
		const plain: SubmitHandler<Data> = () => ({ orderId: "ord-1" });
		expect([wrongField, wrongType, plain]).toHaveLength(3);
	});
});

describe("patchData() (decision 24)", () => {
	it("refuses what is no object of fields, where the handler calls it", async () => {
		for (const value of [null, undefined, 3, "ok", [{ orderId: "x" }]]) {
			expect(() => patchData(value as never)).toThrow(TypeError);
		}
		const built = build(() => patchData(null as never));
		await tick();

		expect(await settled(built.machine.goNext())).toBe(
			"rejected: patchData() takes an object with the fields to set",
		);
		expect(built.machine.snapshot.currentStepId).toBe("a");
		expect(built.machine.snapshot.data).toEqual(INITIAL);
	});

	it("a patch made by another copy of the package is a patch", async () => {
		// The mark is a registered symbol, so a duplicate install agrees on it.
		const foreign = {
			[Symbol.for("@wizardkit/core.dataPatch")]: { orderId: "ord-1" },
		};
		expect(DATA_PATCH).toBe(Symbol.for("@wizardkit/core.dataPatch"));
		const built = build((() => foreign) as unknown as SubmitHandler<Data>);
		await tick();

		await built.machine.goNext();
		expect(built.machine.snapshot.data.orderId).toBe("ord-1");
	});
});
