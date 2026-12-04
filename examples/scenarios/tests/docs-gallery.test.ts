import { describe, expect, it } from "vitest";
import {
	GENERATED_MARKER,
	generateGallery,
	REGENERATE_COMMAND,
} from "../scripts/docs-gallery/generate";
import { FEATURE_GROUPS, scenarios } from "../src";

// The Examples section of the documentation site (`packages/docs/examples`)
// is generated from the registry and committed. This test builds it again in
// memory and fails while the committed files differ: a scenario was added,
// renamed or removed, a step, a transition, a feature or a walkthrough title
// changed, and nobody ran the generator.

// The package compiles without Node types, as the example apps do, so the
// committed files are read with Vite's glob import instead of `node:fs`.
declare global {
	interface ImportMeta {
		glob: (
			pattern: string,
			options: { query: "?raw"; import: "default"; eager: true },
		) => Record<string, string>;
	}
}

/** The committed files, by their path relative to `packages/docs`. */
const committed = new Map(
	Object.entries({
		...import.meta.glob("../../../packages/docs/examples/*.md", {
			query: "?raw",
			import: "default",
			eager: true,
		}),
		...import.meta.glob("../../../packages/docs/.vitepress/examples-*.ts", {
			query: "?raw",
			import: "default",
			eager: true,
		}),
	}).map(([path, content]) => [
		path.replace(/^.*\/packages\/docs\//, ""),
		content,
	]),
);

const gallery = generateGallery();
const generated = new Map(
	gallery.files.map((file) => [file.path, file.content]),
);

const HOW_TO_FIX = `The Examples section of the docs is out of date. Run \`${REGENERATE_COMMAND}\` and commit packages/docs.`;

describe("docs gallery", () => {
	it("has a page for every scenario, the overview and the sidebar", () => {
		expect([...generated.keys()].sort()).toEqual(
			[
				".vitepress/examples-sidebar.ts",
				"examples/index.md",
				...scenarios.map((scenario) => `examples/${scenario.id}.md`),
			].sort(),
		);
	});

	it("marks every file as generated", () => {
		for (const [path, content] of generated) {
			expect(content, path).toContain(GENERATED_MARKER);
			expect(content, path).toContain(REGENERATE_COMMAND);
		}
	});

	it("generates the same files every time", () => {
		expect(generateGallery()).toEqual(gallery);
	});

	it("the committed files are what the registry generates", () => {
		const missing = [...generated.keys()].filter(
			(path) => !committed.has(path),
		);
		const outdated = [...generated].flatMap(([path, content]) => {
			const found = committed.get(path);
			if (found === undefined || found === content) {
				return [];
			}
			const [now, then] = [content.split("\n"), found.split("\n")];
			const index = now.findIndex((text, at) => text !== then[at]);
			const line = index === -1 ? now.length : index + 1;
			return [`${path} (first difference on line ${line})`];
		});
		// A page of a scenario that is gone: generated once, generated no more.
		const stale = [...committed.keys()].filter(
			(path) =>
				!generated.has(path) &&
				(committed.get(path) ?? "").includes(GENERATED_MARKER),
		);

		expect({ missing, outdated, stale }, HOW_TO_FIX).toEqual({
			missing: [],
			outdated: [],
			stale: [],
		});
	});

	it("keeps the internal notes of the catalog off the pages", () => {
		for (const [path, content] of generated) {
			expect(content, path).not.toMatch(/FINDING-\d|knownIssue|known issue/i);
		}
		// A page imports its definition file as it is: the generator warns
		// about a file that points into the findings log.
		expect(gallery.warnings).toEqual([]);
	});

	it("indexes the features under the headings of the vocabulary", () => {
		const index = generated.get("examples/index.md") ?? "";
		for (const group of Object.keys(FEATURE_GROUPS)) {
			expect(index, group).toContain(`### ${group}`);
		}
		// One spelling per feature: a row per name of the vocabulary in use.
		for (const feature of new Set(
			scenarios.flatMap((scenario) => scenario.features),
		)) {
			expect(index.split(`| \`${feature}\` |`).length - 1, feature).toBe(1);
		}
	});
});
