import { render } from "@solidjs/testing-library";
import {
	createPersistencePlugin,
	localStorageAdapter,
	type PersistedWizardSnapshot,
	type StorageLike,
	type WizardPlugin,
} from "@wizardkit/core";
import { createSignal, Show } from "solid-js";
import { describe, expect, it } from "vitest";
import { createWizard, type Wizard } from "../src/index";
import {
	createTestDefinition,
	initialData,
	type SignupData,
} from "./helpers/wizard";

// A wizard that is replaced by another one in the same task: a keyed
// `<Show>` whose key changes. Solid cleans the old owner up, which starts
// `destroy()` and cannot wait for it, and runs the component again right
// after. FINDING-29 (plugin objects that both wizards share) and FINDING-36
// (a draft the first wizard has not written yet).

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
			: (JSON.parse(raw) as PersistedWizardSnapshot<SignupData>).state.data
					.name;
	};
	return { storage, storedName };
}

function recorder(name: string, calls: string[]): WizardPlugin<SignupData> {
	return {
		name,
		onInit: () => void calls.push(`${name}.onInit`),
		onDataChange: () => void calls.push(`${name}.onDataChange`),
		destroy: () => void calls.push(`${name}.destroy`),
	};
}

function persistenceOver(storage: StorageLike) {
	return createPersistencePlugin<SignupData>({
		adapter: localStorageAdapter<SignupData>("draft", { storage }),
		debounceMs: 60_000,
	});
}

/** Mounts a wizard under a key that the test changes. */
function mountKeyed(createPlugins: () => WizardPlugin<SignupData>[]) {
	const mounted: Wizard<SignupData>[] = [];
	const [key, setKey] = createSignal("one");
	const Form = () => {
		const wizard = createWizard<SignupData>({
			definition: createTestDefinition(),
			initialData,
			plugins: createPlugins(),
		});
		mounted.push(wizard);
		return <output>{wizard.data.name}</output>;
	};
	const view = render(() => (
		<Show when={key()} keyed>
			{/* One parameter: Solid calls a child again per key only then. */}
			{(_key) => <Form />}
		</Show>
	));
	return {
		view,
		current: (): Wizard<SignupData> => mounted[mounted.length - 1],
		count: (): number => mounted.length,
		remount: (): void => {
			setKey("two");
		},
	};
}

describe("one set of plugin objects, a new key", () => {
	function setup() {
		const calls: string[] = [];
		const { storage, storedName } = memoryStorage();
		// Defined once, outside the component.
		const plugins: WizardPlugin<SignupData>[] = [
			persistenceOver(storage),
			recorder("first", calls),
			recorder("last", calls),
		];
		return { calls, storedName, ...mountKeyed(() => plugins) };
	}

	it("every plugin is destroyed for the first wizard before it is initialised for the second", () => {
		const { calls, remount, count } = setup();
		calls.length = 0;

		remount();

		expect(count()).toBe(2);
		expect(calls).toEqual([
			"last.destroy",
			"first.destroy",
			"first.onInit",
			"last.onInit",
		]);
	});

	it("the new wizard starts from what the first one had typed, and the plugins serve it", () => {
		const { calls, storedName, current, remount, view } = setup();
		current().actions.updateField("name", "Ada");
		// Held back by the debounce.
		expect(storedName()).toBeNull();

		remount();

		expect(storedName()).toBe("Ada");
		expect(view.container.textContent).toBe("Ada");

		calls.length = 0;
		current().actions.updateField("name", "Ada Lovelace");
		expect(calls).toEqual(["first.onDataChange", "last.onDataChange"]);

		// The persistence plugin, registered first, still saves.
		view.unmount();
		expect(storedName()).toBe("Ada Lovelace");
	});
});

describe("a persistence plugin per mount over one storage, a new key", () => {
	function setup() {
		const { storage, storedName } = memoryStorage();
		return { storedName, ...mountKeyed(() => [persistenceOver(storage)]) };
	}

	it("the new wizard starts from the draft the first one still held back", () => {
		const { storedName, current, remount, view } = setup();
		current().actions.updateField("name", "Ada");
		expect(storedName()).toBeNull();

		remount();

		// Written by the teardown of the first wizard, before the second one
		// looked.
		expect(storedName()).toBe("Ada");
		expect(view.container.textContent).toBe("Ada");

		// The next save of the new wizard keeps the draft.
		current().actions.updateField("email", "ada@example.com");
		view.unmount();
		expect(storedName()).toBe("Ada");
	});

	it("unmounting writes what the debounce held back, at once", () => {
		const { storedName, current, view } = setup();
		current().actions.updateField("name", "Ada");

		view.unmount();

		expect(storedName()).toBe("Ada");
	});
});
