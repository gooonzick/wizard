<script lang="ts">
	import { scenarioGroups, scenarios } from "@wizardkit/example-scenarios";
	import ScenarioRunner from "./ScenarioRunner.svelte";
	import ScenarioRunnerStore from "./ScenarioRunnerStore.svelte";

	type Api = "runes" | "store";

	const APIS: Array<{ id: Api; label: string }> = [
		{ id: "runes", label: "Runes API" },
		{ id: "store", label: "Store API" },
	];

	// Groups the catalog has no scenario for yet are not listed.
	const groups = scenarioGroups.filter((group) => group.scenarios.length > 0);

	let selectedId = $state(scenarios[0]?.id);
	let api = $state<Api>("runes");
	let run = $state(0);

	const selected = $derived(
		scenarios.find((scenario) => scenario.id === selectedId),
	);
	const Runner = $derived(api === "runes" ? ScenarioRunner : ScenarioRunnerStore);
</script>

<section class="panel">
	<h2>Scenarios</h2>
	<p class="description">
		Realistic wizards from the shared catalog. One generic runner renders each of
		them from its definition and its list of fields.
	</p>

	<!-- The catalog is long: the list scrolls on its own, so the toolbar and
	     the runner of the selected scenario stay within reach. -->
	<div class="scenario-groups">
	{#each groups as group (group.id)}
		<h3>{group.title}</h3>
		<ul class="scenario-list">
			{#each group.scenarios as scenario (scenario.id)}
				<li>
					<button
						type="button"
						data-testid="scenario-option"
						data-scenario-id={scenario.id}
						aria-pressed={scenario.id === selectedId}
						onclick={() => {
							selectedId = scenario.id;
						}}
					>
						<strong>{scenario.title}</strong>
						<span class="summary">{scenario.summary}</span>
						<span class="features">
							{#each scenario.features as feature (feature)}
								<code>{feature}</code>
							{/each}
						</span>
					</button>
				</li>
			{/each}
		</ul>
	{/each}
	</div>

	<div class="toolbar">
		<div class="tabs" role="tablist" aria-label="Binding API of the runner">
			{#each APIS as { id, label } (id)}
				<button
					type="button"
					role="tab"
					data-testid="api-option"
					data-api={id}
					aria-selected={api === id}
					onclick={() => {
						api = id;
					}}
				>
					{label}
				</button>
			{/each}
		</div>

		<span class="spacer"></span>

		<button
			type="button"
			class="pill"
			data-testid="restart"
			onclick={() => {
				run += 1;
			}}
		>
			Restart
		</button>
	</div>
</section>

<!-- A new scenario, another API or a restart is a fresh runner and a fresh
     wizard: the runner reads its props once. -->
{#if selected}
	{#key `${selected.id}/${api}/${run}`}
		<Runner scenario={selected} />
	{/key}
{/if}
