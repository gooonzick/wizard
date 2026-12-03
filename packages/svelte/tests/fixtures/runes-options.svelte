<script lang="ts">
	import { createWizard } from "../../src/runes/create-wizard.svelte";

	// A runes wizard built from the options a test passes in, handed back
	// through `onready`. The component owns it: unmounting destroys it.
	let { options, onready } = $props();

	// svelte-ignore state_referenced_locally
	const wizard = createWizard(options);

	// svelte-ignore state_referenced_locally
	onready?.(wizard);
</script>

<span data-testid="step">{wizard.currentStepId}</span>
