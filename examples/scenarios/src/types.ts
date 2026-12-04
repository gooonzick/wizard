import type {
	GoToOptions,
	NavigationOutcome,
	StepId,
	StepStatus,
	ValidationSummary,
	WizardContext,
	WizardData,
	WizardDefinition,
	WizardPlugin,
} from "@wizardkit/core";
import type { Feature } from "./features";

// ---------------------------------------------------------------------------
// Scenario
// ---------------------------------------------------------------------------

export type ScenarioGroup = "basic" | "branching" | "async" | "state" | "scale";

/**
 * Options every scenario's `create()` accepts. A scenario with mock services
 * or failure switches extends this interface:
 *
 *     interface CheckoutOptions extends ScenarioCreateOptions {
 *       failOrderTimes?: number;
 *     }
 *
 * Every option is optional and `create()` must work with no argument at all:
 * the defaults are fast in-memory mocks that never fail. Options are plain
 * data (no functions, no shared objects), because a walkthrough stores them
 * and they are reused for every run. Anything with a lifetime (storage, call
 * recorders, gates) belongs in the fixture, see `ScenarioFixture`.
 */
export interface ScenarioCreateOptions {
	/** Artificial latency of the scenario's mock services, in ms. Default 0. */
	latencyMs?: number;
	/**
	 * Gates of the scenario's mock services that start closed, see `Gates`.
	 * Default: none, so every mock answers at once.
	 */
	hold?: string[];
}

/**
 * Named gates in a scenario's mock services: the way a walkthrough decides
 * when an asynchronous dependency answers. A mock calls
 * `await gates.pass("slots")` before it answers. While the gate is held the
 * call waits; a walkthrough opens it with `{ do: "release", gate: "slots" }`.
 * Build one with `createGates(options?.hold)`.
 */
export interface Gates {
	/** Resolves at once while the gate is open, waits while it is held. */
	pass: (name: string) => Promise<void>;
	/** Closes the gate: later `pass(name)` calls wait. */
	hold: (name: string) => void;
	/** Opens the gate and lets every waiting call through. */
	release: (name: string) => void;
	/** Gates with at least one call waiting, sorted. */
	waiting: () => string[];
	/**
	 * Gates that were held (from the start or later) or released and that no
	 * call ever reached with `pass()`, sorted. A walkthrough run fails when it
	 * ends with one: a gate nobody passes holds nothing back, so a misspelled
	 * name turns an overlap that was meant into a serial run. `createGates()`
	 * provides it. A fixture that builds its own gates may leave it out, and
	 * a name it handles itself (a clock that a `release` advances) never
	 * reaches the gates it wraps.
	 */
	unreached?: () => string[];
}

/**
 * What one walkthrough run owns besides the wizard: storage that survives a
 * `remount`, recorders of the calls the mock services received, gates.
 *
 * `Scenario.createFixture()` builds one per run. The interpreter passes it to
 * every `create()` of that run (the first mount and each `remount`), lets the
 * walkthrough reach it (`release`, `hold`, `expect.fixture`) and disposes it
 * when the run ends.
 */
export interface ScenarioFixture {
	/** Used by the `release` and `hold` actions. */
	gates?: Gates;
	/**
	 * Plain data a walkthrough asserts on with `expect.fixture`: recorded
	 * calls, what the storage holds, a plugin's report.
	 */
	observe?: () => Record<string, unknown>;
	dispose?: () => void | Promise<void>;
}

/** Everything a runner needs to construct one wizard. */
export interface ScenarioInstance<T extends WizardData> {
	definition: WizardDefinition<T>;
	initialData: T;
	context?: WizardContext;
	plugins?: WizardPlugin<T>[];
	/**
	 * Named data sets for `reset(data)`. A runner shows one "Reset to <name>"
	 * button per entry, and a walkthrough presses it with
	 * `{ do: "reset", to: "<name>" }`.
	 */
	resets?: Record<string, T>;
	/**
	 * Dependent fields: what else to write when the data has changed. Called
	 * after every data change with the new data, the names of the fields that
	 * changed and the data before. What it returns is written with
	 * `updateData`, unless the data holds it already.
	 *
	 * This is the application code a form would have: a runner passes it to
	 * the binding as `onDataChange`. Return `undefined` when nothing depends on
	 * the changed fields. The write is a data change too and calls `derive`
	 * again, so it must settle: computed from the same data, it returns the
	 * same values.
	 */
	derive?: (
		data: T,
		changedFields: Array<keyof T & string>,
		previous: T,
	) => Partial<T> | undefined;
}

