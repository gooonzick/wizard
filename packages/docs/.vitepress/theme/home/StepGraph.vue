<script setup lang="ts">
import type { StepId } from "@wizardkit/core";
import { computed } from "vue";
import { edges } from "./signup-wizard";

const props = defineProps<{
	/** Steps the user went through, the current one last. */
	trail: StepId[];
	/** Steps the current data leads to. */
	ahead: StepId[];
}>();

type Node = { p: [number, number]; above?: boolean };

const nodes: Record<StepId, Node> = {
	account: { p: [60, 180] },
	profile: { p: [250, 80], above: true },
	company: { p: [250, 250] },
	sso: { p: [410, 310] },
	plan: { p: [560, 180], above: true },
	review: { p: [670, 180] },
};

// Where each orthogonal edge turns. Keeps parallel routes from overlapping.
const turns: Record<string, number> = {
	"account>profile": 150,
	"account>company": 150,
	"company>sso": 330,
	"sso>plan": 500,
	"profile>plan": 420,
	"company>plan": 420,
};

function pathOf(a: StepId, b: StepId): string {
	const [x1, y1] = nodes[a].p;
	const [x2, y2] = nodes[b].p;
	if (y1 === y2) return `M${x1} ${y1}L${x2} ${y2}`;
	const mx = turns[`${a}>${b}`] ?? (x1 + x2) / 2;
	return `M${x1} ${y1}H${mx}V${y2}H${x2}`;
}

const edgeList = edges.map(([a, b]) => ({
	key: `${a}>${b}`,
	d: pathOf(a, b),
}));

const nodeList = Object.entries(nodes).map(([id, n]) => {
	const width = id.length * 7 + 16;
	const tagY = n.above ? -36 : 16;
	return { id, x: n.p[0], y: n.p[1], width, tagY };
});

// Deterministic starfield, so the server and the client render the same thing.
const stars = (() => {
	let seed = 7;
	const rnd = () => {
		seed = (seed * 16807) % 2147483647;
		return seed / 2147483647;
	};
	const out: { x: number; y: number; hi: boolean; delay: string }[] = [];
	for (let i = 0; i < 70; i++) {
		const x = Math.round(rnd() * 720);
		const y = Math.round(rnd() * 360);
		const hi = rnd() > 0.82;
		out.push({ x, y, hi, delay: hi ? `${(rnd() * 3).toFixed(1)}s` : "0s" });
	}
	return out;
})();

const current = computed(() => props.trail[props.trail.length - 1]);

const visitedEdges = computed(() => {
	const set = new Set<string>();
	for (let i = 1; i < props.trail.length; i++) {
		set.add(`${props.trail[i - 1]}>${props.trail[i]}`);
	}
	return set;
});

const aheadEdges = computed(() => {
	const set = new Set<string>();
	const chain = [current.value, ...props.ahead];
	for (let i = 1; i < chain.length; i++) set.add(`${chain[i - 1]}>${chain[i]}`);
	return set;
});

function edgeState(key: string) {
	if (visitedEdges.value.has(key)) return "visited";
	if (aheadEdges.value.has(key)) return "next";
	return "idle";
}

function nodeState(id: StepId) {
	if (id === current.value) return "current";
	if (props.trail.includes(id)) return "visited";
	if (props.ahead.includes(id)) return "next";
	return "idle";
}

const glowStyle = computed(() => {
	const [x, y] = nodes[current.value].p;
	return { transform: `translate(${x}px, ${y}px)` };
});

// The packet travels the whole route ahead as a single path.
const packetPath = computed(() => {
	const chain = [current.value, ...props.ahead];
	let d = "";
	for (let i = 1; i < chain.length; i++) d += pathOf(chain[i - 1], chain[i]);
	return d;
});
</script>

