import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

export default defineConfig({
	plugins: [react()],
	resolve: {
		alias: {
			"@wizardkit/core": resolve(__dirname, "../core/src/index.ts"),
			"@wizardkit/state": resolve(__dirname, "../state/src/index.ts"),
		},
	},
	test: {
		environment: "jsdom",
		include: ["tests/**/*.test.ts", "tests/**/*.test.tsx"],
		globals: true,
		// A CI runner with coverage on is several times slower than a local
		// run: an integration test that takes under a second here ran past the
		// default 5 s there.
		testTimeout: 30_000,
		coverage: {
			provider: "v8",
			reporter: ["text", "json", "html"],
			include: ["src/**/*.ts", "src/**/*.tsx"],
			exclude: ["src/**/*.test.ts", "src/**/*.test.tsx"],
			thresholds: {
				statements: 70,
				branches: 60,
				functions: 65,
				lines: 70,
			},
		},
	},
});
