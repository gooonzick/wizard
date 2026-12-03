import { afterEach, describe, expect, it, vi } from "vitest";
import { WizardMachine } from "../src/machine/wizard-machine";
import {
	createPersistencePlugin,
	type PersistedWizardSnapshot,
	type PersistencePluginConfig,
	type WizardPersistenceAdapter,
} from "../src/plugins/persistence";
import type { WizardDefinition } from "../src/types/definition";

// The persistence plugin, review round 1: a move that is still entering its
// target is not a draft (FINDING-51), a take-over from inside the adapter's
// `key` getter (FINDING-52), an unfinished draft restored after completion
// (FINDING-57), and a corrupt-record error of another realm (FINDING-60).

type Data = { n: number; name: string };

/** Lets every queued microtask run (an asynchronous adapter answers in a few). */
async function settle(): Promise<void> {
	for (let i = 0; i < 20; i++) {
		await Promise.resolve();
	}
}

type Mode = "sync" | "async";

/** One stored record, behind a synchronous or an asynchronous adapter. */
function memoryRecord(mode: Mode) {
	let stored: PersistedWizardSnapshot<Data> | null = null;
	const calls: string[] = [];
	const later = async <V>(run: () => V): Promise<V> => {
		await Promise.resolve();
		await Promise.resolve();
		return run();
	};
	const answer = <V>(run: () => V): V | Promise<V> =>
		mode === "sync" ? run() : later(run);
	const adapter: WizardPersistenceAdapter<Data> = {
		key: "draft",
		load: () =>
			answer(() => {
				calls.push("load");
				return stored ? structuredClone(stored) : null;
			}),
		save: (snapshot) => {
			const copy = structuredClone(snapshot);
			return answer(() => {
				calls.push(`save ${copy.state.currentStepId}`);
				stored = copy;
			});
		},
		clear: () =>
			answer(() => {
				calls.push("clear");
				stored = null;
			}),
	};
	return { adapter, calls, stored: () => stored };
}

afterEach(() => {
	vi.useRealTimers();
});

