import { describe, expect, it } from "vitest";
import {
	type AnyScenario,
	FEATURE_GROUPS,
	FEATURES,
	type Feature,
	scenarios,
} from "../src";
import {
	type FeatureEvidence,
	featureProblems,
	withoutComments,
} from "./fixtures/feature-evidence";

// The vocabulary of `Scenario.features` (`src/features.ts`) and whether
// every scenario lists what it uses and shows what it lists. The compiler
// refuses a name that is not in the vocabulary (`authoring-types.test.ts`);
// this file checks the lists against the scenarios themselves.

// The package compiles without Node types, as the example apps do, so the
// sources are read with Vite's glob import. Typed in `walkthroughs.test.ts`.
const read = (pattern: Record<string, string>): Map<string, string> =>
	new Map(
		Object.entries(pattern).map(([path, source]) => [
			// Relative to `examples/`, as `DedicatedTest.file` is.
			path.replace(/^\.\//, "scenarios/tests/").replace(/^(\.\.\/)+/, ""),
			withoutCatalogText(withoutComments(source)),
		]),
	);
/**
 * A source without what a catalog entry says about itself: the lists of
 * features and the prose of `title`, `summary` and `why`. A feature is not
 * shown by being listed.
 */
function withoutCatalogText(source: string): string {
	return source
		.replace(/\bfeatures:\s*\[[^\]]*\]/g, "features: []")
		.replace(/\b(title|summary|why):\s*"(?:[^"\\]|\\.)*"/g, '$1: ""');
}

const scenarioSources = read(
	import.meta.glob("../src/scenarios/*/*/*.ts", {
		query: "?raw",
		import: "default",
		eager: true,
	}),
);
const testSources = read(
	import.meta.glob("../../*/tests/**/*.test.{ts,tsx}", {
		query: "?raw",
		import: "default",
		eager: true,
	}),
);

function evidenceOf(scenario: AnyScenario): FeatureEvidence {
	// The glob is relative to this file, so the paths start at `src/`.
	const folder = `src/scenarios/${scenario.group}/${scenario.id}/`;
	const files = new Set(
		(scenario.dedicatedTests ?? []).map((dedicated) => dedicated.file),
	);
	return {
		code: [...scenarioSources]
			.filter(([path]) => path.startsWith(folder))
			.map(([, source]) => source)
			.join("\n"),
		tests: [...testSources]
			.filter(([path]) => files.has(path))
			.map(([, source]) => source)
			.join("\n"),
		steps: scenario.walkthroughs.flatMap((walkthrough) => walkthrough.steps),
	};
}

describe("the feature vocabulary", () => {
	it("names every feature once", () => {
		expect(new Set(FEATURES).size).toBe(FEATURES.length);
		expect(FEATURES).toHaveLength(
			Object.values(FEATURE_GROUPS).reduce(
				(count, group) => count + group.length,
				0,
			),
		);
	});

	it("names a member with its owner, never by the bare word", () => {
		// An export of the library, `Owner.member`, or a phrase of the last
		// group. A bare lower-case word outside that group would be a member
		// without its owner: `validate`, `version`, `lazy`.
		const exported = /^[A-Za-z]+$/;
		const member = /^[A-Za-z]+\.[A-Za-z]+$/;
		for (const [group, features] of Object.entries(FEATURE_GROUPS)) {
			for (const feature of features) {
				if (group === "Behaviours") {
					continue;
				}
				expect(exported.test(feature) || member.test(feature), feature).toBe(
					true,
				);
			}
		}
		for (const bare of ["validate", "version", "lazy", "sequence", "reset"]) {
			expect(FEATURES).not.toContain(bare);
		}
	});

	it("has no feature that no scenario lists", () => {
		const listed = new Set(scenarios.flatMap((scenario) => scenario.features));
		expect(FEATURES.filter((feature) => !listed.has(feature))).toEqual([]);
	});

	it("finds the sources of every scenario", () => {
		for (const scenario of scenarios) {
			expect(evidenceOf(scenario).code.length, scenario.id).toBeGreaterThan(0);
			if (scenario.dedicatedTests?.length) {
				expect(evidenceOf(scenario).tests.length, scenario.id).toBeGreaterThan(
					0,
				);
			}
		}
	});

	it("tells a scenario that lists too little, too much or out of order", () => {
		const evidence: FeatureEvidence = {
			code: 'createWizard("x").step("a", (step) => step.nextWhen([]).required("name"))',
			tests: "",
			steps: [{ do: "previous" }, { do: "goTo", step: "a" }],
		};
		const listed: Feature[] = [
			"StepBuilder.nextWhen",
			"createWizard",
			"StepBuilder.lazy",
			"WizardMachine.goTo",
			"WizardState.progress",
			"early exit",
			"early exit",
		];

		expect(featureProblems(listed, FEATURES, evidence)).toEqual([
			'lists "StepBuilder.lazy" and does not show it',
			'uses "StepBuilder.required" and does not list it',
			'uses "WizardMachine.goPrevious" and does not list it',
			'lists "WizardState.progress" and does not show it',
			"lists a feature twice",
			'is not in the order of the vocabulary: expected ["createWizard","StepBuilder.lazy","StepBuilder.nextWhen","WizardMachine.goTo","WizardState.progress","early exit"]',
		]);
		// Comments are no evidence.
		expect(withoutComments("a(); // createWizard\n/* lazy */ b();")).toBe(
			"a(); \n b();",
		);
	});
});

describe.each(
	scenarios.map((scenario) => [scenario.id, scenario] as const),
)("features of %s", (_id, scenario) => {
	it("lists every feature it uses, and shows every feature it lists", () => {
		expect(
			featureProblems(scenario.features, FEATURES, evidenceOf(scenario)),
		).toEqual([]);
	});
});
