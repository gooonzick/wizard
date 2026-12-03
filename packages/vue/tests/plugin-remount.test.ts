import { mount } from "@vue/test-utils";
import {
	createLinearWizard,
	createPersistencePlugin,
	localStorageAdapter,
	type PersistedWizardSnapshot,
	type StorageLike,
	type WizardPlugin,
} from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { defineComponent, h, nextTick, ref } from "vue";
import type { UseWizardReturn } from "../src/types";
import { useWizard } from "../src/use-wizard";
import { useWizardActions, useWizardData } from "../src/use-wizard-granular";
import { createTypedWizardProvider } from "../src/wizard-provider";

// A wizard that is replaced by another one in the same task: a new `:key`.
// Vue takes the old component down, which starts `destroy()` and cannot
// wait for it, and sets the new one up right after. FINDING-29 (plugin
// objects that both wizards share) and FINDING-36 (a draft the first wizard
// has not written yet).

type D = { name: string };

const { Provider } = createTypedWizardProvider<D>();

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

function recorder(name: string, calls: string[]): WizardPlugin<D> {
	return {
		name,
		onInit: () => void calls.push(`${name}.onInit`),
		onDataChange: () => void calls.push(`${name}.onDataChange`),
		destroy: () => void calls.push(`${name}.destroy`),
	};
}

/** Mounts `child` under a key that the test changes. */
function mountKeyed(child: ReturnType<typeof defineComponent>) {
	const key = ref("one");
	const wrapper = mount(
		defineComponent({ setup: () => () => h(child, { key: key.value }) }),
	);
	return {
		wrapper,
		remount: async (): Promise<void> => {
			key.value = "two";
			await nextTick();
		},
	};
}

describe("one set of plugin objects, a new key", () => {
	function setup() {
		const calls: string[] = [];
		const { storage, storedName } = memoryStorage();
		// Defined once, outside the component, as the plugin guide shows.
		const plugins: WizardPlugin<D>[] = [
			createPersistencePlugin<D>({
				adapter: localStorageAdapter<D>("draft", { storage }),
				debounceMs: 60_000,
			}),
			recorder("first", calls),
			recorder("last", calls),
		];
		const captured: { api: UseWizardReturn<D> | null } = { api: null };
		const Wizard = defineComponent({
			setup() {
				const api = useWizard<D>({
					definition,
					initialData: { name: "" },
					plugins,
				});
				captured.api = api;
				return () => h("output", api.state.data.value.name);
			},
		});
		return { calls, storedName, captured, ...mountKeyed(Wizard) };
	}

	it("every plugin is destroyed for the first wizard before it is initialised for the second", async () => {
		const { calls, remount } = setup();
		calls.length = 0;

		await remount();

		expect(calls).toEqual([
			"last.destroy",
			"first.destroy",
			"first.onInit",
			"last.onInit",
		]);
	});

	it("the new wizard starts from what the first one had typed, and the plugins serve it", async () => {
		const { calls, storedName, captured, wrapper, remount } = setup();
		captured.api?.actions.updateField("name", "Ada");
		// Held back by the debounce.
		expect(storedName()).toBeNull();

		await remount();

		expect(storedName()).toBe("Ada");
		expect(wrapper.text()).toBe("Ada");

		calls.length = 0;
		captured.api?.actions.updateField("name", "Ada Lovelace");
		expect(calls).toEqual(["first.onDataChange", "last.onDataChange"]);

		// The persistence plugin, registered first, still saves.
		wrapper.unmount();
		expect(storedName()).toBe("Ada Lovelace");
	});
});

describe("a persistence plugin per mount over one storage, a new key", () => {
	function setup(root: "useWizard" | "WizardProvider") {
		const { storage, storedName } = memoryStorage();
		const captured: {
			updateField: ((field: "name", value: string) => void) | null;
		} = { updateField: null };
		const createPlugins = () => [
			createPersistencePlugin<D>({
				adapter: localStorageAdapter<D>("draft", { storage }),
				debounceMs: 60_000,
			}),
		];
		const Hooked = defineComponent({
			setup() {
				const api = useWizard<D>({
					definition,
					initialData: { name: "" },
					plugins: createPlugins(),
				});
				captured.updateField = api.actions.updateField;
				return () => h("output", api.state.data.value.name);
			},
		});
		const Shown = defineComponent({
			setup() {
				captured.updateField = useWizardActions<D>().updateField;
				const { data } = useWizardData<D>();
				return () => h("output", data.value.name);
			},
		});
		const Provided = defineComponent({
			setup() {
				const plugins = createPlugins();
				return () =>
					h(Provider, { definition, initialData: { name: "" }, plugins }, () =>
						h(Shown),
					);
			},
		});
		return {
			storedName,
			type: (name: string): void => captured.updateField?.("name", name),
			...mountKeyed(root === "useWizard" ? Hooked : Provided),
		};
	}

	it.each([
		"useWizard",
		"WizardProvider",
	] as const)("%s: the new wizard starts from the draft the first one still held back", async (root) => {
		const { storedName, type, wrapper, remount } = setup(root);
		type("Ada");
		expect(storedName()).toBeNull();

		await remount();

		// Written by the teardown of the first wizard, before the second
		// one looked.
		expect(storedName()).toBe("Ada");
		expect(wrapper.text()).toBe("Ada");

		// The next save of the new wizard keeps the draft.
		type("Ada Lovelace");
		wrapper.unmount();
		expect(storedName()).toBe("Ada Lovelace");
	});

	it.each([
		"useWizard",
		"WizardProvider",
	] as const)("%s: unmounting writes what the debounce held back, at once", (root) => {
		const { storedName, type, wrapper } = setup(root);
		type("Ada");

		wrapper.unmount();

		expect(storedName()).toBe("Ada");
	});
});
