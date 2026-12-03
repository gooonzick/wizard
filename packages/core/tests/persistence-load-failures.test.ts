import { describe, expect, it, vi } from "vitest";
import { WizardRestoreError } from "../src/errors";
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

// Which failed loads clear the stored record (FINDING-26, decision 14): only
// one that is known to be corrupt. A built-in adapter signals a record that
// is not JSON with a `WizardRestoreError`; the plugin clears it, so that it
// does not fail every page load. Any other failure of a load (a server that
// cannot be reached, a refused request) says nothing about the record, and
// the draft is kept.

type Data = { name: string };

const definition: WizardDefinition<Data> = {
	id: "load-failures",
	initialStepId: "a",
	steps: {
		a: { id: "a", next: { type: "static", to: "b" } },
		b: { id: "b" },
	},
};

function memoryStorage(): StorageLike & { items: Map<string, string> } {
	const items = new Map<string, string>();
	return {
		items,
		getItem: (key) => items.get(key) ?? null,
		setItem: (key, value) => void items.set(key, value),
		removeItem: (key) => void items.delete(key),
	};
}

function open(config: PersistencePluginConfig<Data>) {
	const errors: string[] = [];
	const plugin = createPersistencePlugin<Data>({
		onRestoreError: (error) => errors.push(error.message),
		...config,
	});
	const machine = new WizardMachine<Data>(definition, {}, { name: "" }, {}, [
		plugin,
	]);
	return { machine, plugin, errors };
}

function draft(name: string): PersistedWizardSnapshot<Data> {
	const source = new WizardMachine<Data>(definition, {}, { name });
	return {
		envelope: 1,
		version: 1,
		savedAt: Date.now(),
		state: source.serialize(),
	};
}

/** An adapter over one stored value, whose `load` is replaced per test. */
function recordAdapter(
	load: () =>
		| PersistedWizardSnapshot<Data>
		| null
		| Promise<PersistedWizardSnapshot<Data> | null>,
) {
	const record: { value: PersistedWizardSnapshot<Data> | null } = {
		value: draft("stored"),
	};
	const adapter = {
		load: vi.fn(load),
		save: vi.fn((snapshot: PersistedWizardSnapshot<Data>) => {
			record.value = snapshot;
		}),
		clear: vi.fn(() => {
			record.value = null;
		}),
	} satisfies WizardPersistenceAdapter<Data>;
	return { adapter, record };
}

describe("a stored record that is not JSON (FINDING-26)", () => {
	it.each([
		["localStorageAdapter", localStorageAdapter],
		["sessionStorageAdapter", sessionStorageAdapter],
	] as const)("is reported, cleared, and not reported again (%s)", async (_name, create) => {
		const storage = memoryStorage();
		storage.setItem("draft", '{"envelope":1,"version":1,"sav');

		const first = open({ adapter: create<Data>("draft", { storage }) });
		await expect(first.plugin.ready).resolves.toMatchObject({
			status: "failed",
			error: expect.any(WizardRestoreError),
		});
		expect(first.errors).toEqual([
			'Stored wizard snapshot at "draft" is not valid JSON',
		]);
		await tick();
		expect(storage.getItem("draft")).toBeNull();
		expect(first.machine.snapshot.currentStepId).toBe("a");
		await first.machine.destroy();

		// The next page load finds nothing, instead of the same failure.
		const second = open({ adapter: create<Data>("draft", { storage }) });
		await expect(second.plugin.ready).resolves.toEqual({
			status: "skipped",
			reason: "empty",
		});
		expect(second.errors).toEqual([]);
		await second.machine.destroy();
	});

	it("is cleared when an asynchronous adapter rejects with a WizardRestoreError", async () => {
		const { adapter, record } = recordAdapter(() =>
			Promise.reject(new WizardRestoreError("The server sent no JSON")),
		);
		const { plugin, errors } = open({ adapter });

		await expect(plugin.ready).resolves.toMatchObject({ status: "failed" });
		await tick();

		expect(errors).toEqual(["The server sent no JSON"]);
		expect(adapter.clear).toHaveBeenCalledTimes(1);
		expect(record.value).toBeNull();
	});

	it("is not cleared over a write the wizard scheduled while the load was out", async () => {
		let reject!: (error: unknown) => void;
		const { adapter, record } = recordAdapter(
			() =>
				new Promise((_resolve, rejectLoad) => {
					reject = rejectLoad;
				}),
		);
		const { machine, plugin } = open({ adapter, debounceMs: 0 });

		// The user types before the load fails: that write replaces the record.
		machine.updateField("name", "typed meanwhile");
		reject(new WizardRestoreError("corrupt"));
		await plugin.ready;
		await tick();

		expect(adapter.clear).not.toHaveBeenCalled();
		expect(record.value?.state.data).toEqual({ name: "typed meanwhile" });
	});

	it("is not cleared by the late failure of a load that a newer onInit superseded", async () => {
		const rejects: ((error: unknown) => void)[] = [];
		const { adapter } = recordAdapter(
			() =>
				new Promise((_resolve, rejectLoad) => {
					rejects.push(rejectLoad);
				}),
		);
		const plugin = createPersistencePlugin<Data>({
			adapter,
			onRestoreError: () => {},
		});
		const first = new WizardMachine<Data>(definition, {}, { name: "" }, {}, [
			plugin,
		]);
		await first.destroy();
		const second = new WizardMachine<Data>(definition, {}, { name: "" }, {}, [
			plugin,
		]);

		rejects[0](new WizardRestoreError("corrupt"));
		await tick();
		expect(adapter.clear).not.toHaveBeenCalled();

		// The load of the wizard on screen decides.
		rejects[1](new WizardRestoreError("corrupt"));
		await expect(plugin.ready).resolves.toMatchObject({ status: "failed" });
		await tick();
		expect(adapter.clear).toHaveBeenCalledTimes(1);
		await second.destroy();
	});
});

