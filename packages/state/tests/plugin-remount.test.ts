import {
	createLinearWizard,
	createPersistencePlugin,
	localStorageAdapter,
	type PersistedWizardSnapshot,
	type StorageLike,
	type WizardPlugin,
} from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { createWizardActions } from "../src/actions";
import { createMachineAndManager } from "../src/wiring";

// What every binding does when a wizard is replaced in the same task: the
// manager of the old one is destroyed without waiting (the cleanup of an
// effect, a scope that is disposed) and a new machine and manager are built
// from the same options. FINDING-29 (shared plugin objects), FINDING-36 (a
// draft the first wizard has not written yet), FINDING-30 (the order of the
// data notifications a binding passes on).

type D = { name: string; greeting: string };

const definition = createLinearWizard<D>({
	id: "remount",
	steps: [
		{ id: "step1", title: "Step 1" },
		{ id: "step2", title: "Step 2" },
	],
});

function memoryStorage() {
	const items = new Map<string, string>();
	const storage: StorageLike = {
		getItem: (key) => items.get(key) ?? null,
		setItem: (key, value) => void items.set(key, value),
		removeItem: (key) => void items.delete(key),
	};
	const storedName = (): string | null => {
		const raw = items.get("draft");
		return raw === undefined
			? null
			: (JSON.parse(raw) as PersistedWizardSnapshot<D>).state.data.name;
	};
	return { storage, storedName };
}

function build(plugins: WizardPlugin<D>[]) {
	const { manager } = createMachineAndManager<D>({
		definition,
		context: {},
		initialData: { name: "", greeting: "" },
		getCallbacks: () => ({}),
		plugins,
	});
	return { manager, actions: createWizardActions(manager, () => {}) };
}

describe("a manager that is destroyed without waiting, and its successor", () => {
	it("has called every plugin's destroy() when destroy() returns", () => {
		const calls: string[] = [];
		const plugin = (name: string): WizardPlugin<D> => ({
			name,
			onInit: () => void calls.push(`${name}.onInit`),
			destroy: () => void calls.push(`${name}.destroy`),
		});
		const plugins = [plugin("a"), plugin("b"), plugin("c")];

		void build(plugins).manager.destroy();
		const second = build(plugins);

		expect(calls).toEqual([
			"a.onInit",
			"b.onInit",
			"c.onInit",
			"c.destroy",
			"b.destroy",
			"a.destroy",
			"a.onInit",
			"b.onInit",
			"c.onInit",
		]);
		expect(second.manager.isDestroyed).toBe(false);
	});

	it.each([
		["before", true],
		["after", false],
	])("the successor that is built %s the teardown starts from the draft, with shared plugin objects", (_order, successorFirst) => {
		const { storage, storedName } = memoryStorage();
		const plugins: WizardPlugin<D>[] = [
			createPersistencePlugin<D>({
				adapter: localStorageAdapter<D>("draft", { storage }),
				debounceMs: 60_000,
			}),
			{ name: "last" },
		];
		const first = build(plugins);
		first.actions.updateField("name", "Ada");
		expect(storedName()).toBeNull();

		let second: ReturnType<typeof build>;
		if (successorFirst) {
			second = build(plugins);
			void first.manager.destroy();
		} else {
			void first.manager.destroy();
			second = build(plugins);
		}

		expect(storedName()).toBe("Ada");
		expect(second.manager.getStateSnapshot().data.name).toBe("Ada");

		second.actions.updateField("name", "Ada Lovelace");
		void second.manager.destroy();
		expect(storedName()).toBe("Ada Lovelace");
	});

	it.each([
		["before", true],
		["after", false],
	])("the successor that is built %s the teardown starts from the draft, with a plugin of its own", (_order, successorFirst) => {
		const { storage, storedName } = memoryStorage();
		const plugins = (): WizardPlugin<D>[] => [
			createPersistencePlugin<D>({
				adapter: localStorageAdapter<D>("draft", { storage }),
				debounceMs: 60_000,
			}),
		];
		const first = build(plugins());
		first.actions.updateField("name", "Ada");

		let second: ReturnType<typeof build>;
		if (successorFirst) {
			second = build(plugins());
			void first.manager.destroy();
		} else {
			void first.manager.destroy();
			second = build(plugins());
		}

		expect(storedName()).toBe("Ada");
		expect(second.manager.getStateSnapshot().data.name).toBe("Ada");
	});
});

describe("the data changes a binding passes on", () => {
	it("reach the callback, and the plugins, in the order of the writes when the callback writes", () => {
		const heard: string[] = [];
		const plugin: WizardPlugin<D> = {
			name: "mirror",
			onDataChange: (_prev, next, changed) =>
				void heard.push(`plugin ${changed.join(",")} -> ${next.greeting}`),
		};
		// The callback needs the actions it is created before.
		const late: { updateField?: (field: "greeting", value: string) => void } =
			{};
		const { manager } = createMachineAndManager<D>({
			definition,
			context: {},
			initialData: { name: "", greeting: "" },
			getCallbacks: () => ({
				onDataChange: (_prev, next, changed) => {
					heard.push(`callback ${changed.join(",")}`);
					if (changed.includes("name")) {
						late.updateField?.("greeting", `Hello, ${next.name}`);
					}
				},
			}),
			plugins: [plugin],
		});
		const actions = createWizardActions(manager, () => {});
		late.updateField = actions.updateField;

		actions.updateField("name", "Ada");

		expect(heard).toEqual([
			"callback name",
			"plugin name -> ",
			"callback greeting",
			"plugin greeting -> Hello, Ada",
		]);
		// The state slice of the binding has both writes.
		expect(manager.getStateSnapshot().data).toEqual({
			name: "Ada",
			greeting: "Hello, Ada",
		});
	});
});
