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

// A wizard that replaces another one over the same stored record before the
// debounce of the first has written what was typed (FINDING-36): a new `key`
// in React, a route change, a "start over" that remounts. A binding cannot
// await `destroy()`, and React builds the new wizard before it tears the old
// one down.

type Data = { name: string; email: string };

const definition: WizardDefinition<Data> = {
	id: "job",
	initialStepId: "personal",
	steps: {
		personal: { id: "personal", next: { type: "static", to: "review" } },
		review: { id: "review" },
	},
};

function memoryStorage() {
	const items = new Map<string, string>();
	const writes: string[] = [];
	const storage: StorageLike = {
		getItem: (key) => items.get(key) ?? null,
		setItem: (key, value) => {
			items.set(key, value);
			writes.push(value);
		},
		removeItem: (key) => void items.delete(key),
	};
	const storedName = (key = "draft"): string | null => {
		const raw = items.get(key);
		return raw === undefined
			? null
			: (JSON.parse(raw) as PersistedWizardSnapshot<Data>).state.data.name;
	};
	return { storage, storedName, writes, items };
}

type Opened = {
	machine: WizardMachine<Data>;
	plugin: ReturnType<typeof createPersistencePlugin<Data>>;
};

function openWith(
	adapter: WizardPersistenceAdapter<Data>,
	config: Partial<PersistencePluginConfig<Data>> = {},
): Opened {
	const plugin = createPersistencePlugin<Data>({ adapter, ...config });
	const machine = new WizardMachine<Data>(
		definition,
		{},
		{ name: "", email: "" },
		{},
		[plugin],
	);
	return { machine, plugin };
}

afterEach(() => {
	vi.useRealTimers();
});

