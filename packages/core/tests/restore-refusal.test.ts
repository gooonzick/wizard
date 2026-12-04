import { afterEach, describe, expect, it, vi } from "vitest";
import { WizardRestoreError } from "../src/errors";
import {
	WizardMachine,
	type WizardSerializedState,
	type WizardState,
} from "../src/machine/wizard-machine";
import {
	createPersistencePlugin,
	type PersistedWizardSnapshot,
} from "../src/plugins/persistence";
import type { ValidationResult } from "../src/types/base";
import type { WizardDefinition } from "../src/types/definition";
import { tick } from "./operation-fixtures";

// Review round 2 of `restore()`:
//
// - a refused restore changes nothing at all: everything is prepared and
//   checked before the work in flight is superseded or anything is assigned
//   (FINDING-61, reviewer D1);
// - a malformed envelope is refused with `WizardRestoreError` before any
//   change: the types of every field are checked (FINDING-62, D2);
// - an explicitly serialized status of the current step comes back as it was:
//   serialize → restore → serialize is a round trip (FINDING-64, D4);
// - one restore notification, followed by the loading notifications of a
//   restored step that must be loaded (D5, a correction of the docs).

type Data = { name: string; fn?: unknown };

interface Gate {
	open(result: ValidationResult): void;
}

function gatedWizard() {
	const gates: Gate[] = [];
	const definition: WizardDefinition<Data> = {
		id: "refused",
		initialStepId: "a",
		steps: {
			a: {
				id: "a",
				next: { type: "static", to: "b" },
				validate: () =>
					new Promise<ValidationResult>((resolve) => {
						gates.push({ open: resolve });
					}),
			},
			b: { id: "b", next: { type: "static", to: "c" } },
			c: { id: "c" },
		},
	};
	const states: WizardState<Data>[] = [];
	const errors: unknown[] = [];
	const machine = new WizardMachine<Data>(
		definition,
		{},
		{ name: "" },
		{
			onStateChange: (state) => states.push(state),
			onError: (error) => errors.push(error),
		},
	);
	const open = () => gates[gates.length - 1].open({ valid: true });
	return { machine, definition, states, errors, open };
}

/** A well-formed snapshot of the wizard of `gatedWizard()` on step `b`. */
function snapshotOnB(): WizardSerializedState<Data> {
	return {
		version: 1,
		currentStepId: "b",
		data: { name: "restored" },
		isValid: true,
		isCompleted: false,
		stepStatuses: { a: "completed", b: "active", c: "pristine" },
		visitedSteps: ["a", "b"],
		history: ["a", "b"],
	};
}

/** What a refused restore must leave alone. */
function observable(machine: WizardMachine<Data>) {
	return {
		snapshot: { ...machine.snapshot, progress: undefined },
		serialized: machine.serialize(),
		history: machine.history,
		visited: machine.visited,
		isBusy: machine.isBusy,
	};
}

