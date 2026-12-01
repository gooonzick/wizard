<script setup lang="ts">
import DefaultTheme from "vitepress/theme";
import FrameworkSwitch from "./components/FrameworkSwitch.vue";
import GuideRoute from "./components/GuideRoute.vue";
import PageTools from "./components/PageTools.vue";

const { Layout } = DefaultTheme;
</script>

<template>
	<Layout>
		<template #sidebar-nav-before>
			<FrameworkSwitch class="wk-sidebar-fw" label="Framework" />
		</template>
		<template #doc-before>
			<GuideRoute />
		</template>
		<template #aside-outline-after>
			<PageTools />
		</template>
	</Layout>
</template>