describe("a wizard replaced in the same task, over a synchronous storage (FINDING-36)", () => {
	// Each wizard has its own plugin and its own adapter object, as a mount
	// that builds `createPersistencePlugin({ adapter: localStorageAdapter(key) })`
	// has: what they share is the key.
	function page() {
		const memory = memoryStorage();
		const open = (config: Partial<PersistencePluginConfig<Data>> = {}) =>
			openWith(localStorageAdapter<Data>("draft", memory), config);
		return { ...memory, open };
	}

	it("destroy() writes the pending save before it returns", () => {
		const { open, storedName } = page();
		const first = open();
		first.machine.updateField("name", "Ada");
		expect(storedName()).toBeNull();

		void first.machine.destroy();

		expect(storedName()).toBe("Ada");
	});

	it("the wizard built right after the teardown starts from the draft, and keeps it", async () => {
		const { open, storedName } = page();
		const first = open();
		first.machine.updateField("name", "Ada");

		void first.machine.destroy();
		const second = open();

		expect(second.machine.snapshot.data.name).toBe("Ada");
		await expect(second.plugin.ready).resolves.toMatchObject({
			status: "restored",
		});

		// Its first save does not overwrite what the first wizard had.
		second.machine.updateField("email", "ada@example.com");
		await second.plugin.flush();
		expect(storedName()).toBe("Ada");
	});

	it("the wizard built BEFORE the teardown (the order of a React commit) starts from the draft as well", async () => {
		const onRestored = vi.fn();
		const { open, storedName, writes } = page();
		const first = open();
		first.machine.updateField("name", "Ada");

		// The new component renders, and builds its wizard: it starts from
		// what the first wizard still holds back. Nothing is written for
		// that: a render must not write.
		const second = open({ onRestored });
		expect(second.machine.snapshot.data.name).toBe("Ada");
		expect(onRestored).toHaveBeenCalledTimes(1);
		expect(writes).toEqual([]);
		// Then the cleanup of the old one runs, and writes the draft.
		void first.machine.destroy();
		expect(storedName()).toBe("Ada");

		await tick();
		expect(writes).toHaveLength(1);
		await expect(second.plugin.ready).resolves.toMatchObject({
			status: "restored",
		});
	});

	it("applies the redaction of beforeSave to what the next wizard starts from", () => {
		const { open } = page();
		const first = open({
			beforeSave: (state) => ({
				...state,
				data: { ...state.data, email: "" },
			}),
		});
		first.machine.updateField("name", "Ada");
		first.machine.updateField("email", "never@stored.example");

		const second = open();

		// What it would have read from the storage: the redacted snapshot.
		expect(second.machine.snapshot.data).toEqual({ name: "Ada", email: "" });
	});

	it("a draft that the new wizard discarded is not written back by the teardown of the old one", async () => {
		const { open, items, writes } = page();
		const first = open();
		first.machine.updateField("name", "Ada");

		const second = open();
		second.machine.reset(); // "start over": the plugin clears the record
		void first.machine.destroy();
		await tick();

		expect(items.has("draft")).toBe(false);
		expect(writes).toEqual([]);
		expect(second.machine.snapshot.data.name).toBe("");
	});

	it("a newer save of the new wizard is not overwritten by the teardown of the old one", async () => {
		const { open, storedName, writes } = page();
		const first = open();
		first.machine.updateField("name", "Ada");

		const second = open();
		second.machine.updateField("name", "Grace");
		void second.plugin.flush();
		expect(storedName()).toBe("Grace");
		// The last write that was scheduled for the record wins: what the
		// first wizard held back is older.
		void first.machine.destroy();
		await tick();

		expect(storedName()).toBe("Grace");
		expect(writes).toHaveLength(1);
	});

	it("clear() of the new wizard is final as well", async () => {
		const { open, items } = page();
		const first = open();
		first.machine.updateField("name", "Ada");

		const second = open();
		void second.plugin.clear();
		void first.machine.destroy();
		await tick();

		expect(items.has("draft")).toBe(false);
	});

	it("covers a save that a transition scheduled a moment ago", async () => {
		const { open, storedName } = page();
		const first = open();
		first.machine.updateField("name", "Ada");
		await first.machine.goNext();
		// The save after the transition is a microtask away: replace now.
		void first.machine.destroy();
		const second = open();

		expect(storedName()).toBe("Ada");
		expect(second.machine.snapshot.currentStepId).toBe("review");
	});

	it("a wizard over another key, or over the same key in another storage, is another record", () => {
		const memory = memoryStorage();
		const first = openWith(localStorageAdapter<Data>("draft", memory));
		first.machine.updateField("name", "Ada");

		const otherKey = openWith(
			localStorageAdapter<Data>("another-draft", memory),
		);
		// What a test suite does: the same key, a storage of its own.
		const otherStorage = openWith(
			localStorageAdapter<Data>("draft", memoryStorage()),
		);

		expect(otherKey.machine.snapshot.data.name).toBe("");
		expect(otherStorage.machine.snapshot.data.name).toBe("");
		void first.machine.destroy();
		expect(memory.storedName()).toBe("Ada");
	});

	it("the same key of the same storage is one record, whichever built-in adapter names it", () => {
		const memory = memoryStorage();
		const first = openWith(localStorageAdapter<Data>("draft", memory));
		first.machine.updateField("name", "Ada");

		const second = openWith(sessionStorageAdapter<Data>("draft", memory));

		expect(second.machine.snapshot.data.name).toBe("Ada");
	});

	it("a custom adapter names its record with a string", () => {
		const records = new Map<string, PersistedWizardSnapshot<Data>>();
		const adapter = (id: string): WizardPersistenceAdapter<Data> => ({
			key: `draft:${id}`,
			load: () => records.get(id) ?? null,
			save: (snapshot) => void records.set(id, snapshot),
			clear: () => void records.delete(id),
		});
		const first = openWith(adapter("42"));
		first.machine.updateField("name", "Ada");

		expect(openWith(adapter("43")).machine.snapshot.data.name).toBe("");
		expect(openWith(adapter("42")).machine.snapshot.data.name).toBe("Ada");
	});

	it("does not start from what waits for the first wizard's own load", async () => {
		// The first wizard's draft has not arrived yet: what was typed must
		// not reach the record before the record was read.
		let answer: ((value: null) => void) | undefined;
		const saves: string[] = [];
		const slowKey: WizardPersistenceAdapter<Data> = {
			key: "slow-draft",
			load: () =>
				new Promise<null>((resolve) => {
					answer = resolve;
				}),
			save: (snapshot) => void saves.push(snapshot.state.data.name),
			clear: () => {},
		};
		const first = openWith(slowKey);
		first.machine.updateField("name", "typed before the draft arrived");

		// Another wizard on the same record loads meanwhile, and gets what
		// the storage holds: nothing.
		const second = openWith({ ...slowKey, load: () => null });
		expect(second.machine.snapshot.data.name).toBe("");
		await expect(second.plugin.ready).resolves.toEqual({
			status: "skipped",
			reason: "empty",
		});
		expect(saves).toEqual([]);

		answer?.(null);
		await tick();
		expect(saves).toEqual(["typed before the draft arrived"]);
	});

	it("flush() has written when it returns", () => {
		const { open, storedName } = page();
		const first = open();
		first.machine.updateField("name", "Ada");

		void first.plugin.flush();

		expect(storedName()).toBe("Ada");
	});

	it("clear() has cleared when it returns, and drops the pending save", async () => {
		const { open, items } = page();
		const first = open({ debounceMs: 0 });
		first.machine.updateField("name", "Ada");
		await tick();
		expect(items.has("draft")).toBe(true);
		first.machine.updateField("name", "Ada Lovelace");

		void first.plugin.clear();

		expect(items.has("draft")).toBe(false);
		await tick();
		expect(items.has("draft")).toBe(false);
	});

	it("the pagehide listener writes at once", () => {
		const handlers = new Map<string, () => void>();
		vi.stubGlobal("addEventListener", (type: string, handler: () => void) =>
			handlers.set(type, handler),
		);
		vi.stubGlobal("removeEventListener", (type: string) =>
			handlers.delete(type),
		);
		try {
			const { open, storedName } = page();
			const first = open({ flushOnUnload: true });
			first.machine.updateField("name", "Ada");

			handlers.get("pagehide")?.();

			expect(storedName()).toBe("Ada");
		} finally {
			vi.unstubAllGlobals();
		}
	});

	it("destroy() returns nothing to wait for when the write was synchronous", () => {
		const memory = memoryStorage();
		const plugin = createPersistencePlugin<Data>({
			adapter: localStorageAdapter<Data>("draft", memory),
		});
		const machine = new WizardMachine<Data>(
			definition,
			{},
			{ name: "", email: "" },
			{},
			[plugin],
		);
		machine.updateField("name", "Ada");

		expect(plugin.destroy?.()).toBeUndefined();
		expect(memory.storedName()).toBe("Ada");
	});
});

