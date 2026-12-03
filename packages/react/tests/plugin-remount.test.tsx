import { act, render } from "@testing-library/react";
import {
	createLinearWizard,
	createPersistencePlugin,
	localStorageAdapter,
	type PersistedWizardSnapshot,
	type StorageLike,
	type WizardPlugin,
} from "@wizardkit/core";
import { StrictMode, useMemo } from "react";
import { describe, expect, it } from "vitest";
import { type UseWizardReturn, useWizard } from "../src/use-wizard";
import { useWizardActions, useWizardData } from "../src/use-wizard-granular";
import { WizardProvider } from "../src/wizard-provider";

// A wizard that is replaced by another one in the same task: a new `key`,
// or the remount of React StrictMode. React builds the new wizard while it
// renders and runs the cleanup of the old one afterwards, and that cleanup
// cannot await `destroy()`. FINDING-29 (plugin objects that both wizards
// share) and FINDING-36 (a draft the first wizard has not written yet).

type D = { name: string };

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

const callsOf = (calls: string[], name: string): string[] =>
	calls
		.filter((call) => call.startsWith(`${name}.`))
		.map((call) => call.slice(name.length + 1));

const modes = [
	{ mode: "plain", wrap: (ui: React.ReactElement) => ui },
	{
		mode: "StrictMode",
		wrap: (ui: React.ReactElement) => <StrictMode>{ui}</StrictMode>,
	},
];

describe.each(modes)("one set of plugin objects, a new key ($mode)", ({
	wrap,
}) => {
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
		const Wizard = () => {
			captured.api = useWizard<D>({
				definition,
				initialData: { name: "" },
				plugins,
			});
			return <output>{captured.api.state.data.name}</output>;
		};
		const page = (key: string) => wrap(<Wizard key={key} />);
		const view = render(page("one"));
		const api = (): UseWizardReturn<D> => {
			if (!captured.api) throw new Error("not rendered");
			return captured.api;
		};
		return { calls, storedName, page, view, api };
	}

	it("gives every plugin a life per wizard: onInit, destroy, onInit, …, never two at once", () => {
		const { calls, page, view } = setup();
		calls.length = 0;

		view.rerender(page("two"));

		for (const name of ["first", "last"]) {
			const seen = callsOf(calls, name);
			// The life on the first wizard ends before the next one begins.
			expect(seen[0], name).toBe("destroy");
			for (let index = 1; index < seen.length; index += 1) {
				expect(seen[index], `${name}: ${seen.join(", ")}`).not.toBe(
					seen[index - 1],
				);
			}
			expect(seen.at(-1), name).toBe("onInit");
		}
	});

	it("the new wizard starts from what the first one had typed, and the plugins serve it", async () => {
		const { calls, storedName, page, view, api } = setup();
		act(() => api().actions.updateField("name", "Ada"));
		// Held back by the debounce.
		expect(storedName()).toBeNull();

		view.rerender(page("two"));

		expect(view.container.textContent).toBe("Ada");
		expect(storedName()).toBe("Ada");

		calls.length = 0;
		act(() => api().actions.updateField("name", "Ada Lovelace"));
		expect(calls).toEqual(["first.onDataChange", "last.onDataChange"]);

		// The persistence plugin, registered first, still saves.
		view.unmount();
		expect(storedName()).toBe("Ada Lovelace");
	});
});

describe.each(
	modes,
)("a persistence plugin per mount over one storage, a new key ($mode)", ({
	wrap,
}) => {
	function setup(root: "useWizard" | "WizardProvider") {
		const { storage, storedName } = memoryStorage();
		const captured: {
			updateField: ((field: "name", value: string) => void) | null;
		} = { updateField: null };
		// One plugin per mount: `useMemo`, as the plugin guide shows.
		const usePlugins = () =>
			useMemo(
				() => [
					createPersistencePlugin<D>({
						adapter: localStorageAdapter<D>("draft", { storage }),
						debounceMs: 60_000,
					}),
				],
				[],
			);
		const Hooked = () => {
			const wizard = useWizard<D>({
				definition,
				initialData: { name: "" },
				plugins: usePlugins(),
			});
			captured.updateField = wizard.actions.updateField;
			return <output>{wizard.state.data.name}</output>;
		};
		const Shown = () => {
			captured.updateField = useWizardActions<D>().updateField;
			return <output>{useWizardData<D>().data.name}</output>;
		};
		const Provided = () => (
			<WizardProvider
				definition={definition}
				initialData={{ name: "" }}
				plugins={usePlugins()}
			>
				<Shown />
			</WizardProvider>
		);
		const Component = root === "useWizard" ? Hooked : Provided;
		const page = (key: string) => wrap(<Component key={key} />);
		const view = render(page("one"));
		const type = (name: string): void =>
			act(() => captured.updateField?.("name", name));
		return { storedName, page, view, type };
	}

	it.each([
		"useWizard",
		"WizardProvider",
	] as const)("%s: the new wizard starts from the draft the first one still held back", (root) => {
		const { storedName, page, view, type } = setup(root);
		type("Ada");
		expect(storedName()).toBeNull();

		view.rerender(page("two"));

		expect(view.container.textContent).toBe("Ada");
		// Written by the teardown of the first wizard, in the same commit.
		expect(storedName()).toBe("Ada");

		// The next save of the new wizard keeps the draft.
		type("Ada Lovelace");
		view.unmount();
		expect(storedName()).toBe("Ada Lovelace");
	});

	it.each([
		"useWizard",
		"WizardProvider",
	] as const)("%s: unmounting writes what the debounce held back, at once", (root) => {
		const { storedName, view, type } = setup(root);
		type("Ada");

		view.unmount();

		expect(storedName()).toBe("Ada");
	});
});
