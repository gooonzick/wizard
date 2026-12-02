import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import { defineConfig } from "vitest/config";

// Binding tests for the example app: the scenario walkthroughs run through
// the app's ScenarioRunner in jsdom. `@wizardkit/*` resolves exactly as it
// does for the app itself: the built packages (`turbo run test` builds them
// first) and the TypeScript sources of `@wizardkit/example-scenarios`.
export default defineConfig({
	plugins: [react(), tsconfigPaths()],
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