describe("one adapter object shared by the mounts (FINDING-36)", () => {
	it("is one record without a key", () => {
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
		const first = openWith(adapter);
		first.machine.updateField("name", "Ada");

		const second = openWith(adapter);
		void first.machine.destroy();

		expect(second.machine.snapshot.data.name).toBe("Ada");
	});
});

describe("a wizard replaced in the same task, over an asynchronous storage (FINDING-36)", () => {
	let drafts = 0;

	/** A server: every call takes a task, and no two may overlap. */
	function server() {
		// One draft per test: a string key names a record for every plugin of
		// the page, so two tests must not use the same one.
		const DRAFT = `draft:${++drafts}`;
		let stored: PersistedWizardSnapshot<Data> | null = null;
		const calls: string[] = [];
		let active = 0;
		let overlapped = false;
		const request = async <R>(label: string, work: () => R): Promise<R> => {
			calls.push(`${label} sent`);
			if (++active > 1) overlapped = true;
			await tick();
			active--;
			calls.push(`${label} answered`);
			return work();
		};
		const adapter = (
			key: string | undefined = DRAFT,
		): WizardPersistenceAdapter<Data> => ({
			...(key === undefined ? {} : { key }),
			load: () => request("load", () => stored),
			save: (snapshot) =>
				request(`save ${snapshot.state.data.name}`, () => {
					stored = snapshot;
				}),
			clear: () =>
				request("clear", () => {
					stored = null;
				}),
		});
		return {
			adapter,
			/** A new adapter object without a key: nothing says which record. */
			unnamedAdapter: (): WizardPersistenceAdapter<Data> => {
				const { key: _key, ...unnamed } = adapter();
				return unnamed;
			},
			calls,
			storedName: () => stored?.state.data.name ?? null,
			overlapped: () => overlapped,
		};
	}

	it("the teardown sends the pending save before it returns", () => {
		const api = server();
		const first = openWith(api.adapter());
		first.machine.updateField("name", "Ada");
		// The first wizard's own load is still out: its write waits for it.
		expect(api.calls).toEqual(["load sent"]);

		void first.machine.destroy();

		expect(api.calls).toEqual(["load sent", "save Ada sent"]);
	});

	it("the next wizard waits for that save before it loads, and finds the draft", async () => {
		const api = server();
		const first = openWith(api.adapter());
		await first.plugin.ready;
		first.machine.updateField("name", "Ada");
		api.calls.length = 0;

		void first.machine.destroy();
		const second = openWith(api.adapter());
		// Not asked yet: the save of the draft is in flight.
		expect(api.calls).toEqual(["save Ada sent"]);

		await expect(second.plugin.ready).resolves.toMatchObject({
			status: "restored",
		});
		expect(api.calls).toEqual([
			"save Ada sent",
			"save Ada answered",
			"load sent",
			"load answered",
		]);
		expect(second.machine.snapshot.data.name).toBe("Ada");
		expect(api.overlapped()).toBe(false);
	});

	it("when the next wizard is built before the teardown, it starts from the draft at once and the teardown saves it", async () => {
		const api = server();
		const first = openWith(api.adapter());
		await first.plugin.ready;
		first.machine.updateField("name", "Ada");
		api.calls.length = 0;

		const second = openWith(api.adapter(), { debounceMs: 0 });
		// No request: the draft is in the hands of the first wizard.
		expect(second.machine.snapshot.data.name).toBe("Ada");
		expect(api.calls).toEqual([]);
		void first.machine.destroy();
		expect(api.calls).toEqual(["save Ada sent"]);

		await expect(second.plugin.ready).resolves.toMatchObject({
			status: "restored",
		});
		// What the second wizard saves next waits for that request.
		second.machine.updateField("email", "ada@example.com");
		await second.plugin.flush();
		expect(api.calls).toEqual([
			"save Ada sent",
			"save Ada answered",
			"save Ada sent",
			"save Ada answered",
		]);
		expect(api.overlapped()).toBe(false);
	});

	it("what is typed into the next wizard while it waits is not overwritten by the draft, and is saved after it", async () => {
		const api = server();
		const first = openWith(api.adapter());
		await first.plugin.ready;
		first.machine.updateField("name", "Ada");

		void first.machine.destroy();
		const second = openWith(api.adapter(), { debounceMs: 0 });
		second.machine.updateField("name", "Grace");

		// The wizard moved on before the draft arrived: the draft is dropped.
		await expect(second.plugin.ready).resolves.toEqual({
			status: "skipped",
			reason: "stale",
		});
		await second.plugin.flush();
		expect(api.storedName()).toBe("Grace");
		expect(api.overlapped()).toBe(false);
	});

	it("a clear of the next wizard is sent after the save that is in flight, never across it", async () => {
		const api = server();
		const first = openWith(api.adapter(), { restoreOnInit: false });
		first.machine.updateField("name", "Ada");

		void first.machine.destroy();
		const second = openWith(api.adapter(), { restoreOnInit: false });
		second.machine.reset();
		await second.plugin.flush();

		expect(api.calls).toEqual([
			"save Ada sent",
			"save Ada answered",
			"clear sent",
			"clear answered",
		]);
		expect(api.storedName()).toBeNull();
	});

	it("a wizard whose teardown is awaited is unaffected", async () => {
		const api = server();
		const first = openWith(api.adapter());
		await first.plugin.ready;
		first.machine.updateField("name", "Ada");

		await first.machine.destroy();
		expect(api.storedName()).toBe("Ada");
	});

	it("adapters that share neither a key nor an object are not known to share a record", async () => {
		// The limit of what the plugin can do for a custom adapter: it has to
		// be told that two adapter objects address one record.
		const api = server();
		const first = openWith(api.unnamedAdapter());
		await first.plugin.ready;
		first.machine.updateField("name", "Ada");
		api.calls.length = 0;

		void first.machine.destroy();
		const second = openWith(api.unnamedAdapter());

		// Both go out at once.
		expect(api.calls).toEqual(["save Ada sent", "load sent"]);
		await second.plugin.ready;
		expect(api.overlapped()).toBe(true);
	});
});

