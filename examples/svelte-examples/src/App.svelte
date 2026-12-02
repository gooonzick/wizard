<script lang="ts">
	import ContextParent from "./ContextParent.svelte";
	import LazyStepsExample from "./LazyStepsExample.svelte";
	import RunesExample from "./RunesExample.svelte";
	import StoreExample from "./StoreExample.svelte";
	import ScenariosExample from "./scenarios/ScenariosExample.svelte";

	type Tab = "store" | "runes" | "context" | "lazy" | "scenarios";

	const TABS: Array<{ id: Tab; label: string }> = [
		{ id: "store", label: "Store API" },
		{ id: "runes", label: "Runes API" },
		{ id: "context", label: "Context" },
		{ id: "lazy", label: "Lazy Steps" },
		{ id: "scenarios", label: "Scenarios" },
	];

	let tab = $state<Tab>("store");
</script>

<main>
	<h1>WizardKit — Svelte examples</h1>
	<p class="lede">
		The same wizard driven by both layers of <code>@wizardkit/svelte</code>.
		Switching tabs unmounts the previous demo, which destroys its machine — so each
		tab starts from a clean wizard.
	</p>

	<div class="tabs" role="tablist">
		{#each TABS as { id, label } (id)}
			<button
				role="tab"
				aria-selected={tab === id}
				onclick={() => {
					tab = id;
				}}
			>
				{label}
			</button>
		{/each}
	</div>

	{#if tab === "store"}
		<StoreExample />
	{:else if tab === "runes"}
		<RunesExample />
	{:else if tab === "lazy"}
		<LazyStepsExample />
	{:else if tab === "scenarios"}
		<ScenariosExample />
	{:else}
		<ContextParent />
	{/if}
</main>