/**
 * A test file that covers features the generic runner cannot express: URL
 * history, two machines, `watchField`, core-only queries, manual
 * `serialize()` / `restore()`.
 */
export interface DedicatedTest {
	/** The entries of `Scenario.features` this file covers. */
	features: Feature[];
	/** Path relative to `examples/`, e.g. `"scenarios/tests/url-synced.test.ts"`. */
	file: string;
	/** Why no walkthrough can cover them. */
	why: string;
}

/**
 * One catalog entry: a wizard, the fields the generic renderer shows on each
 * step, and the walkthroughs that exercise it.
 *
 * `T` must be a `type` alias (an `interface` does not satisfy `WizardData`),
 * and every property must be required: `initialData` has a value for each.
 */
export interface Scenario<
	T extends WizardData,
	O extends ScenarioCreateOptions = ScenarioCreateOptions,
	F extends ScenarioFixture = ScenarioFixture,
> {
	/** Kebab-case, unique across the catalog. Also the scenario's folder name. */
	id: string;
	group: ScenarioGroup;
	title: string;
	summary: string;
	/**
	 * The library features this scenario exercises, in the words and the
	 * order of the vocabulary (`FEATURE_GROUPS` in `src/features.ts`), e.g.
	 * `"StepBuilder.nextWhen"`. A name that is not in the vocabulary does not
	 * compile.
	 */
	features: Feature[];
	/**
	 * Builds the fixture of one walkthrough run. Optional: a scenario without
	 * storage, recorders or gates needs none.
	 */
	createFixture?: (options?: O) => F;
	/**
	 * Builds a fresh, independent instance (definition, data, mocks) on every
	 * call. Never share state between calls: each mount and each test calls it.
	 *
	 * `fixture` is given by a walkthrough run and is the same object for every
	 * mount of that run. The app's Scenarios view gives none, so a scenario
	 * with a fixture starts with `fixture ?? createFixture(options)`.
	 */
	create: (options?: O, fixture?: F) => ScenarioInstance<T>;
	/**
	 * Fields the generic renderer shows on each step, in render order. A step
	 * without fields may be omitted. Every key must be a step of the definition.
	 */
	fields: Record<StepId, FieldSpec<T>[]>;
	walkthroughs: Walkthrough<T, O>[];
	/**
	 * Features covered by dedicated test files instead of walkthroughs. A
	 * walkthrough with `environments: ["machine"]` does not count as coverage
	 * of the bindings; what no runner can reach is declared here.
	 */
	dedicatedTests?: DedicatedTest[];
}

/** A scenario with its types erased: what the registry and runners hold. */
export type AnyScenario = Scenario<
	WizardData,
	ScenarioCreateOptions,
	ScenarioFixture
>;

// ---------------------------------------------------------------------------
// Fields
// ---------------------------------------------------------------------------

/**
 * Names of the properties of `T` whose type is assignable to `V`
 * (plain `string` once `T` is erased to `WizardData`).
 */
export type FieldName<T, V = unknown> = string extends keyof T
	? string
	: { [K in keyof T & string]: T[K] extends V ? K : never }[keyof T & string];

/**
 * Names of the properties of `T` a control can write to: the property
 * accepts every `Written` value and holds nothing but `Read` values.
 */
type FieldTarget<T, Written, Read = Written> = string extends keyof T
	? string
	: {
			[K in keyof T & string]: [Written] extends [T[K]]
				? [T[K]] extends [Read]
					? K
					: never
				: never;
		}[keyof T & string];

/**
 * The choices of a `select` or a `radio`: a list, or a function of the wizard
 * data and the instance's `context`. See `FieldSpec`.
 */
