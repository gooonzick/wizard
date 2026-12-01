<script setup lang="ts">
import { onMounted } from "vue";
import {
	framework,
	frameworks,
	restoreFramework,
	setFramework,
} from "../framework";

defineProps<{ label?: string }>();

onMounted(restoreFramework);
</script>

<template>
	<div class="wk-fw-switch">
		<span v-if="label" class="label">{{ label }}</span>
		<div class="seg" role="group" aria-label="Framework">
			<button
				v-for="name in frameworks"
				:key="name"
				type="button"
				:aria-pressed="framework === name"
				@click="setFramework(name)"
			>
				{{ name }}
			</button>
		</div>
	</div>
</template>

<style scoped>
.label {
	display: block;
	font: 500 11px var(--vp-font-family-mono);
	letter-spacing: 0.08em;
	text-transform: uppercase;
	color: var(--wk-faint);
	margin-bottom: 10px;
}
.seg {
	display: flex;
	border: 1px solid var(--wk-line);
	width: max-content;
	max-width: 100%;
}
.seg button {
	flex: 1;
	border-left: 1px solid var(--wk-line);
	color: var(--wk-dim);
	font-size: 12.5px;
	line-height: 1;
	padding: 8px 11px;
	transition: color 0.15s;
}
.seg button:first-child {
	border-left: 0;
}
.seg button:hover {
	color: var(--wk-ink);
}
.seg button[aria-pressed="true"] {
	background: var(--wk-ink);
	color: var(--wk-bg);
}
.seg button:focus-visible {
	outline: 2px solid var(--wk-acc-ink);
	outline-offset: 2px;
}
</style>