describe("a refused restore changes nothing (FINDING-61)", () => {
	it("an uncloneable value in data: refused with WizardRestoreError, the navigation it found goes on", async () => {
		const { machine, states, errors, open } = gatedWizard();
		await tick();
		const moving = machine.goNext();
		await tick();
		expect(machine.isBusy).toBe(true);
		const before = observable(machine);
		const changes = states.length;

		const refused = { ...snapshotOnB(), data: { name: "x", fn: () => 1 } };
		let thrown: unknown;
		try {
			machine.restore(refused as WizardSerializedState<Data>);
		} catch (error) {
			thrown = error;
		}

		expect(thrown).toBeInstanceOf(WizardRestoreError);
		expect((thrown as Error).cause).toBeDefined();
		expect(observable(machine)).toEqual(before);
		expect(machine.history).toEqual(["a"]);
		expect(machine.isBusy).toBe(true);
		expect(states).toHaveLength(changes);
		expect(errors).toEqual([]);

		open();
		await expect(moving).resolves.toBe("done");
		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.history).toEqual(["a", "b"]);
	});

	it("a malformed payload while a navigation waits: refused, the navigation goes on", async () => {
		const { machine, open } = gatedWizard();
		await tick();
		const moving = machine.goNext();
		await tick();
		const before = observable(machine);

		expect(() =>
			machine.restore({
				...snapshotOnB(),
				data: null,
			} as unknown as WizardSerializedState<Data>),
		).toThrow(WizardRestoreError);
		expect(observable(machine)).toEqual(before);

		open();
		await expect(moving).resolves.toBe("done");
	});

	it("a refused restore during a pending cancel: the cancel still resets", async () => {
		let release!: () => void;
		const definition: WizardDefinition<Data> = {
			id: "cancelling",
			initialStepId: "a",
			steps: {
				a: { id: "a", next: { type: "static", to: "b" } },
				b: { id: "b", next: { type: "static", to: "c" } },
				c: { id: "c" },
			},
			onCancel: () =>
				new Promise<void>((resolve) => {
					release = resolve;
				}),
		};
		const machine = new WizardMachine<Data>(definition, {}, { name: "" });
		await machine.goNext();
		const cancelling = machine.cancel();
		await tick();
		expect(machine.isBusy).toBe(true);

		const refused = { ...snapshotOnB(), data: { name: "x", fn: () => 1 } };
		expect(() =>
			machine.restore(refused as WizardSerializedState<Data>),
		).toThrow(WizardRestoreError);
		expect(machine.isBusy).toBe(true);

		release();
		await cancelling;
		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.history).toEqual(["a"]);
	});

	it("a refused restore during the entry of the first step: the entry ends as before", async () => {
		let release!: () => void;
		const entered: string[] = [];
		const definition: WizardDefinition<Data> = {
			id: "entering",
			initialStepId: "a",
			steps: {
				a: {
					id: "a",
					next: { type: "static", to: "b" },
					onEnter: () =>
						new Promise<void>((resolve) => {
							release = resolve;
						}),
				},
				b: { id: "b", next: { type: "static", to: "c" } },
				c: { id: "c" },
			},
		};
		const machine = new WizardMachine<Data>(
			definition,
			{},
			{ name: "" },
			{ onStepEnter: (stepId) => entered.push(stepId) },
		);
		expect(machine.snapshot.isEntering).toBe(true);

		expect(() =>
			machine.restore({
				...snapshotOnB(),
				isValid: "false",
			} as unknown as WizardSerializedState<Data>),
		).toThrow(WizardRestoreError);
		expect(machine.snapshot.isEntering).toBe(true);

		release();
		await tick();
		expect(entered).toEqual(["a"]);
		expect(machine.snapshot.isEntering).toBe(false);
	});
});

