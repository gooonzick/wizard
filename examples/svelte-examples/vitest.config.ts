import { svelte } from "@sveltejs/vite-plugin-svelte";
import { svelteTesting } from "@testing-library/svelte/vite";
import { defineConfig } from "vitest/config";

// Binding tests for the example app: the scenario walkthroughs run through
// the app's ScenarioRunner in jsdom. `@wizardkit/*` resolves exactly as it
// does for the app itself: the built packages (`turbo run test` builds them
// first) and the TypeScript sources of `@wizardkit/example-scenarios`.
export default defineConfig({
	plugins: [svelte(), svelteTesting()],
	resolve: {
		// Svelte 5 resolves its SSR build under node conditions, which makes
		// `mount()` throw `lifecycle_function_unavailable` in jsdom. Force browser.
		conditions: ["browser"],
	},
	test: {
		environment: "jsdom",
		include: ["tests/**/*.test.ts"],
		globals: true,
		passWithNoTests: true,
		// The walkthroughs are slow on a CI runner with coverage on: a test
		// that takes a second locally took up to 21 s there, past the
		// default 5 s.
		testTimeout: 60_000,
		coverage: {
			provider: "v8",
			reporter: ["text"],
			include: ["src/**/*.{ts,svelte}"],
		},
	},
});