describe("a move whose target is still entering is not a draft (FINDING-51)", () => {
	/**
	 * `a` → `b` → `c`. The `onEnter` of `b` writes `n`, then waits for the
	 * test, then fails or succeeds as the test says.
	 */
	function page(
		record: ReturnType<typeof memoryRecord>,
		config: Partial<PersistencePluginConfig<Data>> = {},
	) {
		let gate: { promise: Promise<void>; open: () => void } | undefined;
		let failEntry = false;
		let entries = 0;
		let machineRef!: WizardMachine<Data>;
		const definition: WizardDefinition<Data> = {
			id: "entry",
			initialStepId: "a",
			steps: {
				a: { id: "a", next: { type: "static", to: "b" } },
				b: {
					id: "b",
					next: { type: "static", to: "c" },
					onEnter: async () => {
						entries++;
						machineRef.updateField("n", entries);
						if (gate) await gate.promise;
						if (failEntry) {
							failEntry = false;
							throw new Error("entry failed");
						}
					},
				},
				c: { id: "c" },
			},
		};
		const plugin = createPersistencePlugin<Data>({
			adapter: record.adapter,
			...config,
		});
		const machine = new WizardMachine<Data>(
			definition,
			{},
			{ n: 0, name: "" },
			{},
			[plugin],
		);
		machineRef = machine;
		return {
			machine,
			plugin,
			entries: () => entries,
			/** The next entry of `b` waits; it fails when `fail` is set. */
			holdEntry(fail: boolean) {
				failEntry = fail;
				let open!: () => void;
				const promise = new Promise<void>((resolve) => {
					open = resolve;
				});
				gate = { promise, open };
				return () => {
					gate = undefined;
					open();
				};
			},
		};
	}

	it("serialize() reports the step the move started from while the target is entered, with the data as it is", async () => {
		const record = memoryRecord("sync");
		const first = page(record);
		await settle();
		const release = first.holdEntry(false);
		const move = first.machine.goNext();
		await settle();

		expect(first.machine.snapshot.currentStepId).toBe("b");
		const during = first.machine.serialize();
		expect(during.currentStepId).toBe("a");
		expect(during.history).toEqual(["a"]);
		expect(during.visitedSteps).toEqual(["a"]);
		expect(during.stepStatuses.a).toBe("active");
		expect(during.stepStatuses.b).toBe("pristine");
		expect(during.data.n).toBe(1);

		release();
		await expect(move).resolves.toBe("done");
		const after = first.machine.serialize();
		expect(after.currentStepId).toBe("b");
		expect(after.history).toEqual(["a", "b"]);
		expect(after.stepStatuses.a).toBe("completed");
	});

	for (const mode of ["sync", "async"] as const) {
		for (const debounceMs of [0, undefined]) {
			const label = `${mode} storage, debounceMs: ${debounceMs ?? "default"}`;

			it(`a failed move is never the stored draft: a reload is on the step the move started from (${label})`, async () => {
				if (debounceMs === undefined) {
					vi.useFakeTimers();
				}
				const wait = async () => {
					await settle();
					if (debounceMs === undefined) {
						await vi.advanceTimersByTimeAsync(1000);
					}
					await settle();
				};
				const record = memoryRecord(mode);
				const first = page(record, { debounceMs });
				await first.plugin.ready;
				const release = first.holdEntry(true);
				const move = first.machine.goNext();
				// The write of the entry is saved while the entry is pending.
				await wait();
				expect(record.calls.filter((c) => c.startsWith("save"))).not.toEqual(
					[],
				);
				expect(record.stored()?.state.currentStepId).toBe("a");

				release();
				await expect(move).rejects.toThrow("entry failed");
				await wait();
				await first.plugin.flush();
				await wait();
				const stored = record.stored();
				expect(stored?.state.currentStepId).toBe("a");
				expect(stored?.state.history).toEqual(["a"]);
				expect(stored?.state.stepStatuses.a).not.toBe("completed");
				expect(stored?.state.data.n).toBe(1);
				await first.machine.destroy();
				await wait();

				// The reload.
				const second = page(record, { debounceMs });
				const ready = second.plugin.ready;
				await wait();
				await expect(ready).resolves.toMatchObject({ status: "restored" });
				expect(second.machine.snapshot.currentStepId).toBe("a");
				expect(second.machine.snapshot.data.n).toBe(1);
				expect(second.machine.history).toEqual(["a"]);
				// The entry that failed is tried again, and the move is saved
				// once it has been made.
				const retry = second.machine.goNext();
				await wait();
				await expect(retry).resolves.toBe("done");
				expect(second.entries()).toBe(1);
				await second.plugin.flush();
				await wait();
				expect(record.stored()?.state.currentStepId).toBe("b");
				await second.machine.destroy();
			});
		}
	}

	it("a move that enters its target is saved on the target", async () => {
		const record = memoryRecord("sync");
		const first = page(record, { debounceMs: 0 });
		await first.machine.goNext();
		await settle();
		expect(record.stored()?.state.currentStepId).toBe("b");
		expect(record.stored()?.state.data.n).toBe(1);
	});

	it("a wizard torn down while the target is entered writes the step the move started from", async () => {
		const record = memoryRecord("sync");
		const first = page(record);
		await first.plugin.ready;
		first.holdEntry(false);
		void first.machine.goNext();
		await settle();
		// The write of the entry is held back by the debounce; the teardown
		// writes it.
		expect(record.stored()).toBeNull();

		await first.machine.destroy();

		expect(record.stored()?.state.currentStepId).toBe("a");
		expect(record.stored()?.state.data.n).toBe(1);
		expect(first.machine.serialize().currentStepId).toBe("a");
	});

	it("a reset or a restore during the entry: serialize() is the new state at once", async () => {
		const record = memoryRecord("sync");
		const first = page(record);
		await settle();
		const draft = first.machine.serialize();
		const release = first.holdEntry(false);
		const move = first.machine.goNext();
		await settle();
		expect(first.machine.serialize().currentStepId).toBe("a");

		first.machine.restore({
			...draft,
			currentStepId: "c",
			history: ["a", "c"],
		});
		expect(first.machine.serialize().currentStepId).toBe("c");
		release();
		await expect(move).resolves.toBe("superseded");
		expect(first.machine.serialize().currentStepId).toBe("c");

		const again = first.holdEntry(false);
		first.machine.reset();
		const next = first.machine.goNext();
		await settle();
		first.machine.reset();
		expect(first.machine.serialize()).toMatchObject({
			currentStepId: "a",
			history: ["a"],
		});
		again();
		await expect(next).resolves.toBe("superseded");
	});
});

