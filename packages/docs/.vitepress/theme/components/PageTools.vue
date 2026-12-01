<script setup lang="ts">
import { useData, withBase } from "vitepress";
import { computed, ref } from "vue";

const { page } = useData();

// vitepress-plugin-llms emits a Markdown twin next to every page.
const markdownUrl = computed(() => withBase(`/${page.value.relativePath}`));

const state = ref<"idle" | "copied" | "failed">("idle");

async function fetchMarkdown(): Promise<string> {
	const response = await fetch(markdownUrl.value);
	if (!response.ok) throw new Error(`HTTP ${response.status}`);
	return response.text();
}

async function copyMarkdown() {
	try {
		if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
			// Hand the clipboard a promise: Safari only allows the write while the
			// click is still "active", which an awaited fetch would outlive.
			const blob = fetchMarkdown().then(
				(text) => new Blob([text], { type: "text/plain" }),
			);
			await navigator.clipboard.write([
				new ClipboardItem({ "text/plain": blob }),
			]);
		} else {
			await navigator.clipboard.writeText(await fetchMarkdown());
		}
		state.value = "copied";
	} catch {
		state.value = "failed";
	}
	setTimeout(() => {
		state.value = "idle";
	}, 1600);
}
</script>

<template>
	<div class="wk-page-tools">
		<button type="button" @click="copyMarkdown">
			{{
				state === "copied"
					? "Copied"
					: state === "failed"
						? "Could not copy"
						: "Copy page as Markdown"
			}}
		</button>
		<a :href="markdownUrl" target="_blank" rel="noopener">Open as Markdown</a>
		<a :href="withBase('/llms.txt')" target="_blank" rel="noopener">llms.txt</a>
	</div>
</template>

<style scoped>
.wk-page-tools {
	margin-top: 24px;
	padding-top: 18px;
	border-top: 1px solid var(--wk-line);
	display: grid;
	gap: 10px;
	justify-items: start;
	font-size: 13px;
}
.wk-page-tools :is(a, button) {
	color: var(--wk-dim);
	transition: color 0.15s;
}
.wk-page-tools :is(a, button):hover {
	color: var(--wk-ink);
}
</style>
