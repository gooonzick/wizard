<script setup lang="ts">
// Content for one framework. All variants stay in the HTML (search engines and
// LLM crawlers see every one); CSS shows the one matching <html data-fw>.
defineProps<{ name: "react" | "vue" | "svelte" | "solid" }>();
</script>

<template>
	<div class="wk-fw" :data-fw="name"><slot /></div>
</template>