describe("restore() checks the types of the envelope (FINDING-62)", () => {
	const malformed: Array<[string, Record<string, unknown>]> = [
		["data: null", { data: null }],
		["data: an array", { data: [] }],
		["data: a string", { data: "x" }],
		["isValid: a string", { isValid: "false" }],
		["isCompleted: a string", { isCompleted: "false" }],
		["isValid missing", { isValid: undefined }],
		["currentStepId: a number", { currentStepId: 1 }],
		["history with a number", { history: ["a", 2, "b"] }],
		["visitedSteps with null", { visitedSteps: ["a", null] }],
		["validationErrors: an array", { validationErrors: ["x"] }],
		["validationErrors with a number", { validationErrors: { name: 1 } }],
		["stepStatuses: null", { stepStatuses: null }],
	];

	for (const [label, override] of malformed) {
		it(`refuses ${label}, before any change`, async () => {
			const { machine, states } = gatedWizard();
			await tick();
			const before = observable(machine);
			const changes = states.length;

			expect(() =>
				machine.restore({
					...snapshotOnB(),
					...override,
				} as unknown as WizardSerializedState<Data>),
			).toThrow(WizardRestoreError);

			expect(observable(machine)).toEqual(before);
			expect(states).toHaveLength(changes);
			// The wizard still works.
			machine.updateField("name", "typed");
			expect(machine.serialize().data.name).toBe("typed");
		});
	}

	it("a value whose description throws is refused with WizardRestoreError, not a TypeError", () => {
		const { machine } = gatedWizard();
		expect(() =>
			machine.restore({
				...snapshotOnB(),
				version: Object.create(null),
			} as unknown as WizardSerializedState<Data>),
		).toThrow(WizardRestoreError);
		expect(() =>
			machine.restore({
				...snapshotOnB(),
				stepStatuses: { a: "completed", b: Object.create(null) },
			} as unknown as WizardSerializedState<Data>),
		).toThrow(WizardRestoreError);
	});

	it("takes validationErrors: null for no errors", () => {
		const { machine } = gatedWizard();
		machine.restore({
			...snapshotOnB(),
			validationErrors: null,
		} as unknown as WizardSerializedState<Data>);
		expect(machine.snapshot.validationErrors).toBeUndefined();
	});

	it("accepts the payload serialize() produces, also after a JSON round trip", async () => {
		const { machine } = gatedWizard();
		const json = JSON.parse(
			JSON.stringify({ ...snapshotOnB(), validationErrors: { name: "no" } }),
		);
		machine.restore(json);
		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.snapshot.validationErrors).toEqual({ name: "no" });
	});

	it("the persistence plugin clears a stored record that fails these checks", async () => {
		const calls: string[] = [];
		const stored: PersistedWizardSnapshot<Data> = {
			envelope: 1,
			version: 1,
			savedAt: Date.now(),
			state: {
				...snapshotOnB(),
				data: null,
			} as unknown as WizardSerializedState<Data>,
		};
		const onRestoreError = vi.fn();
		const plugin = createPersistencePlugin<Data>({
			adapter: {
				load: () => stored,
				save: () => void calls.push("save"),
				clear: () => void calls.push("clear"),
			},
			onRestoreError,
		});
		const { definition } = gatedWizard();
		const machine = new WizardMachine<Data>(definition, {}, { name: "" }, {}, [
			plugin,
		]);
		const outcome = await plugin.ready;
		await tick();

		expect(outcome.status).toBe("failed");
		expect(onRestoreError).toHaveBeenCalledTimes(1);
		expect(onRestoreError.mock.calls[0][0]).toBeInstanceOf(WizardRestoreError);
		expect(calls).toEqual(["clear"]);
		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.snapshot.data).toEqual({ name: "" });
	});
});

describe("restore() takes plain data only (FINDING-72)", () => {
	class Draft {
		name = "restored";
		get upper(): string {
			return this.name.toUpperCase();
		}
	}

	it("refuses data that is a class instance, before any change", async () => {
		const { machine, states } = gatedWizard();
		await tick();
		const before = observable(machine);
		const changes = states.length;

		expect(() =>
			machine.restore({
				...snapshotOnB(),
				data: new Draft(),
			} as unknown as WizardSerializedState<Data>),
		).toThrow(WizardRestoreError);

		expect(observable(machine)).toEqual(before);
		expect(states).toHaveLength(changes);
	});

	it("refuses data whose prototype is a plain object that is not Object.prototype", () => {
		const { machine } = gatedWizard();
		const data = Object.create({ inherited: true });
		data.name = "restored";
		expect(() =>
			machine.restore({
				...snapshotOnB(),
				data,
			} as unknown as WizardSerializedState<Data>),
		).toThrow(WizardRestoreError);
	});

	it("refuses data that is a revoked proxy with WizardRestoreError, not a TypeError", () => {
		const { machine } = gatedWizard();
		const { proxy, revoke } = Proxy.revocable({ name: "restored" }, {});
		revoke();
		expect(() =>
			machine.restore({
				...snapshotOnB(),
				data: proxy,
			} as unknown as WizardSerializedState<Data>),
		).toThrow(WizardRestoreError);
		expect(() =>
			machine.restore(proxy as unknown as WizardSerializedState<Data>),
		).toThrow(WizardRestoreError);
	});

	/** Runs `code` in a realm of its own (Node's `vm`; the core has no Node types). */
	async function inNewRealm(code: string): Promise<unknown> {
		const specifier = "node:vm";
		const vm: { runInNewContext(code: string): unknown } = await import(
			/* @vite-ignore */ specifier
		);
		return vm.runInNewContext(code);
	}

	it("accepts a plain object of another realm (an iframe, a vm context)", async () => {
		const { machine } = gatedWizard();
		const payload = (await inNewRealm(
			`({ version: 1, currentStepId: "b", data: { name: "foreign" },
				isValid: true, isCompleted: false,
				stepStatuses: { a: "completed", b: "active", c: "pristine" },
				visitedSteps: ["a", "b"], history: ["a", "b"] })`,
		)) as WizardSerializedState<Data>;
		expect(Object.getPrototypeOf(payload.data)).not.toBe(Object.prototype);

		machine.restore(payload);

		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.snapshot.data).toEqual({ name: "foreign" });
	});

	it("accepts data without a prototype (Object.create(null))", () => {
		const { machine } = gatedWizard();
		const data = Object.assign(Object.create(null), { name: "bare" });
		machine.restore({ ...snapshotOnB(), data });
		expect(machine.snapshot.data.name).toBe("bare");
	});
});