<template>
	<svg
		class="graph"
		viewBox="20 30 690 320"
		role="img"
		:aria-label="`Wizard step graph. Current step: ${current}.`"
	>
		<defs>
			<pattern id="wk-dots" width="6" height="6" patternUnits="userSpaceOnUse">
				<rect class="dot-fill" width="2" height="2" />
			</pattern>
			<radialGradient id="wk-fade-gradient">
				<stop offset="0" stop-color="#fff" />
				<stop offset=".45" stop-color="#777" />
				<stop offset="1" stop-color="#000" />
			</radialGradient>
			<mask
				id="wk-fade"
				maskUnits="userSpaceOnUse"
				x="-110"
				y="-110"
				width="220"
				height="220"
			>
				<circle r="110" fill="url(#wk-fade-gradient)" />
			</mask>
		</defs>

		<g aria-hidden="true">
			<template v-for="(s, i) in stars" :key="i">
				<path
					v-if="s.hi"
					class="star hi"
					:style="{ animationDelay: s.delay }"
					:d="`M${s.x - 3} ${s.y - 1}h2v-2h2v2h2v2h-2v2h-2v-2h-2z`"
				/>
				<rect v-else class="star" :x="s.x" :y="s.y" width="2" height="2" />
			</template>
		</g>

		<g class="glow" :style="glowStyle" aria-hidden="true">
			<rect
				x="-110"
				y="-110"
				width="220"
				height="220"
				fill="url(#wk-dots)"
				mask="url(#wk-fade)"
			/>
		</g>

		<g>
			<g
				v-for="e in edgeList"
				:key="e.key"
				class="edge"
				:class="edgeState(e.key)"
			>
				<path class="base" :d="e.d" />
				<path class="flow" :d="e.d" />
			</g>
		</g>

		<rect
			v-if="packetPath"
			class="packet"
			x="-3.5"
			y="-3.5"
			width="7"
			height="7"
			:style="{ offsetPath: `path('${packetPath}')` }"
			aria-hidden="true"
		/>

		<g>
			<g
				v-for="n in nodeList"
				:key="n.id"
				class="node"
				:class="nodeState(n.id)"
				:transform="`translate(${n.x} ${n.y})`"
			>
				<rect class="halo" x="-11" y="-11" width="22" height="22" />
				<rect class="dot" x="-5.5" y="-5.5" width="11" height="11" />
				<rect
					class="tag"
					:x="-n.width / 2"
					:y="n.tagY"
					:width="n.width"
					height="20"
				/>
				<text :y="n.tagY + 14" text-anchor="middle">{{ n.id }}</text>
			</g>
		</g>
	</svg>
</template>

<style scoped>
.graph {
	display: block;
	width: 100%;
	height: auto;
	overflow: visible;
}

.dot-fill {
	fill: var(--wk-acc-ink);
}
.star {
	fill: var(--wk-faint);
}
.star.hi {
	fill: var(--wk-acc-ink);
	animation: wk-twinkle 3s steps(2) infinite;
}
@keyframes wk-twinkle {
	50% {
		opacity: 0.25;
	}
}

.glow {
	transition: transform 0.45s steps(5);
	opacity: 0.55;
}

.packet {
	fill: var(--wk-ink);
	offset-rotate: 0deg;
	animation: wk-packet 2.6s linear infinite;
	shape-rendering: crispEdges;
}
@keyframes wk-packet {
	from {
		offset-distance: 0%;
	}
	to {
		offset-distance: 100%;
	}
}

.edge path {
	fill: none;
	stroke-linecap: square;
	stroke-linejoin: miter;
	shape-rendering: crispEdges;
}
.edge .base {
	stroke: var(--wk-line-2);
	stroke-width: 1.5;
	stroke-dasharray: 2 6;
}
.edge .flow {
	stroke: transparent;
	stroke-width: 2;
}
.edge.visited .base {
	stroke: var(--wk-ink);
	stroke-width: 2;
	stroke-dasharray: none;
}
.edge.next .base {
	stroke: transparent;
}
.edge.next .flow {
	stroke: var(--wk-acc-ink);
	stroke-dasharray: 6 6;
	animation: wk-flow 0.8s linear infinite;
}
@keyframes wk-flow {
	to {
		stroke-dashoffset: -24;
	}
}

.node rect {
	shape-rendering: crispEdges;
}
.node text {
	font: 11px var(--vp-font-family-mono);
	fill: var(--wk-faint);
}
.node .tag {
	fill: var(--wk-bg);
	stroke: var(--wk-line);
}
.node .dot {
	fill: var(--wk-bg);
	stroke: var(--wk-line-3);
	stroke-width: 1.5;
}
.node .halo {
	fill: none;
	stroke: var(--wk-acc-ink);
	opacity: 0;
	transform-box: fill-box;
	transform-origin: center;
}
.node.next .dot {
	stroke: var(--wk-acc-ink);
}
.node.next .tag {
	stroke: var(--wk-line-2);
}
.node.next text {
	fill: var(--wk-ink);
}
.node.visited .dot {
	fill: var(--wk-ink);
	stroke: var(--wk-ink);
}
.node.visited text {
	fill: var(--wk-dim);
}
.node.current .dot {
	fill: var(--wk-acc);
	stroke: var(--wk-acc-ink);
}
.node.current .tag {
	fill: var(--wk-acc);
	stroke: var(--wk-acc);
}
.node.current text {
	fill: var(--wk-on-acc);
	font-weight: 500;
}
.node.current .halo {
	animation: wk-halo 1.4s steps(4) infinite;
}
@keyframes wk-halo {
	from {
		opacity: 0.9;
		transform: scale(0.6);
	}
	to {
		opacity: 0;
		transform: scale(1.7);
	}
}

@media (prefers-reduced-motion: reduce) {
	.star.hi,
	.edge.next .flow,
	.node.current .halo {
		animation: none;
	}
	.packet {
		display: none;
	}
	.glow {
		transition: none;
	}
}
</style>
