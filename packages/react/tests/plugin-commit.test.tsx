import { act, render } from "@testing-library/react";
import {
	createLinearWizard,
	createPersistencePlugin,
	localStorageAdapter,
	type PersistedWizardSnapshot,
	type StorageLike,
	WizardMachine,
	type WizardPlugin,
} from "@wizardkit/core";
import {
	Component,
	type ReactNode,
	StrictMode,
	Suspense,
	startTransition,
	use,
	useState,
} from "react";
import { describe, expect, it, vi } from "vitest";
import { type UseWizardReturn, useWizard } from "../src/use-wizard";
import { useWizardActions, useWizardData } from "../src/use-wizard-granular";
import { WizardProvider } from "../src/wizard-provider";

// A render that React does not commit takes nothing (FINDING-50): the
// plugins are attached to a wizard when the component that owns it commits,
// not while it renders. A render that suspends or is discarded, a render
// that throws and the first render of a StrictMode mount build a wizard that
// is never shown; before, that wizard took the plugin objects over from the
// one on screen.

type D = { name: string };

const definition = createLinearWizard<D>({
	id: "commit",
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
	return { storage, storedName, items };
}

function recorder(name: string, calls: string[]): WizardPlugin<D> {
	return {
		name,
		onInit: () => void calls.push(`${name}.onInit`),
		onDataChange: (_prev, next) =>
			void calls.push(`${name}.onDataChange ${next.name}`),
		destroy: () => void calls.push(`${name}.destroy`),
	};
}

const never = new Promise<never>(() => {});

class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
	state = { failed: false };
	static getDerivedStateFromError() {
		return { failed: true };
	}
	render() {
		return this.state.failed ? <p>failed</p> : this.props.children;
	}
}

const modes = [
	{ mode: "plain", wrap: (ui: React.ReactElement) => ui },
	{
		mode: "StrictMode",
		wrap: (ui: React.ReactElement) => <StrictMode>{ui}</StrictMode>,
	},
];

describe.each(
	modes,
)("a replacement that React does not commit takes no plugin from the wizard on screen ($mode)", ({
	wrap,
}) => {
	function setup(root: "useWizard" | "WizardProvider") {
		const calls: string[] = [];
		const { storage, storedName } = memoryStorage();
		// One set of plugin objects for the page, as the plugin guide shows.
		const plugins: WizardPlugin<D>[] = [
			createPersistencePlugin<D>({
				adapter: localStorageAdapter<D>("draft", { storage }),
				debounceMs: 60_000,
			}),
			recorder("audit", calls),
		];
		const shown: Record<string, (name: string) => void> = {};
		const Fields = ({ id, mode }: { id: string; mode: string }) => {
			const { updateField } = useWizardActions<D>();
			const { data } = useWizardData<D>();
			shown[id] = (name) => updateField("name", name);
			// Below the provider: the provider has built its wizard by now.
			if (mode === "suspend") {
				use(never);
			}
			if (mode === "throw") {
				throw new Error("render failed");
			}
			return <output>{data.name}</output>;
		};
		const Wizard = ({ id, mode }: { id: string; mode: string }) => {
			let content: ReactNode;
			if (root === "useWizard") {
				// biome-ignore lint/correctness/useHookAtTopLevel: `root` is fixed per test
				const api: UseWizardReturn<D> = useWizard<D>({
					definition,
					initialData: { name: "" },
					plugins,
				});
				shown[id] = (name) => api.actions.updateField("name", name);
				content = <output>{api.state.data.name}</output>;
			} else {
				content = (
					<WizardProvider
						definition={definition}
						initialData={{ name: "" }}
						plugins={plugins}
					>
						<Fields id={id} mode={mode} />
					</WizardProvider>
				);
				return content;
			}
			if (mode === "suspend") {
				use(never);
			}
			if (mode === "throw") {
				throw new Error("render failed");
			}
			return content;
		};
		let navigate: (to: { id: string; mode: string }) => void = () => {};
		const Page = () => {
			const [shownWizard, setShownWizard] = useState({
				id: "one",
				mode: "ok",
			});
			navigate = setShownWizard;
			return (
				<Boundary>
					<Suspense fallback={<p>loading</p>}>
						<Wizard
							key={shownWizard.id}
							id={shownWizard.id}
							mode={shownWizard.mode}
						/>
					</Suspense>
				</Boundary>
			);
		};
		const view = render(wrap(<Page />));
		return {
			calls,
			storedName,
			view,
			shown,
			navigate: (to: { id: string; mode: string }) => navigate(to),
		};
	}

	it.each([
		"useWizard",
		"WizardProvider",
	] as const)("%s: a transition to a wizard that suspends leaves the plugins with the wizard on screen", async (root) => {
		const { calls, storedName, view, shown, navigate } = setup(root);
		calls.length = 0;

		await act(async () =>
			startTransition(() => navigate({ id: "two", mode: "suspend" })),
		);

		// The transition is pending: the first wizard is still on screen.
		expect(view.container.textContent).toBe("");
		expect(calls).toEqual([]);

		await act(async () => shown.one("Ada"));
		expect(view.container.textContent).toBe("Ada");
		expect(calls).toEqual(["audit.onDataChange Ada"]);

		// The persistence plugin still works for it: its teardown writes.
		view.unmount();
		expect(storedName()).toBe("Ada");
	});

	it.each([
		"useWizard",
		"WizardProvider",
	] as const)("%s: a render that throws leaves the plugins alone, and the wizard of the next commit gets them", (root) => {
		const errors = vi.spyOn(console, "error").mockImplementation(() => {});
		try {
			const { calls, view, shown, navigate } = setup(root);
			calls.length = 0;
			act(() => shown.one("Ada"));

			act(() => navigate({ id: "two", mode: "throw" }));
			expect(view.container.textContent).toBe("failed");
			// The first wizard was unmounted by the boundary, the second one
			// never committed: the plugins' life on the first ended once, and
			// nothing began.
			expect(calls).toEqual(["audit.onDataChange Ada", "audit.destroy"]);
		} finally {
			errors.mockRestore();
		}
	});
});

describe("when the plugins of a wizard begin their life", () => {
	it("at the commit: a render alone initialises nothing, and the first state shown is the restored one", async () => {
		const calls: string[] = [];
		const { storage } = memoryStorage();
		const source = new WizardMachine<D>(definition, {}, { name: "Ada" });
		await source.goNext();
		storage.setItem(
			"draft",
			JSON.stringify({
				envelope: 1,
				version: 1,
				savedAt: Date.now(),
				state: source.serialize(),
			}),
		);
		const plugins = [
			createPersistencePlugin<D>({
				adapter: localStorageAdapter<D>("draft", { storage }),
			}),
			recorder("audit", calls),
		];
		const painted: string[] = [];
		const Wizard = () => {
			const api = useWizard<D>({
				definition,
				initialData: { name: "" },
				plugins,
			});
			return (
				<output>{`${api.state.currentStepId} ${api.state.data.name}`}</output>
			);
		};
		const view = render(<Wizard />);
		painted.push(view.container.textContent ?? "");

		expect(calls).toEqual(["audit.onInit"]);
		expect(painted).toEqual(["step2 Ada"]);
		view.unmount();
		expect(calls).toEqual(["audit.onInit", "audit.destroy"]);
	});
});