describe("restore() tells plain data by its prototype alone (review round 4)", () => {
	/** Runs `code` in a realm of its own (Node's `vm`; the core has no Node types). */
	async function inNewRealm(code: string): Promise<unknown> {
		const specifier = "node:vm";
		const vm: { runInNewContext(code: string): unknown } = await import(
			/* @vite-ignore */ specifier
		);
		return vm.runInNewContext(code);
	}

	it("refuses data whose prototype only claims to be Object.prototype, before any change (FINDING-79)", () => {
		const { machine, states } = gatedWizard();
		const before = observable(machine);
		const changes = states.length;
		// A prototype that ends its chain and names Object as its constructor,
		// but is not Object.prototype: what it holds would be dropped.
		const proto = Object.create(null);
		proto.constructor = Object;
		proto.inherited = 3;
		const data = Object.create(proto);
		data.name = "restored";

		expect(() =>
			machine.restore({
				...snapshotOnB(),
				data,
			} as unknown as WizardSerializedState<Data>),
		).toThrow(WizardRestoreError);
		expect(observable(machine)).toEqual(before);
		expect(states).toHaveLength(changes);
	});

	it("refuses such a prototype made in another realm (FINDING-79)", async () => {
		const { machine } = gatedWizard();
		const data = await inNewRealm(
			`const proto = Object.create(null);
			proto.constructor = Object;
			proto.inherited = 3;
			const data = Object.create(proto);
			data.name = "foreign";
			data`,
		);
		expect(() =>
			machine.restore({
				...snapshotOnB(),
				data,
			} as unknown as WizardSerializedState<Data>),
		).toThrow(WizardRestoreError);
	});

	it("refuses a prototype whose constructor is a function named Object that is not the intrinsic one (FINDING-79)", () => {
		const { machine } = gatedWizard();
		const proto = Object.create(null);
		// A function named Object whose own `prototype` is that prototype.
		const fake = Object.defineProperty(() => undefined, "name", {
			value: "Object",
		}) as unknown as { prototype: object; name: string };
		fake.prototype = proto;
		expect(fake.name).toBe("Object");
		proto.constructor = fake;
		proto.inherited = 3;
		const data = Object.create(proto);
		data.name = "restored";
		expect(() =>
			machine.restore({
				...snapshotOnB(),
				data,
			} as unknown as WizardSerializedState<Data>),
		).toThrow(WizardRestoreError);
	});

	it("accepts a plain object with a Symbol.toStringTag of its own (FINDING-80)", () => {
		const { machine } = gatedWizard();
		const data = { name: "tagged", [Symbol.toStringTag]: "Data" };
		expect(Object.prototype.toString.call(data)).toBe("[object Data]");

		machine.restore({ ...snapshotOnB(), data });

		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.snapshot.data.name).toBe("tagged");
	});

	it("accepts a plain object of another realm with a Symbol.toStringTag (FINDING-80)", async () => {
		const { machine } = gatedWizard();
		const data = (await inNewRealm(
			`({ name: "foreign", [Symbol.toStringTag]: "Data" })`,
		)) as Data;
		machine.restore({ ...snapshotOnB(), data });
		expect(machine.snapshot.data.name).toBe("foreign");
	});

	it("still refuses an array, a revoked proxy and a value that is no object as data", () => {
		const { machine } = gatedWizard();
		const { proxy, revoke } = Proxy.revocable({ name: "restored" }, {});
		revoke();
		for (const data of [[], proxy, "text", null, new Map()]) {
			expect(() =>
				machine.restore({
					...snapshotOnB(),
					data,
				} as unknown as WizardSerializedState<Data>),
			).toThrow(WizardRestoreError);
		}
	});
});

