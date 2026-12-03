# @wizardkit/example-scenarios

A catalog of realistic wizards, written once without a framework and run everywhere:

- headless, on a real `WizardMachine`;
- through a generic `ScenarioRunner` in the React, Vue, Svelte and Solid example apps.

A scenario is a wizard definition, the form fields of each step and a set of walkthroughs. A walkthrough is a scripted user session with expectations. The same walkthrough runs in both environments, so each one tests the core and all four bindings.

The package is private and has no build step. The example apps and Vitest import the TypeScript sources.

## Entry points

| Import | Contents | Used by |
| --- | --- | --- |
| `@wizardkit/example-scenarios` | Types, `defineScenario`, `createGates`, the registry, the runner contract helpers and `createRunnerController`. No DOM, no test code. | Example apps, tests |
| `@wizardkit/example-scenarios/testing` | `runWalkthrough`, `assertWalkthrough`, `createMachineDriver`, the runner probes (`probeScenario`, `asyncProbeScenario`, `probeCases`, `probeFailureCases`), the console guard (`watchConsole`, `expectQuietConsole`). No DOM. | Tests |
| `@wizardkit/example-scenarios/dom` | `createDomDriver`, `RunnerContractError`. Needs a DOM. | Binding tests |
| `@wizardkit/example-scenarios/scenarios/<group>/<id>/<file>` | One source file of a scenario: its definition, its types, a helper. | Dedicated tests in the example apps |

The last entry is for a dedicated test of one binding that needs more of a scenario than the registry hands out: the inner definition of `nested-wizard`, the router of `url-synced`. Name the file, without its extension (`…/scenarios/scale/url-synced/router`, `…/scenarios/state/paywall-step/index`).

The Scenarios view and the generic runner of an app import the first entry only. A hand-written example imports through the last one as well: the React showcase (`examples/react-examples/src/showcase`) builds a UI of its own on the definition, the types and the mock services of four scenarios (`…/scenarios/branching/checkout/definition`, `…/scenarios/async/appointment-booking/booking-api`, …). Whatever such an example imports is part of what a scenario offers: renaming a file of a scenario means a look at `examples/*/src`.

Nothing imports `vitest`. A failed walkthrough is a thrown `WalkthroughError`.

## Layout

```
src/
  types.ts                 Scenario, FieldSpec, Walkthrough, Expectation, WizardDriver
  features.ts              FEATURE_GROUPS: the vocabulary of Scenario.features
  define-scenario.ts       defineScenario(): type-checks a scenario, then erases its types
  gates.ts                 createGates(): when a mock service answers
  registry.ts              scenarioGroups, scenarios, getScenario, walkthroughCases
  runners.ts               the runner ids, and where a knownIssue marker applies
  runner-contract.ts       TEST_IDS and the rules shared by every runner
  runner-controller.ts     the part of a runner that needs no framework
  work.ts                  trackWork(): which code of a scenario is still running
  testing/
    run-walkthrough.ts     interprets a walkthrough against a WizardDriver
    machine-driver.ts      WizardDriver over WizardMachine
    dom-driver.ts          WizardDriver over the data-testid contract
    field-values.ts        which values a field kind accepts
    compare.ts             how the harness compares and prints values
    known-mismatch.ts      expectKnownMismatch(): a library bug pinned in a dedicated test
    probe-scenario.ts      runner probe: controls, a plugin veto, a throwing cancel handler
    probe-async-scenario.ts  runner probe: everything that takes time
    console-guard.ts       fails a test that writes to console.error / console.warn
  scenarios/
    <group>/index.ts       the group's scenarios, in catalog order
    <group>/<id>/          one scenario: index.ts, types.ts, definition.ts, fields.ts, walkthroughs.ts
tests/
  walkthroughs.test.ts     registry checks + every walkthrough and the probes, headless
  run-walkthrough.test.ts  the interpreter fails when it should
  dom-driver.test.ts       every walkthrough and the probes through the DOM driver (jsdom),
                           one test per contract rule the driver enforces
  runner-controller.test.ts  the controller, trackWork, the gates, the field values
  authoring-types.test.ts  compile-time checks of the authoring types
  features.test.ts         every scenario lists the features it uses and shows the ones it lists
  docs-gallery.test.ts     the committed pages of the docs are what the registry generates
  fixtures/vanilla-runner.ts  reference runner in plain DOM
  fixtures/feature-evidence.ts  how a feature shows in the sources and the walkthroughs of a scenario
  fixtures/unhandled-rejections.ts  counts the promise rejections nobody handled
  <scenario-id>.test.ts    dedicated tests of a scenario (see "What a walkthrough cannot express")
scripts/
  docs-gallery.mjs         writes the Examples section of the docs (docs:gallery)
  docs-gallery/generate.ts builds its pages from the registry
```

## Commands

```sh
pnpm --filter @wizardkit/example-scenarios test        # headless + DOM driver
pnpm --filter @wizardkit/example-scenarios typecheck
pnpm --filter @wizardkit/example-scenarios lint:fix

# The Examples section of the docs (packages/docs/examples and its sidebar) is
# generated from the registry and committed. Write it again after a change to
# a title, a summary, a feature, a step, a transition or a walkthrough title;
# tests/docs-gallery.test.ts fails until it is. --check writes nothing.
pnpm --filter @wizardkit/example-scenarios docs:gallery
pnpm --filter @wizardkit/example-scenarios docs:gallery --check

# From examples/scenarios: one file, or one walkthrough by name
pnpm exec vitest --run tests/walkthroughs.test.ts
pnpm exec vitest --run -t "checkout / delivery-card"
```

A walkthrough is one test named `<scenario id> / <walkthrough id>`, in full, in every workspace: headless, twice through the vanilla runner (two ways of rendering), and once per runner of an app. `-t` matches that name, so `-t "checkout /"` runs every walkthrough of a scenario. It runs nothing else: the registry checks of the scenario (`scenario checkout > …`) and its dedicated tests have other names. Before a scenario is called done, run the files: `tests/walkthroughs.test.ts`, `tests/dom-driver.test.ts` and `tests/<scenario-id>.test.ts`.

Tests run against the core sources (`packages/core/src`), so a library change needs no rebuild here. The example apps resolve `@wizardkit/*` to the built packages, so their tests need `pnpm build` first. `pnpm test` at the repo root does that.

## Writing a scenario

1. Create `src/scenarios/<group>/<scenario-id>/`.
2. Export the scenario from its `index.ts` with `defineScenario`.
3. Add it to the array in `src/scenarios/<group>/index.ts`. Nothing else changes: the registry concatenates the five group arrays.

A scenario touches no shared file. If one seems to need a change to `types.ts`, a driver or a runner, read "What a walkthrough cannot express" first.

```ts
// src/scenarios/basic/newsletter-signup/index.ts
export const newsletterSignup = defineScenario<NewsletterData>({
	id: "newsletter-signup",
	group: "basic",
	title: "Newsletter signup",
	summary: "The smallest useful wizard: three linear steps and required fields.",
	// From the vocabulary of src/features.ts, in its order (see "Features").
	features: [
		"createLinearWizard",
		"requiredFields",
		"WizardMachine.goPrevious",
		"WizardMachine.goBack",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"GoToOptions.skipGuards",
		"GoToOptions.skipLifecycle",
		"WizardMachine.reset",
		"WizardMachine.cancel",
	],
	create: () => ({
		definition: createNewsletterDefinition(),
		initialData: { ...initialNewsletterData },
	}),
	fields: newsletterFields,
	walkthroughs: newsletterWalkthroughs,
});
```

Rules:

- The data type is a `type` alias, not an `interface`, and has no optional properties. `initialData` holds a value for every property.
- `create()` returns a new definition, new data and new mocks on every call. Nothing is shared between two calls, except through a fixture (below).
- `create()` works with no argument. Mock services are in memory, instant and reliable by default.
- A scenario with failure switches declares its own options type that extends `ScenarioCreateOptions`, and passes it as the second type argument: `defineScenario<CheckoutData, CheckoutOptions>`. Options are plain data. A walkthrough sets them in `options`.
- At least one walkthrough runs in a runner. Every scenario is listed in the Scenarios view of the example apps, so the runners must be held to one path through it.
- The sources are compiled by all four example apps, each with its own compiler options. The package `tsconfig.json` enables the strictest of them. No enums, no parameter properties, no Node APIs, `import type` for types.
- React runs every walkthrough a second time under StrictMode, where the wizard is built twice. Do not assert what happens while a wizard is built or destroyed: how often a hook of the **initial** step ran, how often a plugin saw `onInit` or `destroy`. Do not make a service the initial step calls fail "on the second call". Counts of what an action triggers are the same in both modes.
- Under StrictMode the wizard is built twice from the same plugin objects, and every plugin sees `onInit`, `destroy`, `onInit`, whatever its place in the list: the first wizard has torn every plugin down before the second one initialises it. A stateful plugin of a scenario therefore starts from a clean state in `onInit` and releases in `destroy` what `onInit` acquired, and that is all it has to do. Register plugins in the order the scenario needs: `onboarding-funnel` and `price-calculator` register `createPersistencePlugin` **first**, with other plugins after it, and their walkthroughs run to the end under every runner (`onboarding-funnel / resumed-session`, `price-calculator / remount-keeps-quote`). A plugin registered before the persistence plugin is told of the restore with `onRestore`; `onboarding-funnel / resumed-session-persistence-last` runs that order. What its callbacks hear on the reload then differs under StrictMode (the plugins are initialised a second time on the wizard that was restored already), so that walkthrough asserts the analytics report there, not the callbacks.
- Counts of what an action triggers are not the same headless and in a runner when the action is a `fill` of several fields. Headless the fields are written back to back in one task; a runner types them one after another, a task each. A side effect that is debounced or deferred (the persistence plugin with `debounceMs: 0`, a save per change) therefore happens once headless and once per field in a runner. A walkthrough that lists the requests a service received fills one field per step.
- A guard and a transition resolver are called more often than the user navigates. The machine calls the resolver of the current step, and the guard of the step it leads to, to compute `progress.isLastStep`: once for a step and the data it holds, when its snapshot is first read in that state (not again after a write that changed neither, such as a validation verdict or a status). The bindings call them in the background after every change to derive `canGoNext`, `isLastStep` and `availableSteps`. Keep them free of side effects and do not count their calls. A service they ask can be counted once it remembers its answers and joins a question that is still open (`loan-application`: `fixture.scored` holds one entry per distinct application in every environment).
- A resolver or a guard may fail either way, by throwing or by returning a promise that rejects. The machine reports both through `onError`, once for the step and the data it found the failure with when it computed `progress`, and never leaves the promise as an unhandled rejection (that was FINDING-5). A guard built with `andGuards`, `orGuards` or `notGuard` is as synchronous as its parts: built from plain functions it answers, and throws, at once. **No walkthrough checks "no unhandled rejection"**: `trackWork()` attaches a handler to every promise a function of the definition returns, so inside the harness a promise the library dropped would be handled anyway and the console would stay quiet. A scenario that has a failing resolver or guard on purpose asserts it with a dedicated test on a bare `WizardMachine`, built from `scenario.create()` without the harness, that records the `unhandledRejection` events with their reasons (`tests/payment-confirmation.test.ts` for an async resolver, `tests/insurance-quote.test.ts` for a guard built with `andGuards`).
- One field may be listed on two steps: the registry only refuses a duplicate within one step. That is the way to let a walkthrough change, on the current step, the answer the guard of that very step reads (`addNamedDriver` in `insurance-quote`).