export type FieldOptions<T> =
	| FieldOption[]
	| ((data: T, context: WizardContext) => FieldOption[]);

/** A value a field control can hold. See `FieldSpec` for the type per kind. */
export type FieldValue = string | number | boolean | null;

export interface FieldOption {
	/** Non-empty and unique within the field. */
	value: string;
	label: string;
}

interface FieldBase<T, Name> {
	/** The data property this field reads and writes. */
	name: Name;
	label: string;
	/**
	 * The field is rendered only while this returns true (default: always).
	 * Pure function of the data. Hiding a field never clears its value.
	 */
	visibleWhen?: (data: T) => boolean;
}

/**
 * One form control. The kind fixes what the renderer writes with
 * `updateField(name, value)`, so the data property must be able to hold it:
 *
 * | kind                                  | writes                     | property type          |
 * | ------------------------------------- | -------------------------- | ---------------------- |
 * | `text` `email` `password` `textarea`  | any string                 | `string`               |
 * | `date`                                | `YYYY-MM-DD` or `""`       | `string`               |
 * | `select`                              | an option value or `""`    | a string type with `""` |
 * | `radio`                               | an option value            | a string type          |
 * | `number`                              | a number, `null` when empty | `number \| null`       |
 * | `checkbox`                            | `true` or `false`          | `boolean`              |
 *
 * `options` of a `select` or `radio` is a list, or a function when the
 * choices depend on something: on the wizard data (cascading choices), or on
 * what a hook has loaded into a service of the instance's `context` (slots).
 * A value that is not among the current options is shown as "nothing chosen".
 *
 * The options are read again whenever the wizard state changes. A step that
 * is entered by a navigation is shown after its `onEnter`, so what that hook
 * loaded is there. The first step is shown while its `onEnter` is still
 * running (`isEntering`): do not let the options of the first step depend
 * on its own `onEnter`.
 */
export type FieldSpec<T extends WizardData> =
	| (FieldBase<T, FieldTarget<T, string>> & {
			kind: "text" | "email" | "password" | "textarea" | "date";
	  })
	| (FieldBase<T, FieldTarget<T, "", string>> & {
			kind: "select";
			options: FieldOptions<T>;
	  })
	| (FieldBase<T, FieldTarget<T, never, string>> & {
			kind: "radio";
			options: FieldOptions<T>;
	  })
	| (FieldBase<T, FieldTarget<T, number | null>> & { kind: "number" })
	| (FieldBase<T, FieldTarget<T, boolean>> & { kind: "checkbox" });

export type FieldKind = FieldSpec<WizardData>["kind"];

// ---------------------------------------------------------------------------
// Walkthroughs
// ---------------------------------------------------------------------------

/** Where a walkthrough runs: headless on `WizardMachine`, or through a rendered runner. */
export type Environment = "machine" | "dom";

/**
 * Who runs a walkthrough. Every driver says which one it is:
 *
 * - `"machine"`: the headless driver on `WizardMachine` (the `"machine"`
 *   environment);
 * - `"vanilla"`: the reference runner in plain DOM. It sits on
 *   `WizardMachine` and does itself what a binding does, so it shares the
 *   bugs of the core and not those of `@wizardkit/state` or a binding;
 * - `"react"`, `"react-strict"` (the same runner under StrictMode), `"vue"`,
 *   `"svelte-runes"`, `"svelte-store"`, `"solid"`: the runners of the example
 *   apps, on the real bindings.
 *
 * All but `"machine"` are the `"dom"` environment. The values are in
 * `RUNNER_IDS` (`src/runners.ts`).
 */
export type RunnerId =
	| "machine"
	| "vanilla"
	| "react"
	| "react-strict"
	| "vue"
	| "svelte-runes"
	| "svelte-store"
	| "solid";

/**
 * What a `knownIssue` marker can name in `runners`: one runner, or
 * `"bindings"` for every runner on a real binding (all but `"machine"` and
 * `"vanilla"`), which is where a bug of `@wizardkit/state` shows.
 */
export type RunnerScope = RunnerId | "bindings";

