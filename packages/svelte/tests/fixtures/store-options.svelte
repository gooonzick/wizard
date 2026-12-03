<script lang="ts">
	import { createWizardStore } from "../../src/create-wizard-store";

	// A wizard store built from the options a test passes in, handed back
	// through `onready`. The component owns it: unmounting destroys it.
	let { options, onready } = $props();

	// svelte-ignore state_referenced_locally
	const wizard = createWizardStore(options);

	// svelte-ignore state_referenced_locally
	onready?.(wizard);
</script>

<span data-testid="step">{$wizard.currentStepId}</span>