### While a scenario is not registered yet

Step 3 puts a scenario into every test run of five workspaces. Until it passes, leave it out of the group index and run it from a throwaway test file that is not committed (`tests/<scenario-id>.dev.test.ts`):

```ts
// @vitest-environment jsdom
import { afterEach, describe, it } from "vitest";
import { walkthroughCases } from "../src";
import { myScenario } from "../src/scenarios/async/my-scenario";
import { assertWalkthrough, createMachineDriver } from "../src/testing";
import { createDomDriver } from "../src/testing/dom-driver";
import { mountVanillaRunner } from "./fixtures/vanilla-runner";

afterEach(() => document.body.replaceChildren());

describe("my-scenario, not registered yet", () => {
	for (const { name, scenario, walkthrough } of walkthroughCases("machine", [myScenario])) {
		it(`${name} (machine)`, () => assertWalkthrough(scenario, walkthrough, createMachineDriver));
	}
	for (const { name, scenario, walkthrough } of walkthroughCases("dom", [myScenario])) {
		it(`${name} (vanilla)`, () =>
			assertWalkthrough(scenario, walkthrough, ({ scenario, createOptions, fixture }) => {
				const { unmount } = mountVanillaRunner(document.body, scenario, { createOptions, fixture });
				return createDomDriver(scenario, { runner: "vanilla", unmount });
			}));
	}
});
```

The registry checks do not see such a scenario: what they would say (a pending action that is never collected, a marker that applies nowhere, a field that no step declares) shows up when it is registered, so register it before the walkthroughs are final. The vanilla runner sits on `WizardMachine`: it does not have the bugs of `@wizardkit/state` and the bindings. For those, the same throwaway file in an app, with the scenario imported through the subpath export and the `connect` of that app's `tests/scenario-runner.test.*`:

```ts
import { walkthroughCases } from "@wizardkit/example-scenarios";
import { myScenario } from "@wizardkit/example-scenarios/scenarios/async/my-scenario/index";
```

React runs everything twice (plain and StrictMode), Svelte once per API. A scenario with plugins, storage or anything asynchronous has to be seen in all four apps before it is registered: the headless run and the vanilla runner agree with each other far more often than with a binding.

### Features

`features` says which features of the library the scenario exercises. The docs build their feature index from it (`packages/docs/examples/index.md`), so the names are a fixed vocabulary: `FEATURE_GROUPS` in `src/features.ts`, grouped under the headings of that index. `Feature` is the union of the names, and a name that is not among them does not compile.

- An export of `@wizardkit/core` is named as it is exported: `createWizard`, `requiredFields`, `WizardStepLoadError`, `RouterContext`.
- A member is `Owner.member`, the owner being the exported type: `StepBuilder.nextWhen`, `GoToOptions.skipValidation`, `PersistencePluginConfig.debounceMs`, `WizardPlugin.beforeTransition`. Never the bare word: `validate`, `version` or `onComplete` alone do not say whose they are.
- `WizardMachine.<method>` also stands for the action of that name in a binding, and `StepBuilder.<method>` / `WizardBuilder.<method>` for the property of that name in a definition written as an object.
- `loading.<flag>` and `navigation.<flag>` are the slices of a binding.
- A behaviour that is no single API is one of the phrases of the group "Behaviours": `"async validator"`, `"superseded operations"`, `"deep link"`.

What is listed, and what `tests/features.test.ts` holds a scenario to:

- **An API of the definition and an action of a walkthrough are listed whenever they are used**, in both directions: a builder method, a validator or a guard factory, a plugin and the keys of its configuration, `goTo` and its options, `reset`, `cancel`, `validate`, `validateAll`, `preloadStep`. A scenario that calls `.nextWhen()` and does not list `StepBuilder.nextWhen` fails the test, and so does one that lists it and never calls it.
- **State the wizard reports, machine-only methods and behaviours are listed when the scenario is about them**: `WizardState.progress`, `navigation.isLastStep`, `WizardMachine.clearHistory`, `"early exit"`. Here the test checks one direction: a listed one must be shown, by an expectation of a walkthrough or by a dedicated test. `WizardMachine.updateField` is of this kind too: every `fill` calls it.
- The list is in the order of the vocabulary, and nothing of the catalog's own harness is a feature: a field's `visibleWhen`, options that depend on the data, a gate.

A feature that the vocabulary lacks is added to `FEATURE_GROUPS`, with a line in `FEATURE_DETECTORS` (`tests/fixtures/feature-evidence.ts`) that says how its use shows. A feature no scenario lists fails the test, so the vocabulary cannot grow ahead of the catalog. After a change, run `docs:gallery`.

### Fields

`fields` maps a step id to the controls the generic renderer shows on that step. A step without controls can be left out.

| `kind` | Control | Value written to the data | Type of the data property |
| --- | --- | --- | --- |
| `text`, `email`, `password` | `<input type={kind}>` | any string, `""` when empty | `string` |
| `textarea` | `<textarea>` | any string | `string` |
| `date` | `<input type="date">` | `YYYY-MM-DD`, `""` when empty | `string` |
| `select` | `<select>` with a placeholder option | an option value, or `""` for the placeholder | a string type that includes `""` |
| `radio` | One `<input type="radio">` per option | an option value. A radio group cannot be cleared. | a string type |
| `number` | `<input type="number">` | a number, `null` when the input is empty | `number \| null` |
| `checkbox` | `<input type="checkbox">` | `true` or `false` | `boolean` |

The compiler holds `name` to the last column. A `number` field on a property of type `number` does not compile, because emptying the input writes `null`. A `select` on `"s" | "m"` does not compile, because its placeholder writes `""`.

`options` of a `select` or a `radio` is a list, or a function when the choices depend on something. It gets the wizard data and the `context` of the scenario instance:

```ts
// Cascading choices: the options depend on another field.
{ kind: "select", name: "city", label: "City", options: (data) => CITIES[data.country] ?? [] }

// Loaded choices: the step's onEnter put them into a service of the context.
{
	kind: "select",
	name: "slot",
	label: "Time",
	options: (_data, context) => (context as BookingContext).slots.loaded,
}
```

Option values are non-empty and unique. When the data holds a value the field does not offer at the moment, the control shows "nothing chosen" (the placeholder of a select, no radio checked) and the data keeps the value. `fill` only accepts a value the field offers at the moment.

A hook cannot write wizard data, so what it loads lives in a service of the context, and `options` reads it from there. A runner reads the options again whenever the wizard state changes. It shows a step it navigated to after that step's `onEnter` has ended, so the loaded options are there. The **first** step is different: it is shown while its `onEnter` is still running (`isEntering` is on until it has ended). Do not let the options of the first step depend on its own `onEnter`.

`visibleWhen(data)` hides a field. Hiding never clears the value.

#### Dependent fields

A field whose value follows from other fields is written by the scenario's `derive`, the application code a form would have:

```ts
create: () => ({
	definition: createCalculatorDefinition(),
	initialData: { ...initialData },
	// Called after every data change. What it returns is written with updateData.
	derive: (data, changedFields) =>
		changedFields.includes("quantity") || changedFields.includes("price")
			? { total: data.quantity === null ? null : data.quantity * data.price }
			: undefined,
}),
```

A runner passes it to the binding as `onDataChange` and writes the result with `updateData`; headless the driver does the same on the machine. Return `undefined` when nothing depends on the changed fields. The write is a data change itself and calls `derive` again, with the dependent fields as `changedFields`: a value that the data already holds is not written, which is what ends the chain. This is also how a cascading reset is written: `changedFields.includes("model") ? { colour: "" } : undefined`.

### Walkthroughs

```ts
const requiredFieldsRefused: Walkthrough<NewsletterData> = {
	id: "required-fields-refused",
	title: "Refuses to move on while a required field is empty",
	steps: [
		{
			do: "next",
			refused: true,
			expect: { step: "email", errors: { email: "email is required" } },
		},
		{ do: "fill", data: { email: "ada@example.com" } },
		{ do: "next", expect: { step: "preferences", errors: [] } },
	],
};
```

Each step is an optional action followed by an optional expectation. A step without `do` only checks the state.

| Action | What the user does | Calls |
| --- | --- | --- |
| `{ do: "fill", data }` | Types into or toggles the fields, in key order | `updateField(name, value)` per field |
| `{ do: "next" }` | Presses the primary button | `submit()` when `progress.isLastStep`, else `goNext()` |
| `{ do: "previous" }` | Presses Back | `goPrevious()` |
| `{ do: "goTo", step, options? }` | Clicks a step in the step list | `goTo(step, options)` |
| `{ do: "reset" }` | Presses Reset | `reset()` |
| `{ do: "reset", to }` | Presses "Reset to …" | `reset(data)` with `ScenarioInstance.resets[to]` |
| `{ do: "cancel" }` | Presses Cancel | `cancel()` |
| `{ do: "validate" }` | Presses Validate | `validate()` |
| `{ do: "validateAll", updateStatuses? }` | Presses one of the two "Validate all" buttons | `validateAll({ updateStatuses })` |
| `{ do: "preload", step }` | Presses the Preload button of a step | `preloadStep(step)` |
| `{ do: "back", steps }` | Headless only | `goBack(steps)` |
| `{ do: "await", pending }` | Waits for an action that was left pending | nothing |
| `{ do: "release", gate }`, `{ do: "hold", gate }` | Nothing: the test opens or closes a gate of a mock service | `fixture.gates` |
| `{ do: "remount", abandons? }` | Reloads the page | unmounts the runner, mounts a new one |

