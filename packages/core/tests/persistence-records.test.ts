import { afterEach, describe, expect, it, vi } from "vitest";
import { WizardMachine } from "../src/machine/wizard-machine";
import {
	createPersistencePlugin,
	type PersistedWizardSnapshot,
	type PersistencePluginConfig,
	type WizardPersistenceAdapter,
} from "../src/plugins/persistence";
import {
	localStorageAdapter,
	type StorageLike,
	sessionStorageAdapter,
} from "../src/plugins/storage-adapters";
import type { WizardDefinition } from "../src/types/definition";
import { tick } from "./operation-fixtures";

// What the persistence plugins of a page share about one stored record
// (FINDING-36), in the cases the first fix did not cover: a storage that is
// not there (FINDING-45), an adapter that calls the plugin back (FINDING-46),
// a late load that would clear a newer draft (FINDING-47), a `ready` of the
// next life settled by the last one (FINDING-48), and what the built-in
// adapters keep per key (FINDING-49).

type Data = { name: string };

const definition: WizardDefinition<Data> = {
	id: "records",
	initialStepId: "a",
	steps: {
		a: { id: "a", next: { type: "static", to: "b" } },
		b: { id: "b" },
	},
};

function open(
	config: PersistencePluginConfig<Data>,
	plugin = createPersistencePlugin<Data>(config),
) {
	const machine = new WizardMachine<Data>(definition, {}, { name: "" }, {}, [
		plugin,
	]);
	return { machine, plugin };
}

function snapshotOf(
	name: string,
	overrides: Partial<PersistedWizardSnapshot<Data>> = {},
	completed = false,
): PersistedWizardSnapshot<Data> {
	const source = new WizardMachine<Data>(definition, {}, { name });
	return {
		envelope: 1,
		version: 1,
		savedAt: Date.now(),
		state: { ...source.serialize(), isCompleted: completed },
		...overrides,
	};
}

afterEach(() => {
	vi.unstubAllGlobals();
	vi.useRealTimers();
});

describe("a Web Storage adapter without a storage (FINDING-45)", () => {
	it("shares no draft between the plugins that use it: one request's data never reaches another", async () => {
		vi.stubGlobal("localStorage", undefined);
		// One adapter for the process, a plugin per request, as on a server.
		const adapter = localStorageAdapter<Data>("draft");
		const first = open({ adapter });
		first.machine.updateField("name", "secret of request one");

		const second = open({ adapter });

		expect(second.machine.snapshot.data.name).toBe("");
		await expect(second.plugin.ready).resolves.toEqual({
			status: "skipped",
			reason: "empty",
		});
		await first.machine.destroy();
		await second.machine.destroy();
	});

	it("says that it names no record", () => {
		vi.stubGlobal("localStorage", undefined);
		vi.stubGlobal("sessionStorage", undefined);
		expect(localStorageAdapter<Data>("draft").key).toBeNull();
		expect(sessionStorageAdapter<Data>("draft").key).toBeNull();
	});

	it("a custom adapter without a key is still one record per adapter object", () => {
		let stored: PersistedWizardSnapshot<Data> | null = null;
		const adapter: WizardPersistenceAdapter<Data> = {
			load: () => stored,
			save: (snapshot) => {
				stored = snapshot;
			},
			clear: () => {
				stored = null;
			},
		};
		const first = open({ adapter, debounceMs: 60_000 });
		first.machine.updateField("name", "Ada");

		const second = open({ adapter, debounceMs: 60_000 });

		expect(second.machine.snapshot.data.name).toBe("Ada");
	});
});

describe("an adapter that calls the plugin back while it writes (FINDING-46)", () => {
	it("a clear() from inside an asynchronous save() is made after that save, not across it", async () => {
		const stored = new Map<string, string>();
		const calls: string[] = [];
		let plugin: ReturnType<typeof createPersistencePlugin<Data>> | undefined;
		let reentered = false;
		const adapter: WizardPersistenceAdapter<Data> = {
			load: () => null,
			save: (snapshot) => {
				calls.push("save sent");
				if (!reentered) {
					reentered = true;
					void plugin?.clear(); // e.g. a "discard draft" a callback triggers
				}
				return tick().then(() => {
					stored.set("draft", snapshot.state.data.name);
					calls.push("save landed");
				});
			},
			clear: () => {
				calls.push("clear");
				stored.delete("draft");
			},
		};
		const opened = open({ adapter, debounceMs: 0 });
		plugin = opened.plugin;

		opened.machine.updateField("name", "Ada");
		await tick();
		await tick();
		await tick();

		expect(calls).toEqual(["save sent", "save landed", "clear"]);
		expect(stored.has("draft")).toBe(false);
	});

	it("a clear() from inside beforeSave, over a synchronous storage, is made after the save", async () => {
		const items = new Map<string, string>();
		const storage: StorageLike = {
			getItem: (key) => items.get(key) ?? null,
			setItem: (key, value) => void items.set(key, value),
			removeItem: (key) => void items.delete(key),
		};
		let plugin: ReturnType<typeof createPersistencePlugin<Data>> | undefined;
		let reentered = false;
		const opened = open({
			adapter: localStorageAdapter<Data>("draft", { storage }),
			debounceMs: 60_000,
			beforeSave: (state) => {
				if (!reentered) {
					reentered = true;
					void plugin?.clear();
				}
				return state;
			},
		});
		plugin = opened.plugin;
		opened.machine.updateField("name", "Ada");

		await plugin.flush();
		await tick();

		expect(items.has("draft")).toBe(false);
	});

	it("a save() that throws releases the record: the next write is made", async () => {
		const calls: string[] = [];
		let failing = true;
		const adapter: WizardPersistenceAdapter<Data> = {
			load: () => null,
			save: (snapshot) => {
				if (failing) {
					failing = false;
					throw new Error("quota");
				}
				calls.push(`save ${snapshot.state.data.name}`);
			},
			clear: () => void calls.push("clear"),
		};
		const onSaveError = vi.fn();
		const { machine, plugin } = open({ adapter, debounceMs: 0, onSaveError });
		machine.updateField("name", "Ada");
		await tick();
		expect(onSaveError).toHaveBeenCalledTimes(1);

		machine.updateField("name", "Ada Lovelace");
		await plugin.flush();
		expect(calls).toEqual(["save Ada Lovelace"]);
	});
});

