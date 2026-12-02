import { fileURLToPath, URL } from "node:url";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

// Binding tests for the example app: the scenario walkthroughs run through
// the app's ScenarioRunner in jsdom. `@wizardkit/*` resolves exactly as it
// does for the app itself: the built packages (`turbo run test` builds them
// first) and the TypeScript sources of `@wizardkit/example-scenarios`.
export default defineConfig({
	plugins: [vue()],
	resolve: {
		alias: {
			"@": fileURLToPath(new URL("./src", import.meta.url)),
		},
	},
	test: {
		environment: "jsdom",
		include: ["tests/**/*.test.ts"],
		globals: true,
		passWithNoTests: true,
		coverage: {
			provider: "v8",
			reporter: ["text"],
			include: ["src/**/*.{ts,vue}"],
		},
	},
});