- `fill` only accepts fields that are rendered on the current step: listed in `fields` for that step and visible. It only accepts values the control can hold: no line breaks in a text input, a real date as `YYYY-MM-DD` in a date input, a finite number or `null`, an option the field offers. Both drivers check this before they write.
- A `fill` of several fields is one task headless and one task per field in a runner. Whatever a data change triggers with a delay (a debounced save, a deferred request) is counted differently in the two: fill one field per step where a count is asserted.
- `cancel` is always asynchronous in a walkthrough. The headless driver registers `events.onCancel` to record the event, and a binding always registers it too, so the machine's "`cancel()` behaves like `reset()` when no handler is registered" is not what either environment sees.
- `back` has no control in the runners. `goBack` is deprecated and the Solid binding does not expose it. A walkthrough that uses it declares `environments: ["machine"]`.
- `reset` with `to` needs the data set in the instance: `create: () => ({ …, resets: { template: { …templateData } } })`.

`next` decides between `submit()` and `goNext()` with `snapshot.progress.isLastStep`. That flag is synchronous and conservative. When the next step is resolved asynchronously (an async resolver or guard), it stays `false`, the button reads "Next" and `goNext()` is called. `goNext()` completes the wizard when there is no next step.

#### How an action ends

Without a flag an action must go through. Two flags say otherwise:

| Flag | Meaning | A binding | `WizardMachine` |
| --- | --- | --- | --- |
| `refused: true` | The wizard says no: validation failed, there is no step to go to, another navigation or a cancel is in flight, something threw. For `cancel`: a cancel handler threw. | resolves `false` (`cancel()` rejects) | rejects |
| `dropped: true` | The move is silently not made: a plugin vetoed it, a `reset()` / `cancel()` superseded it, or the data changed while it was being decided (after its validator was called and before it had left the step, or before the completion handler was called). A move that is dropped is dropped whatever its request does afterwards: when that fails, nobody is told and the call still resolves. | must resolve `false` | resolves |

`dropped` is the one ending that differs between the environments, and the interpreter knows it. Write it once:

```ts
{ do: "next", dropped: true, expect: { step: "form", banner: null } }
```

The machine says which of the three it was: it resolves `"vetoed"`, `"superseded"` or `"outdated"` (`NavigationOutcome`), and the headless driver checks that a `dropped` move resolved one of them, and that a move that goes through resolved `"done"`. A binding resolves `false` for all three, `true` for `"done"` only. (Until FINDING-2 and FINDING-3 were fixed the bindings resolved `true` in all three cases.)

A move that is **taken back** is no dropped move: when the target's `onEnter` fails, the wizard returns to the step it left and the move is `refused` (the machine rejects with the hook's error, a binding resolves `false`, the banner shows it); the same click tries again (`appointment-booking / times-fail-to-load`, `url-synced / blocked-navigation`). What the step it left ran (`onSubmit`, `onLeave`, the `leave:` event) ran once per click.

Back on a completed wizard is `refused` like every other move ("Wizard is already completed"), and a runner offers neither Back nor Next there (`navigation.canGoPrevious` and `navigation.canGoNext` are `false`).

A walkthrough gets a move dropped for its data by typing while the move waits at a gate: a runner never disables a control (contract rule 4), and a `fill` during a pending `next` is what an impatient user does. The hooks that had run by then have run (`onSubmit`, a plugin that said yes), and they run again when the walkthrough presses the button a second time: assert both.

Two things about a dropped move have their own walkthroughs, and a scenario that comes near them asserts them the same way:

- **A patch that `onSubmit` returns is the move's own write.** An `onSubmit` that stores what its request produced (the id of a record) returns it, and the wizard applies it only if nobody typed meanwhile. A move that is dropped drops the patch with it: after the `await` the data holds what was typed and not the id, and the fixture shows that the request was made all the same (`identity-verification / double-click-during-a-check`, `reference-from-the-first-check`, `outage-on-the-first-check`; the probe `patch-from-a-lazy-onsubmit` for a lazily loaded hook and a dependent field).
- **The last moment a `fill` drops a submit is the call of the completion handler.** While `onComplete` is running (`busy: [..., "onComplete"]`) a `fill` drops nothing: the handler was called with what was validated, and when it answers the wizard is completed. `fixture` shows what was sent, `data` what was typed afterwards (`identity-verification / edit-while-the-application-is-filed`). A `fill` at an earlier gate of the same click (`validate`, `onSubmit`) still drops it.

A `cancel` goes through when its handlers have answered and it has reset the wizard. A second `cancel` while one is pending joins it and ends with it, the same way. A `cancel` that a `reset` superseded goes through as well (its promise resolves), without having reset anything: assert what it left alone (`data`, `events`), not how it ended.

For `validate` and `validateAll`, `refused` means the call rejected: the wizard was aborted (`WizardAbortError`). An invalid step is not a refusal: the action goes through and `errors`, `isValid` or `summary` say what was found. `preload` never fails as an action, in a binding and headless: the navigation that needs the step reports the failure. `dropped` has no meaning for `cancel`, `validate`, `validateAll` and `preload`.

#### Expectations

| Expectation | Checks | Environment |
| --- | --- | --- |
| `step` | Current step id | both |
| `completed` | `isCompleted` | both |
| `isLastStep` | `progress.isLastStep`, i.e. whether the primary button submits | both |
| `isValid` | `isValid`: what the last validation said. It follows the validation, not the data: it stays `false` after the field was corrected until something validates again, and a move to another step sets it `true`. | both |
| `errors` | Validation errors. A list names exactly the keys with an error, `[]` means none. A record also checks the messages. | both |
| `banner` | Message of the last error that was not a validation failure, or `null`. Cleared when the next action other than `fill` starts. | both |
| `progress` | `progress.percentage` | both |
| `statuses` | Step statuses, only the listed steps | both |
| `data` | Wizard data, only the listed properties. A rendered control must show the same value. | both |
| `visibleFields` | Exactly the fields rendered on the current step, in order | both |
| `options` | The option values a `select` or `radio` of the current step offers, in order, only the listed fields | both |
| `isLoadingStep` | A lazy step is loading in the foreground | both |
| `isEntering` | The step a session starts on is being entered (after the mount, a reset or a cancel): its `onEnter` or lazy load is pending | both |
| `summary` | The result of the last `validateAll`: `valid`, `invalidStepIds`, `firstInvalidStepId`, only the listed ones. `null` before the first one. | both |
| `fixture` | `fixture.observe()`, only the listed properties | both |
| `busy` | What is still running, exactly (see "A wizard at work") | both |
| `history`, `visited` | Navigation history and visited steps | headless |
| `events` | Machine events since the last action started: `enter:<step>`, `leave:<step>`, `submit:<step>`, `complete`, `cancel`, `reset`, `error:<ErrorName>` | headless |
| `isBusy` | `machine.isBusy`: a navigation, a submit or a cancel owns the wizard | headless |
| `loading` | The binding's loading slice: `isValidating`, `isSubmitting`, `isNavigating`, `isLoadingStep`, `isEntering`, only the listed flags | runners |
| `navigation` | The binding's navigation slice: `canGoNext`, `canGoPrevious`, `isFirstStep`, `isLastStep`, `availableSteps`, only the listed ones | runners |

An expectation is checked on an **idle** wizard: no action unsettled, none of the scenario's code still running, no busy flag of the library on. The interpreter waits for that after the mount and after every step, then reads the state at the start of a task, when everything the wizard does in microtasks has happened. A wizard that is not idle within the timeout (1 second by default) fails the step, and the report says what is still running:

```
busy: expected [], got ["onEnter:slots"]
flags: expected [], got ["isNavigating"]: nothing is supposed to run and these busy flags of the library are on
```

These are separate problems, and a third one is an action that has not settled and that the walkthrough did not start with `pending`: the harness lost track of an action, which no marker can excuse.

So `{ do: "reset", expect: { step: "intro", banner: null } }` does not pass while the entry of the first step is still running and may yet fail. It fails when that entry reports its error.

Once the wizard is idle, an expectation that does not hold yet is still polled until the timeout. That is for a framework that renders late, not for the wizard.

An expectation states at least one thing that can be checked where it runs. A step with nothing but `history` and `events` would pass in every runner without having looked at anything, so the interpreter refuses it there. State something both environments can see next to it, or restrict the walkthrough.

`events` is read on every poll, and reading the machine's snapshot can itself report an error: a resolver of the current step, or the guard of the step it leads to, that fails is found by the progress calculation and reported through `onError`, a moment after the read, once for that step and data. The first read of a new state may therefore hold one `error:<Name>` less than a later one; after that no read reports anything until the step or the data changes. Do not assert `events` on the step that brings the wizard into such a state (a `fill` the resolver fails for, the move that arrives on the step).

`navigation.isLastStep` is not `isLastStep`. The first is what the binding derives, asynchronously, by resolving the next step. The second is the synchronous flag of the machine that picks the primary button. On a graph with an async resolver they differ, and a scenario about that asserts both.

### Services that take time: the fixture and its gates

Plain options cannot hold what a test wants to keep an eye on: a storage that survives a reload, a record of the calls a service received, the moment a service answers. That lives in the **fixture** of a scenario.

```ts
interface BookingFixture extends ScenarioFixture {
	gates: Gates;
	booked: BookingData[];
}

function createBookingFixture(options: BookingOptions = {}): BookingFixture {
	const fixture: BookingFixture = {
		// Gates named in `options.hold` start closed.
		gates: createGates(options.hold),
		booked: [],
		// What a walkthrough can assert on with `expect.fixture`.
		observe: () => ({ booked: fixture.booked }),
	};
	return fixture;
}

export const booking = defineScenario<BookingData, BookingOptions, BookingFixture>({
	// …
	createFixture: createBookingFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (options = {}, fixture = createBookingFixture(options)) => ({
		definition: createBookingDefinition({
			async loadSlots() {
				await fixture.gates.pass("slots"); // waits while the gate is held
				return ["09:00", "10:30"];
			},
			async book(data) {
				await fixture.gates.pass("book");
				fixture.booked.push(data);
			},
		}),
		initialData: { ...initialBookingData },
	}),
});
```

- `createFixture(options)` is called once per walkthrough run. The interpreter passes the fixture to every `create()` of that run, the first mount and each `remount`, and calls `fixture.dispose?.()` at the end.
- `create(options, fixture)` must work without a fixture: the Scenarios view of an app passes none. There are two ways to do that, and a scenario picks one:
  - **Build one** in the parameter default, as above: `create: (options = {}, fixture = createBookingFixture(options))`. Everything in `create()` then reads `fixture.…` without a second thought. This is the normal case.
  - **Take it as optional** when the app should use something real instead of the fixture's stand-in, such as the browser's storage, so that a draft survives a real reload: `create: (options = {}, fixture) => …` with `fixture?.storage ?? localStorage` for that one service. Whatever else the scenario needs from a fixture it then has to build itself when there is none.

  Do not mix them: with the parameter default there is always a fixture, and a `fixture?.storage ?? localStorage` behind it never reaches the browser.
