<script setup lang="ts">
import { WizardValidationError } from "@wizardkit/core";
import { useWizard } from "@wizardkit/vue";
import { withBase } from "vitepress";
import { computed, onMounted, ref } from "vue";
import {
	framework,
	frameworks,
	restoreFramework,
	setFramework,
} from "../framework";
import HomeFeatures from "./HomeFeatures.vue";
import StepGraph from "./StepGraph.vue";
import {
	frameworkCode,
	highlight,
	initialData,
	nextOf,
	routeAhead,
	type SignupData,
	signup,
	stepCode,
	stepTitles,
} from "./signup-wizard";

const INSTALL = "npm i @wizardkit/core";

const { state, navigation, actions } = useWizard<SignupData>({
	definition: signup,
	initialData,
	onError: (e) => {
		if (!(e instanceof WizardValidationError)) {
			console.error(e);
			return;
		}
		const message = Object.values(e.errors)[0] ?? "This step is not valid";
		error.value = message.charAt(0).toUpperCase() + message.slice(1);
		shaking.value = true;
	},
});

const step = computed(() => state.currentStepId.value);
const data = computed(() => state.data.value);
const completed = computed(() => state.isCompleted.value);
const trail = computed(() => navigation.stepHistory.value);
const ahead = computed(() => routeAhead(step.value, data.value));
const nextId = computed(() => nextOf(step.value, data.value));

const error = ref("");
const shaking = ref(false);

function setField<K extends keyof SignupData>(field: K, value: SignupData[K]) {
	error.value = "";
	actions.updateField(field, value);
}

// goNext() resolves false when the step is invalid; onError shows the message.
async function goNext() {
	if (await navigation.goNext()) error.value = "";
}

async function goBack() {
	error.value = "";
	await navigation.goPrevious();
}

function startOver() {
	error.value = "";
	actions.reset();
}

const summary = computed(() => {
	const d = data.value;
	const out: Record<string, string> = { type: d.type };
	if (d.type === "team") {
		out.company = d.company;
		out.size = d.size;
		if (d.size === "50+") out.sso = d.sso;
	} else {
		out.name = d.name;
	}
	out.plan = d.plan;
	return JSON.stringify(out, null, 2);
});

const codeLines = computed(() =>
	stepCode[step.value].map(([text, hot]) => ({
		html: highlight(text) || " ",
		hot: hot?.(data.value, completed.value) ?? false,
	})),
);

const frameworkHtml = computed(() =>
	highlight(frameworkCode[framework.value](step.value)),
);

onMounted(restoreFramework);

const copied = ref(false);
async function copyInstall() {
	try {
		await navigator.clipboard.writeText(INSTALL);
		copied.value = true;
		setTimeout(() => {
			copied.value = false;
		}, 1200);
	} catch {
		// Clipboard access denied: the command stays selectable as plain text.
	}
}

const options = {
	type: [
		["personal", "Just me"],
		["team", "My team"],
	],
	size: [["1–10"], ["11–50"], ["50+"]],
	sso: [["Okta"], ["Google"], ["Entra ID"]],
	plan: [["Free"], ["Pro"]],
} as const;
</script>

