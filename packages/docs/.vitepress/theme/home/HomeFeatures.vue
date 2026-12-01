<script setup lang="ts">
import { withBase } from "vitepress";

const features = [
	{
		id: "branching",
		title: "Branching",
		text: "Static, conditional or async transitions. The next step is computed from your data, not from a tangle of handlers.",
		link: "/guide/defining-wizards",
	},
	{
		id: "validation",
		title: "Validation",
		text: "Sync or async validators on every step, with Standard Schema support for Valibot, ArkType and friends.",
		link: "/guide/core-concepts",
	},
	{
		id: "history",
		title: "History",
		text: "Back returns to the step the user actually came from, even after the route has branched.",
		link: "/guide/core-concepts",
	},
	{
		id: "lazy",
		title: "Lazy steps",
		text: "Load a step only when the user reaches it. Ship the first screen, not the whole flow.",
		link: "/guide/defining-wizards#lazy-steps",
	},
	{
		id: "plugins",
		title: "Plugins",
		text: "Persistence, analytics and your own hooks plug into the same lifecycle events.",
		link: "/guide/plugins",
	},
	{
		id: "bindings",
		title: "One core, four bindings",
		text: "The same definition runs in React, Vue, Svelte and Solid. Switch frameworks, keep the wizard.",
		link: "/guide/getting-started",
	},
] as const;
</script>

<template>
	<section class="feat" aria-label="Features">
		<a
			v-for="(f, i) in features"
			:key="f.id"
			class="card"
			:href="withBase(f.link)"
		>
			<div class="cap">Fig 1.{{ i + 1 }}</div>

			<svg v-if="f.id === 'branching'" viewBox="0 0 96 64" aria-hidden="true">
				<path d="M8 32H36V52H84" />
				<path class="a d" d="M36 32V12H84" />
				<path class="i" d="M8 32H36" />
				<rect class="fi" x="4" y="28" width="8" height="8" />
				<rect class="fa" x="80" y="8" width="8" height="8" />
				<rect x="80.75" y="48.75" width="6.5" height="6.5" />
			</svg>
			<svg
				v-else-if="f.id === 'validation'"
				viewBox="0 0 96 64"
				aria-hidden="true"
			>
				<path class="i" d="M8 32H34" />
				<path class="d" d="M62 32H88" />
				<rect class="fi" x="4" y="28" width="8" height="8" />
				<rect class="a" x="34.75" y="18.75" width="26.5" height="26.5" />
				<path class="a" d="M41 32l5 5 9-10" />
				<rect x="84.75" y="28.75" width="6.5" height="6.5" />
			</svg>
			<svg v-else-if="f.id === 'history'" viewBox="0 0 96 64" aria-hidden="true">
				<path class="i" d="M8 44H32V20H60" />
				<path class="a d" d="M60 20H88" />
				<rect class="fi" x="4" y="40" width="8" height="8" />
				<rect class="fi" x="28" y="16" width="8" height="8" />
				<rect class="fa" x="56" y="16" width="8" height="8" />
				<path class="a" d="M52 50H22M28 44l-6 6 6 6" />
			</svg>
			<svg v-else-if="f.id === 'lazy'" viewBox="0 0 96 64" aria-hidden="true">
				<path class="i" d="M8 32H40" />
				<path class="d" d="M40 32H88" />
				<rect class="fi" x="4" y="28" width="8" height="8" />
				<rect class="fi" x="36" y="28" width="8" height="8" />
				<rect class="a d" x="58.75" y="22.75" width="18.5" height="18.5" />
				<rect class="fa" x="63" y="31" width="2" height="2" />
				<rect class="fa" x="67" y="31" width="2" height="2" />
				<rect class="fa" x="71" y="31" width="2" height="2" />
			</svg>
			<svg v-else-if="f.id === 'plugins'" viewBox="0 0 96 64" aria-hidden="true">
				<rect class="i" x="30.75" y="16.75" width="34.5" height="30.5" />
				<rect class="fa" x="22" y="22" width="8" height="6" />
				<rect class="fa" x="22" y="36" width="8" height="6" />
				<rect class="fi" x="66" y="29" width="8" height="6" />
				<path class="d" d="M4 25H22M4 39H22M74 32H92" />
			</svg>
			<svg v-else viewBox="0 0 96 64" aria-hidden="true">
				<path d="M48 32H16V14M48 32H80V14M48 32H16V50M48 32H80V50" />
				<rect class="fa" x="42" y="26" width="12" height="12" />
				<rect class="fi" x="12" y="8" width="8" height="8" />
				<rect class="fi" x="76" y="8" width="8" height="8" />
				<rect class="fi" x="12" y="48" width="8" height="8" />
				<rect class="fi" x="76" y="48" width="8" height="8" />
			</svg>

			<h3>{{ f.title }}</h3>
			<p>{{ f.text }}</p>
		</a>
	</section>
</template>

<style scoped>
.feat {
	display: grid;
	grid-template-columns: repeat(3, minmax(0, 1fr));
	border-top: 1px solid var(--wk-line);
	overflow: hidden;
}
.card {
	display: block;
	padding: 22px 32px 34px;
	border-left: 1px solid var(--wk-line);
	border-bottom: 1px solid var(--wk-line);
	margin-left: -1px;
	color: inherit;
	transition: background 0.2s;
}
.card:hover {
	background: var(--wk-panel);
}
.card:focus-visible {
	outline: 2px solid var(--wk-acc-ink);
	outline-offset: -2px;
}
.cap {
	font: 10.5px var(--vp-font-family-mono);
	letter-spacing: 0.08em;
	color: var(--wk-faint);
	text-transform: uppercase;
}
svg {
	display: block;
	width: 144px;
	height: 96px;
	margin: 18px 0 26px;
	shape-rendering: crispEdges;
	fill: none;
	stroke: var(--wk-line-3);
	stroke-width: 1.5;
}
svg .i {
	stroke: var(--wk-ink);
}
svg .a {
	stroke: var(--wk-acc-ink);
}
svg .fi {
	fill: var(--wk-ink);
	stroke: none;
}
svg .fa {
	fill: var(--wk-acc-ink);
	stroke: none;
}
svg .d {
	stroke-dasharray: 3 4;
}
.card:hover svg .a.d {
	animation: wk-feat-flow 0.8s linear infinite;
}
@keyframes wk-feat-flow {
	to {
		stroke-dashoffset: -14;
	}
}
h3 {
	font-size: 16px;
	font-weight: 500;
	letter-spacing: -0.015em;
	margin: 0 0 8px;
}
p {
	font-size: 14px;
	line-height: 1.55;
	color: var(--wk-dim);
	margin: 0;
	max-width: 330px;
}
@media (max-width: 900px) {
	.feat {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
}
@media (max-width: 560px) {
	.feat {
		grid-template-columns: 1fr;
	}
	.card {
		padding-left: 24px;
		padding-right: 24px;
	}
}
@media (prefers-reduced-motion: reduce) {
	.card:hover svg .a.d {
		animation: none;
	}
}
</style>