- A fixture of your own, handed to `scenario.create(options, fixture)` on a scenario from the registry (an `AnyScenario`), needs a typed variable. An object literal with more than `gates`, `observe` and `dispose` is an excess property error against `ScenarioFixture`.
- A gate is open unless it is held, so every mock answers at once by default. A walkthrough holds gates from the start with `options: { hold: ["slots"] }`, or later with `{ do: "hold", gate: "slots" }`, and opens them with `{ do: "release", gate: "slots" }`. `release` lets every waiting call through and leaves the gate open.
- Two calls that must be released one by one need two gates: `gates.pass(`username:${name}`)`.
- Use a gate, not `latencyMs`, when a step looks at the wizard while a service is working. A delay makes the test depend on the clock.
- A gate that a walkthrough holds or releases must be one a mock comes to. A run that ends with a gate that was named in `options.hold`, `hold` or `release` and that no `gates.pass()` ever reached fails, and says which: nothing waited there, so a misspelled name had turned the overlap the walkthrough meant to stage into a serial run. The check is made at the end of a run, not at the `release`, because a mock may come to a gate after it was opened. It is the gates of `createGates()` that remember (`unreached()`); a name a fixture handles itself, such as the clock below, never reaches them. Where a gate is reached in a runner and not headless (a guard only a binding asks), hold it in a walkthrough of that environment.
- `expect.fixture` proves what plain data cannot: `fixture: { booked: [{ slot: "09:00", … }] }` says the order was sent exactly once.
- A gate is also the way to let something happen outside the wizard, because a walkthrough can do nothing else from outside: no data patch, no clock, no server push. "The service recovers" is a gate that a probe of the mock waits at (`bureau-recovery` in `loan-application`): the mock fails until the walkthrough releases it. A clock that the walkthrough moves is a fixture that wraps its gates, so that `{ do: "release", gate: "elapse:4000" }` advances it (`onboarding-funnel`). An abort of the context signal, or a session that ends, is folded into the mock service that would notice it (`identity-verification`: the session "ends at check 2").

### A wizard at work: overlapping actions

A step normally waits for its action. `pending: "<name>"` starts the action and goes on while it runs. A later step collects it with `await` and says how it must have ended:

```ts
const doubleClick: Walkthrough<BookingData, BookingOptions> = {
	id: "double-click",
	title: "A second click while the first is validating is refused",
	options: { hold: ["check"] },
	steps: [
		{ do: "fill", data: { slot: "09:00" } },
		{
			do: "next",
			pending: "first",
			expect: {
				step: "slot",
				busy: ["first", "validate:slot"],
				isBusy: true,                    // headless
				loading: { isNavigating: true }, // runners
			},
		},
		{ do: "next", refused: true, expect: { busy: ["first", "validate:slot"] } },
		{ do: "release", gate: "check" },
		{ do: "await", pending: "first", expect: { step: "contact" } },
	],
};
```

- Every action is told apart from every other. The second click above is refused while the first is still running, and each of them is judged by its own result.
- While an action is pending the wizard is not idle, so an expectation must say what is running, exactly, in `busy`: the names of the pending actions that have not settled, and the scenario's code in flight. The labels are `"<hook>:<step>"` for `validate`, `onEnter`, `onLeave`, `onSubmit`, `load`, `enabled` (a guard), `next` and `previous` (a transition), and `"onComplete"` / `"onCancel"`. A step that leaves the list out is refused, and the report prints the current one.
- `busy` also serves without a pending action. `expect: { busy: ["onEnter:intro"] }` as the first step looks at a wizard that is still entering its first step.
- Every pending action must be collected. A walkthrough that ends with one left over fails.
- `refused` and `dropped` go on the `await` step. `reset` cannot be pending: it is synchronous.
- An awaited action that does not settle within the driver's timeout fails the step. Start it with `pending` if the walkthrough means to go on.

#### What "idle" means, and what it does not cover