describe("a take-over from inside the adapter's key getter (FINDING-52)", () => {
	const definition: WizardDefinition<Data> = {
		id: "keyed",
		initialStepId: "a",
		steps: { a: { id: "a" } },
	};

	it("saves the data of the wizard that owns the plugin, never the one whose initialisation was interrupted", async () => {
		const saved: number[] = [];
		let fresh!: WizardMachine<Data>;
		let interrupt = false;
		let plugin: ReturnType<typeof createPersistencePlugin<Data>>;
		const adapter: WizardPersistenceAdapter<Data> = {
			get key() {
				if (interrupt) {
					interrupt = false;
					fresh.use(plugin);
				}
				return "keyed";
			},
			load: () => null,
			save: (snapshot) => void saved.push(snapshot.state.data.n),
			clear: () => undefined,
		};
		plugin = createPersistencePlugin<Data>({ adapter, debounceMs: 0 });
		const old = new WizardMachine<Data>(definition, {}, { n: 1, name: "" });
		fresh = new WizardMachine<Data>(definition, {}, { n: 2, name: "" });

		interrupt = true;
		old.use(plugin);
		await settle();

		fresh.updateField("n", 3);
		await plugin.flush();
		await settle();
		expect(saved).toEqual([3]);
		await expect(plugin.ready).resolves.toEqual({
			status: "skipped",
			reason: "empty",
		});

		// The wizard whose initialisation was interrupted has no plugin.
		old.updateField("n", 4);
		await plugin.flush();
		await settle();
		expect(saved).toEqual([3]);
	});

	it("a key getter that removes the plugin: the interrupted initialisation installs nothing", async () => {
		const saved: number[] = [];
		let machine!: WizardMachine<Data>;
		let interrupt = false;
		const adapter: WizardPersistenceAdapter<Data> = {
			get key() {
				if (interrupt) {
					interrupt = false;
					void machine.removePlugin("persistence");
				}
				return "keyed";
			},
			load: () => null,
			save: (snapshot) => void saved.push(snapshot.state.data.n),
			clear: () => undefined,
		};
		const plugin = createPersistencePlugin<Data>({ adapter, debounceMs: 0 });
		machine = new WizardMachine<Data>(definition, {}, { n: 1, name: "" });
		interrupt = true;
		machine.use(plugin);
		await settle();

		machine.updateField("n", 5);
		await settle();
		expect(saved).toEqual([]);
		await expect(plugin.ready).resolves.toEqual({
			status: "skipped",
			reason: "destroyed",
		});
	});
});

describe("an unfinished draft restored after completion is saved again (FINDING-57)", () => {
	const definition: WizardDefinition<Data> = {
		id: "finish",
		initialStepId: "a",
		steps: {
			a: { id: "a", next: { type: "static", to: "b" } },
			b: { id: "b" },
		},
	};

	function open(config: Partial<PersistencePluginConfig<Data>> = {}) {
		const record = memoryRecord("sync");
		const plugin = createPersistencePlugin<Data>({
			adapter: record.adapter,
			debounceMs: 0,
			...config,
		});
		const machine = new WizardMachine<Data>(
			definition,
			{},
			{ n: 0, name: "" },
			{},
			[plugin],
		);
		return { machine, plugin, record };
	}

	it("restore() of an unfinished state after submit(): the next edit is saved", async () => {
		const { machine, plugin, record } = open();
		const draft = machine.serialize();
		await machine.goNext();
		await machine.submit();
		await settle();
		expect(record.stored()).toBeNull();

		machine.restore(draft);
		machine.updateField("name", "edited");
		await plugin.flush();
		await settle();

		expect(record.stored()?.state.data.name).toBe("edited");
		expect(record.stored()?.state.currentStepId).toBe("a");
	});

	it("reset() after submit(): the next edit is saved", async () => {
		const { machine, plugin, record } = open();
		await machine.goNext();
		await machine.submit();
		machine.reset();
		machine.updateField("name", "again");
		await plugin.flush();
		await settle();

		expect(record.stored()?.state.data.name).toBe("again");
	});

	it("restore() of a completed state: nothing is saved (clearOnComplete)", async () => {
		const { machine, plugin, record } = open();
		await machine.goNext();
		await machine.submit();
		const completed = machine.serialize();
		machine.reset();
		machine.updateField("name", "draft");
		await plugin.flush();
		await settle();
		expect(record.stored()).not.toBeNull();

		machine.restore(completed);
		machine.updateField("name", "after completion");
		await plugin.flush();
		await settle();
		expect(record.stored()?.state.data.name).not.toBe("after completion");
	});

	it("restore() of a completed state with clearOnComplete: false is saved", async () => {
		const { machine, plugin, record } = open({ clearOnComplete: false });
		await machine.goNext();
		await machine.submit();
		const completed = machine.serialize();
		machine.reset();
		machine.restore(completed);
		machine.updateField("name", "after completion");
		await plugin.flush();
		await settle();
		expect(record.stored()?.state.data.name).toBe("after completion");
	});
});

