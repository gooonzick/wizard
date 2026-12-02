import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
	resolve: {
		alias: {
			// Run against the core TypeScript SOURCES, not dist (same as the
			// binding packages), so a library change is visible without a rebuild.
			"@wizardkit/core": fileURLToPath(
				new URL("../../packages/core/src/index.ts", import.meta.url),
			),
		},
	},
	test: {
		// Headless by default. The DOM-driver test opts into jsdom with a
		// `@vitest-environment jsdom` docblock.
		environment: "node",
		include: ["tests/**/*.test.ts"],
		coverage: {
			provider: "v8",
			reporter: ["text", "json", "html"],
			include: ["src/**/*.ts"],
			exclude: ["src/types.ts"],
		},
	},
});