describe("a load that fails for another reason keeps the draft (FINDING-26)", () => {
	it("keeps it when a synchronous load throws an ordinary error", async () => {
		const { adapter, record } = recordAdapter(() => {
			throw new Error("SecurityError: storage is blocked");
		});
		const { machine, plugin, errors } = open({ adapter });

		await expect(plugin.ready).resolves.toMatchObject({ status: "failed" });
		await tick();

		expect(errors).toEqual(["SecurityError: storage is blocked"]);
		expect(adapter.clear).not.toHaveBeenCalled();
		expect(record.value?.state.data).toEqual({ name: "stored" });
		// The wizard starts clean.
		expect(machine.snapshot.data).toEqual({ name: "" });
	});

	it("keeps it when an asynchronous load rejects: offline, unauthorized, a server error", async () => {
		for (const reason of [
			new TypeError("Failed to fetch"),
			new Error("401 Unauthorized"),
			"503",
		]) {
			const { adapter, record } = recordAdapter(() => Promise.reject(reason));
			const { machine, plugin } = open({ adapter });

			await expect(plugin.ready).resolves.toMatchObject({ status: "failed" });
			await tick();

			expect(adapter.clear).not.toHaveBeenCalled();
			expect(record.value?.state.data).toEqual({ name: "stored" });
			await machine.destroy();
		}
	});

	it("keeps it when the stored value cannot be read for a reason that is not a WizardRestoreError", async () => {
		// A value whose `state` cannot even be looked at: the plugin cannot
		// tell that the record is corrupt, only that this load failed.
		const unreadable = {
			envelope: 1,
			version: 1,
			savedAt: Date.now(),
			get state(): never {
				throw new Error("the proxy of a revoked object");
			},
		} as unknown as PersistedWizardSnapshot<Data>;
		const { adapter } = recordAdapter(() => unreadable);
		const { plugin, errors } = open({ adapter });

		await expect(plugin.ready).resolves.toMatchObject({ status: "failed" });
		await tick();

		expect(errors).toEqual(["the proxy of a revoked object"]);
		expect(adapter.clear).not.toHaveBeenCalled();
	});

	it("still clears what is known to be unusable: a malformed envelope and a state the wizard refuses", async () => {
		for (const stored of [
			{ theme: "dark" } as unknown as PersistedWizardSnapshot<Data>,
			{
				...draft("x"),
				state: { ...draft("x").state, currentStepId: "gone" },
			},
		]) {
			const { adapter, record } = recordAdapter(() => stored);
			const { machine, plugin } = open({ adapter });

			await expect(plugin.ready).resolves.toMatchObject({ status: "failed" });
			await tick();

			expect(adapter.clear).toHaveBeenCalledTimes(1);
			expect(record.value).toBeNull();
			await machine.destroy();
		}
	});

	it("is overwritten by the first change of the new wizard, as before", async () => {
		const { adapter, record } = recordAdapter(() =>
			Promise.reject(new Error("offline")),
		);
		const { machine, plugin } = open({ adapter, debounceMs: 0 });
		await plugin.ready;

		machine.updateField("name", "new");
		await tick();

		expect(record.value?.state.data).toEqual({ name: "new" });
	});
});