describe("an explicit status of the current step survives a round trip (FINDING-64)", () => {
	const definition: WizardDefinition<Data> = {
		id: "statuses",
		initialStepId: "a",
		steps: {
			a: { id: "a", next: { type: "static", to: "b" } },
			b: { id: "b", next: { type: "static", to: "c" } },
			c: { id: "c" },
		},
	};

	for (const status of [
		"skipped",
		"pristine",
		"visited",
		"error",
		"completed",
		"active",
	] as const) {
		it(`"${status}" set on the current step is restored as "${status}"`, async () => {
			const source = new WizardMachine<Data>(definition, {}, { name: "" });
			await source.goNext();
			source.setStepStatus("b", status);
			const saved = JSON.parse(JSON.stringify(source.serialize()));
			expect(saved.stepStatuses.b).toBe(status);

			const target = new WizardMachine<Data>(definition, {}, { name: "" });
			target.restore(saved);

			expect(target.getStepStatus("b")).toBe(status);
			expect(JSON.parse(JSON.stringify(target.serialize()))).toEqual(saved);
		});
	}

	it('a payload without a status for the current step gets "active"', () => {
		const target = new WizardMachine<Data>(definition, {}, { name: "" });
		target.restore({
			...snapshotOnB(),
			stepStatuses: { a: "completed" },
		});
		expect(target.getStepStatus("b")).toBe("active");
	});
});

describe("the notifications of a restore (D5)", () => {
	it("one for the restore, then the loading of a restored step that must be loaded", async () => {
		let release!: () => void;
		const definition: WizardDefinition<Data> = {
			id: "lazy",
			initialStepId: "a",
			steps: {
				a: { id: "a", next: { type: "static", to: "b" } },
				b: {
					id: "b",
					next: { type: "static", to: "c" },
					load: () =>
						new Promise((resolve) => {
							release = () => resolve({});
						}),
				},
				c: { id: "c" },
			},
		};
		const states: WizardState<Data>[] = [];
		const machine = new WizardMachine<Data>(
			definition,
			{},
			{ name: "" },
			{ onStateChange: (state) => states.push(state) },
		);
		await tick();
		states.length = 0;

		machine.restore(snapshotOnB());
		release();
		await tick();

		expect(
			states.map((state) => ({
				step: state.currentStepId,
				isLoadingStep: state.isLoadingStep,
			})),
		).toEqual([
			{ step: "b", isLoadingStep: false },
			{ step: "b", isLoadingStep: true },
			{ step: "b", isLoadingStep: false },
		]);
	});

	it("exactly one for a restored step that needs no load", async () => {
		const { machine, states } = gatedWizard();
		await tick();
		states.length = 0;
		machine.restore(snapshotOnB());
		await tick();
		expect(states).toHaveLength(1);
	});
});

