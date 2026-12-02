# Example Scenarios Implementation Plan

**Goal:** Add a catalog of 24 realistic wizard scenarios to `examples/`, written once without a framework and run everywhere: headless against `WizardMachine` and through a generic renderer in the React, Vue, Svelte and Solid example apps. The catalog is a test bed for the library first and a set of usage examples second.

**Branch:** `feat/example-scenarios`

**Conventions (AGENTS.md):** tabs, double quotes, semicolons; kebab-case files; tests assert through the public API, events and `snapshot`, never private fields. Wizard data extends `Record<string, unknown>`. Guards return booleans and have no side effects.

---

## Architecture

### `examples/scenarios` — `@wizardkit/example-scenarios` (private workspace package)

Framework-free. Depends on `@wizardkit/core` only (plus `zod` and `valibot` as dev dependencies for the Standard Schema scenario, unused until scenario 3). Exports TypeScript source directly (no build step), so the four example apps and Vitest consume it as-is. It is versioned by Changesets like the example apps (not in `ignore`: the apps depend on it, and Changesets refuses an ignored package that a non-ignored one depends on).

Three entry points keep DOM and test code out of the app bundles, and a fourth lets a dedicated test of one binding reach a scenario's own files:

| Import | Contents |
|---|---|
| `@wizardkit/example-scenarios` | Types, `defineScenario`, `createGates`, registry, runner contract helpers (`TEST_IDS`, `visibleFields`, `fieldOptions`, `controlShowsValue`, …), `createRunnerController` |
| `@wizardkit/example-scenarios/testing` | `runWalkthrough`, `assertWalkthrough`, `createMachineDriver`, the runner probes (`probeScenario`, `asyncProbeScenario`, `probeCases`), the console guard (`watchConsole`, `expectQuietConsole`) |
| `@wizardkit/example-scenarios/dom` | `createDomDriver`, `RunnerContractError` |
| `@wizardkit/example-scenarios/scenarios/<group>/<id>/<file>` | One source file of a scenario, for dedicated tests in the example apps |

```
examples/scenarios/
  package.json
  README.md                  how to author a scenario + the runner contract
  src/
    index.ts                 app-facing surface: types, registry, runner contract
    types.ts                 Scenario, FieldSpec, Walkthrough, Expectation, WizardDriver
    features.ts              FEATURE_GROUPS: the typed vocabulary of Scenario.features
    define-scenario.ts       defineScenario(): checks a scenario's types, then erases them
    gates.ts                 createGates(): when a mock service answers
    registry.ts              scenarioGroups, scenarios, getScenario, walkthroughCases
    runners.ts               the runner ids, and where a knownIssue marker applies
    runner-contract.ts       TEST_IDS and the rules every runner shares
    runner-controller.ts     the part of a runner that needs no framework: banner, action log, buttons
    work.ts                  trackWork(): which code of a scenario is still running
    testing/
      index.ts               test-facing surface (no DOM)
      run-walkthrough.ts     interprets a walkthrough against a WizardDriver
      machine-driver.ts      WizardDriver over WizardMachine (headless)
      dom-driver.ts          WizardDriver over the renderer's data-testid contract
      field-values.ts        which values a field kind accepts
      known-mismatch.ts      expectKnownMismatch(): a library bug pinned in a dedicated test
      probe-scenario.ts      runner probe: controls, a plugin veto, a throwing cancel handler
      probe-async-scenario.ts  runner probe: everything that takes time
      console-guard.ts       fails a test that writes to console.error / console.warn
    scenarios/
      basic/<scenario-id>/…          group index: basic/index.ts
      branching/<scenario-id>/…      group index: branching/index.ts
      async/<scenario-id>/…          group index: async/index.ts
      state/<scenario-id>/…          group index: state/index.ts
      scale/<scenario-id>/…          group index: scale/index.ts
  tests/
    walkthroughs.test.ts     registry checks + every walkthrough of every scenario, headless
    run-walkthrough.test.ts  the interpreter fails when it should
    dom-driver.test.ts       every walkthrough and the probes through the DOM driver (jsdom),
                             one test per contract rule the driver enforces
    runner-controller.test.ts  the controller, trackWork, the gates, the field values
    authoring-types.test.ts  compile-time checks of the authoring types
    features.test.ts         every scenario lists the features it uses and shows the ones it lists
    docs-gallery.test.ts     the committed docs pages are what the registry generates
    fixtures/vanilla-runner.ts  reference runner in plain DOM
    <scenario-id>.test.ts    dedicated tests, declared in the scenario's `dedicatedTests`
```

A scenario lives in its own folder (`index.ts`, `types.ts`, `definition.ts`, `fields.ts`, `walkthroughs.ts`). Adding one touches only that folder and its group's `index.ts`: the registry concatenates the five group arrays.

### Scenario contract (authoritative version lives in `src/types.ts`)

```ts
interface Scenario<
	T extends WizardData,
	O extends ScenarioCreateOptions = ScenarioCreateOptions,
	F extends ScenarioFixture = ScenarioFixture,
> {
	id: string;                 // kebab-case, unique
	group: "basic" | "branching" | "async" | "state" | "scale";
	title: string;
	summary: string;
	features: Feature[];        // library features exercised, from the vocabulary of src/features.ts
	/** One per walkthrough run: storage, call recorders, gates. Optional. */
	createFixture?: (options?: O) => F;
	/** Fresh instance per mount / per test. Shares nothing but the fixture. */
	create: (options?: O, fixture?: F) => ScenarioInstance<T>;
	/** Fields the generic renderer shows on each step. */
	fields: Record<StepId, FieldSpec<T>[]>;
	walkthroughs: Walkthrough<T, O>[];
	/** Features that dedicated test files cover instead of walkthroughs. */
	dedicatedTests?: Array<{ features: Feature[]; file: string; why: string }>;
}

interface ScenarioInstance<T> {
	definition: WizardDefinition<T>;
	initialData: T;
	context?: WizardContext;
	plugins?: WizardPlugin<T>[];
	/** Named data sets for reset(data). */
	resets?: Record<string, T>;
	/** Dependent fields: written with updateData after every data change. */
	derive?: (data: T, changedFields: string[], previous: T) => Partial<T> | undefined;
}
```

