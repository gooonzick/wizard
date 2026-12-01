<script setup lang="ts">
import { useData, withBase } from "vitepress";
import { computed } from "vue";

// The guide, in reading order, drawn the way the home page draws wizard history.
const steps = [
	{ path: "guide/getting-started", title: "Getting started" },
	{ path: "guide/core-concepts", title: "Core concepts" },
	{ path: "guide/defining-wizards", title: "Defining wizards" },
	{ path: "guide/plugins", title: "Plugins" },
];

const { page } = useData();

const current = computed(() =>
	steps.findIndex((s) => `${s.path}.md` === page.value.relativePath),
);
</script>

<template>
	<nav v-if="current >= 0" class="wk-route" aria-label="Guide, in reading order">
		<a
			v-for="(s, i) in steps"
			:key="s.path"
			:href="withBase(`/${s.path}`)"
			:class="{ cur: i === current, ahead: i > current }"
			:aria-current="i === current ? 'page' : undefined"
		>
			<i>{{ String(i + 1).padStart(2, "0") }}</i>{{ s.title }}
		</a>
	</nav>
</template>

<style scoped>
.wk-route {
	display: flex;
	margin-bottom: 32px;
	border: 1px solid var(--wk-line);
	font: 11.5px var(--vp-font-family-mono);
	overflow-x: auto;
	scrollbar-width: none;
}
.wk-route a {
	flex: 1;
	display: flex;
	align-items: center;
	gap: 8px;
	height: 36px;
	padding: 0 12px;
	border-left: 1px solid var(--wk-line);
	color: var(--wk-dim);
	white-space: nowrap;
	transition: color 0.15s;
}
.wk-route a:first-child {
	border-left: 0;
}
.wk-route a:hover {
	color: var(--wk-ink);
}
.wk-route i {
	font-style: normal;
	color: var(--wk-faint);
}
.wk-route a.ahead {
	border-left-style: dashed;
	color: var(--wk-faint);
}
.wk-route a.ahead:hover {
	color: var(--wk-ink);
}
.wk-route a.cur {
	background: var(--wk-acc);
	color: var(--wk-on-acc);
}
.wk-route a.cur i {
	color: var(--wk-on-acc);
	opacity: 0.55;
}
</style>