<template>
	<div class="wk-home">
		<section class="top pad">
			<div class="copy">
				<a class="badge" :href="withBase('/guide/defining-wizards#lazy-steps')">
					<b>New</b>Lazy steps are here →
				</a>
				<h1>
					Declare the steps.
					<span>Skip the <s>if-else maze</s>.</span>
				</h1>
				<p class="lede">
					A headless, type-safe wizard engine for multi-step forms. You describe
					steps and transitions — WizardKit handles branching, validation and
					history.
				</p>
				<div class="cta">
					<a class="go" :href="withBase('/guide/getting-started')">Get started</a>
					<code>
						<b aria-hidden="true">$</b>{{ INSTALL }}
						<button
							type="button"
							:aria-label="copied ? 'Copied' : 'Copy install command'"
							@click="copyInstall"
						>
							{{ copied ? "✓" : "⧉" }}
						</button>
					</code>
				</div>
				<p class="runs">
					Runs on <b>React</b> · <b>Vue</b> · <b>Svelte</b> · <b>Solid</b>
				</p>
			</div>
			<div class="art">
				<StepGraph :trail="trail" :ahead="ahead" />
			</div>
		</section>

		<section class="win" aria-label="Live demo: a signup wizard running on WizardKit">
			<div
				class="form"
				:class="{ shake: shaking }"
				@animationend="shaking = false"
			>
				<div :key="completed ? 'complete' : step" class="enter">
					<div class="kicker">
						{{ completed ? "Complete" : `Step ${trail.length}` }} ·
						<b>{{ step }}</b>
					</div>
					<h2 class="title">{{ completed ? "All set" : stepTitles[step] }}</h2>

					<div
						v-if="step === 'account'"
						class="opts"
						role="group"
						aria-label="Account type"
					>
						<button
							v-for="[value, label] in options.type"
							:key="value"
							type="button"
							class="opt"
							:aria-pressed="data.type === value"
							@click="setField('type', value)"
						>
							{{ label }}
						</button>
					</div>

					<label v-else-if="step === 'profile'" class="field">
						<span>Name</span>
						<input
							:value="data.name"
							placeholder="Ada Lovelace"
							autocomplete="off"
							@input="setField('name', ($event.target as HTMLInputElement).value)"
							@keydown.enter="goNext"
						/>
					</label>

					<template v-else-if="step === 'company'">
						<label class="field">
							<span>Company</span>
							<input
								:value="data.company"
								placeholder="Acme Inc."
								autocomplete="off"
								@input="
									setField('company', ($event.target as HTMLInputElement).value)
								"
								@keydown.enter="goNext"
							/>
						</label>
						<div class="field">
							<span>Team size</span>
							<div class="opts" role="group" aria-label="Team size">
								<button
									v-for="[value] in options.size"
									:key="value"
									type="button"
									class="opt"
									:aria-pressed="data.size === value"
									@click="setField('size', value)"
								>
									{{ value }}
								</button>
							</div>
						</div>
					</template>

					<div
						v-else-if="step === 'sso'"
						class="opts"
						role="group"
						aria-label="Identity provider"
					>
						<button
							v-for="[value] in options.sso"
							:key="value"
							type="button"
							class="opt"
							:aria-pressed="data.sso === value"
							@click="setField('sso', value)"
						>
							{{ value }}
						</button>
					</div>

					<div
						v-else-if="step === 'plan'"
						class="opts"
						role="group"
						aria-label="Plan"
					>
						<button
							v-for="[value] in options.plan"
							:key="value"
							type="button"
							class="opt"
							:aria-pressed="data.plan === value"
							@click="setField('plan', value)"
						>
							{{ value }}
						</button>
					</div>

					<pre v-else class="summary">{{ summary }}</pre>

					<div class="error" role="alert">{{ error }}</div>

					<div class="actions">
						<button
							v-if="completed"
							type="button"
							class="btn primary"
							@click="startOver"
						>
							Start over
						</button>
						<template v-else>
							<button
								type="button"
								class="btn"
								:disabled="trail.length < 2"
								@click="goBack"
							>
								Back
							</button>
							<button type="button" class="btn primary" @click="goNext">
								<template v-if="nextId">
									Next <span class="hint">→ {{ nextId }}</span>
								</template>
								<template v-else>Submit</template>
							</button>
						</template>
					</div>
				</div>
			</div>

			<div class="pane">
				<div class="cap">
					<span>Fig 0.1 — current step</span>
					<span>signup.wizard.ts</span>
				</div>
				<pre class="code"><span
					v-for="(line, i) in codeLines"
					:key="`${step}-${i}`"
					class="ln"
					:class="{ hot: line.hot }"
					v-html="line.html"
				/></pre>
			</div>

			<div class="pane">
				<div class="cap"><span>Fig 0.2 — same engine, your framework</span></div>
				<div class="tabs" role="group" aria-label="Framework">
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
				<pre :key="framework" class="code fw enter" v-html="frameworkHtml" />
			</div>
		</section>

		<div class="ruler" aria-hidden="true" />

		<div class="trail pad" aria-label="Navigation history">
			<span class="lbl">History</span>
			<span
				v-for="(id, i) in trail"
				:key="`t-${i}`"
				class="r"
				:class="{ cur: i === trail.length - 1 }"
			>
				<i>{{ String(i + 1).padStart(2, "0") }}</i>{{ id }}
			</span>
			<span v-for="id in ahead" :key="`a-${id}`" class="r ahead">{{ id }}</span>
			<span class="src">navigation.stepHistory</span>
		</div>

		<section class="say pad">
			<p>
				A wizard is a state machine in disguise.
				<span>
					WizardKit makes the machine explicit: every step, branch and guard is
					plain data you can read, test and draw.
				</span>
			</p>
		</section>

		<HomeFeatures />
	</div>
