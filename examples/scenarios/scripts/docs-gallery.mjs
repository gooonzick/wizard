// Writes the Examples section of the documentation site from the scenario
// registry:
//
//   pnpm --filter @wizardkit/example-scenarios docs:gallery
//   pnpm --filter @wizardkit/example-scenarios docs:gallery --check
//
// The pages are built by `scripts/docs-gallery/generate.ts`. That module is
// TypeScript and imports the scenarios, so it is loaded through a Vite server
// with the configuration the tests use (`vitest.config.ts`: `@wizardkit/core`
// resolves to its sources, nothing has to be built first). `vitest` is the
// only dependency.
//
// `--check` writes nothing and exits with 1 when a file would change, which
// is what `tests/docs-gallery.test.ts` checks as well.

import {
	existsSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createViteServer } from "vitest/node";

const packageDir = fileURLToPath(new URL("..", import.meta.url));
const repoDir = join(packageDir, "../..");
const docsDir = join(repoDir, "packages/docs");
const check = process.argv.includes("--check");

async function loadGenerator() {
	const server = await createViteServer({
		root: packageDir,
		configFile: join(packageDir, "vitest.config.ts"),
		logLevel: "error",
		appType: "custom",
		server: { middlewareMode: true, ws: false, hmr: false, watch: null },
		optimizeDeps: { noDiscovery: true, include: [] },
	});
	try {
		const generator = await server.ssrLoadModule(
			"/scripts/docs-gallery/generate.ts",
		);
		return { gallery: generator.generateGallery(), generator };
	} finally {
		await server.close();
	}
}

/** Generated pages of scenarios that are no longer in the registry. */
function stalePages(expected, marker) {
	const dir = join(docsDir, "examples");
	if (!existsSync(dir)) {
		return [];
	}
	return readdirSync(dir)
		.filter((name) => name.endsWith(".md"))
		.map((name) => `examples/${name}`)
		.filter(
			(path) =>
				!expected.has(path) &&
				readFileSync(join(docsDir, path), "utf8").includes(marker),
		);
}

const { gallery, generator } = await loadGenerator();
const expected = new Map(
	gallery.files.map((file) => [file.path, file.content]),
);
const shown = (path) => relative(repoDir, join(docsDir, path));

const changed = [...expected].filter(([path, content]) => {
	const file = join(docsDir, path);
	return !existsSync(file) || readFileSync(file, "utf8") !== content;
});
const stale = stalePages(expected, generator.GENERATED_MARKER);

for (const warning of gallery.warnings) {
	console.warn(`warning: ${warning}`);
}

if (check) {
	for (const [path] of changed) {
		console.error(`out of date: ${shown(path)}`);
	}
	for (const path of stale) {
		console.error(`no longer generated: ${shown(path)}`);
	}
	if (changed.length + stale.length > 0) {
		console.error(`Run \`${generator.REGENERATE_COMMAND}\`.`);
		process.exit(1);
	}
	console.log(`${expected.size} generated files are up to date.`);
} else {
	for (const [path, content] of changed) {
		const file = join(docsDir, path);
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, content);
		console.log(`wrote ${shown(path)}`);
	}
	for (const path of stale) {
		rmSync(join(docsDir, path));
		console.log(`removed ${shown(path)}`);
	}
	console.log(
		`${expected.size} generated files, ${changed.length} written, ${stale.length} removed.`,
	);
}
