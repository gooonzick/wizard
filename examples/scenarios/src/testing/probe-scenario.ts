import {
	createWizard,
	type WizardDefinition,
	type WizardPlugin,
} from "@wizardkit/core";
import { defineScenario } from "../define-scenario";
import { type WalkthroughCase, walkthroughCases } from "../registry";
import type {
	Environment,
	FieldName,
	KnownIssue,
	Scenario,
	Walkthrough,
} from "../types";
import { asyncProbeScenario, lateEntryError } from "./probe-async-scenario";

// A test fixture, not a catalog entry: it is not in the registry and no
// Scenarios view lists it. It covers what a runner must get right and the
// catalog may not exercise at a given moment:
//
// - every kind of control, starting with a value (controls show the data on
//   mount, not only after typing);
// - controls that follow the data when it changes under them (`reset()`) and
//   when their step is entered again;
// - a `visibleWhen` field;
// - `plugins` reaching the binding: a plugin vetoes every move;
// - a cancel handler that throws.
//
// `probe-async-scenario.ts` is its counterpart for everything that takes
// time: gates, overlapping actions, lazy steps, a remount.

type ProbeData = {
	name: string;
	email: string;
	password: string;
	day: string;
	note: string;
	plan: string;
	size: string;
	amount: number | null;
	/** While true, the plugin vetoes every move. */
	hold: boolean;
	holdReason: string;
};

const initialData: ProbeData = {
	name: "Ada",
	email: "ada@example.com",
	password: "secret",
	day: "2026-12-02",
	note: "Ring twice.\nThen knock.",
	plan: "pro",
	size: "m",
	amount: 3,
	hold: true,
	holdReason: "Waiting for approval",
};

/** Message of the cancel handler, which always throws. */
const CANCEL_ERROR = "The draft could not be discarded";

function createProbeDefinition(): WizardDefinition<ProbeData> {
	return createWizard<ProbeData>("runner-probe")
		.step("form", (step) => step.title("Form").next("summary"))
		.step("summary", (step) => step.title("Summary"))
		.onCancel(() => {
			throw new Error(CANCEL_ERROR);
		})
		.build();
}

/**
 * Vetoes every move while the "hold" box is ticked. A veto is silent: the
 * navigation settles without an error and the wizard stays where it was.
 */
function createHoldPlugin(): WizardPlugin<ProbeData> {
	return {
		name: "probe-hold",
		beforeTransition: (event) => (event.data.hold ? false : undefined),
	};
}

const fields: Scenario<ProbeData>["fields"] = {
	form: [
		{ kind: "text", name: "name", label: "Name" },
		{ kind: "email", name: "email", label: "Email" },
		{ kind: "password", name: "password", label: "Password" },
		{ kind: "date", name: "day", label: "Day" },
		{ kind: "textarea", name: "note", label: "Note" },
		{
			kind: "select",
			name: "plan",
			label: "Plan",
			options: [
				{ value: "free", label: "Free" },
				{ value: "pro", label: "Pro" },
			],
		},
		{
			kind: "radio",
			name: "size",
			label: "Size",
			options: [
				{ value: "s", label: "S" },
				{ value: "m", label: "M" },
				{ value: "l", label: "L" },
			],
		},
		{ kind: "number", name: "amount", label: "Amount" },
		{ kind: "checkbox", name: "hold", label: "Hold the wizard on this step" },
		{
			kind: "text",
			name: "holdReason",
			label: "Reason for the hold",
			visibleWhen: (data) => data.hold,
		},
	],
};

const heldFields: FieldName<ProbeData>[] = [
	"name",
	"email",
	"password",
	"day",
	"note",
	"plan",
	"size",
	"amount",
	"hold",
	"holdReason",
];
const releasedFields = heldFields.filter((name) => name !== "holdReason");

// Every control gets another value. `holdReason` comes before `hold`: it is
// hidden as soon as the box is unticked.
const changedData: ProbeData = {
	name: "Grace",
	email: "grace@example.com",
	password: "hunter2",
	day: "2027-01-15",
	note: "Leave it at the door.",
	plan: "free",
	size: "l",
	amount: 12.5,
	holdReason: "Budget freeze",
	hold: false,
};

// What a control holds when it is emptied. A radio group cannot be.
const clearedData = {
	name: "",
	note: "",
	plan: "",
	amount: null,
} satisfies Partial<ProbeData>;

const controlsFollowData: Walkthrough<ProbeData> = {
	id: "controls-follow-data",
	title:
		"Controls show the data on mount, after typing, on return and after a reset",
	steps: [
		// On mount: the initial data, not empty controls.
		{
			expect: {
				step: "form",
				isLastStep: false,
				data: initialData,
				visibleFields: heldFields,
			},
		},
		{
			do: "fill",
			data: changedData,
			// Hidden, not cleared: the reason stays in the data.
			expect: { data: changedData, visibleFields: releasedFields },
		},
		{ do: "fill", data: clearedData, expect: { data: clearedData } },
		{
			do: "next",
			expect: { step: "summary", isLastStep: true, visibleFields: [] },
		},
		// Back on the step: its controls are created again.
		{
			do: "previous",
			expect: {
				step: "form",
				data: { ...changedData, ...clearedData },
				visibleFields: releasedFields,
			},
		},
		// The data changes under controls that stay mounted.
		{
			do: "reset",
			expect: { step: "form", data: initialData, visibleFields: heldFields },
		},
	],
};