/**
 * A named path through the wizard: user actions and what must be observable
 * after each of them.
 */
export interface Walkthrough<
	T extends WizardData,
	O extends ScenarioCreateOptions = ScenarioCreateOptions,
> {
	/** Kebab-case, unique within the scenario. */
	id: string;
	title: string;
	/**
	 * Passed to `scenario.createFixture()` and `scenario.create()` for this
	 * walkthrough: failure switches, gates that start closed.
	 */
	options?: O;
	/**
	 * Environments this walkthrough can run in. Default: both. `["machine"]`
	 * only keeps the runners out; it is not coverage of the bindings. What no
	 * runner can express goes into `Scenario.dedicatedTests`.
	 */
	environments?: Environment[];
	steps: WalkthroughStep<T>[];
}

/**
 * How an action is expected to end. Without either flag it must go through.
 *
 * - `refused: true`: the wizard says no. A binding resolves `false`,
 *   `WizardMachine` rejects. For `cancel` it means a cancel handler threw.
 * - `dropped: true`: the move is silently not made, because a plugin vetoed
 *   it or a `reset()` / `cancel()` superseded it. `WizardMachine` resolves, as
 *   documented. A binding promises `true` only when the wizard moved, so it
 *   must resolve `false`.
 */
type Ending =
	| { refused?: boolean; dropped?: undefined }
	| { refused?: undefined; dropped?: boolean };

/**
 * `pending: "<name>"` starts the action and does not wait for it. The
 * walkthrough goes on while it runs and collects it later with
 * `{ do: "await", pending: "<name>" }`, which is where `refused` / `dropped`
 * go. Without `pending` the step waits for the action to settle.
 */
type Start<Action> =
	| (Action & { pending?: undefined } & Ending)
	| (Action & { pending: string; refused?: undefined; dropped?: undefined });

/**
 * A user action.
 *
 * - `fill`: types into / toggles the given fields, in key order. Every field
 *   must be rendered on the current step (declared in `fields` and visible).
 * - `next`: presses the primary button. It calls `submit()` when
 *   `snapshot.progress.isLastStep` is true and `goNext()` otherwise.
 *   `isLastStep` is the synchronous, conservative answer: on a graph whose
 *   next step is resolved asynchronously (async resolver or guard) it stays
 *   false, the button stays "Next" and `goNext()` is called, which completes
 *   the wizard when there turns out to be no next step.
 * - `previous`: presses Back (`goPrevious()`, history-first).
 * - `back`: goes back `steps` entries in the history (`goBack(steps)`).
 *   Headless only: `goBack` is deprecated and the Solid binding does not
 *   expose it, so the runners have no control for it. A walkthrough that
 *   uses it must declare `environments: ["machine"]`.
 * - `goTo`: jumps to a step from the step list (`goTo(step, options)`).
 * - `reset`: `reset()`, or `reset(data)` with the data set `to` names in
 *   `ScenarioInstance.resets`. Synchronous, so it cannot be `pending`.
 * - `cancel`: `cancel()`.
 * - `validate`: `validate()`, the validation of the current step on its own.
 *   Its result is observable as `expect.errors` and `expect.isValid`.
 * - `validateAll`: `validateAll({ updateStatuses })`. Its summary is
 *   observable as `expect.summary`.
 * - `preload`: `preloadStep(step)`.
 * - `await`: waits for an action started with `pending` and checks how it
 *   ended.
 * - `release` / `hold`: opens / closes a gate of the fixture.
 * - `remount`: a page reload. The runner is unmounted and mounted again with
 *   the same options and the same fixture; the wizard is built anew.
 *   Actions that are still pending are gone with the old page, and what
 *   they would have answered with them, so the step names every one of them
 *   in `abandons`. A pending action it does not name fails the step.
 */
