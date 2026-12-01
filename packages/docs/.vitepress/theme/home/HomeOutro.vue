<script setup lang="ts">
import { withBase } from "vitepress";
</script>

<template>
	<section class="outro">
		<div class="cap">Fig 2.0 — your turn</div>
		<h2>
			Start with one step.
			<span>Add the branches when you need them.</span>
		</h2>
		<div class="cta">
			<a class="go" :href="withBase('/guide/getting-started')">Get started</a>
			<a class="alt" :href="withBase('/guide/core-concepts')">Core concepts</a>
			<a
				class="alt"
				href="https://github.com/gooonzick/wizardkit"
				target="_blank"
				rel="noopener"
			>
				GitHub ↗
			</a>
		</div>
	</section>
</template>

<style scoped>
.outro {
	max-width: 1344px;
	margin: 0 auto;
	padding: 72px 24px 96px;
	border-top: 1px solid var(--wk-line);
	color: var(--wk-ink);
	position: relative;
	isolation: isolate;
}
/* Dot grid on the right only, so it never sits behind the headline. */
.outro::before {
	content: "";
	position: absolute;
	inset: 0;
	z-index: -1;
	background-image: radial-gradient(var(--wk-line-2) 1px, transparent 1px);
	background-size: 12px 12px;
	background-position: 6px 6px;
	mask-image: linear-gradient(to right, transparent 45%, #000);
}
@media (min-width: 768px) {
	.outro {
		padding-left: 32px;
		padding-right: 32px;
	}
}
@media (min-width: 1344px) {
	.outro {
		border-left: 1px solid var(--wk-line);
		border-right: 1px solid var(--wk-line);
	}
}
.cap {
	font: 10.5px var(--vp-font-family-mono);
	letter-spacing: 0.08em;
	color: var(--wk-faint);
	text-transform: uppercase;
}
h2 {
	font-size: clamp(30px, 4vw, 52px);
	line-height: 1.05;
	letter-spacing: -0.04em;
	font-weight: 500;
	margin: 20px 0 32px;
	text-wrap: balance;
}
h2 span {
	display: block;
	color: var(--wk-faint);
}
.cta {
	display: flex;
	flex-wrap: wrap;
	gap: 10px;
}
.cta a {
	height: 40px;
	display: inline-flex;
	align-items: center;
	padding: 0 18px;
	font-size: 14px;
}
.go {
	background: var(--wk-acc);
	color: var(--wk-on-acc);
	font-weight: 500;
}
.alt {
	border: 1px solid var(--wk-line-2);
	background: var(--wk-bg);
	color: var(--wk-ink);
	transition: border-color 0.15s;
}
.alt:hover {
	border-color: var(--wk-acc-ink);
}
</style>