The library has no flag for some of the work a wizard does (a binding's navigation slice is computed in the background, and a guard or a resolver may be asked by the snapshot itself), so the harness watches the scenario's own code. A wizard is **idle** when all three hold:

1. every action the driver started has settled (the promise of the machine's method headless, the entry of the action log in a runner);
2. no function of the definition has returned a promise that is still pending: the `validate`, `onEnter`, `onLeave` and `onSubmit` of a step or of a lazy implementation, a `load`, an `enabled` guard, a `next` / `previous` transition, `onComplete`, `onCancel` (`trackWork()`, `src/work.ts`);
3. the library's own busy flags are off: `isBusy`, `isLoadingStep` and `isEntering` headless, the five flags of the loading slice in a runner.

Nothing else counts. An idle wizard may still have this under way, and an expectation may be read before it ends:

- **A plugin hook nobody awaits.** The machine starts a plugin's `onInit`, `onDataChange`, `onReset`, `onComplete` and `onError` and does not wait for them, and no plugin hook has a label. The two it does await, `beforeTransition` and `afterTransition`, keep the navigation that waits for them unsettled, so they show as that action (`busy: ["go"]`) and under no name of their own; `fixture.gates.waiting()` says which gate one is held at, if the fixture observes it. `destroy` is awaited by `machine.destroy()`, which a binding does not wait for when it unmounts.
- **The `load()` and `save()` of a storage adapter**, and with them a write the persistence plugin has debounced (`debounceMs`) or queued behind one in flight.
- **A timer of a fixture or a mock** that is not awaited by a function of the definition: a session that expires by itself, a mock that answers "later" outside the call that asked.
- **What a framework does after the task in which the wizard changed**: an effect that runs a task later.

For each of these the walkthrough states the condition it waits for, and the interpreter polls it until the timeout: `expect: { step: "review", fixture: { draftLoads: 1 } }`. A scenario keeps `debounceMs` at `0`, or holds the write at a gate, where a step asserts what is stored.

#### What the watching changes

`trackWork()` wraps every function of the definition. A wrapper calls the original with the same receiver and arguments, returns the very value it returned and throws what it threw, and a step or a lazy implementation keeps its prototype (`tests/runner-controller.test.ts` compares a bare and a watched definition case by case). Two things are not as in an application, and an author must know both:

- **It attaches a handler to every thenable a function of the definition returns**, whatever the function: a hook, a validator, a guard, a resolver, a loader, `onComplete`, `onCancel`. A promise the library dropped would therefore never be an unhandled rejection inside a walkthrough, although it would be one in an application. That hid FINDING-5 from every walkthrough until it was fixed, and it would hide any promise the library starts to drop **in the future**: no walkthrough can find such a regression. The only tests that can are on a bare `WizardMachine` (`tests/payment-confirmation.test.ts`, `tests/insurance-quote.test.ts`, and the library's own, `packages/core/tests/speculative-evaluation.test.ts`).
- **A lazy step's `load()` returns a promise of the harness's making**, because the implementation it resolves with has to be the watched one. It settles the way the loader's promise does, one microtask later.

These things differ between the environments while a wizard works. Leave them out of a shared expectation:

- **The step during an `onEnter`.** While the `onEnter` of the step a navigation goes to is running, the machine is on that step already and a runner still shows the one before: a binding is told when the step has been entered. Do not assert `step`, `statuses`, `errors` or `isValid` at that moment.
- **A gate in a guard or a resolver.** Both environments call the resolver of the **current** step, and the guard of the step it leads to, on their own: the machine's snapshot does, for `progress.isLastStep`, the first time it is read for a step and its data, and the headless driver reads the snapshot on every look. A resolver of the current step that waits at a held gate is therefore running in both (`busy: ["next:review"]` after the move that arrives on the review step, headless and in a runner). What only a runner runs is everything else: the binding also asks the guards of **all** steps in the background after every change, for `availableSteps`. A gate in the guard of a step that is not next keeps a runner busy (`busy: ["enabled:offer"]`) where headless nothing runs. Hold such a gate right before the action it is about, with `{ do: "hold", gate }`, not from the start with `options.hold`, and state `busy` for the environment you looked at in a test run of both.
- **The banner of a throwing guard or resolver.** A runner shows that error as soon as the data it reads is typed. Headless it arrives a moment after the first look at a state in which the resolver throws (the look is what reports it), so the first expectation after a `fill` may or may not see it. Assert the banner after the `next` that is refused, where both agree.
- **The banner after a move away from a step whose resolver throws.** It is empty in both environments: a `goTo` or a `previous` that starts on such a step and goes through reports nothing. The verdict such a move writes before it leaves the step changes neither the step nor the data, so the resolver is not asked about them again (`payment-confirmation / no-acquirer-for-the-card` asserts `banner: null` there). Until FINDING-5 was fixed a runner showed the resolver's error on the step the wizard had gone to.
- **The navigation slice while a guard or a resolver is waiting.** A binding and the vanilla runner both start a computation on every change of what the slice depends on (the data, the step, the statuses, the history) and let the latest win, so a computation for a step the wizard has left holds nothing up. They differ in one thing: while one question waits at a gate, a binding commits the answers it has a task later (a slow `next` resolver holds up only `canGoNext` and `isLastStep`), the vanilla runner commits the three together. Assert `canGoPrevious` and `availableSteps` of a step whose own resolver waits at a gate once the gate is open. (Until FINDING-18 was fixed a binding ran one computation at a time and was behind the vanilla runner.)

### A page reload

`{ do: "remount" }` unmounts the runner and mounts it again with the same options and the same fixture. The wizard is built anew by `create()`; what the fixture holds is all that survives.

```ts
{ do: "fill", data: { name: "Ada" } },
{ do: "next", expect: { step: "address", fixture: { savedStep: "address" } } },
{ do: "remount", expect: { step: "address", data: { name: "Ada" } } },
```

Keep the storage in the fixture and hand it to the persistence plugin in `create()`. A scenario may use the browser's storage when it gets no fixture, so the app keeps a draft across a real reload: `fixture?.storage ?? localStorage`.

An action that is still pending when the page is reloaded is gone with it, and so is what it would have answered. A walkthrough that means to lose it says so, by name:

```ts
{ do: "next", pending: "sending", expect: { busy: ["sending", "onComplete"] } },
// The request is on its way and the page is gone.
{ do: "remount", abandons: ["sending"], expect: { step: "review", completed: false } },
```

A `remount` with a pending action it does not name fails the step, and so does one that names an action that is not pending: the outcome of a click is never dropped by accident. The registry test checks the same thing without running the walkthrough.

### Library bugs

When a walkthrough exposes a library bug, do not weaken the expectation. Record the bug in `docs/superpowers/plans/2026-12-02-example-scenarios-findings.md`, with a reproduction you ran, and mark the step with the exact mismatch the bug causes:

```ts
{
	do: "next",
	dropped: true,
	expect: { step: "form", banner: null },
	knownIssue: {
		finding: "FINDING-2: a binding's navigation resolves true after a plugin veto",
		environments: ["dom"],
		observed: { result: "ok" },
		// How FINDING-2 was pinned until it was fixed.
	},
}
```

- `finding` starts with the id of the entry in the findings log, `"FINDING-<n>: "`. The registry test refuses anything else.
- `observed` maps an assertion to what is found instead. `result` is how the action ended, `"ok"` or `"refused"` (headless also `"dropped"`, for a move the machine resolved without making it). Every other key is a path the report prints: `step`, `completed`, `isLastStep`, `isValid`, `progress`, `banner`, `errors`, `statuses.<step>`, `data.<name>`, `field.<name>`, `visibleFields`, `options.<name>`, `summary.<key>`, `fixture.<key>`, `busy`, `flags`, `loading.<flag>`, `navigation.<flag>`, and so on.
- `busy` and `flags` are two assertions. `busy` is the list of what is running; `flags` is the sorted list of the library's busy flags that are on while nothing is supposed to run (`["isBusy"]` headless, `["isNavigating"]` in a runner, so a marker that announces it applies in one environment). A marker for work that is missing does not cover a flag that is stuck: announce both or the step fails "in another way". An action the harness lost track of cannot be announced at all.
- **The announced mismatch must be the state the wizard settles in.** The first read that shows the announced values is not enough: a wizard may pass through them on its way to the right ones. The interpreter goes on reading for a short window (15 ms, at least three reads, `stableMs` of `runWalkthrough`) and takes the step for failed as announced only if every read of the window shows exactly the announced values. If they do not last, the step is judged by what follows: a pass means "the issue no longer reproduces", anything else "failed in another way", and the report says that the announced mismatch was read and did not last. A marker that announces only `result` waits for nothing: how an action ended is a fact. A step that samples a wizard at work on purpose (`expect.busy` with a gate held) is read over the same window, which a held gate does not disturb. What the window does not cover is listed under "What idle means": a write debounced by 300 ms settles long after it.
- The observation of `errors` has the shape of `expect.errors`. With a list (`errors: []`) it is the sorted list of keys: `observed: { errors: ["seat"] }`. With a record (`errors: {}`) it is the record with the messages: `observed: { errors: { seat: "Seat 14C has just been taken" } }`.
- The step must fail on exactly these assertions with exactly these observations. Every other assertion of the step must hold. A click that found no button, a state that could not be read and a runner that breaks the contract always fail the run.
- A bug usually breaks more than one assertion of a step, and the marker has to name every one the step states. A stale validation result shows in `errors` and in `isValid`; state both and announce both.
- Where the marker does not apply it does nothing and the step must pass.
- When the bug is fixed, the step passes, the run fails and says so. Removing the marker is the whole change, so write the step as it should be, not as it is.

#### Where a marker applies

Every driver says which runner it is:

| Runner | What it is | Environment |
| --- | --- | --- |
| `machine` | The headless driver on `WizardMachine` | `machine` |
| `vanilla` | The reference runner in plain DOM (`tests/fixtures/vanilla-runner.ts`), on `WizardMachine` | `dom` |
| `react`, `react-strict` | The React runner, plainly and under StrictMode | `dom` |
| `vue` | The Vue runner | `dom` |
| `svelte-runes`, `svelte-store` | The two Svelte runners | `dom` |
| `solid` | The Solid runner | `dom` |

A marker says where the bug shows with two optional lists, and applies where both agree:

| Scope | Applies in | For a bug of |
| --- | --- | --- |
| none | every runner | the core, when it shows the same way everywhere |
| `environments: ["machine"]` | `machine` | the core, when only a headless assertion sees it (`events`, `history`) |
| `environments: ["dom"]` | `vanilla` and the six runners of the apps | the mapping every runner does from what the machine resolves to a boolean (FINDING-2 and FINDING-3 were pinned this way until they were fixed). The vanilla runner does the same mapping. |
| `runners: ["bindings"]` | the six runners of the apps | `@wizardkit/state` and the bindings: the loading flags, the navigation slice. The vanilla runner does these itself, has not got the bug and **must pass the step**. |
| `runners: ["react-strict"]`, … | that runner | one binding, or one mode of it |

The vanilla runner is a `dom` runner. `environments: ["dom"]` on a bug that lives in `@wizardkit/state` fails in the scenarios package with "the issue no longer reproduces": use `runners: ["bindings"]`.

A marker can only announce what the step asserts where the marker applies. `history`, `visited`, `events` and `isBusy` are asserted headless only, so they belong in a marker for `environments: ["machine"]` and nowhere else; `loading.*` and `navigation.*` are asserted in runners only. The registry test checks this.

One bug that shows differently in different runners gets one marker per face, as a list. Their scopes must not overlap: at most one marker applies wherever the step runs.

```ts
// How FINDING-22 was pinned until it was fixed. A superseded request that
// failed: the machine rejected where it should resolve; a binding resolved
// false either way, and only the banner told.
knownIssue: [
	{ finding: "FINDING-22: …", environments: ["machine"], observed: { result: "refused", banner: SESSION_EXPIRED } },
	{ finding: "FINDING-22: …", environments: ["dom"], observed: { banner: SESSION_EXPIRED } },
],
```

One face of a bug can hide another bug. While the machine rejected there, the binding's `false` for a rejection hid that it reported a superseded move as made (FINDING-3). When FINDING-22 was fixed, those steps began to fail on `result`, and they carried the marker of FINDING-3 until that was fixed too. A fix that makes a marked step fail in a new way is not done until the new way has its own finding and marker.

#### The steps after a marked step

A marked step fails as announced and the walkthrough goes on, from the state the bug left. "Removing the marker is the whole change" is only true if the author took care of what follows:

- When the bug leaves the wizard where the step expects it (a wrong flag, a wrong message), nothing needs care.
- When the bug changes the wizard's state (it moved where it should have been refused, it completed, it is on another step), every later step must hold **with and without the bug**. Ways to get there: a `goTo(step, { skipValidation: true })` to the step the walkthrough goes on from, which is a no-op when the wizard is already there; a `reset`; an action that validates again and so replaces a wrong verdict.
- When that is not possible, the marked step is the **last** step of its walkthrough.
- When the bug shows in some runners only and the rest of the walkthrough cannot be written for a wizard that has it, the marker says `stops: true`: where it applies, the walkthrough ends at that step, and every other runner goes on. `onboarding-funnel / resumed-session` did this for React StrictMode, where nothing was saved after the first step, until FINDING-29 was fixed; no walkthrough of the catalog needs it today. The result of such a run names the steps it did not run (`stoppedAt`, `skipped`), and the report prints how many. The registry test follows the stops of a walkthrough runner by runner (`stoppedRunners()`): several markers may each stop some runners, on one step or on different ones, and the test fails when together they leave no runner for the steps after the last stop.

A marker states one expected outcome. When the library could be fixed in two ways (a move that fails in the `onEnter` of its target was: refused and rolled back, or reported as made), the step is written for one of them, and the findings log lists the choice under "Decisions needed". If the other is taken, the step is rewritten, not only unmarked.

#### A bug no walkthrough can show

A bug that needs two machines, a destroyed wizard, a core-only method, or that fails the run as a whole (an unhandled rejection) is pinned by a dedicated test (next section). It is an ordinary `it`, its title starts with the id of the finding and says what happens today, and it has two parts. The example is the pin FINDING-26 had until it was fixed (no pin is left in the catalog today):

```ts
import { expectKnownMismatch } from "@wizardkit/example-scenarios/testing"; // "../src/testing" in this package

// FINDING-26: the plugin guide says a corrupt record "is cleared so it
// cannot re-fail on every mount". One that is not JSON stays.
it("FINDING-26: a record that is not JSON is still stored after the load that failed on it", async () => {
	const fixture = createJobApplicationFixture({ seed: "not-json" });
	// 1. The set-up, with plain assertions: they fail like any other.
	expect(fixture.storages.local.keys()).toEqual([DRAFT_KEY]);
	const { plugin } = openPage({ seed: "not-json" }, fixture);
	const outcome = await plugin.ready;
	await tick();
	expect(outcome.status).toBe("failed");

	// 2. The one value the bug gets wrong.
	expectKnownMismatch("FINDING-26: a stored record that is not JSON is never cleared", {
		expected: [],
		observed: [DRAFT_KEY], // the exact wrong value, as the findings log records it
		actual: fixture.storages.local.keys(),
	});
});
```

`expectKnownMismatch(finding, { expected, observed, actual })` passes only while `actual` is the recorded wrong value. Once the library produces the expected value it throws, says that the finding no longer reproduces and what to change (a plain assertion in its place, the entry of the log). Any third value throws as well. This is the contract of a marker, and it is why the test is not written with `it.fails`: an inverted test passes for any failure at all, a call that throws before the assertion, a wrong step, a typo, and nobody would learn that the bug it was written for had changed or gone.

- Everything that must hold with and without the bug is a plain assertion before the call: the move was made, the request was sent, the wizard is on the step.
- Put everything the bug gets wrong into one value, and write it out: a list of reasons (`["boom", "boom"]` says there were two rejections and which), a record of counts and flags. Not `toHaveLength`, not "something other than expected".
- `observed` is what a run printed, not a guess: write the test with a placeholder, read the message of the failure, copy the value. When it changes without the bug being fixed, run the reproduction of the finding again and correct the log with it.
- A test next to it may state more of what happens today, in a plain `it`; say in a comment which line changes with the fix.

### What a walkthrough cannot express

Some features need no runner at all, or more than the generic one has:

- the address bar: `RouterContext`, browser Back, a deep link;
- two machines at once;
- `watchField` and other subscriptions;
- queries only the machine answers: `canNavigateToStep`, `getAvailableSteps`, `setStepStatus`, `clearHistory`;
- `serialize()` and `restore()` called by hand;
- a listener that acts on the wizard from inside an event: an `onStepLeave`, `onValidation`, `onSubmit` or `onStateChange` that calls `reset()`, `restore()`, `cancel()` or `destroy()` while the wizard is calling it. A `ScenarioInstance` has no place for the listeners of an application: `derive` is the one `onDataChange` it knows, and it only writes data. (A walkthrough resets *between* the awaited parts of a move, with `{ do: "reset" }` while the move waits at a gate.) What the wizard does when user code ends the session from inside a call is tested in the library, where every such call site has a test: `packages/core/tests/session-boundaries.test.ts` for the machine, `packages/state/tests/session-boundaries.test.ts` and `loading-ownership.test.ts` for what a binding shows.

Such a feature gets a dedicated test file, and the scenario says so:

```ts
dedicatedTests: [
	{
		features: ["RouterContext", "deep link"],
		file: "scenarios/tests/url-synced.test.ts", // relative to examples/
		why: "The generic runner has no address bar.",
	},
],
```

The registry test checks that every named feature is one of the scenario's `features`, and that the file exists and mentions the scenario's id. Put a headless test into `examples/scenarios/tests/<scenario-id>.test.ts` and a test of one binding into that app's `tests/`. A test in an app reaches the insides of a scenario through the subpath export (`@wizardkit/example-scenarios/scenarios/<group>/<id>/<file>`), not by a relative path into this package.

A bug that shows in one binding or one mode is not a reason for a dedicated test any more: mark the step with `runners` (see "Where a marker applies").

`environments: ["machine"]` is not a way to cover a feature. It only keeps the runners out of one walkthrough, and what it leaves out is tested for no binding. Use it for `back`, and for a path whose headless-only assertions are the point.

Every scenario has at least a happy path, one walkthrough per branch and one per failure mode.

## Running walkthroughs

```ts
import { walkthroughCases } from "@wizardkit/example-scenarios";
import { assertWalkthrough, createMachineDriver } from "@wizardkit/example-scenarios/testing";

it.each(walkthroughCases("machine"))("$name", async ({ scenario, walkthrough }) => {
	await assertWalkthrough(scenario, walkthrough, createMachineDriver);
});
```

`assertWalkthrough(scenario, walkthrough, connect, options?)` throws a `WalkthroughError` whose message names the scenario, the walkthrough, the step and every mismatch:

```
Scenario "checkout", walkthrough "delivery-card" (Courier delivery paid by card) failed in the dom environment (runner "vue"):
  step 4 of 14 (index 3): {"do":"next"}
    - step: expected "shipping", got "cart"
    - progress: expected 25, got 0
```

`runWalkthrough` takes the same arguments and returns the result instead of throwing.

`connect` is the driver factory. It receives `{ scenario, createOptions, fixture }` and returns a driver. `createOptions` are the walkthrough's `options` and `fixture` is the fixture of the run; both go to `scenario.create()`. The factory is called once per run and once more for every `remount`, after the previous driver was disposed, so `dispose()` of the driver it returns must take the wizard down.

The headless driver's `dispose()` awaits `machine.destroy()`, which waits for the plugins, and a plugin may wait for a service: the persistence plugin for a write that is queued behind one in flight. A runner does not wait for any of that when it unmounts. So that a headless run cannot hang where a runner goes on, `dispose()` fails after the driver's timeout (2 seconds) and says so. A walkthrough has at most one request in flight at a `remount` and at its end, or releases the gate first.

## The runner contract

Each example app has one generic `ScenarioRunner` that renders any scenario (the Svelte app has two, one per API). All of them render the same elements, so one DOM driver tests them all. `tests/fixtures/vanilla-runner.ts` is the reference implementation in plain DOM.

### Component

| Prop | Type | Meaning |
| --- | --- | --- |
| `scenario` | `AnyScenario` | The scenario to render |
| `createOptions` | `ScenarioCreateOptions \| undefined` | Passed to `scenario.create()` |
| `fixture` | `ScenarioFixture \| undefined` | The fixture of a walkthrough run, passed to `scenario.create()`. The Scenarios view of an app passes none. |

The runner reads all three once, when it mounts. Changing a prop afterwards changes nothing: the wizard is not rebuilt, and `data-scenario` and the fields stay those of the scenario the runner was mounted with. A new wizard needs a new runner. Remount with a `key` (React, Vue), `{#key}` (Svelte) or a keyed `<Show>` (Solid).

### The controller

What a runner does besides rendering is the same in every framework, so it is written once:

```ts
const controller = createRunnerController(scenario, createOptions, fixture); // once per mount
const { instance } = controller;   // definition, initialData, context, plugins for the binding
const runner = controller.getSnapshot(); // { banner, actions, work, summary }
controller.subscribe(listener);    // the snapshot was replaced
const buttons = controller.buttons({
	goNext, goPrevious, goTo, submit, reset, cancel, validate, validateAll, preloadStep, updateData,
});
```

- `createRunnerController` calls `scenario.create(createOptions, fixture)` exactly once. Pass `controller.instance` to the binding, not what `create()` returned: its definition is the scenario's own with every function watched, which is where `work` comes from.
- Pass `controller.onError` to the binding as `onError` and `controller.onDataChange` as `onDataChange`. The second writes the scenario's dependent fields (`derive`) with the `updateData` of the binding that was last given to `controller.buttons()`.
- `controller.buttons(binding)` returns the click handlers of the contract buttons. Each of them clears the banner, adds a `"pending"` entry to the action log, calls the binding and settles the entry when the binding answers.
- `controller.subscribe` calls its listener in a microtask, never inside the call that changed something. A wizard can report its first events while a framework is still rendering the component that created it.
- The goTo options and what the fields show are the framework's part. They stay in the component.

How a binding's answer becomes the state of an action:

| Button | Calls | `"ok"` | `"refused"` | `"error"` |
| --- | --- | --- | --- | --- |
| `primary` | `submit()` or `goNext()` | resolves `true` | resolves `false` | rejects, or resolves anything but a boolean |
| `previous`, `step` | `goPrevious()`, `goTo(id, options)` | resolves `true` | resolves `false` | rejects, or resolves anything but a boolean |
| `reset`, `reset-to` | `reset()`, `reset(data)` | returns nothing | never | throws, or returns a value |
| `cancel` | `cancel()` | resolves | rejects: a cancel handler threw | throws synchronously |
| `validate` | `validate()` | resolves | rejects: the wizard was aborted | throws synchronously |
| `validate-all` | `validateAll({ updateStatuses })` | resolves a summary | rejects: the wizard was aborted | resolves anything else, or throws synchronously |
| `preload` | `preloadStep(id)` | resolves | never | rejects |

`"error"` is not an answer of the wizard. Navigation and `submit()` of a binding never reject, so a rejection is a broken contract, and the driver fails the walkthrough with the original error instead of taking it for a refusal.

`validate()` and `validateAll()` of a binding do reject, with `WizardAbortError`, once the signal of the wizard's context is aborted. Both are `"refused"` then, and a refused `validateAll` leaves the summary as it was.

`cancel()` rejects when a cancel handler threw. By then the wizard has been reset and the error has gone through `onError`, so the banner shows it already. The action is `"refused"` and nothing is reported a second time.

### Elements

Import the test ids and the rules from the package instead of retyping them:

```ts
import { TEST_IDS, GOTO_OPTIONS, PRIMARY_LABELS, visibleFields, fieldOptions, toControlValue, fromControlValue, controlShowsValue, primaryAction, loadingAttributes, navigationAttributes } from "@wizardkit/example-scenarios";
```

`state`, `validation`, `navigation`, `loading` and `actions` below are the slices of the binding (`useWizard` in React and Vue, the flat properties of `createWizard` in Svelte and Solid). `runner` is the controller's snapshot and `context` is `controller.instance.context`.

`fieldOptions(field, data, context)`, `toControlValue(field, data, context)` and `controlShowsValue(field, control, data, context)` take the context as their last argument: the options of a field may depend on it.

| Element | `data-testid` | Tag | Count | Attributes | Content and behaviour |
| --- | --- | --- | --- | --- | --- |
| Root | `scenario-runner` | any | 1 | `data-scenario` = `scenario.id`<br>`data-step` = `state.currentStepId`<br>`data-completed` = `"true"` or `"false"` from `state.isCompleted`<br>`data-valid` = `"true"` or `"false"` from `validation.isValid`<br>`data-work` = `JSON.stringify(runner.work)` | Contains every other element. Stays mounted after completion. |
| Progress | `progress` | any | 1 | `data-percentage` = `state.progress.percentage` | Free |
| Loading | `loading` | any | 1 | `loadingAttributes(loading)`: `data-is-validating`, `data-is-submitting`, `data-is-navigating`, `data-is-loading-step`, `data-is-entering`, each `"true"` or `"false"` | Free |
| Navigation | `navigation` | any | 1 | `navigationAttributes(navigation)`: `data-can-go-next`, `data-can-go-previous`, `data-is-first-step`, `data-is-last-step`, each `"true"` or `"false"`, and `data-available-steps` = `JSON.stringify(navigation.availableSteps)` | Free |
| Step | `step` | `<button>` | One per entry of `controller.steps`: every step of the definition, in definition order, skipped steps included | `data-step-id` = step id<br>`data-status` = `state.stepStatuses[id]`, the raw value with no fallback | Click: `buttons.step(id, options)` with the options currently ticked |
| Preload | `preload` | `<button>` | One per step, in the same order | `data-step-id` = step id | Click: `buttons.preload(id)` |
| goTo option | `goto-option` | `<input type="checkbox">` | 3, one per entry of `GOTO_OPTIONS` | `data-option` = `skipValidation`, `skipGuards` or `skipLifecycle`<br>`data-checked` = `"true"` or `"false"`, the runner's current state | Starts unticked. Toggling changes runner state only. Its real `checked` always equals `data-checked`. |
| Field control | `field-input` | Native control, see below | One per visible field, one per option for a radio | `data-field` = `field.name`<br>`data-kind` = `field.kind` | Shows `toControlValue(field, state.data, context)`. On change writes `updateField(field.name, fromControlValue(field, control))`. |
| Validation error | `validation-error` | any | Exactly one per entry of `validation.validationErrors`, none when there are none | `data-field` = the entry's key | Text = the message. Position is free. An entry whose key is not a rendered field is rendered too, once, outside the fields. |
| Error banner | `error-banner` | any | 1 while `runner.banner` is not `null`, else absent | none | Text = `runner.banner` |
| Primary button | `primary` | `<button>` | 1 | `data-action` = `primaryAction(state.progress)`: `"submit"` when `state.progress.isLastStep`, else `"next"` | Label `PRIMARY_LABELS[action]`: "Finish" for `submit`, "Next" for `next`, and nothing else in the button. Click: `buttons.primary(action)`. |
| Back button | `previous` | `<button>` | 1 | none | Click: `buttons.previous()` |
| Reset button | `reset` | `<button>` | 1 | none | Click: `buttons.reset()` |
| Reset to data | `reset-to` | `<button>` | One per entry of `controller.resets`, none when there are none | `data-preset` = the name | Click: `buttons.resetTo(name)` |
| Cancel button | `cancel` | `<button>` | 1 | none | Click: `buttons.cancel()` |
| Validate | `validate` | `<button>` | 1 | none | Click: `buttons.validate()` |
| Validate all | `validate-all` | `<button>` | 2 | `data-update-statuses` = `"false"` on one, `"true"` on the other | Click: `buttons.validateAll(updateStatuses)` |
| Validation summary | `validation-summary` | any | 1 while `runner.summary` is not `null`, else absent | none | Text = `JSON.stringify(runner.summary)` |
| Action | `action` | any | One per entry of `runner.actions`, oldest first, none on a fresh mount | `data-action-id` = `1`, `2`, `3`, …<br>`data-action-kind` = `next`, `submit`, `previous`, `goTo`, `reset`, `cancel`, `validate`, `validateAll` or `preload`<br>`data-action-state` = `pending`, `ok`, `refused` or `error`<br>`data-action-error` = the entry's `error`, only in the state `error` | Free |
| Data dump | `data` | any | 1 | none | Text = `JSON.stringify(state.data)` |

Field controls by kind. Every control is a native element with the three attributes `data-testid="field-input"`, `data-field` and `data-kind`.

| `kind` | Element | Shows | Writes on |
| --- | --- | --- | --- |
| `text`, `email`, `password`, `number`, `date` | `<input type={kind}>` | `value` = `toControlValue(...)`, a string | `input` event: `fromControlValue(field, element.value)` |
| `textarea` | `<textarea>` | `value`, a string | `input` event: `element.value` |
| `select` | `<select>`: first `<option value="">` as a placeholder, then one `<option value={option.value}>` per entry of `fieldOptions(field, state.data, context)`, in order | `value`, `""` selects the placeholder | `change` event: `element.value` |
| `checkbox` | `<input type="checkbox">` | `checked` = `toControlValue(...)`, a boolean | `change` event: `element.checked` |
| `radio` | One `<input type="radio" name={field.name} value={option.value}>` per entry of `fieldOptions(field, state.data, context)`, in order | `checked` when `toControlValue(...)` equals `option.value`. None checked for `""`. | `change` event: `option.value` |

### Rules

1. **Fields.** Render exactly `visibleFields(scenario, state.currentStepId, state.data)`, in that order. A hidden field renders no control.
2. **Controlled controls.** A control shows the wizard data: on mount, after every change, after `reset()` and when its step is entered again. Its handler only calls `updateField`. It keeps no local copy.

   A runner never overwrites the text of a control while that text already means the data value, that is while `controlShowsValue(field, control.value, state.data, context)` is true. A number input holds "1.0" for the number 1 when the user is on the way to "1.05". A runner that writes the canonical "1" back ends up with "15". A one-way `value` binding does exactly that in Vue, and so does any code that assigns `control.value` without comparing first. How each framework avoids it is under "Per framework" below.
3. **Native controls.** `<input>`, `<textarea>`, `<select>` only. Component-library selects and checkboxes (Radix, shadcn) do not satisfy the contract.
4. **Never disabled.** No contract button or control is ever `disabled` or `readOnly`, not while busy and not after completion. A click on a busy wizard is answered by the binding, and the action log shows how.
5. **One log entry per click.** A click on `primary`, `previous`, `step`, `preload`, `reset`, `reset-to`, `cancel`, `validate` or `validate-all` calls its handler of `controller.buttons(...)` and nothing else. That adds exactly one entry to the action log, `pending` at once, and settles it when the binding answers. An entry that has settled never changes.
6. **Banner.** Pass `controller.onError` to the binding. The banner shows `runner.banner`: the message of the last error that was not a validation failure, until the next button click clears it.
7. **Primary button.** Use `state.progress.isLastStep`, the synchronous flag of the machine snapshot. Do not use `navigation.isLastStep`: the bindings recompute it asynchronously and it can differ on async graphs. It is shown on its own, in the `navigation` element. The headless driver uses the snapshot flag too.
8. **goTo options.** The three checkboxes are runner state. `data-checked` shows the committed state, and the step buttons read that state on click.
9. **Text.** The driver compares text content after trimming whitespace. Put nothing but the message into `validation-error` and `error-banner`, and nothing but the JSON into `data` and `validation-summary`.
10. **One runner.** The driver expects exactly one `scenario-runner` in its container. Unmount the previous one between tests and before a remount.
11. **Attached.** Mount the runner inside `document.body`. Solid delegates events to the document.
12. **Every validation error, once.** Render each entry of `validationErrors` exactly once. The error of a rendered field usually sits next to its control. An entry with any other key (a form-level key, a field of another step) has no control, so it goes outside the fields. No entry is dropped and none is rendered twice.
13. **Raw step status.** `data-status` is `state.stepStatuses[id]` as it is, with no fallback such as `?? "pristine"`. The machine gives every step a status, so a missing one is a defect, and the driver reports it.
14. **Options follow the data.** A select and a radio group render `fieldOptions(field, state.data, context)` on every render. When the options change, the control still shows the data value if it is among them, and "nothing chosen" if it is not. A select loses its value when a framework replaces its `<option>` elements; set it again afterwards.
15. **One page.** What the runner shows of the wizard and what it shows of the controller reach the DOM in the same task. Keep the controller's snapshot in the kind of state the framework renders without delay (see "Per framework"). The driver reads the page at the start of a task and takes what it finds for one state.
16. **Plain props.** Give `createRunnerController` the scenario, the options and the fixture themselves, not a reactive proxy of them. A proxied fixture hands the wizard proxied drafts, and `structuredClone` cannot copy those.
17. **Dependent fields.** Pass `controller.onDataChange` to the binding as `onDataChange`, and include `updateData` in the binding given to `controller.buttons()`. The runner writes nothing else on its own.

### What the DOM driver checks

The first time it sees the root: the action log is empty and no goTo option is ticked. Create the driver right after mounting the runner, as the example below does. A driver created for a runner that was already clicked fails here.

On every read:

- there is exactly one root, its `data-scenario` matches, `data-completed` and `data-valid` are `"true"` or `"false"` and `data-work` is a JSON list of strings;
- there is exactly one of `progress` (with a number), `loading`, `navigation`, `primary`, `previous`, `reset`, `cancel`, `validate` and `data`, at most one `error-banner` and one `validation-summary`, and both `validate-all` buttons;
- every flag of `loading` and `navigation` is `"true"` or `"false"`;
- every step has exactly one `step` button with a `data-status` that is a step status, the current step is among them, and the `preload` buttons name the same steps in the same order;
- the rendered fields are exactly the visible fields of the scenario, in order, with the right `data-kind`: one control per field, one radio per option in order, a select with the placeholder and the field's options;
- every control shows the value the data dump holds, or "nothing chosen" for a choice the field does not offer;
- options that are a list in the scenario are rendered exactly; options that are a function may depend on the context, which the driver does not have, so it takes the rendered ones (distinct, non-empty, after the placeholder) for what the field offers. A walkthrough pins them down with `expect.options`, and the headless run computes them from the scenario;
- no validation error is rendered twice;
- there are three goTo checkboxes, and the real `checked` of each equals its `data-checked`;
- the primary button has `data-action` `"next"` or `"submit"` and reads "Next" or "Finish" accordingly;
- the action log numbers its entries 1, 2, 3, … and holds exactly the actions the driver started, each with a known kind and state; an entry that had settled has not changed, and none is in the state `error`.

On every `fill`: the value is one the control can hold, and the data dump holds it afterwards.

On every `fill` of a number field with a number: the driver first types another spelling of the same number ("2.0" for 2, "2.50" for 2.5), the way a user passes through it. The data must hold the number and the control must still hold the text that was typed. Then the driver types the canonical text.

On every click: the button is enabled, and exactly one entry is added to the action log, of the kind the button stands for.

A violation is a `RunnerContractError` that says which rule was broken.

### Testing a runner

```tsx
// examples/react-examples/tests/scenario-runner.test.tsx
import { cleanup, render } from "@testing-library/react";
import { walkthroughCases } from "@wizardkit/example-scenarios";
import { createDomDriver } from "@wizardkit/example-scenarios/dom";
import {
	assertWalkthrough,
	type DriverFactory,
	expectQuietConsole,
	probeCases,
	probeFailureCases,
	runWalkthrough,
	watchConsole,
} from "@wizardkit/example-scenarios/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ScenarioRunner } from "../src/scenarios/scenario-runner";

beforeEach(watchConsole);

afterEach(() => {
	try {
		cleanup();
	} finally {
		expectQuietConsole();
	}
});

describe("scenario walkthroughs", () => {
	const connect: DriverFactory = ({ scenario, createOptions, fixture }) => {
		const { unmount } = render(
			<ScenarioRunner scenario={scenario} createOptions={createOptions} fixture={fixture} />,
		);
		// The driver has to know which runner it reads: a knownIssue marker can
		// name "react" or "react-strict" alone.
		return createDomDriver(scenario, { runner: "react", unmount });
	};

	// One test per walkthrough, under its full name. `it.each("$name")` would
	// cut the name off after some forty characters, in the report and for `-t`.
	for (const { name, scenario, walkthrough } of [...walkthroughCases("dom"), ...probeCases("dom")]) {
		it(name, async () => {
			await assertWalkthrough(scenario, walkthrough, connect);
		});
	}

	for (const { name, scenario, walkthrough, problems } of probeFailureCases("dom")) {
		it(`fails as it must: ${name}`, async () => {
			const result = await runWalkthrough(scenario, walkthrough, connect);
			expect(result.failure?.problems).toEqual(problems);
		});
	}
});
```

The factory is called again for every `remount`, so it mounts a new runner each time and hands the driver the function that unmounts it. A driver without `unmount` cannot run a walkthrough that remounts: the reload would find the old page.

**The runner probes.** `probeScenario` and `asyncProbeScenario` are scenarios that exist only to test runners. They are not in the registry, so no Scenarios view lists them. `probeCases(environment)` returns the walkthroughs of both in the shape of `walkthroughCases()`. Run them next to the catalog in every runner test. The headless test and the vanilla runner test run them too. They cover what a runner must get right whether or not a catalog scenario happens to exercise it:

| Probe | Walkthrough | Checks |
| --- | --- | --- |
| `runner-probe` | `controls-follow-data` | Every field kind starts with a value, so every control shows the data on mount. Controls follow the data after typing, after emptying, when the step is entered again and after `reset()`. A `visibleWhen` field appears and disappears. |
| | `plugin-veto` | The runner passes `plugins` on: a plugin vetoes every move while a box is ticked. The wizard stays and nothing is shown. The two vetoed moves are `dropped`: headless the machine resolves `"vetoed"`, a runner reports `false`. |
| | `cancel-refused` | The cancel handler throws: `cancel` is `"refused"`, the banner shows the error, the wizard is reset, and the next `reset` clears the banner. |
| `runner-probe-async` | `gated-entry` | The runner passes the fixture on and shows `data-work`: the first step is being entered while its `onEnter` waits at a gate. `isEntering` is on, and no other flag of the library (FINDING-4); it turns off with the state change that ends the entry. |
| | `entry-fails-after-reset` | `reset` is logged at once while the entry it starts is still running; the error of that entry reaches the banner later. |
| | `lazy-entry` | A lazy first step: `isLoadingStep` and `isEntering` while it loads, entered afterwards. |
| | `overlapping-clicks` | Two actions in the log at once. The second is refused while the first is pending, and each keeps its own result. |
| | `superseded-navigation` | A reset during a pending validation. The superseded navigation is `dropped`: headless the machine resolves `"superseded"`, a runner reports `false`. |
| | `lazy-step` | `isLoadingStep` during a navigation, a failed load in the banner, the `preload` buttons, no second load afterwards. |
| | `loaded-options` | Options that a step's `onEnter` loaded into the context, there when the step is shown. A dependent field: `onDataChange` and `updateData` through the binding. |
| | `validate-step` | The `validate` button, `data-valid`, and `isValidating` while it runs. |
| | `validate-all` | Both `validate-all` buttons and the `validation-summary`. |
| | `reset-to-data` | The `reset-to` button, and `reset()` and `cancel()` returning to that data. |
| | `dependent-options` | A select and a radio group whose options depend on the data: a choice that stays, and one the field stops offering. |
| | `patch-from-a-lazy-onsubmit` | The `onSubmit` of a lazily loaded step returns a patch of the data. It is applied when the request has answered, the dependent field the runner derives from it (`derive`, an `onDataChange` that writes) belongs to the same write, and the move goes on with both: nothing is dropped. |
| | `navigation-slice` | The `navigation` element on the first and on the last step. |
| | `leave-confirmation` | A pending `cancel` that waits for its handler. |
| | `remount-keeps-draft` | The fixture outlives two remounts: a restored draft, then nothing stored and one recorded submission. |

The interpreter's own rules are tested without a runner, in `tests/run-walkthrough.test.ts` and `tests/walkthroughs.test.ts`: a marker that announced a state in passing, a marker for missing work next to a stuck flag, an action nobody owns, a remount that would drop a pending action, a gate no mock reaches, stops that leave no runner.

`probeFailureCases(environment)` is the other half: walkthroughs that are wrong about the wizard and must fail, with the problems they must report. `late-entry-error` expects "first step, no banner" right after a reset whose entry fails a moment later. A runner that shows an idle wizard too early, or the banner too late, lets it pass, and no passing walkthrough could show that.

**The console guard.** `watchConsole()` starts recording `console.error` and `console.warn` instead of printing them. `expectQuietConsole()` restores the console and throws when anything was recorded. Call the first in `beforeEach` and the second in `afterEach`, in a `finally` after the unmount: the warnings of the unmount count, and a teardown that throws must not leave the console silenced for the tests that follow. This is the only thing that turns a React `act` warning, a `[Vue warn]`, a Svelte or Solid development warning, or an error the binding logged because nobody handled it into a failing test. Neither function imports `vitest`.

`createDomDriver(scenario, options?)` options:

| Option | Default | Meaning |
| --- | --- | --- |
| `runner` | none, required | Which runner is rendered: `"react"`, `"react-strict"`, `"vue"`, `"svelte-runes"`, `"svelte-store"`, `"solid"` or `"vanilla"`. What a `knownIssue` marker names in `runners`. |
| `container` | `document.body` | Where to look for the root element |
| `unmount` | none | Unmounts the runner. `dispose()` calls it once: at the end of a run and before a `remount`. |
| `wrap` | none | Runs every asynchronous driver operation: a gesture, a wait for an action, a read, a pause |
| `timeoutMs` | `2000` | How long a gesture or an awaited action may take |
| `intervalMs` | `5` | Pause between two polls |

The driver uses no testing library and no fixed sleeps. It sets values through the native setter, dispatches bubbling `input` and `change` events, clicks with `element.click()` and polls the DOM. It reads the state at the start of a task. It uses real timers, so do not install fake timers in a runner test.

### Per framework

The five runners in the example apps (Svelte has two) pass every catalog walkthrough and both probes. These are the points where the frameworks differ.

**React** (`examples/react-examples/src/scenarios/scenario-runner.tsx`)

- Create the controller in render behind a ref: `if (ref.current === null) ref.current = createRunnerController(...)`. A `useState` initializer and `useMemo` run twice under StrictMode and would build a second set of mock services.
- Read the controller with `useSyncExternalStore(controller.subscribe, controller.getSnapshot, controller.getSnapshot)`, not with `useState`. React renders an external store in the task that changed it, as it does the wizard state of `useWizard`. A `setState` called outside an event handler may be rendered in a later task, and a banner kept that way could appear after the page already shows a settled action and an idle wizard.
- Pass a number to `value` of a number input, not a string. React compares loosely and leaves a typed "1.0" alone, where the string "1" would replace it.
- Turn the act environment off for the test file: `beforeEach(() => { globalThis.IS_REACT_ACT_ENVIRONMENT = false; })`. The driver waits for the DOM the way a user does. With the flag on, React logs "not wrapped in act(...)" for every update that arrives while the driver waits. `render` and `cleanup` of `@testing-library/react` keep working, they switch the flag on for their own calls. Do not pass `wrap: (operation) => act(operation)`: React does not commit asynchronous updates until an `act` scope exits, so the driver would wait for a DOM that cannot change.
- Run everything a second time under StrictMode: `render(ui, { reactStrictMode: true })`, and tell the driver: `runner: "react-strict"`.
- Under StrictMode the binding destroys its first manager and builds a second one from the same definition, context and plugin objects, in the same task. The controller still calls `create()` once, and the `onEnter` of the initial step runs twice. Every plugin object sees `onInit`, `destroy`, `onInit`, as `useWizard` documents, whatever its place in the list: `destroy()` has called every plugin's `destroy` when it returns, although the cleanup of an effect cannot wait for what they return. A scenario with a stateful plugin must survive that sequence: `onInit` starts from a clean state, and `destroy` releases everything `onInit` acquired.
- A new `key` on the runner builds the second wizard **before** the first is destroyed: React renders the new component and then runs the cleanup of the old one. A plugin object that both share is taken over by the second wizard (the first one tears it down first), and a persistence plugin of the second wizard finds what the first one had not written yet, because the two plugins know that they address one record (`examples/react-examples/tests/job-application-remount.test.tsx`).
- A test that clears the browser's storage takes it from the JSDOM instance Vitest exposes: `globalThis.jsdom.window.localStorage`. Node 25 and later have a global `localStorage` of their own, which is `undefined` unless Node was started with `--localstorage-file`, and in the jsdom environment it hides the window's, also behind `window.localStorage` (`examples/react-examples/tests/scenarios-view.test.tsx`).

**Vue** (`examples/vue-examples/src/scenarios/scenario-runner.vue`)

- Give the controller raw props: `createRunnerController(toRaw(props.scenario), toRaw(props.createOptions), toRaw(props.fixture))`. A prop can arrive as a reactive proxy, and it does from `mount(…, { props })`.
- Keep the snapshot in a `shallowRef` and replace it in `controller.subscribe`; unsubscribe with `onScopeDispose`.
- Do not bind `:value` on an `<input>`. Vue applies a `value` binding again on every render, so it breaks rule 2 for number inputs. The runner uses a small directive that assigns `input.value` only while `controlShowsValue(...)` is false.
- `<select :value>` and `<textarea :value>` need no workaround: Vue sets the value of a `<select>` after its options exist, also when they change.
- Mount with `attachTo: document.body` and unmount the wrapper after each test.

**Svelte** (`examples/svelte-examples/src/scenarios/`, runes API and store API)

- Create the controller inside `untrack(() => createRunnerController(scenario, createOptions, fixture))`. Without it the compiler warns that the reference only captures the initial value (`state_referenced_locally`). Here that is the intent.
- Keep the snapshot in `$state.raw` and replace it in `controller.subscribe`; unsubscribe with `onDestroy` (`scenario-runner.svelte.ts`, shared by both runners).
- Keep the text of a number input while `controlShowsValue(...)` is true (`ScenarioField.svelte`). `bind:value` has that guard built in, but the contract forbids `bind:`.
- With the store API, read the flat aggregate `$wizard` (`$wizard.currentStepId`, `$wizard.data`). The store must be declared at the top level of `<script>`.
- Do not destructure the `state` sub-store under its own name in a component that uses runes. `const { state } = createWizardStore(...)` next to a `$state(...)` makes the compiler read the rune as a subscription to that store, and it warns with `store_rune_conflict`. Rename it: `const { state: wizardState } = ...`.
- `render` from `@testing-library/svelte` works as is. With the `svelteTesting()` Vite plugin the cleanup is automatic. Call `cleanup()` yourself before `expectQuietConsole()`, so the unmount is still watched.

**Solid** (`examples/solid-examples/src/scenarios/ScenarioRunner.tsx`)

- A component body runs once, so `createRunnerController(props.scenario, props.createOptions, props.fixture)` there is one wizard per mount.
- Keep the snapshot in a signal and replace it in `controller.subscribe`; unsubscribe with `onCleanup`.
- Solid assigns `value` and `checked` when the expression changes and never compares them with what the element holds. `value` on a `<select>` is also applied before its options exist. The runner syncs every control from a `ref` with `createEffect`, which runs after rendering, and assigns `control.value` only while `controlShowsValue(...)` is false. The effect reads the whole `wizard.data`, not one property: the options of a select depend on it, and `<For>` replaces the `<option>` elements when they change.
- `render` from `@solidjs/testing-library` works as is. It attaches to `document.body`.

```sh
# Run from the repo root. The apps test against built packages.
pnpm build
pnpm --filter @wizardkit/react-example test
pnpm --filter @wizardkit/vue-examples test
pnpm --filter @wizardkit/svelte-example test
pnpm --filter @wizardkit/solid-example test

# Or let Turbo build first:
pnpm turbo run test --filter=@wizardkit/react-example
```