describe("restore() reads its payload once (review round 5, FINDING-84)", () => {
	/**
	 * A view of `target` whose every named field answers honestly the first
	 * time it is read and `42` afterwards (`length` stays honest). It counts
	 * the reads.
	 */
	function shifty<O extends object>(target: O, reads: Map<string, number>): O {
		return new Proxy(target, {
			get(object, key, receiver) {
				if (typeof key !== "string" || key === "length") {
					return Reflect.get(object, key, receiver);
				}
				const count = (reads.get(key) ?? 0) + 1;
				reads.set(key, count);
				return count === 1 ? Reflect.get(object, key, receiver) : 42;
			},
		});
	}

	it("a payload whose data changes between reads: the data that was checked is installed", () => {
		const { machine } = gatedWizard();
		const honest = snapshotOnB();
		let reads = 0;
		const payload = {
			...honest,
			get data() {
				reads++;
				return reads <= 2 ? { name: "checked" } : 42;
			},
		} as unknown as WizardSerializedState<Data>;

		machine.restore(payload);

		expect(reads).toBe(1);
		expect(machine.snapshot.data).toEqual({ name: "checked" });
	});

	it("every field of the envelope, and of its lists and records, is read once", () => {
		const { machine } = gatedWizard();
		const honest: WizardSerializedState<Data> = {
			...snapshotOnB(),
			isValid: false,
			validationErrors: { name: "required" },
		};
		const reads: Array<Map<string, number>> = [];
		const view = <O extends object>(target: O): O => {
			const counts = new Map<string, number>();
			reads.push(counts);
			return shifty(target, counts);
		};
		const payload = view({
			...honest,
			history: view([...honest.history]),
			visitedSteps: view([...honest.visitedSteps]),
			stepStatuses: view({ ...honest.stepStatuses }),
			validationErrors: view({ ...honest.validationErrors }),
		});

		machine.restore(payload);

		expect(machine.serialize()).toEqual(honest);
		expect(machine.history).toEqual(["a", "b"]);
		expect(
			reads.every((counts) => [...counts.values()].every((n) => n === 1)),
		).toBe(true);
	});

	it("a payload whose currentStepId changes after the check is installed as checked, or refused", () => {
		const { machine } = gatedWizard();
		let reads = 0;
		const payload = {
			...snapshotOnB(),
			get currentStepId() {
				reads++;
				return reads === 1 ? "b" : "c";
			},
		} as unknown as WizardSerializedState<Data>;

		machine.restore(payload);

		expect(reads).toBe(1);
		expect(machine.snapshot.currentStepId).toBe("b");
	});
});

describe("restore() checks the copy it installs (review round 5, FINDING-85)", () => {
	// A built-in object keeps what it is under a prototype of a plain
	// object: a structured clone makes a real Map, Date, … of it again.
	const disguised: Array<[string, () => object]> = [
		["a Map without a prototype", () => Object.setPrototypeOf(new Map(), null)],
		[
			"a Map with Object.prototype",
			() => Object.setPrototypeOf(new Map([["name", "x"]]), Object.prototype),
		],
		[
			"a Date with Object.prototype",
			() => Object.setPrototypeOf(new Date(0), Object.prototype),
		],
		["a Set without a prototype", () => Object.setPrototypeOf(new Set(), null)],
		[
			"an Error with Object.prototype",
			() => Object.setPrototypeOf(new Error("x"), Object.prototype),
		],
		[
			"a boxed string without a prototype",
			// biome-ignore lint/style/useConsistentBuiltinInstantiation: a boxed primitive is the point
			() => Object.setPrototypeOf(new String("x"), null),
		],
	];

	for (const [label, make] of disguised) {
		it(`refuses ${label} as data, before any change`, () => {
			const { machine, states } = gatedWizard();
			const before = observable(machine);
			const changes = states.length;

			expect(() =>
				machine.restore({
					...snapshotOnB(),
					data: make(),
				} as unknown as WizardSerializedState<Data>),
			).toThrow(WizardRestoreError);
			expect(observable(machine)).toEqual(before);
			expect(states).toHaveLength(changes);
		});
	}

	it("still accepts a plain record of another realm and one without a prototype", async () => {
		const { machine } = gatedWizard();
		const specifier = "node:vm";
		const vm: { runInNewContext(code: string): unknown } = await import(
			/* @vite-ignore */ specifier
		);
		const foreign = vm.runInNewContext(`({ name: "foreign" })`) as Data;
		machine.restore({ ...snapshotOnB(), data: foreign });
		expect(machine.snapshot.data).toEqual({ name: "foreign" });

		const bare = Object.assign(Object.create(null), { name: "bare" });
		machine.restore({ ...snapshotOnB(), data: bare });
		expect(machine.snapshot.data).toEqual({ name: "bare" });
	});
});

