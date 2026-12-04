import { describe, expect, it } from "vitest";
import {
	type DedicatedTest,
	defineScenario,
	type Feature,
	type FieldName,
	type FieldSpec,
	type ScenarioCreateOptions,
	type ScenarioFixture,
	type Walkthrough,
	type WalkthroughStep,
} from "../src";

// The compiler is the test here: every `@ts-expect-error` below must stay an
// error, or `pnpm typecheck` fails. The contract promises scenario authors
// these checks.

type ProfileData = {
	name: string;
	plan: "" | "free" | "pro";
	seats: number | null;
	newsletter: boolean;
	// Properties a control could not write to without breaking their type.
	size: "s" | "m";
	guests: number;
};

interface ProfileOptions extends ScenarioCreateOptions {
	failSave?: boolean;
}

interface ProfileFixture extends ScenarioFixture {
	saved: ProfileData[];
}

describe("authoring types", () => {
	it("ties a field kind to the type of its data property", () => {
		const fields: FieldSpec<ProfileData>[] = [
			{ kind: "text", name: "name", label: "Name" },
			{
				kind: "select",
				name: "plan",
				label: "Plan",
				options: [{ value: "free", label: "Free" }],
			},
			{ kind: "number", name: "seats", label: "Seats" },
			{ kind: "checkbox", name: "newsletter", label: "Newsletter" },
			// @ts-expect-error a number control cannot write to a string property
			{ kind: "number", name: "name", label: "Name" },
			// @ts-expect-error a text control cannot write to a boolean property
			{ kind: "text", name: "newsletter", label: "Newsletter" },
			// @ts-expect-error a checkbox cannot write to a number property
			{ kind: "checkbox", name: "seats", label: "Seats" },
			// @ts-expect-error not a property of the data
			{ kind: "text", name: "surname", label: "Surname" },
			// @ts-expect-error a select needs options
			{ kind: "select", name: "plan", label: "Plan" },
		];

		expect(fields).toHaveLength(9);
	});

	it("refuses a control that would write a value the property cannot hold", () => {
		const fields: FieldSpec<ProfileData>[] = [
			// @ts-expect-error an emptied number input writes null: number | null only
			{ kind: "number", name: "guests", label: "Guests" },
			// @ts-expect-error the placeholder of a select writes "": the type needs it
			{ kind: "select", name: "size", label: "Size", options: [] },
			// @ts-expect-error a text input writes any string, not one of two
			{ kind: "text", name: "size", label: "Size" },
			// A radio group cannot be cleared, so it needs no "" in the type.
			{ kind: "radio", name: "size", label: "Size", options: [] },
			{ kind: "radio", name: "plan", label: "Plan", options: [] },
		];

		expect(fields).toHaveLength(5);
	});

	it("takes options as a list or as a function of the data", () => {
		const field: FieldSpec<ProfileData> = {
			kind: "radio",
			name: "size",
			label: "Size",
			// The context of the scenario instance comes second.
			options: (data, context) =>
				data.plan === "pro" || context.debug === true
					? [
							{ value: "s", label: "S" },
							{ value: "m", label: "M" },
						]
					: [{ value: "s", label: "S" }],
		};

		expect(field.kind).toBe("radio");
	});

	it("types visibleWhen with the scenario data", () => {
		const field: FieldSpec<ProfileData> = {
			kind: "number",
			name: "seats",
			label: "Seats",
			visibleWhen: (data) => data.plan === "pro",
		};

		expect(
			field.visibleWhen?.({
				name: "",
				plan: "pro",
				seats: 1,
				newsletter: false,
				size: "s",
				guests: 0,
			}),
		).toBe(true);
	});

	it("narrows field names by value type", () => {
		const text: FieldName<ProfileData, string>[] = ["name", "plan", "size"];
		const any: FieldName<ProfileData>[] = [
			"name",
			"plan",
			"seats",
			"newsletter",
			"size",
			"guests",
		];
		// @ts-expect-error seats is not a string property
		const wrong: FieldName<ProfileData, string> = "seats";

		expect([text.length, any.length, wrong]).toEqual([3, 6, "seats"]);
	});

	it("checks walkthrough steps against the data and the action", () => {
		const steps: WalkthroughStep<ProfileData>[] = [
			{ do: "fill", data: { name: "Ada", seats: null } },
			{ do: "next", refused: true, expect: { errors: ["plan"] } },
			{ do: "goTo", step: "review", options: { skipValidation: true } },
			{ expect: { data: { plan: "pro" }, visibleFields: ["name", "seats"] } },
			// @ts-expect-error seats is a number
			{ do: "fill", data: { seats: "3" } },
			// @ts-expect-error not a property of the data
			{ do: "fill", data: { surname: "Lovelace" } },
			// @ts-expect-error fill takes data
			{ do: "fill" },
			// @ts-expect-error reset cannot be refused
			{ do: "reset", refused: true },
			// @ts-expect-error unknown action
			{ do: "jump" },
			// @ts-expect-error not a field of the data
			{ expect: { visibleFields: ["surname"] } },
			// @ts-expect-error not a step status
			{ expect: { statuses: { review: "done" } } },
		];

		expect(steps).toHaveLength(11);
	});

	it("keeps the ending of an action where the action ends", () => {
		const steps: WalkthroughStep<ProfileData>[] = [
			{ do: "next", pending: "save" },
			{ do: "await", pending: "save", dropped: true },
			{
				do: "cancel",
				pending: "leave",
				expect: { busy: ["leave", "onCancel"] },
			},
			{ do: "validate", pending: "check" },
			{ do: "validateAll", updateStatuses: true },
			{ do: "preload", step: "review" },
			{ do: "reset", to: "template" },
			{ do: "release", gate: "save" },
			{ do: "remount" },
			// @ts-expect-error a pending action has not ended: the await step says how
			{ do: "next", pending: "save", refused: true },
			// @ts-expect-error refused and dropped are two different endings
			{ do: "next", refused: true, dropped: true },
			// @ts-expect-error reset is synchronous: it cannot be left pending
			{ do: "reset", pending: "restart" },
			// @ts-expect-error await needs the name of the pending action
			{ do: "await" },
			// @ts-expect-error a gate is released by name
			{ do: "release" },
		];

		expect(steps).toHaveLength(14);
	});

	it("types the observations of a step", () => {
		const steps: WalkthroughStep<ProfileData>[] = [
			{
				expect: {
					options: { plan: ["free", "pro"] },
					summary: { valid: false, firstInvalidStepId: "review" },
					loading: { isNavigating: true },
					navigation: { isLastStep: false, availableSteps: ["review"] },
					fixture: { saved: [] },
					busy: ["validate:review"],
					isBusy: true,
					isLoadingStep: false,
					isValid: false,
				},
				knownIssue: {
					finding: "FINDING-0: example",
					environments: ["dom"],
					observed: { "loading.isNavigating": false },
				},
			},
			// @ts-expect-error seats is not a field with options
			{ expect: { options: { seats: ["1"] } } },
			// @ts-expect-error not a loading flag
			{ expect: { loading: { isBusy: true } } },
			// @ts-expect-error a marker names the finding and the mismatch
			{ expect: { step: "review" }, knownIssue: "FINDING-0: example" },
			{
				expect: { step: "review" },
				// Several markers, each for the runners it names.
				knownIssue: [
					{
						finding: "FINDING-0: example",
						environments: ["machine"],
						observed: { events: [] },
					},
					{
						finding: "FINDING-0: example",
						runners: ["bindings"],
						observed: { "loading.isNavigating": false },
					},
					{
						finding: "FINDING-0: example",
						runners: ["react-strict"],
						observed: { step: "start" },
						stops: true,
					},
				],
			},
			{
				expect: { step: "review" },
				// @ts-expect-error "angular" is not a runner
				knownIssue: {
					finding: "FINDING-0: example",
					runners: ["angular"],
					observed: { step: "start" },
				},
			},
		];

		expect(steps).toHaveLength(6);
	});

	it("types walkthrough options with the scenario's own options", () => {
		const walkthrough: Walkthrough<ProfileData, ProfileOptions> = {
			id: "save-fails",
			title: "Saving fails",
			options: { failSave: true, latencyMs: 0, hold: ["save"] },
			environments: ["machine"],
			steps: [],
		};
		const wrong: Walkthrough<ProfileData, ProfileOptions> = {
			id: "typo",
			title: "Typo",
			// @ts-expect-error not an option of this scenario
			options: { failSaves: true },
			steps: [],
		};

		expect([walkthrough.id, wrong.id]).toEqual(["save-fails", "typo"]);
	});

	it("types create() with the scenario's own options and fixture", () => {
		const initialData: ProfileData = {
			name: "",
			plan: "",
			seats: null,
			newsletter: false,
			size: "s",
			guests: 0,
		};
		const createFixture = (): ProfileFixture => ({ saved: [] });

		const scenario = defineScenario<
			ProfileData,
			ProfileOptions,
			ProfileFixture
		>({
			id: "profile",
			group: "basic",
			title: "Profile",
			summary: "Types only.",
			features: ["WizardBuilder.onComplete", "WizardMachine.watchField"],
			createFixture,
			create: (options, fixture = createFixture()) => ({
				definition: {
					id: "profile",
					initialStepId: "review",
					steps: { review: { id: "review" } },
					onComplete: (data) => {
						if (!options?.failSave) {
							fixture.saved.push(data);
						}
					},
				},
				initialData,
				resets: { template: { ...initialData, name: "Ada" } },
				derive: (data, changedFields) =>
					changedFields.includes("seats")
						? { guests: data.seats ?? 0 }
						: undefined,
			}),
			fields: {},
			walkthroughs: [],
			dedicatedTests: [
				{
					features: ["WizardMachine.watchField"],
					file: "scenarios/tests/profile.test.ts",
					why: "watchField is not part of a binding",
				},
			],
		});

		expect(scenario.id).toBe("profile");
	});

	it("takes features from the vocabulary only", () => {
		const features: Feature[] = [
			"createWizard",
			"StepBuilder.nextWhen",
			"WizardMachine.validate",
			"async validator",
		];
		// The bare word, a spelling of an author's own, a misspelling.
		// @ts-expect-error not in the vocabulary
		features.push("validate");
		// @ts-expect-error not in the vocabulary
		features.push("nextResolver (async)");
		// @ts-expect-error not in the vocabulary
		features.push("StepBuilder.nextWhne");
		const dedicated: DedicatedTest = {
			// @ts-expect-error not in the vocabulary
			features: ["watchField"],
			file: "scenarios/tests/profile.test.ts",
			why: "watchField is not part of a binding",
		};

		expect(features).toHaveLength(7);
		expect(dedicated.features).toHaveLength(1);
	});
});