describe("a late load that finds a record to throw away (FINDING-47)", () => {
	const kinds: [
		string,
		() => unknown,
		Partial<PersistencePluginConfig<Data>>,
	][] = [
		["of another version", () => snapshotOf("old", { version: 0 }), {}],
		[
			"that has expired",
			() => snapshotOf("old", { savedAt: Date.now() - 10_000 }),
			{ maxAgeMs: 1_000 },
		],
		["that is malformed", () => ({ envelope: 99 }), {}],
		["of a completed wizard", () => snapshotOf("old", {}, true), {}],
	];

	/** One record; every load is answered when the test says so. */
	function server() {
		let stored: unknown = null;
		const loads: ((value: unknown) => void)[] = [];
		const calls: string[] = [];
		const adapter = (): WizardPersistenceAdapter<Data> => ({
			key: "late-load-record",
			load: () =>
				new Promise<PersistedWizardSnapshot<Data> | null>((resolve) => {
					loads.push(resolve as (value: unknown) => void);
				}),
			save: (snapshot) => {
				calls.push(`save ${snapshot.state.data.name}`);
				stored = snapshot;
			},
			clear: () => {
				calls.push("clear");
				stored = null;
			},
		});
		return {
			adapter,
			loads,
			calls,
			stored: () => stored as PersistedWizardSnapshot<Data> | null,
		};
	}

	it.each(
		kinds,
	)("a record %s is not cleared over the draft another wizard has written since", async (_kind, record, config) => {
		const api = server();
		const onSaveError = vi.fn();
		const onRestoreError = vi.fn();
		open({
			adapter: api.adapter(),
			debounceMs: 60_000,
			onSaveError,
			onRestoreError,
			...config,
		});
		// The second wizard over the same record loads, finds nothing, and
		// the user types: its save is held back by the debounce.
		const second = open({
			adapter: api.adapter(),
			debounceMs: 60_000,
			...config,
		});
		api.loads[1](null);
		await tick();
		second.machine.updateField("name", "Ada");

		// Now the load of the first wizard answers, with a record to throw away.
		api.loads[0](record());
		await tick();

		expect(api.calls).not.toContain("clear");
		await second.plugin.flush();
		expect(api.calls).toEqual(["save Ada"]);
		expect(api.stored()?.state.data.name).toBe("Ada");
	});

	it.each(
		kinds,
	)("a record %s is still cleared when nobody wrote the record meanwhile", async (_kind, record, config) => {
		const api = server();
		const first = open({
			adapter: api.adapter(),
			onRestoreError: () => {},
			...config,
		});
		api.loads[0](record());
		await tick();
		await first.plugin.ready;
		expect(api.calls).toEqual(["clear"]);
	});
});

describe("a restore callback that starts the next life of the plugin (FINDING-48)", () => {
	it("does not settle the ready of that life with the outcome of its own", async () => {
		let loads = 0;
		let answerSecond: ((value: unknown) => void) | undefined;
		const adapter: WizardPersistenceAdapter<Data> = {
			load: () => {
				loads++;
				if (loads === 1) {
					return snapshotOf("first");
				}
				return new Promise<PersistedWizardSnapshot<Data> | null>((resolve) => {
					answerSecond = resolve as (value: unknown) => void;
				});
			},
			save: () => {},
			clear: () => {},
		};
		let second: WizardMachine<Data> | undefined;
		const plugin = createPersistencePlugin<Data>({
			adapter,
			onRestored: () => {
				// The application replaces the wizard as soon as one is restored.
				second ??= new WizardMachine<Data>(definition, {}, { name: "" }, {}, [
					plugin,
				]);
			},
		});
		open({ adapter }, plugin);
		expect(second).toBeDefined();

		let outcome: unknown;
		void plugin.ready.then((value) => {
			outcome = value;
		});
		await tick();
		// The second wizard's load is still out: its ready has not settled.
		expect(outcome).toBeUndefined();

		answerSecond?.(snapshotOf("second"));
		await tick();
		expect(outcome).toMatchObject({
			status: "restored",
			state: { data: { name: "second" } },
		});
		expect(second?.snapshot.data.name).toBe("second");
	});
});

describe("the record identity of the built-in adapters (FINDING-49)", () => {
	it("is a value: equal for the same storage and key, different otherwise", () => {
		const one: StorageLike = {
			getItem: () => null,
			setItem: () => {},
			removeItem: () => {},
		};
		const other: StorageLike = { ...one };
		const key = (storage: StorageLike, name: string) =>
			localStorageAdapter<Data>(name, { storage }).key;

		expect(typeof key(one, "draft")).toBe("string");
		expect(key(one, "draft")).toBe(key(one, "draft"));
		expect(sessionStorageAdapter<Data>("draft", { storage: one }).key).toBe(
			key(one, "draft"),
		);
		expect(key(one, "draft")).not.toBe(key(one, "other"));
		expect(key(one, "draft")).not.toBe(key(other, "draft"));
		// Not to be confused with a custom adapter's string key.
		expect(key(one, "draft")).not.toBe("draft");
	});
});