describe("restore() where structuredClone answers from another realm (review round 6, FINDING-86)", () => {
	// A test runner that runs the code in a vm context and hands it the
	// `structuredClone` of the process (Jest's node environment, the vm pools
	// of Vitest) gives copies whose prototype is the `Object.prototype` of
	// the other realm. Simulated here with a cloner made in a vm context.
	interface ForeignRealm {
		clone: typeof structuredClone;
		map: () => object;
	}

	async function foreignRealm(): Promise<ForeignRealm> {
		const specifier = "node:vm";
		const vm: { runInNewContext(code: string): unknown } = await import(
			/* @vite-ignore */ specifier
		);
		return vm.runInNewContext(`({
			clone: (value) => JSON.parse(JSON.stringify(value)),
			map: () => new Map([["name", "x"]]),
		})`) as ForeignRealm;
	}

	afterEach(() => {
		vi.unstubAllGlobals();
	});

	it("accepts the payload serialize() produces", async () => {
		const realm = await foreignRealm();
		vi.stubGlobal("structuredClone", realm.clone);
		const { machine } = gatedWizard();
		const saved = { ...snapshotOnB(), data: { name: "restored" } };

		machine.restore(saved);

		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.snapshot.data).toEqual({ name: "restored" });
		// The copy is of the other realm, as the initial data is there.
		expect(Object.getPrototypeOf(machine.snapshot.data)).not.toBe(
			Object.prototype,
		);
		expect(machine.serialize().data).toEqual({ name: "restored" });
	});

	it("the persistence plugin restores a stored draft and keeps it", async () => {
		const realm = await foreignRealm();
		vi.stubGlobal("structuredClone", realm.clone);
		const calls: string[] = [];
		const stored: PersistedWizardSnapshot<Data> = {
			envelope: 1,
			version: 1,
			savedAt: Date.now(),
			state: { ...snapshotOnB(), data: { name: "draft" } },
		};
		const onRestoreError = vi.fn();
		const plugin = createPersistencePlugin<Data>({
			adapter: {
				load: () => stored,
				save: () => void calls.push("save"),
				clear: () => void calls.push("clear"),
			},
			onRestoreError,
		});
		const { definition } = gatedWizard();
		const machine = new WizardMachine<Data>(definition, {}, { name: "" }, {}, [
			plugin,
		]);
		const outcome = await plugin.ready;
		await tick();

		expect(onRestoreError).not.toHaveBeenCalled();
		expect(outcome.status).toBe("restored");
		expect(calls).not.toContain("clear");
		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.snapshot.data).toEqual({ name: "draft" });
	});

	it("still refuses a copy that is a built-in object of that realm (FINDING-85)", async () => {
		const realm = await foreignRealm();
		const { machine, states } = gatedWizard();
		const before = observable(machine);
		const changes = states.length;
		vi.stubGlobal("structuredClone", () => realm.map());

		expect(() =>
			machine.restore({ ...snapshotOnB(), data: { name: "x" } }),
		).toThrow(WizardRestoreError);
		// `serialize()` clones too: observed with the cloner of this realm.
		vi.unstubAllGlobals();
		expect(observable(machine)).toEqual(before);
		expect(states).toHaveLength(changes);
	});
});