// FINDING-2. A veto drops the move: `WizardMachine` resolves, as the plugin
// guide says, and a binding promises `false` for a move that was not made.
// The bindings resolve `true`. The marker names that one mismatch; when the
// bindings are fixed, removing it is the whole change.
const vetoReportedAsMoved: KnownIssue = {
	finding:
		"FINDING-2: a binding's navigation resolves true after a plugin veto",
	environments: ["dom"],
	observed: { result: "ok" },
};

const pluginVeto: Walkthrough<ProbeData> = {
	id: "plugin-veto",
	title: "A plugin of the scenario vetoes every move while the box is ticked",
	steps: [
		// Without the plugin both moves would go through. A veto is a silent
		// cancel: no banner, no validation error, and the wizard stays.
		{
			do: "next",
			dropped: true,
			expect: {
				step: "form",
				banner: null,
				errors: [],
				statuses: { form: "active", summary: "pristine" },
				history: ["form"],
			},
			knownIssue: vetoReportedAsMoved,
		},
		{
			do: "goTo",
			step: "summary",
			options: { skipValidation: true, skipGuards: true, skipLifecycle: true },
			dropped: true,
			expect: { step: "form", banner: null, history: ["form"] },
			knownIssue: vetoReportedAsMoved,
		},
		{
			do: "fill",
			data: { hold: false },
			expect: { visibleFields: releasedFields },
		},
		{
			do: "next",
			expect: { step: "summary", statuses: { form: "completed" } },
		},
		{
			do: "next",
			expect: { completed: true, progress: 100 },
		},
	],
};

const cancelRefused: Walkthrough<ProbeData> = {
	id: "cancel-refused",
	title:
		"A cancel handler that throws: the error is shown, the wizard is reset",
	steps: [
		{ do: "fill", data: { name: "Grace", hold: false } },
		{ do: "next", expect: { step: "summary", banner: null } },
		{
			// cancel() rejects after it has reported the error and reset the wizard.
			do: "cancel",
			refused: true,
			expect: {
				step: "form",
				banner: CANCEL_ERROR,
				data: initialData,
				visibleFields: heldFields,
			},
		},
		// The next click clears the banner, and the wizard works as before.
		{ do: "reset", expect: { step: "form", banner: null, data: initialData } },
		{ do: "fill", data: { hold: false } },
		{ do: "next", expect: { step: "summary", banner: null } },
	],
};

/**
 * The runner probe: a scenario that exists only to test runners and drivers.
 * Run its walkthroughs next to the catalog's in every runner test:
 *
 *     it.each([...walkthroughCases("dom"), ...probeCases("dom")])("$name", …)
 */
export const probeScenario = defineScenario<ProbeData>({
	id: "runner-probe",
	group: "basic",
	title: "Runner probe",
	summary:
		"Test fixture: every kind of control with a value, a plugin that vetoes and a cancel handler that throws.",
	features: [
		"WizardBuilder.onCancel",
		"WizardMachine.reset",
		"WizardPlugin",
		"WizardPlugin.beforeTransition",
	],
	create: () => ({
		definition: createProbeDefinition(),
		initialData: { ...initialData },
		plugins: [createHoldPlugin()],
	}),
	fields,
	walkthroughs: [controlsFollowData, pluginVeto, cancelRefused],
});

/**
 * Both probes: `probeScenario` for the controls, `asyncProbeScenario` for
 * everything that takes time.
 */
export const probeScenarios = [probeScenario, asyncProbeScenario];

/**
 * The walkthroughs of both probes that can run in `environment`, in the
 * shape of `walkthroughCases()`.
 */
export function probeCases(environment: Environment): WalkthroughCase[] {
	return walkthroughCases(environment, probeScenarios);
}

/** A probe walkthrough that must fail, with the problems it must report. */
export interface ProbeFailureCase extends WalkthroughCase {
	/** `result.failure.problems` of `runWalkthrough()`, exactly. */
	problems: string[];
}

/**
 * The other half of the probes: walkthroughs that are wrong about the wizard
 * and must fail in every environment. They hold a runner to what makes a
 * passing walkthrough mean something, which no passing walkthrough can show:
 *
 *     it.each(probeFailureCases("dom"))("$name", async ({ scenario, walkthrough, problems }) => {
 *       const result = await runWalkthrough(scenario, walkthrough, connect);
 *       expect(result.failure?.problems).toEqual(problems);
 *     });
 */
export function probeFailureCases(
	_environment: Environment,
): ProbeFailureCase[] {
	const { problems, ...walkthrough } = lateEntryError;
	return [
		{
			name: `${asyncProbeScenario.id} / ${walkthrough.id}`,
			scenario: asyncProbeScenario,
			walkthrough: walkthrough as WalkthroughCase["walkthrough"],
			problems,
		},
	];
}