Scenarios are declared with `defineScenario<Data, Options, Fixture>({...})`, which type-checks the scenario and returns the type-erased `AnyScenario` the registry holds. `T` must be a `type` alias with no optional properties (see FINDING-1).

A **field** has a `kind` (`text`, `email`, `password`, `number`, `textarea`, `date`, `select`, `radio`, `checkbox`), a `name` that the compiler ties to a data property that can hold everything the control writes (`number | null` for `number`, a string type with `""` for `select`), a label, `options` for `select` / `radio` (a list, or a function of the data and the instance's context), and an optional `visibleWhen(data)`.

A **walkthrough** is a named path through the wizard: a list of steps, each an optional action and an optional `expect`.

- Actions on the wizard: `fill`, `next`, `previous`, `goTo`, `reset` (optionally `to` a named data set), `cancel`, `validate`, `validateAll`, `preload`, and the headless-only `back`. `next` means "the user presses the primary button": `submit()` when `snapshot.progress.isLastStep`, `goNext()` otherwise.
- How an action ends: it goes through, it is `refused` (a binding resolves `false`, the machine rejects), or it is `dropped` (a plugin vetoed it or a reset superseded it: the machine resolves, a binding must resolve `false`).
- `pending: "<name>"` starts an action without waiting for it, and `{ do: "await", pending }` collects it later with its own result. `release` / `hold` open and close a gate of the fixture. `remount` is a page reload: a new runner, the same fixture.
- Expectations in both environments: step, validation errors, `isValid`, banner, completion, `isLastStep`, progress, step statuses, data, visible fields, options, `isLoadingStep`, the `validateAll` summary, what the fixture observed, and `busy` (what is still running). Headless only: history, visited, events, `isBusy`. Runners only: the binding's `loading` and `navigation` slices.

An expectation is checked on an **idle** wizard: no action unsettled, none of the scenario's code running, no busy flag of the library on. The interpreter waits for that after the mount and after every step, and a wizard that does not get there fails the step. A step that looks at a wizard at work says so with `expect.busy`, the exact list of what is running. "Code of the scenario that is running" is known from `trackWork()`, which wraps the functions of the definition: the library has no flag for the entry of the first step (FINDING-4).

Each scenario ships at least a happy path, one walkthrough per branch and one per failure mode, and at least one walkthrough that runs in a runner.

`back` (`goBack(n)`) is headless-only: the method is deprecated and the Solid binding does not expose it, so the runners have no control for it.

Failure switches are plain options: a per-scenario type that extends `ScenarioCreateOptions`, set by a walkthrough in `options`. Everything with a lifetime belongs to the fixture: storage that survives a `remount`, recorders of the calls a mock service received, and the gates that decide when a service answers (`createGates(options.hold)`). `create()` with no arguments uses instant, reliable in-memory mocks and builds its own fixture.

What the generic renderer cannot express (the address bar, two machines, `watchField`, core-only queries, manual `serialize` / `restore`) gets a dedicated test file that the scenario names in `dedicatedTests`. The registry test checks that the file exists and is about the scenario. `environments: ["machine"]` only keeps the runners out of one walkthrough; it is not coverage.

### Generic renderer

Each example app gets a "Scenarios" view: a list of scenarios from the registry and a `ScenarioRunner` (props `scenario`, `createOptions`, `fixture`) that renders any scenario from `fields`. All runners (five: the Svelte app has one per API) emit the same `data-testid` contract, so one DOM driver serves all four frameworks. The contract is the table in `examples/scenarios/README.md`, the constants are in `src/runner-contract.ts`, and `tests/fixtures/vanilla-runner.ts` is the reference implementation.

What a runner does besides rendering is written once, in `createRunnerController()`: it calls `scenario.create()`, keeps the banner, the action log, the list of scenario code that is running and the last `validateAll` summary, and provides the click handlers of the contract buttons. A handler logs its action as pending and settles it from what the binding answers. All five runners and the reference runner use it, so a button behaves the same everywhere.

In short: a root with the current step, the completion flag, `isValid` and the running work; an **action log** with one entry per started action (`id`, `kind`, `pending` / `ok` / `refused` / `error`), which is how two overlapping clicks are told apart; one native control per visible field; one element per validation error; an error banner; primary, back, reset, cancel, validate and validate-all buttons that are never disabled; one "Reset to" button per named data set; one button per step with its status and one to preload it, plus three checkboxes for the `goTo` options; the binding's loading and navigation slices; a progress element; the `validateAll` summary; a JSON dump of the data.

The primary button uses the synchronous `state.progress.isLastStep`, not the bindings' asynchronously recomputed `navigation.isLastStep`, so the runners and the headless driver decide alike. The second is shown on its own and asserted with `expect.navigation`.

Rules fixed in stage 1.2, after four independent implementations had read the contract differently:

- A runner reads `scenario`, `createOptions` and `fixture` once, at mount. A prop change neither rebuilds the wizard nor changes `data-scenario` or the fields. A new wizard needs a remount.
- A runner never overwrites a control's text while it already means the data value (`controlShowsValue`). Otherwise a number typed as "1.05" passes through "1.0", gets "1" written back and ends as "15".
- `data-status` is the raw `stepStatuses[id]`, with no fallback. A missing status is a defect the driver reports.
- Every entry of `validationErrors` is rendered exactly once. An entry whose key is not a rendered field goes outside the fields.
- A rejected `cancel()` has already reset the wizard and reported its error through `onError`. The action is `"refused"` and nothing is reported a second time.

Rules added in stage 1.3:

- Navigation and `submit()` of a binding resolve a boolean and never reject. A rejection or any other value puts the action into the state `error`, and the driver fails the walkthrough with the original error. No runner can turn it into a refusal.
- The runner's own state and the wizard state reach the DOM in the same task (in React: `useSyncExternalStore` for both). The driver reads the page at the start of a task and takes what it finds for one state.
- Options of a select or a radio group follow the data and the context; a value the field does not offer is shown as "nothing chosen".
- The scenario, the options and the fixture are handed over as they are, not as reactive proxies.

The DOM driver holds every runner to these rules where it can see them. When it fills a number field it first types another spelling of the number ("2.0" for 2) and requires the control to keep it. On every read it checks the cardinality of every element (one button per step, one control per field, one radio per option), that every flag reads `"true"` or `"false"`, the step statuses, that no validation error is rendered twice, that each goTo checkbox shows what its `data-checked` says, that the primary button reads "Next" or "Finish" as its `data-action` says, and that the action log holds exactly the actions the driver started, in order, none of them changed after it settled and none in the state `error`. The first time it sees a runner it requires an empty action log and no goTo option ticked. Before it writes a value it checks that the control can hold it.

The two **runner probes** (`probeScenario` and `asyncProbeScenario`, exported from `/testing`, run through `probeCases()`) are scenarios outside the registry that every runner test runs next to the catalog. The first starts every field kind with a value, changes the data under mounted controls (`reset()`), re-enters a step, toggles a `visibleWhen` field, vetoes moves from a plugin and throws from the cancel handler. The second covers everything that takes time: a gated, a failing and a lazy entry of the first step, overlapping clicks, a navigation superseded by a reset, a lazy step with `preload`, options loaded by a hook, a dependent field, `validate` and `validateAll`, `reset(data)`, dependent options, the navigation slice, a pending `cancel` and a remount with a fixture-owned draft. Every mechanism of the contract is exercised by one of them, so all five runners are held to it before the scenario that needs it exists. `probeFailureCases()` adds walkthroughs that must fail: every runner test also checks that a walkthrough which is wrong about a wizard that is still working fails with the expected problem.

### Tests

1. **Headless** (`examples/scenarios/tests`, Vitest, Node): every walkthrough on `WizardMachine`, against the core sources. The probes run here too and pass the same structural checks as a catalog scenario. The registry checks include: every scenario has a walkthrough a runner can run, every pending action is collected, every named gate, reset data set and dedicated test file exists.
2. **DOM driver** (same package, jsdom): every walkthrough and the probes through the vanilla reference runner, one test per contract rule the driver enforces, and negative tests of the harness itself: a marked step whose button is dead, a binding whose navigation rejects, a state that a late error is about to change, a first step that never finishes entering, a value a control cannot hold, an expectation that checks nothing in its environment, two step buttons with one id.
3. **Controller** (same package, Node): `createRunnerController`, `trackWork`, `createGates`, `assertFieldValue`.
4. **Bindings** (`examples/<framework>-examples/tests`, Vitest, jsdom): the same walkthroughs and the probes through `ScenarioRunner` and the shared DOM driver, against the built packages. The driver factory mounts a runner with the fixture of the run and hands the driver the function that unmounts it, so a walkthrough can `remount`. Each app has a `test` script and a `vitest.config.ts`. React runs everything plainly and under StrictMode, Svelte once per API (runes, store). Every app also tests that the runner reads its props once and passes the fixture on, and smoke-tests its Scenarios view. All of them wire the shared console guard into `beforeEach` / `afterEach`: anything written to `console.error` or `console.warn` fails the test, and the console is restored in a `finally`.
5. **Browser** (Playwright): deferred to the last stage.

A library bug found by a scenario is recorded in `docs/superpowers/plans/2026-12-02-example-scenarios-findings.md`, with a reproduction that was run, reproduced as a test in `packages/*/tests` and fixed in a separate PR. Scenario tests must not be weakened to hide it: the affected step is written as it should be and carries a `knownIssue` marker that names the finding, where the bug shows and the exact mismatch it causes (`observed: { result: "ok" }`). The step must fail in exactly that way; any other failure fails the run, and so does a pass. Removing the marker is the whole change when the bug is fixed.

Where a marker applies (added in the consolidation after stage 4): every driver says which **runner** it is (`machine`, `vanilla`, `react`, `react-strict`, `vue`, `svelte-runes`, `svelte-store`, `solid`). A marker limits itself with `environments` (`machine` / `dom`) and with `runners`, which takes runner ids and `"bindings"` for the six runners on a real binding. The vanilla reference runner sits on `WizardMachine` and is deliberately not a copy of `WizardStateManager`, so a bug of `@wizardkit/state` is marked `runners: ["bindings"]` and the vanilla runner must pass the step. A step can carry several markers whose scopes do not overlap (one bug that looks different headless and in a runner), and a marker with `stops: true` ends the walkthrough in the runners it names when the bug leaves nothing the remaining steps could be written for. The registry test checks the scopes, the keys a marker may announce where it applies, and that `finding` starts with `FINDING-<n>:`.

A bug no walkthrough can show is pinned by a dedicated test: an ordinary `it` that checks its set-up with plain assertions and hands the one value the bug gets wrong to `expectKnownMismatch("FINDING-<n>: …", { expected, observed, actual })`, which passes only while the value is the exact wrong value on record. (`it.fails` was used until the closing pass; it also passed for a thrown error, a wrong step or a broken set-up.)

---

## Catalog

| # | id | Group | Scenario | Exercises |
|---|---|---|---|---|
| 1 | `newsletter-signup` | basic | Newsletter signup | `createLinearWizard`, `requiredFields` |
| 2 | `feedback-form` | basic | Feedback form | `createValidator`, `combineValidators`, field errors |
| 3 | `schema-registration` | basic | Registration with Zod and Valibot | Standard Schema, async username check, response races |
| 4 | `checkout` | branching | Checkout | `nextWhen`, delivery vs pickup, payment methods, history-aware Back |
| 5 | `insurance-quote` | branching | Insurance quote | `andGuards` / `orGuards` / `notGuard`, function `enabled`, progress recalculation |
| 6 | `loan-application` | branching | Loan application | async resolver (scoring), employment branches |
| 7 | `skip-logic-survey` | branching | Survey with skip logic | 15+ steps generated from JSON via `createStep` / `addStep` |
| 8 | `support-triage` | branching | Support troubleshooting tree | deep tree, `goBack(n)` (headless-only walkthroughs), dead ends |
| 9 | `eligibility-screener` | branching | Eligibility screener | early exit, `isLastStep` on an async graph |
| 10 | `appointment-booking` | async | Appointment booking | `onEnter` loads slots via `ApiContext`, `onLeave`, double click, `isBusy` |
| 11 | `identity-verification` | async | Identity verification | failing `onSubmit`, `onError`, retry |
| 12 | `payment-confirmation` | async | Payment with confirmation | throwing resolver, rejecting `onComplete`, navigation returning `false` |
| 13 | `workspace-onboarding` | async | Workspace onboarding | `onCancel`, `reset(data)`, leave confirmation |
| 14 | `flight-check-in` | async | Flight check-in with timeout | reset / cancel during a pending validation |
| 15 | `job-application` | state | Long job application | persistence plugin, `localStorage` / `sessionStorage`, restore skip reasons |
| 16 | `server-draft` | state | Draft stored on a server | custom async `WizardPersistenceAdapter`, manual `serialize` / `restore` |
| 17 | `onboarding-funnel` | state | Onboarding funnel | `createAnalyticsPlugin`, backtracks, logging plugin |
| 18 | `paywall-step` | state | Paywalled step | custom plugin vetoing in `beforeTransition` |
| 19 | `price-calculator` | state | Price calculator | `updateField`, `watchField`, `onDataChange`, dependent fields |
| 20 | `product-configurator` | state | Product configurator | cascading option reset, `validateAll`, jump to first invalid step |
| 21 | `fifty-steps` | scale | 50-step wizard | lazy steps, `preloadStep`, `WizardStepLoadError`, performance |
| 22 | `url-synced` | scale | Step in the URL | `RouterContext`, browser Back, deep link |
| 23 | `review-and-edit` | scale | Edit from the review step | `canNavigateToStep`, `getAvailableSteps`, `setStepStatus` |
| 24 | `nested-wizard` | scale | Nested wizard on two machines | workaround for missing sub-wizards (WIZ-011) |

### How each scenario is expressed

The walk through the catalog that stage 1.3 asked for: for every scenario, what carries its headline feature. "Dedicated" means a test file named in the scenario's `dedicatedTests`.

| # | id | How its headline feature is expressed |
|---|---|---|
| 1 | `newsletter-signup` | Done. `fill`, `next`, `previous`, `goTo`, `reset`, `cancel`; `errors`, `statuses`, `progress`. |
| 2 | `feedback-form` | `next` with `refused`, `errors` as a record with messages, including keys that are no field of the step; `validate` and `isValid` for a check without moving. |
| 3 | `schema-registration` | `validateWithSchema` in the definition, once with Zod and once with Valibot, same walkthroughs. The username check is an async validator behind one gate per name (`username:<name>`). Races: `validate` started twice with `pending`, released in the other order, then `errors` and `isValid`; `next` left pending, the name changed with `fill`, then released. |
| 4 | `checkout` | Done. Branch walkthroughs, `history` (headless), `previous`. |
| 5 | `insurance-quote` | `statuses` (`skipped` / `pristine`), `progress`, `navigation.availableSteps` (runners) after each `next`. Guards stay synchronous or resolve; one that throws is asserted after the refused `next`. |
| 6 | `loan-application` | An async `nextResolver` behind a gate that is held right before the action: `next` with `pending`, `busy: ["go", "next:<step>"]`, `release`, `await`. `isLastStep: false` next to `navigation.isLastStep`. One walkthrough per employment branch. |
| 7 | `skip-logic-survey` | A definition built from JSON with `createStep` / `addStep`; `fields` built from the same JSON. Long `fill` / `next` walkthroughs, `statuses` and `progress` for the skipped steps. |
| 8 | `support-triage` | `previous` step by step in both environments; `back` in walkthroughs with `environments: ["machine"]`; a dead end is `isLastStep: true` and a `next` that completes. |
| 9 | `eligibility-screener` | Early exit: `next` on a step whose async resolver returns nothing, then `completed: true`. `isLastStep: false` (the machine's flag) next to `navigation: { isLastStep: true }` (what the binding derives). |
| 10 | `appointment-booking` | `onEnter` loads slots into a service of the context behind a gate; the slot field's `options: (data, context) => …` shows them. Double click: two `next` with `pending`, or one pending and one `refused`. `isBusy` (headless) and `loading.isNavigating` (runners). `onLeave` through `events` (headless) and a call recorded in the fixture. The slot step is not the first step. |
| 11 | `identity-verification` | A failing `onSubmit` switched by an option (`failTimes`): `next` with `refused`, `banner`, `events: ["error:…"]`, then the retry. `loading.isSubmitting` while a gated submit is pending. |
| 12 | `payment-confirmation` | A resolver that throws synchronously, and the same walkthrough with an `async` one that rejects (the harness hides FINDING-5 from walkthroughs, so a bare-machine test pins it): `next` with `refused` and `banner`. A rejecting `onComplete`: `refused`, `completed: false`, retry. "Navigation returning false" is what `refused` asserts in a runner. |
| 13 | `workspace-onboarding` | `cancel` with `pending` and a gate in `onCancel` for the leave confirmation; a throwing handler as `cancel` with `refused`. `reset` with `to` and the `resets` of the instance, then `reset` and `cancel` returning to that data. |
| 14 | `flight-check-in` | `next` with `pending` while a gated validator runs, then `reset` or `cancel`, `release`, `await` with `dropped` and the FINDING-3 marker. The timeout is the validator's own timer. |
| 15 | `job-application` | The persistence plugin with a storage that the fixture owns (the browser's when there is none); `remount`; `expect.fixture` for what is stored. Skip reasons: the fixture is seeded by an option (an expired, a mismatching, a completed draft) and records `onRestoreSkipped`. |
| 16 | `server-draft` | A custom async adapter with gates on `load` and `save` in the fixture; `remount`; `expect.fixture` for the calls and for what the server holds, also as the condition "the draft has arrived". Manual `serialize` / `restore`: dedicated. |
| 17 | `onboarding-funnel` | `createAnalyticsPlugin` and the logging plugin report into the fixture; `expect.fixture` after `next` / `previous` for step views and backtracks. Nothing is asserted about what is reported while the wizard is built or destroyed (StrictMode). |
| 18 | `paywall-step` | A plugin that vetoes in `beforeTransition` until a field says the user paid: `next` with `dropped` and the FINDING-2 marker, then the move that goes through. |
| 19 | `price-calculator` | `fill` (`updateField`); the total as a dependent field written by `derive` through `onDataChange` and `updateData`; a plugin's `onDataChange` recorded in the fixture. `watchField`: dedicated. |
| 20 | `product-configurator` | Options that depend on the data; the cascading reset as `derive`; `validateAll` with `updateStatuses`, `summary.firstInvalidStepId`, then `goTo` that step. |
| 21 | `fifty-steps` | Lazy steps with a loader that the fixture counts and gates: `preload`, `isLoadingStep` during a pending `next`, a failed load as `refused` with the `WizardStepLoadError` message in the `banner`, `expect.fixture` for "loaded once". Performance: dedicated. |
| 22 | `url-synced` | A router in the context that the fixture records: `expect.fixture: { path }` after each move. Browser Back and a deep link: dedicated. |
| 23 | `review-and-edit` | `goTo` from the review step to a step and back; `navigation.availableSteps` (runners). `canNavigateToStep`, `getAvailableSteps`, `setStepStatus`: dedicated. |
| 24 | `nested-wizard` | The outer wizard as walkthroughs. The two machines together: dedicated. |

---

## Stages

### Stage 1 — Infrastructure and pilot

- [x] 1.1 `examples/scenarios` package: types, registry with empty group indexes, walkthrough interpreter, machine driver, DOM driver, headless test that iterates the registry; pilot scenarios `newsletter-signup` and `checkout`; README for scenario authors; Turbo, knip, Biome and CI wiring; test dev dependencies added to all four example apps in one `pnpm install`.
  - Done. Each example app has `@wizardkit/example-scenarios`, Vitest, jsdom, `@vitest/coverage-v8` and its framework's testing library installed, a `test` script and a `vitest.config.ts` with `passWithNoTests`. Stage 1.2 needs no `pnpm install`.
  - The pilot walkthroughs passed through a throwaway runner in React, Vue, Svelte and Solid with the shared DOM driver before the contract was fixed. The throwaway runners were deleted.
  - Turbo and CI needed no change: they run the `test`, `lint` and `typecheck` scripts of every workspace. CI runs `pnpm test -- --coverage`, so every workspace with a `test` script needs `@vitest/coverage-v8`.
- [x] 1.2 `ScenarioRunner` + "Scenarios" view + binding tests in each of the four example apps (four parallel tasks, one per app).
  - Contract: the table and the rules in `examples/scenarios/README.md`, section "The runner contract". Acceptance: every case of `walkthroughCases("dom")` and `probeCases("dom")` passes through the app's runner with `createDomDriver`.
  - Each task edits only its own app. `knip.json`, `pnpm-lock.yaml` and `examples/scenarios` stay untouched.
  - Done: five runners (Svelte has one per API), a Scenarios view and tests in each app.
  - Consolidation. The four implementations disagreed where the contract was silent, so the gaps were closed centrally (see "Generic renderer"): the number-input rule with `controlShowsValue` and a driver check, raw `data-status`, props read once, placement of validation errors, the `cancel()` wording, per-framework notes in the README. The driver gained the checks listed there. The shared probe and the shared console guard replaced the per-app copies.
  - What the new driver checks caught: the Vue runner (a one-way `:value` rewrote a half-typed number, now a directive) and the vanilla reference runner (re-rendered from scratch, now carries the typed text over). The React, Svelte and Solid runners passed them unchanged.
  - What the new rules changed besides: the React, Svelte and Solid runners rendered `data-scenario` and the fields from the live prop and now read the scenario once (Vue already did). The React and Solid runners and the vanilla runner dropped their `?? "pristine"` fallback.
  - Found while writing the probe: FINDING-2 (a binding's navigation resolves `true` after a plugin veto). The probe walkthrough `plugin-veto-result` carried the `knownIssue` marker; stage 1.3 moved it onto the two vetoed moves of `plugin-veto` and removed that walkthrough.
- [x] 1.3 Independent review of the contract and the pilot; fix findings before scaling out.
  - Done. What the review changed, by finding:
    1. `knownIssue` is an object: finding, environments, and the exact mismatch (`observed`). Everything else on the step must hold; a driver or contract error always fails. The veto steps of the probe state the binding's documented result with `dropped: true`, which headless means "resolves".
    2. Readiness is separate from "the action returned". The interpreter waits for an idle wizard after the mount and after every step, a timeout is a failure, and `expect.busy` is the way to look at a wizard at work. Both drivers read the state at the start of a task. The machine driver no longer guesses when the first step was entered.
    3. Every action has an id and an entry in the runner's action log, so overlapping clicks have separate results. `pending` / `await`, gates in the fixture, `expect.busy`, `loading`, `isBusy`. The single `data-action-seq` / `data-action-result` pair is gone.
    4. One `createRunnerController()` for all five runners: navigation and `submit()` must resolve a boolean, anything else is a contract error with the original message. `cancel()` keeps its rejection.
    5. Field values are checked against what a native control holds before either driver writes (dates, line breaks, options on offer). A `number` field needs `number | null`, a `select` a type with `""`.
    6. A per-run fixture (`createFixture`, passed to every `create()`, disposed at the end), `expect.fixture`, and `remount`. Driver factories receive the fixture and return a driver that unmounts.
    7. New actions and observations: `validate`, `validateAll` with its summary, `preload`, `reset` to named data, options that depend on data or context, `derive` for dependent fields, `isValid`, `isLoadingStep`, the loading and navigation slices. `dedicatedTests` on a scenario, checked by the registry test.
    8. The DOM driver validates cardinality and every flag before it builds a state, and an expectation that checks nothing in its environment is refused.
    9. The React view test takes the storage from the JSDOM instance; every app restores the console in a `finally`. The suites pass on Node 22, 24 and 26.
  - Found on the way: FINDING-3 (a superseded navigation resolves `true`), FINDING-4 (nothing says that the first step is still being entered), FINDING-5 (a rejecting async resolver is an unhandled rejection), and four observations for scenario authors (the first step is entered twice under StrictMode, a binding reports a throwing resolver early, the machine is on the next step before a binding says so, Vue props are proxies).
  - Contract changes after this point are expensive: 22 scenarios will be written against `src/types.ts`, the drivers and the README. The section "How each scenario is expressed" below is the check that nothing is missing.

### Stage 2 — Basic and branching (scenarios 2, 3, 5–9)

- [x] 2 `feedback-form` (author A)
- [x] 3 `schema-registration` (author A): every walkthrough once per schema library
- [x] 5 `insurance-quote` (author B)
- [x] 6 `loan-application` (author B)
- [x] 7 `skip-logic-survey` (author B)
- [x] 8 `support-triage` (author C)
- [x] 9 `eligibility-screener` (author C)

### Stage 3 — Async, state and plugins (scenarios 10–20)

- [x] 10 `appointment-booking` (author D)
- [x] 11 `identity-verification` (author D)
- [x] 12 `payment-confirmation` (author D)
- [x] 13 `workspace-onboarding` (author E)
- [x] 14 `flight-check-in` (author E)
- [x] 15 `job-application` (author F)
- [x] 16 `server-draft` (author F)
- [x] 17 `onboarding-funnel` (author F)
- [x] 18 `paywall-step` (author G)
- [x] 19 `price-calculator` (author G)
- [x] 20 `product-configurator` (author G)

### Stage 4 — Scale and navigation (scenarios 21–24), hand-written React UIs for 3–4 scenarios, gallery page in the docs

- [x] 21 `fifty-steps` (author H)
- [x] 22 `url-synced` (author H)
- [x] 23 `review-and-edit` (author H)
- [x] 24 `nested-wizard` (author H)
- [x] Hand-written React UIs for four scenarios: `examples/react-examples/src/showcase` (`checkout`, `appointment-booking`, `job-application`, `product-configurator`), each built on the scenario's own definition, types and mock services through the `./scenarios/*` subpath, with a test file per example and one for the view. Their author's workarounds for library findings are listed per finding in the findings log ("Asserted as it is"), and what was awkward without being a bug under "API friction".
- [x] Gallery in the docs: the Examples section (`packages/docs/examples/`, `/examples/` on the site), an overview with a feature → scenarios index and one page per scenario with its features, a table of its steps and transitions, its walkthroughs and its definition. The pages and the sidebar (`packages/docs/.vitepress/examples-sidebar.ts`) are generated from the registry by `examples/scenarios/scripts/docs-gallery/generate.ts` and committed. `pnpm --filter @wizardkit/example-scenarios docs:gallery` writes them; `examples/scenarios/tests/docs-gallery.test.ts` fails while they differ from what the registry generates.

### Consolidation after stage 4

Eight authors wrote stages 2–4 in parallel and were not allowed to touch the harness, the README, the findings log or the library. They reported harness defects, README errors and library findings in eight separate files. One pass then put it together:

- [x] Harness defects fixed, each with a negative test:
  - `expect.isValid` was accepted and never compared. It is compared now. Eight walkthroughs turned red (four of `schema-registration`, per library), all of them real mismatches of FINDING-6, 7 and 9: their markers got the `isValid` key. Three marked steps that had left `isValid` out on purpose state it now, with the marker key (`flight-check-in / validate-then-back`, `fifty-steps / leave-while-validating`, `job-application / reload-mid-flow`). No expectation in the catalog or the probes was wrong. The detour that routed `isValid` through the fixture is gone: `tests/feedback-form.test.ts` is deleted, and the block of `tests/schema-registration.test.ts` removed.
  - The registry check lost a `preload` that was left `pending`. Fixed; three walkthroughs of `fifty-steps` with a preload in flight moved in from its dedicated test.
  - A marker could not be scoped below an environment: runner ids, `runners`, several markers per step and `stops` (see "Tests"). Four workarounds became registered, marked walkthroughs, and nine per-app test files that only existed for them were deleted.
  - The headless driver's `dispose()` waited for `machine.destroy()` without a bound: it fails after the driver's timeout now.
  - A rejected `validateAll()` (an aborted wizard) was recorded as a broken contract in a runner and as a refusal headless: a refusal in both now.
  - Walkthrough tests are named in full (`it.each("$name")` cut the name off), so `-t "<scenario> / <walkthrough>"` finds them.
- [x] The Scenarios views of the four apps list all 24 scenarios under their group headings (their tests are driven by the registry, and a registry test pins the 24 ids, their order and their folders). With 24 entries the list had pushed the runner out of sight, so it scrolls on its own now (`max-height`, `overflow-y: auto`). That is CSS read, not CSS seen: no browser was available.
- [x] README of `examples/scenarios` brought in line with what the authors found (the notes on gates in guards and resolvers, what `trackWork` hides, markers, the steps after a marked step, plugin hooks and `busy`, the fixture recipes, StrictMode, counts across environments, developing a scenario before it is registered).
- [x] One findings log: 34 findings (5 from stage 1, 29 new from 39 reports), every reproduction run again, a triage table, the decisions that are open, the observations by topic.
- [x] The whole repository green: `pnpm lint:fix`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`, `pnpm test -- --coverage`, `pnpm knip`, `pnpm syncpack:lint`.

### Closing pass

An independent reviewer audited the findings log and the harness. One pass then took their conclusions as input, checked each against the code and the reproductions, and closed the branch. Nothing under `packages/{core,state,react,vue,svelte,solid}` was changed.

- [x] **Harness defects from the review**, each fixed with a negative test:
  - `it.fails` pins could pass for the wrong reason. All 11 are ordinary tests with `expectKnownMismatch` now, which compares with the exact recorded wrong value and says what to change when the bug is fixed.
  - A marker could certify a state the wizard only passes through. A marked step now has to show the announced mismatch on every read of a stability window (15 ms, at least three reads) before it counts as failed as announced. A marker that announces only the result of an action waits for nothing.
  - `trackWork()` changed valid definitions: a lazy loader lost its receiver, and a hook on a prototype was dropped. It preserves receivers, prototypes, synchronous returns and throws now; bare-versus-tracked equivalence tests.
  - `stops` was checked per marker. The registry test follows the stops of a walkthrough runner by runner and fails when together they leave no runner for a step; a stopped run reports the steps it did not run.
  - One "busy" problem covered work, flags and unowned actions. They are three problems now; an unowned action cannot be marked.
  - `remount` forgot pending actions silently. The step names the ones it abandons (`abandons`), in the interpreter and in the registry check; two walkthroughs say so.
  - A gate was any string. A run that ends with a gate that was held or released and that no mock reached fails.
  - The two residual risks are documented in the README ("What idle means, and what it does not cover", "What the watching changes"), and the guard half of FINDING-5 has its permanent bare-machine pin (`tests/insurance-quote.test.ts`).
- [x] **Findings log revised**: FINDING-3 split (the lock is FINDING-35), FINDING-34 widened (a destroyed machine goes on working, no race needed), FINDING-36 added (a same-task remount loses a pending draft), five findings reclassified as contract gaps, two raised to Medium, six entries corrected and two repaired, the reviewer's recommendation under each of the 15 decisions, six missing decisions, a proposed fix order, a complete "asserted as it is" index and an "API friction" section.
- [x] **One vocabulary for `features`**: `FEATURE_GROUPS` in `src/features.ts`, a union type, so a misspelling does not compile; every scenario rewritten to it; `tests/features.test.ts` holds each scenario to its list in both directions where use can be detected. The docs generator groups by the vocabulary and has no normalisation of its own.
- [x] **Docs**: the two definition files that pointed into the findings log are reworded and imported like the other 22; the deploy workflow and the Turbo inputs of the docs build watch the scenario definitions; `*.dev.test.ts` is ignored by git.

**Final counts.**

| | |
|---|---|
| Scenarios | 24, in 5 groups (3 basic, 6 branching, 5 async, 6 state, 4 scale) |
| Walkthroughs | 295 (all 295 run headless, 291 in the runners), 3552 steps; plus the two runner probes |
| Findings | 36: 9 High, 21 Medium, 6 Low; 19 defects, 8 defect-or-docs, 5 contract gaps, 3 docs, 1 types-and-docs |
| Marked steps | 83 (3 of them in the probes), for 23 findings; one marker stops a walkthrough (`onboarding-funnel / resumed-session` under React StrictMode, 11 steps not run there) |
| Pins (`expectKnownMismatch`) | 19, for 10 findings; no `it.fails` |
| Decisions open | 21 |
| Feature vocabulary | 130 names in 10 groups, every one listed by at least one scenario |
| Dedicated test files | 16 in `examples/scenarios/tests`, 7 in the example apps |

| Workspace | Test files | Tests | Wall time of one run, alone (three runs) | Before the closing pass |
|---|---|---|---|---|
| `@wizardkit/example-scenarios` | 23 | 1668 | 71.3 / 72.5 / 71.5 s | 70 s (20 files, 1596 tests) |
| `@wizardkit/react-example` | 11 | 706 | 58.1 / 59.4 / 59.2 s | 58 s (5 files, 650 tests, before the showcase tests) |
| `@wizardkit/vue-examples` | 4 | 327 | 41.0 / 40.9 / 40.8 s | 41 s |
| `@wizardkit/svelte-example` | 3 | 627 | 82.4 / 82.1 / 81.2 s | 80 s |
| `@wizardkit/solid-example` | 2 | 314 | 29.1 / 28.9 / 28.8 s | 28 s |
| the six library packages | 114 | 1151 | 3.5 to 9 s each | unchanged |

`pnpm test` at the root takes 1 min 15 s to 1 min 21 s on the same 18-core laptop (17 test tasks in parallel), 1 min 32 s with `--coverage`. Every example suite was run three more times alone after the harness changes, 15 runs, no failure; together with the root runs each suite passed six times in a row.

**What the stability window costs.** Measured in the scenarios suite, the walkthroughs headless and twice through the vanilla runner, with the window at its default (15 ms) and switched off: 78.5 s against 75.0 s of test time, 72.4 s against 69.6 s on the clock. About 3 s, or 4%, for about 150 executions of a marked step whose announced mismatch is in the state (52 of the 83 marked steps; the 31 that announce only a result do not wait). The other suites pay in proportion to the runners they have: an estimated 1 to 2.5 s each. Nothing else in the closing pass is measurable: the gate check and the remount check are set lookups.

**Where the time goes.** In every suite one file takes all of it, and its tests run one after another: `tests/dom-driver.test.ts` 67 of 72 s (the catalog twice, for two ways of rendering), `scenario-runner.test.*` 55 s in React (two modes), 40 s in Vue, 80 s in Svelte (two APIs), 27 s in Solid. The headless walkthroughs take 6 s. No single test is slow: a walkthrough takes 75 to 130 ms through a runner (about 12 steps at 6 to 11 ms, the floor of a driver that reads at the start of a task and polls every 5 ms), and the catalog runs about 2700 times over (295 headless, 291 in each of eight runner variants, the probes). On a CI machine with four slower cores the test job is expected to take three to five minutes; that was not measured. Options, none of them implemented:

1. Split the one long test file of each suite into several (one per scenario group and one for the probes), so that Vitest runs them on separate workers. Nothing is weakened. On this laptop that should bring a suite to a third or a quarter of its time; on four shared cores it helps only together with the next item.
2. One CI job per example workspace (a matrix) instead of one `test` job: less wall time, more runner minutes.
3. Let Turbo cache the `test` task of the example workspaces (it is `"cache": false` today), with the built packages among the inputs, so a change that touches neither `packages/` nor `examples/` runs none of them. Needs a remote cache or `actions/cache` for `.turbo`.
4. Run the examples without `--coverage` in CI: it costs 10 to 30% (React 58 → 75 s, Vue 41 → 51 s) for numbers nobody reads.
5. Run the catalog through the vanilla runner in one way of rendering and only the probes in both: 30 s less in the scenarios suite, at the price of testing the DOM driver against one rendering model for the catalog.
6. Not recommended: a subset of the catalog under StrictMode or for the second Svelte API. FINDING-29 shows in exactly one of those.

**Open harness wishes.** Requested by the authors and deliberately not built in the consolidation. Each is a new walkthrough action or a new observation, and each was worked around in a way the README now describes:

- **A data patch.** A walkthrough can only `fill` one field of the current step. Data that no field writes (the `travellers` list of `nested-wizard`, a nested object such as an address in `schema-registration`) comes from a `resets` preset or goes to a dedicated test. Wanted: `{ do: "patch", data }` with a runner control for it, and fields that write a nested property.
- **A clock.** The analytics plugin takes `now`; a walkthrough moves it with a gate that is a gate in name only (`{ do: "release", gate: "elapse:4000" }`). Wanted: `{ do: "advance", ms }`.
- **An outside event.** Aborting the context signal, a server push, a timer: folded into a mock service today (the session that "ends at check 2"). Wanted: `{ do: "emit", event }` handed to the fixture.
- **What `onError` received, in a runner.** `expect.events` is headless only, so FINDING-10 is marked for the machine although the bindings pass the same callback through. Wanted: an element of the runner contract for the errors `onError` got.
- **"Either of two outcomes".** A marker states one expected outcome. Where the library could be fixed in two ways the step is written for one of them (the findings log lists them under "Decisions needed").
- **`loan-application / reset-while-scoring`** and **`eligibility-screener / left-the-step-while-rules-load`** could now assert the stale navigation slice with a marker for the bindings (FINDING-18). Only `stale-navigation-after-reset` does.

### Stage 5 — Playwright smoke tests (only if needed)

- [ ] Optional, not started. Everything so far runs in jsdom. A browser would add: real focus and keyboard order in the runners, the real `localStorage` / `sessionStorage` and a real reload for scenarios 15–17, the real address bar for scenario 22, and the layout of the Scenarios views with 24 entries, which no test here can see.

### What remains

1. **The library fixes**: a separate piece of work, in the order of "Proposed fix order" in the findings log, grouped by root cause: (1) destruction, cancellation and supersession around side effects (34, 23, 35, 22); (2) coherent validation and submission (8, 6, 7, 10, 25, then 9); (3) speculative promise handling (5); (4) plugin ownership across teardown and remount (29, 31, 36); (5) navigation outcome and availability (2, 3, 21, 17, 18, 24); (6) persistence and observer semantics (26, 28, 30, then 27); (7) status and progress derivation (15, 19, 16, then 32); (8) examples, types and small validator behaviour (20, 11, 33, 1, 14, then 12, 13 and 4). Each fix removes its markers, replaces its pins with plain assertions, visits the assertions listed for it under "Asserted as it is" and removes the showcase workarounds named there.
2. **The decisions** (21 of them, "Decisions needed" in the findings log) before the fixes that depend on them. Fifteen carry the reviewer's recommendation; six were found missing and have none.
3. **Optional Playwright smoke tests** (stage 5).
4. **CI time**: the options listed under "Where the time goes", none implemented.

**Verification for every stage:** `pnpm lint:fix`, `pnpm typecheck`, `pnpm test`, `pnpm build`, `pnpm knip`, `pnpm syncpack:lint`.