describe("a WizardRestoreError of another realm (FINDING-60)", () => {
	/** Runs `code` in a realm of its own (Node's `vm`; the core has no Node types). */
	async function inAnotherRealm(code: string): Promise<unknown> {
		const specifier = "node:vm";
		const vm: { runInNewContext(code: string): unknown } = await import(
			/* @vite-ignore */ specifier
		);
		return vm.runInNewContext(code);
	}

	const definition: WizardDefinition<Data> = {
		id: "realm",
		initialStepId: "a",
		steps: { a: { id: "a" } },
	};

	function loadThrowing(error: unknown) {
		const calls: string[] = [];
		const plugin = createPersistencePlugin<Data>({
			adapter: {
				load: () => {
					throw error;
				},
				save: () => void calls.push("save"),
				clear: () => void calls.push("clear"),
			},
			onRestoreError: () => undefined,
		});
		new WizardMachine<Data>(definition, {}, { n: 0, name: "" }, {}, [plugin]);
		return { plugin, calls };
	}

	it("is taken for a corrupt record: the record is cleared", async () => {
		const foreign = await inAnotherRealm(`
			class WizardRestoreError extends Error {
				constructor(message) {
					super(message);
					this.name = "WizardRestoreError";
				}
			}
			new WizardRestoreError("not JSON");
		`);
		expect(foreign instanceof Error).toBe(false);
		const { plugin, calls } = loadThrowing(foreign);
		await expect(plugin.ready).resolves.toMatchObject({ status: "failed" });
		await settle();
		expect(calls).toEqual(["clear"]);
	});

	it("an ordinary error of another realm keeps the record", async () => {
		const foreign = await inAnotherRealm(`new Error("offline")`);
		const { plugin, calls } = loadThrowing(foreign);
		await expect(plugin.ready).resolves.toMatchObject({ status: "failed" });
		await settle();
		expect(calls).toEqual([]);
	});

	it("a thrown string that reads WizardRestoreError keeps the record", async () => {
		const { plugin, calls } = loadThrowing("WizardRestoreError");
		await expect(plugin.ready).resolves.toMatchObject({ status: "failed" });
		await settle();
		expect(calls).toEqual([]);
	});
});