describe("one persistence plugin object, two wizards in a row", () => {
	function sharedPage(config: Partial<PersistencePluginConfig<Data>> = {}) {
		const memory = memoryStorage();
		const plugin = createPersistencePlugin<Data>({
			adapter: localStorageAdapter<Data>("draft", memory),
			...config,
		});
		const open = () =>
			new WizardMachine<Data>(definition, {}, { name: "", email: "" }, {}, [
				plugin,
			]);
		return { ...memory, plugin, open };
	}

	it("writes the draft of the wizard it leaves, restores it into the next, and reports the next one's outcome", async () => {
		const { open, plugin, storedName } = sharedPage();
		const first = open();
		const firstReady = plugin.ready;
		await expect(firstReady).resolves.toEqual({
			status: "skipped",
			reason: "empty",
		});
		first.updateField("name", "Ada");

		void first.destroy();
		const second = open();

		expect(storedName()).toBe("Ada");
		expect(second.snapshot.data.name).toBe("Ada");
		expect(plugin.ready).not.toBe(firstReady);
		await expect(plugin.ready).resolves.toMatchObject({ status: "restored" });
	});

	it("serializes the wizard of the session a write belongs to", async () => {
		vi.useFakeTimers();
		const { open, plugin, storedName, writes } = sharedPage({
			restoreOnInit: false,
			debounceMs: 300,
		});
		const first = open();
		first.updateField("name", "first");
		void first.destroy();
		expect(storedName()).toBe("first");

		const second = open();
		second.updateField("name", "second");
		// The timer of the first wizard is gone with it: nothing fires for it.
		await vi.advanceTimersByTimeAsync(299);
		expect(writes).toHaveLength(1);
		await vi.advanceTimersByTimeAsync(1);
		expect(storedName()).toBe("second");
		expect(writes).toHaveLength(2);
		await plugin.flush();
		expect(writes).toHaveLength(2);
	});

	it("a hook of the wizard that was destroyed schedules nothing", async () => {
		const { open, plugin, writes } = sharedPage({ restoreOnInit: false });
		const first = open();
		await first.destroy();

		// A hand-driven call after the teardown: the session is over.
		plugin.onDataChange?.({ name: "", email: "" }, { name: "x", email: "" }, [
			"name",
		]);
		await plugin.flush();

		expect(writes).toEqual([]);
	});
});
