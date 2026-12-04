import {
	type AnyScenario,
	scenarioGroups,
	scenarios,
} from "@wizardkit/example-scenarios";
import { createSignal, For, Show } from "solid-js";
import { ScenarioRunner } from "./ScenarioRunner";

/**
 * The scenario catalog of `@wizardkit/example-scenarios`: pick a scenario and
 * walk through it in the generic `ScenarioRunner`.
 */
export function ScenariosExample() {
	// A new object per run: the keyed `<Show>` below re-creates the runner (and
	// with it the wizard) whenever the reference changes. A Solid component
	// never re-runs, so swapping the `scenario` prop alone would change nothing.
	const [run, setRun] = createSignal<{ scenario: AnyScenario } | undefined>(
		scenarios[0] && { scenario: scenarios[0] },
	);
	const start = (scenario: AnyScenario) => setRun({ scenario });

	return (
		<>
			<nav class="scenarios" aria-label="Scenarios">
				<For
					each={scenarioGroups.filter((group) => group.scenarios.length > 0)}
				>
					{(group) => (
						<section>
							<h2>{group.title}</h2>
							<ul>
								<For each={group.scenarios}>
									{(scenario) => (
										<li>
											<button
												type="button"
												aria-pressed={run()?.scenario === scenario}
												onClick={() => start(scenario)}
											>
												{scenario.title}
											</button>
											<p>{scenario.summary}</p>
											<p class="features">
												<For each={scenario.features}>
													{(feature) => <code>{feature}</code>}
												</For>
											</p>
										</li>
									)}
								</For>
							</ul>
						</section>
					)}
				</For>
			</nav>

			<Show
				when={run()}
				keyed
				fallback={<p class="lede">The catalog has no scenarios yet.</p>}
			>
				{(current) => (
					<>
						<div class="controls running">
							<span>
								Running <strong>{current.scenario.title}</strong>
							</span>
							<span class="spacer" />
							<button
								type="button"
								class="secondary"
								onClick={() => start(current.scenario)}
							>
								Restart
							</button>
						</div>
						<ScenarioRunner scenario={current.scenario} />
					</>
				)}
			</Show>
		</>
	);
}