export type WalkthroughAction<T extends WizardData> =
	| { do: "fill"; data: Partial<T> }
	| Start<{ do: "next" }>
	| Start<{ do: "previous" }>
	| Start<{ do: "back"; steps: number }>
	| Start<{ do: "goTo"; step: StepId; options?: GoToOptions }>
	| { do: "reset"; to?: string }
	| Start<{ do: "cancel" }>
	| Start<{ do: "validate" }>
	| Start<{ do: "validateAll"; updateStatuses?: boolean }>
	| Start<{ do: "preload"; step: StepId }>
	| ({ do: "await"; pending: string } & Ending)
	| { do: "release"; gate: string }
	| { do: "hold"; gate: string }
	| { do: "remount"; abandons?: string[] };

/** The actions a driver performs on the wizard. The interpreter handles the rest. */
export type DriverAction<T extends WizardData = WizardData> = Exclude<
	WalkthroughAction<T>,
	{ do: "await" | "release" | "hold" | "remount" }
>;

/**
 * Marks a step that fails because of a library bug. It states the exact
 * mismatch the bug causes, so nothing else can hide behind the marker:
 *
 * - the step must fail on exactly the assertions listed in `observed`, each
 *   with exactly the value given there;
 * - every other assertion of the step must hold;
 * - an action the driver could not perform, a state it could not read and a
 *   runner that breaks the contract always fail the run;
 * - outside `environments` and `runners` the marker does nothing and the
 *   step must pass.
 *
 * When the bug is fixed the step passes, the run fails and says so: remove
 * the marker and nothing else.
 */
export interface KnownIssue {
	/** The entry in the findings document, e.g. `"FINDING-2: …"`. */
	finding: string;
	/** The environments the bug shows in. Default: both. */
	environments?: Environment[];
	/**
	 * The runners the bug shows in, when that is narrower than an
	 * environment: `["bindings"]` for a bug of `@wizardkit/state` that the
	 * vanilla reference runner has not got, `["react-strict"]` for one that
	 * needs React StrictMode. Default: every runner of `environments`.
	 */
	runners?: RunnerScope[];
	/**
	 * Assertion → what is observed instead of the expected value. Keys:
	 * `result` (`"ok"`, `"refused"`, or headless `"dropped"` for a move the
	 * machine resolved without making it), and the paths the report prints:
	 * `step`, `completed`, `isLastStep`, `isValid`, `progress`, `banner`, `errors`,
	 * `statuses.<step>`, `data.<name>`, `field.<name>`, `visibleFields`,
	 * `options.<name>`, `isLoadingStep`, `isEntering`, `summary.<key>`,
	 * `fixture.<key>`,
	 * `busy`, `flags`, `history`, `visited`, `events`, `isBusy`,
	 * `loading.<flag>`, `navigation.<flag>`.
	 *
	 * `busy` is the list of what is running (pending actions and scenario
	 * code). `flags` is the sorted list of the library's busy flags that are
	 * on while nothing is supposed to run: `isBusy` / `isLoadingStep` /
	 * `isEntering` headless, the flags of the loading slice in a runner, so a
	 * marker that announces
	 * it applies in one environment only. An action the harness lost track of
	 * can not be announced.
	 *
	 * The announced values must be what the wizard settles in: they are read
	 * again over a short window (`RunWalkthroughOptions.stableMs`) before the
	 * step counts as failed as announced.
	 *
	 * A key the step does not assert where the marker applies can never be
	 * found: `history`, `visited`, `events` and `isBusy` only in a marker for
	 * the machine, `loading.*` and `navigation.*` only in one for runners. The
	 * observation of `errors` has the shape of `expect.errors`: the sorted list
	 * of keys for a list, the record with the messages for a record.
	 */
	observed: Record<string, unknown>;
	/**
	 * The walkthrough ends at this step wherever the marker applies: the bug
	 * leaves the wizard in a state the remaining steps cannot be written for.
	 * The other runners go on. Only for a bug that shows in some runners and
	 * not in others; a step that every runner fails at is written last, or
	 * followed by steps that hold with and without the bug.
	 */
	stops?: boolean;
}

/**
 * One step of a walkthrough: an optional action, then an optional
 * expectation. A step without `do` only checks the current state.
 */