</template>

<style scoped>
.wk-home {
	max-width: 1344px;
	margin: 0 auto;
	color: var(--wk-ink);
	-webkit-font-smoothing: antialiased;
}
@media (min-width: 1344px) {
	.wk-home {
		border-left: 1px solid var(--wk-line);
		border-right: 1px solid var(--wk-line);
	}
}
.pad {
	padding-left: 24px;
	padding-right: 24px;
}
@media (min-width: 768px) {
	.pad {
		padding-left: 32px;
		padding-right: 32px;
	}
}

/* ---------- hero ---------- */
.top {
	display: grid;
	grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
	align-items: center;
	gap: 8px;
	padding-top: 56px;
	padding-bottom: 40px;
}
.badge {
	display: inline-flex;
	align-items: center;
	gap: 10px;
	font: 12px var(--vp-font-family-mono);
	color: var(--wk-dim);
	border: 1px solid var(--wk-line);
	padding: 5px 10px 5px 5px;
	transition:
		color 0.15s,
		border-color 0.15s;
}
.badge:hover {
	color: var(--wk-ink);
	border-color: var(--wk-line-2);
}
.badge b {
	background: var(--wk-acc);
	color: var(--wk-on-acc);
	font-weight: 500;
	padding: 1px 7px;
}
h1 {
	font-size: clamp(36px, 4.4vw, 58px);
	line-height: 1.02;
	letter-spacing: -0.045em;
	font-weight: 500;
	margin: 24px 0 20px;
	text-wrap: balance;
}
h1 span {
	color: var(--wk-faint);
	display: block;
}
h1 s {
	text-decoration: none;
	position: relative;
	color: var(--wk-dim);
	white-space: nowrap;
}
h1 s::after {
	content: "";
	position: absolute;
	left: -2%;
	right: -2%;
	top: 54%;
	height: 0.09em;
	background: var(--wk-acc-ink);
	transform: rotate(-2.5deg);
}
.lede {
	color: var(--wk-dim);
	font-size: 16.5px;
	line-height: 1.55;
	max-width: 440px;
	margin: 0 0 28px;
	text-wrap: pretty;
}
.cta {
	display: flex;
	gap: 10px;
	flex-wrap: wrap;
}
.cta > * {
	height: 40px;
	display: inline-flex;
	align-items: center;
	font-size: 14px;
}
.cta .go {
	background: var(--wk-acc);
	color: var(--wk-on-acc);
	font-weight: 500;
	padding: 0 18px;
	transition: filter 0.15s;
}
.cta .go:hover {
	filter: brightness(1.08);
}
.cta code {
	font: 13px var(--vp-font-family-mono);
	border: 1px solid var(--wk-line);
	padding-left: 14px;
	gap: 8px;
	color: var(--wk-ink);
}
.cta code b {
	color: var(--wk-faint);
	font-weight: 400;
}
.cta code button {
	border-left: 1px solid var(--wk-line);
	height: 100%;
	width: 40px;
	margin-left: 6px;
	color: var(--wk-dim);
	font: 13px var(--vp-font-family-mono);
}
.cta code button:hover {
	color: var(--wk-acc-ink);
}
.runs {
	margin: 22px 0 0;
	font-size: 13px;
	color: var(--wk-faint);
}
.runs b {
	color: var(--wk-ink);
	font-weight: 400;
}
.art {
	min-width: 0;
	margin-right: -32px;
}
@media (max-width: 900px) {
	.top {
		grid-template-columns: 1fr;
		padding-top: 44px;
	}
	.art {
		margin: 12px -24px 0;
	}
}