describe("review round 2: completion state of the session", () => {
	const definition: WizardDefinition<Data> = {
		id: "finish-2",
		initialStepId: "a",
		steps: {
			a: { id: "a", next: { type: "static", to: "b" } },
			b: { id: "b" },
		},
	};

	/** A completed state of the wizard, made without a plugin. */
	async function completedState() {
		const source = new WizardMachine<Data>(definition, {}, { n: 0, name: "" });
		await source.goNext();
		await source.submit();
		return source.serialize();
	}

	const saves = (calls: string[]) => calls.filter((c) => c.startsWith("save"));

	describe("a pending save across a restore of a completed state (FINDING-65)", () => {
		for (const mode of ["sync", "async"] as const) {
			it(`${mode}: the save is dropped and the record is cleared, as on completion`, async () => {
				const completed = await completedState();
				const record = memoryRecord(mode);
				const plugin = createPersistencePlugin<Data>({
					adapter: record.adapter,
				});
				const machine = new WizardMachine<Data>(
					definition,
					{},
					{ n: 0, name: "" },
					{},
					[plugin],
				);
				await plugin.ready;
				await settle();
				// The debounce of this edit is still running ...
				machine.updateField("n", 1);
				// ... when a completed state is restored.
				machine.restore(completed);
				machine.updateField("n", 2);
				await plugin.flush();
				await settle();

				expect(saves(record.calls)).toEqual([]);
				expect(record.calls).toContain("clear");
				expect(record.stored()).toBeNull();
			});
		}

		it("a stored draft is cleared by the restore of a completed state", async () => {
			const completed = await completedState();
			const record = memoryRecord("sync");
			const plugin = createPersistencePlugin<Data>({
				adapter: record.adapter,
				debounceMs: 0,
			});
			const machine = new WizardMachine<Data>(
				definition,
				{},
				{ n: 0, name: "" },
				{},
				[plugin],
			);
			machine.updateField("n", 1);
			await settle();
			expect(record.stored()?.state.data.n).toBe(1);

			machine.restore(completed);
			await settle();

			expect(record.stored()).toBeNull();
		});

		it("clearOnComplete: false: the pending save writes the restored state", async () => {
			const completed = await completedState();
			const record = memoryRecord("sync");
			const plugin = createPersistencePlugin<Data>({
				adapter: record.adapter,
				clearOnComplete: false,
			});
			const machine = new WizardMachine<Data>(
				definition,
				{},
				{ n: 0, name: "" },
				{},
				[plugin],
			);
			machine.updateField("n", 1);
			machine.restore(completed);
			machine.updateField("n", 2);
			await plugin.flush();
			await settle();

			expect(record.stored()?.state).toMatchObject({
				isCompleted: true,
				data: { n: 2 },
			});
		});
	});

	describe("persistence attached to a completed wizard (FINDING-66)", () => {
		it("use() after completion: an edit is not saved", async () => {
			const record = memoryRecord("sync");
			const machine = new WizardMachine<Data>(
				definition,
				{},
				{ n: 0, name: "" },
			);
			await machine.goNext();
			await machine.submit();
			const plugin = createPersistencePlugin<Data>({
				adapter: record.adapter,
				debounceMs: 0,
			});
			machine.use(plugin);
			await plugin.ready;

			machine.updateField("n", 5);
			await plugin.flush();
			await settle();

			expect(saves(record.calls)).toEqual([]);
			expect(record.stored()).toBeNull();
		});

		it("initialised after another plugin restored a completed state: an edit is not saved", async () => {
			const completed = await completedState();
			const record = memoryRecord("sync");
			const restorer = {
				name: "restorer",
				onInit: (view: { restore?: (s: typeof completed) => void }) => {
					view.restore?.(completed);
				},
			};
			const plugin = createPersistencePlugin<Data>({
				adapter: record.adapter,
				debounceMs: 0,
			});
			const machine = new WizardMachine<Data>(
				definition,
				{},
				{ n: 0, name: "" },
				{},
				[restorer, plugin],
			);
			expect(machine.snapshot.isCompleted).toBe(true);
			await plugin.ready;

			machine.updateField("n", 5);
			await plugin.flush();
			await settle();

			expect(saves(record.calls)).toEqual([]);
		});

		it("a stored draft restored onto a completed wizard is saved again", async () => {
			const record = memoryRecord("sync");
			const draftSource = new WizardMachine<Data>(
				definition,
				{},
				{ n: 3, name: "" },
			);
			await record.adapter.save({
				envelope: 1,
				version: 1,
				savedAt: Date.now(),
				state: draftSource.serialize(),
			});
			const machine = new WizardMachine<Data>(
				definition,
				{},
				{ n: 0, name: "" },
			);
			await machine.goNext();
			await machine.submit();
			const plugin = createPersistencePlugin<Data>({
				adapter: record.adapter,
				debounceMs: 0,
			});
			machine.use(plugin);
			await expect(plugin.ready).resolves.toMatchObject({
				status: "restored",
			});

			machine.updateField("n", 4);
			await plugin.flush();
			await settle();

			expect(record.stored()?.state.data.n).toBe(4);
		});

		it("clearOnComplete: false: an edit after completion is saved", async () => {
			const record = memoryRecord("sync");
			const machine = new WizardMachine<Data>(
				definition,
				{},
				{ n: 0, name: "" },
			);
			await machine.goNext();
			await machine.submit();
			const plugin = createPersistencePlugin<Data>({
				adapter: record.adapter,
				debounceMs: 0,
				clearOnComplete: false,
			});
			machine.use(plugin);
			await plugin.ready;

			machine.updateField("n", 5);
			await plugin.flush();
			await settle();

			expect(record.stored()?.state).toMatchObject({
				isCompleted: true,
				data: { n: 5 },
			});
		});
	});
});