export type WalkthroughStep<T extends WizardData> = (
	| WalkthroughAction<T>
	| { do?: undefined }
) & {
	/**
	 * Checked once the wizard is idle again: no action unsettled, none of the
	 * scenario's code still running, no busy flag on. A wizard that does not
	 * get there in time fails the step. To look at a wizard at work, state
	 * what is running in `expect.busy`.
	 */
	expect?: Expectation<T>;
	/**
	 * One marker, or several when one bug shows differently in different
	 * runners (a rejection headless, only a banner in a runner) or two bugs
	 * meet in different runners. Their scopes must not overlap: at most one
	 * marker applies wherever the step runs.
	 */
	knownIssue?: KnownIssue | KnownIssue[];
};

/** The busy flags of a binding's loading slice. */
export interface LoadingFlags {
	isValidating: boolean;
	isSubmitting: boolean;
	isNavigating: boolean;
	isLoadingStep: boolean;
	/** The step a session starts on is being entered (`snapshot.isEntering`). */
	isEntering: boolean;
}

/** What a binding's navigation slice derives, asynchronously, from the machine. */
export interface NavigationFlags {
	canGoNext: boolean;
	canGoPrevious: boolean;
	isFirstStep: boolean;
	isLastStep: boolean;
	availableSteps: StepId[];
}

/**
 * What must be observable. Every property is optional and only the stated
 * ones are checked. An expectation must state at least one thing that can be
 * checked in the environment it runs in.
 */
export interface Expectation<T extends WizardData> {
	/** Current step id. */
	step?: StepId;
	completed?: boolean;
	/** `progress.isLastStep`: whether the primary button submits. */
	isLastStep?: boolean;
	/** `isValid`: what the last validation of the current step said. */
	isValid?: boolean;
	/**
	 * Validation errors of the current step. A list names exactly the keys
	 * that have an error (`[]` means none); a record also checks the messages.
	 */
	errors?: string[] | Record<string, string>;
	/**
	 * Message of the last error that was not a validation failure (a refused
	 * move, a throwing hook), or `null` for none. Cleared when the next action
	 * other than `fill` starts.
	 */
	banner?: string | null;
	/** `progress.percentage`. */
	progress?: number;
	/** Step statuses; only the listed steps are checked. */
	statuses?: Record<StepId, StepStatus>;
	/** Wizard data; only the listed properties are checked (deep equality). */
	data?: Partial<T>;
	/** Exactly the fields rendered on the current step, in render order. */
	visibleFields?: FieldName<T>[];
	/**
	 * Option values a `select` or `radio` of the current step offers, in
	 * order, without the placeholder. Only the listed fields are checked.
	 */
	options?: Partial<Record<FieldName<T, string>, string[]>>;
	/** `isLoadingStep`: a lazy step is loading in the foreground. */
	isLoadingStep?: boolean;
	/**
	 * `isEntering`: the step a session starts on is being entered (after the
	 * mount, a reset or a cancel), its `onEnter` or lazy load is pending.
	 * The machine's `snapshot.isEntering` headless, the loading slice's flag
	 * in a runner.
	 */
	isEntering?: boolean;
	/**
	 * The result of the last `validateAll`, only the listed properties, or
	 * `null` when none has finished since the wizard was mounted.
	 */
	summary?: Partial<
		Pick<ValidationSummary, "valid" | "invalidStepIds" | "firstInvalidStepId">
	> | null;
	/** `fixture.observe()`, only the listed properties (deep equality). */
	fixture?: Record<string, unknown>;
	/**
	 * What is still running, exactly, in any order: the names of actions
	 * started with `pending` that have not settled, and the scenario code in
	 * flight as `"<hook>:<step>"` (`validate`, `onEnter`, `onLeave`,
	 * `onSubmit`, `load`, `enabled`, `next`, `previous`), `"onComplete"` or
	 * `"onCancel"`. Default `[]`: the wizard is idle, and the busy flags of
	 * the library are off as well.
	 *
	 * Required whenever an action started with `pending` has not been awaited
	 * yet.
	 */
	busy?: string[];