/* ---------- demo window ---------- */
.win {
	border-top: 1px solid var(--wk-line);
	display: grid;
	grid-template-columns: 320px minmax(0, 1fr) minmax(0, 1fr);
}
.pane {
	border-left: 1px solid var(--wk-line);
	padding: 18px 20px 22px;
	min-width: 0;
}
.cap {
	display: flex;
	justify-content: space-between;
	gap: 12px;
	font: 10.5px var(--vp-font-family-mono);
	letter-spacing: 0.08em;
	color: var(--wk-faint);
	text-transform: uppercase;
	margin-bottom: 14px;
}
.form {
	padding: 18px 22px 22px 32px;
	min-height: 300px;
}
@media (max-width: 1000px) {
	.win {
		grid-template-columns: 280px minmax(0, 1fr);
	}
	.form {
		grid-row: span 2;
	}
	.pane + .pane {
		border-top: 1px solid var(--wk-line);
	}
}
@media (max-width: 640px) {
	.win {
		grid-template-columns: 1fr;
	}
	.form {
		padding-left: 24px;
		min-height: 0;
	}
	.pane {
		border-left: 0;
		border-top: 1px solid var(--wk-line);
		padding-left: 24px;
		padding-right: 24px;
	}
}

.enter {
	animation: wk-enter 0.3s cubic-bezier(0.2, 0.8, 0.2, 1);
}
@keyframes wk-enter {
	from {
		opacity: 0;
		transform: translateY(6px);
	}
}
.shake {
	animation: wk-shake 0.3s;
}
@keyframes wk-shake {
	25% {
		transform: translateX(-5px);
	}
	75% {
		transform: translateX(5px);
	}
}
.kicker {
	font: 10.5px var(--vp-font-family-mono);
	letter-spacing: 0.08em;
	text-transform: uppercase;
	color: var(--wk-faint);
}
.kicker b {
	color: var(--wk-acc-ink);
	font-weight: 400;
}
.title {
	font-size: 20px;
	line-height: 1.2;
	letter-spacing: -0.025em;
	font-weight: 500;
	margin: 14px 0 16px;
}
.field {
	display: block;
	margin-bottom: 12px;
}
.field > span {
	display: block;
	font-size: 12px;
	color: var(--wk-dim);
	margin-bottom: 6px;
}
.form input {
	width: 100%;
	height: 36px;
	border: 1px solid var(--wk-line);
	background: var(--wk-panel);
	color: var(--wk-ink);
	padding: 0 11px;
	font-size: 14px;
	outline: 0;
	border-radius: 0;
}
.form input::placeholder {
	color: var(--wk-faint);
}
.form input:focus {
	border-color: var(--wk-acc-ink);
}
.opts {
	display: flex;
}
.opt {
	flex: 1;
	height: 36px;
	border: 1px solid var(--wk-line);
	margin-left: -1px;
	color: var(--wk-dim);
	font-size: 13px;
	position: relative;
	transition: color 0.15s;
}
.opt:first-child {
	margin-left: 0;
}
.opt:hover {
	color: var(--wk-ink);
}
.opt[aria-pressed="true"] {
	color: var(--wk-ink);
	border-color: var(--wk-acc-ink);
	z-index: 1;
	background: color-mix(in srgb, var(--wk-acc) 12%, transparent);
}
.error {
	color: var(--wk-danger);
	font-size: 12.5px;
	line-height: 18px;
	min-height: 18px;
	margin-top: 8px;
}
.actions {
	display: flex;
	gap: 8px;
	margin-top: 6px;
}
.btn {
	height: 36px;
	padding: 0 14px;
	border: 1px solid var(--wk-line);
	color: var(--wk-ink);
	font-size: 13.5px;
	white-space: nowrap;
}
.btn:disabled {
	color: var(--wk-faint);
	cursor: default;
}
.btn.primary {
	flex: 1;
	border-color: var(--wk-acc);
	background: var(--wk-acc);
	color: var(--wk-on-acc);
	font-weight: 500;
}
.hint {
	font: 11.5px var(--vp-font-family-mono);
	opacity: 0.7;
	margin-left: 4px;
}
.summary {
	font: 12px/1.65 var(--vp-font-family-mono);
	color: var(--wk-acc-ink);
	margin: 0;
}
.form :is(button, input):focus-visible {
	outline: 2px solid var(--wk-acc-ink);
	outline-offset: 2px;
}

