<script lang="ts">
	import RunesOptions from "./runes-options.svelte";
	import StoreOptions from "./store-options.svelte";

	// One of the two option-driven wizards under a key the test changes: a
	// new key takes the component down, and its wizard with it, and builds
	// another one in the same task.
	let { api, createOptions, onready, oncontrols } = $props();

	let key = $state("one");

	// svelte-ignore state_referenced_locally
	oncontrols?.({
		remount: () => {
			key = "two";
		},
	});
</script>

{#key key}
	{#if api === "runes"}
		<RunesOptions options={createOptions()} {onready} />
	{:else}
		<StoreOptions options={createOptions()} {onready} />
	{/if}
{/key}