	// Headless only: checked by the machine driver, not applicable in the DOM.
	/** Navigation history, oldest first. */
	history?: StepId[];
	/** Visited steps, in first-visit order. */
	visited?: StepId[];
	/**
	 * Machine events since the last action started (or since creation):
	 * `enter:<step>`, `leave:<step>`, `submit:<step>`, `complete`, `cancel`,
	 * `reset`, `error:<ErrorName>`.
	 */
	events?: string[];
	/** `machine.isBusy`. */
	isBusy?: boolean;

	// Runners only: checked by the DOM driver, not applicable headless.
	/** The binding's loading slice; only the listed flags are checked. */
	loading?: Partial<LoadingFlags>;
	/** The binding's navigation slice; only the listed properties are checked. */
	navigation?: Partial<NavigationFlags>;
}

// ---------------------------------------------------------------------------
// Drivers
// ---------------------------------------------------------------------------

/**
 * What a user can see. The headless driver derives the same shape from the
 * machine, so one expectation serves both environments.
 */
export interface ObservedState<T extends WizardData = WizardData> {
	step: StepId;
	completed: boolean;
	isLastStep: boolean;
	isValid: boolean;
	/** Validation errors by key; `{}` when there are none. */
	errors: Record<string, string>;
	banner: string | null;
	/** `progress.percentage`. */
	progress: number;
	statuses: Record<StepId, StepStatus>;
	data: T;
	/** Rendered fields in render order, with the value each control shows. */
	fields: Record<string, FieldValue>;
	/** Option values of the rendered `select` and `radio` fields. */
	options: Record<string, string[]>;
	isLoadingStep: boolean;
	isEntering: boolean;
	/** The result of the last `validateAll`, `null` before the first one. */
	summary: ValidationSummary | null;
	/** Labels of the scenario code that is still running, sorted. */
	work: string[];
	/** Handles of started actions that have not settled. */
	unsettled: number[];
	/**
	 * The library's own busy flags that are on: `isBusy`, `isLoadingStep` and
	 * `isEntering` headless, the loading slice in a runner.
	 */
	flags: string[];
	/** Set by the interpreter from `fixture.observe()`. */
	fixture?: Record<string, unknown>;
	/** Present only in the headless driver. */
	headless?: {
		history: StepId[];
		visited: StepId[];
		events: string[];
		isBusy: boolean;
	};
	/** Present only in the DOM driver. */
	runner?: {
		loading: LoadingFlags;
		navigation: NavigationFlags;
	};
}

/**
 * How an action ended. `ok: true` is an action that went through, in the
 * driver's environment: a binding resolved `true` (or nothing), the machine
 * resolved. For a navigation or a submit the machine driver also says what
 * the machine resolved (`NavigationOutcome`): `"done"` for a move that was
 * made, `"vetoed"`, `"superseded"` or `"outdated"` for one that was dropped.
 */
export type ActionOutcome =
	| { ok: true; outcome?: NavigationOutcome }
	| { ok: false; reason: string };

/**
 * What the walkthrough interpreter drives. Implemented headless over
 * `WizardMachine` and over the rendered runner's `data-testid` contract.
 */
export interface WizardDriver<T extends WizardData = WizardData> {
	readonly environment: Environment;
	/** Which runner this is: what a `knownIssue` marker can name. */
	readonly runner: RunnerId;
	/**
	 * Makes the user's gesture and resolves as soon as the wizard has taken
	 * it, without waiting for the result. Returns a handle for `settle()`.
	 * Rejects when the gesture cannot be made (authoring or contract error).
	 */
	start(action: DriverAction<T>): Promise<number>;
	/**
	 * Resolves once the action behind the handle has settled: `{ ok: false }`
	 * when the wizard refused it. Rejects when it does not settle in time or
	 * settles in a way the contract forbids.
	 */
	settle(handle: number): Promise<ActionOutcome>;
	/** Reads the current state. Rejects when it cannot be read (yet). */
	read(): Promise<ObservedState<T>>;
	/** Waits a moment for pending work; called between two reads of a poll. */
	idle(): Promise<void>;
	/** Tears the wizard down: destroys the machine, unmounts the runner. */
	dispose(): Promise<void>;
}