/* ---------- code panes ---------- */
.code {
	margin: 0;
	font: 12px/1.75 var(--vp-font-family-mono);
	color: var(--wk-code);
	overflow-x: auto;
}
.ln {
	display: block;
	padding: 0 10px;
	margin: 0 -10px;
	white-space: pre;
}
.ln.hot {
	background: color-mix(in srgb, var(--wk-acc) 14%, transparent);
	box-shadow: inset 2px 0 0 var(--wk-acc-ink);
	color: var(--wk-ink);
}
.code :deep(i) {
	font-style: normal;
}
.code :deep(.s) {
	color: var(--wk-ink);
}
.code :deep(.k) {
	color: var(--wk-dim);
}
.code :deep(.c) {
	color: var(--wk-faint);
}
.code.fw :deep(.c) {
	color: var(--wk-acc-ink);
}
.tabs {
	display: flex;
	margin: -4px 0 14px;
	border: 1px solid var(--wk-line);
	width: max-content;
	max-width: 100%;
}
.tabs button {
	border-left: 1px solid var(--wk-line);
	color: var(--wk-dim);
	font-size: 12.5px;
	padding: 5px 12px;
}
.tabs button:first-child {
	border-left: 0;
}
.tabs button[aria-pressed="true"] {
	background: var(--wk-ink);
	color: var(--wk-bg);
}
.tabs button:focus-visible {
	outline: 2px solid var(--wk-acc-ink);
	outline-offset: 2px;
}

/* ---------- ruler + history ---------- */
.ruler {
	border-top: 1px solid var(--wk-line);
	height: 12px;
	background:
		repeating-linear-gradient(
				90deg,
				var(--wk-line) 0 1px,
				transparent 1px 12px
			)
			32px 0 / auto 5px no-repeat,
		repeating-linear-gradient(
				90deg,
				var(--wk-line-2) 0 1px,
				transparent 1px 120px
			)
			32px 0 / auto 10px no-repeat;
}
.trail {
	display: flex;
	align-items: center;
	height: 40px;
	border-top: 1px solid var(--wk-line);
	font: 11.5px var(--vp-font-family-mono);
	overflow-x: auto;
	scrollbar-width: none;
}
.trail .lbl {
	color: var(--wk-faint);
	margin-right: 16px;
	letter-spacing: 0.08em;
	text-transform: uppercase;
}
.trail .r {
	padding: 0 10px;
	height: 100%;
	display: flex;
	align-items: center;
	gap: 8px;
	border-left: 1px solid var(--wk-line);
	color: var(--wk-dim);
	white-space: nowrap;
}
.trail .r i {
	font-style: normal;
	color: var(--wk-faint);
}
.trail .r.cur {
	background: var(--wk-acc);
	color: var(--wk-on-acc);
}
.trail .r.cur i {
	color: var(--wk-on-acc);
	opacity: 0.55;
}
.trail .r.ahead {
	color: var(--wk-faint);
	border-left-style: dashed;
}
.trail .src {
	margin-left: auto;
	padding-left: 16px;
	color: var(--wk-faint);
	white-space: nowrap;
}
@media (max-width: 640px) {
	.trail .lbl,
	.trail .src {
		display: none;
	}
}

/* ---------- statement ---------- */
.say {
	padding-top: 96px;
	padding-bottom: 72px;
	border-top: 1px solid var(--wk-line);
}
.say p {
	font-size: clamp(24px, 3vw, 38px);
	line-height: 1.18;
	letter-spacing: -0.035em;
	font-weight: 500;
	margin: 0;
	max-width: 980px;
	text-wrap: pretty;
}
.say p span {
	color: var(--wk-faint);
}

@media (prefers-reduced-motion: reduce) {
	.enter,
	.shake {
		animation: none;
	}
}
</style>
