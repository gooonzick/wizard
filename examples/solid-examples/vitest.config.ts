import solid from "vite-plugin-solid";
import { defineConfig } from "vitest/config";

// Binding tests for the example app: the scenario walkthroughs run through
// the app's ScenarioRunner in jsdom. `@wizardkit/*` resolves exactly as it
// does for the app itself: the built packages (`turbo run test` builds them
// first) and the TypeScript sources of `@wizardkit/example-scenarios`.
export default defineConfig({
	// `vite-plugin-solid` compiles the `.tsx` tests and, in test mode, already
	// selects Solid's browser + development build. Do NOT add `resolve.conditions`:
	// an explicit list would REPLACE Vite's default client conditions.
	plugins: [solid()],
	test: {
		environment: "jsdom",
		include: ["tests/**/*.test.{ts,tsx}"],
		globals: true,
		passWithNoTests: true,
		coverage: {
			provider: "v8",
			reporter: ["text"],
			include: ["src/**/*.{ts,tsx}"],
		},
	},
});
