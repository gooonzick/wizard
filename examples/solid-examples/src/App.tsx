import { createSignal, For, Match, Switch } from "solid-js";
import { BasicExample } from "./BasicExample";
import { ContextExample } from "./ContextExample";
import { LazyStepsExample } from "./LazyStepsExample";
import { ScenariosExample } from "./scenarios/ScenariosExample";

type Tab = "basic" | "context" | "lazy" | "scenarios";

const TABS: Array<{ id: Tab; label: string }> = [
	{ id: "basic", label: "createWizard" },
	{ id: "context", label: "Context" },
	{ id: "lazy", label: "Lazy Steps" },
	{ id: "scenarios", label: "Scenarios" },
];

export function App() {
	const [tab, setTab] = createSignal<Tab>("basic");

	return (
		<main>
			<h1>WizardKit — Solid examples</h1>
			<p class="lede">
				The same wizard driven by <code>@wizardkit/solid</code>. Switching tabs
				unmounts the previous demo, which destroys its machine — so each tab
				starts from a clean wizard.
			</p>

			<div class="tabs" role="tablist">
				<For each={TABS}>
					{({ id, label }) => (
						<button
							type="button"
							role="tab"
							aria-selected={tab() === id}
							onClick={() => setTab(id)}
						>
							{label}
						</button>
					)}
				</For>
			</div>

			<Switch>
				<Match when={tab() === "basic"}>
					<BasicExample />
				</Match>
				<Match when={tab() === "context"}>
					<ContextExample />
				</Match>
				<Match when={tab() === "lazy"}>
					<LazyStepsExample />
				</Match>
				<Match when={tab() === "scenarios"}>
					<ScenariosExample />
				</Match>
			</Switch>
		</main>
	);
}
