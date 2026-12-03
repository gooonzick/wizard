# React Examples

Demo app for `@wizardkit/core` + `@wizardkit/react`.

## Available Demos

Switch tabs in the app UI:

| Tab | File | What it shows |
| --- | --- | --- |
| **Registration Wizard** | `src/wizard-example.tsx` | Basic multi-step flow, progress, sidebar, **`actions.validateAll()`** on the review step |
| **Provider + Hooks** | `src/provider-example.tsx` | `WizardProvider` + granular hooks (`useWizardData`, `useWizardNavigation`, …) in nested components |
| **Navigation History** | `src/history-example.tsx` | Conditional branching + history stack (`canGoBack`, `stepHistory`, `goPrevious`) |
| **Reset & Cancel** | `src/reset-cancel-example.tsx` | `actions.reset()`, `actions.cancel()`, `onReset` / `onCancel` / definition `.onCancel()` |
| **State Persistence** | `src/state-persistence-example.tsx` | `actions.serialize()` / `actions.restore()` with `localStorage` |
| **Plugins** | `src/plugins-example.tsx` | `createLoggingPlugin` + custom `afterTransition` / `onError` plugin |
| **Analytics** | `src/analytics-example.tsx` | `createAnalyticsPlugin` — step timings, backtracks, live `getReport()` |
| **Persistence Plugin** | `src/persistence-plugin-example.tsx` | `createPersistencePlugin` + `localStorageAdapter` — auto-restore on reload, debounced save, clear on reset/cancel |
| **Data Change** | `src/data-change-example.tsx` | `onDataChange` cascade + `updateField` no-op guard |
| **Scenarios** | `src/scenarios/scenarios-view.tsx` + `src/scenarios/scenario-runner.tsx` | The shared catalog of [`@wizardkit/example-scenarios`](../scenarios): one generic runner renders every scenario from its field specs through `useWizard` |
| **Showcase** | `src/showcase/showcase-view.tsx` + `src/showcase/<scenario-id>/` | Four scenarios of the catalog with a hand-written UI: see [Showcase](#showcase) |

Shared definition: `src/registration-wizard.ts`.

## Showcase

The **Scenarios** tab renders every scenario with one generic runner. That runner is a test
instrument: its markup follows a `data-testid` contract and it never disables anything. The
**Showcase** tab is the opposite: four of the same scenarios with the UI an application
would write around them. The wizard logic (definition, validators, mock services) is still
the scenario's, imported from `@wizardkit/example-scenarios/scenarios/<group>/<id>/<file>`;
everything in `src/showcase/` is React.

| Example | Folder | Theme | What to read it for |
| --- | --- | --- | --- |
| **Checkout** | `src/showcase/checkout/` | Branching | `WizardProvider` + granular hooks. A stepper drawn from `navigation.availableSteps`, so it shows the steps of the chosen branch; an order summary that subscribes to the data only; Back that follows the history; a failed order shown from `onError` and retried with the same button |
| **Appointment booking** | `src/showcase/appointment-booking/` | Async | `useWizard`. Steps that load in `onEnter`: the loading state of the step the wizard is going to, a load that fails keeps the wizard where it was and the same button tries again, "this time was just taken", buttons and fields locked while a request is in flight. The switches above the form make the mock salon fail |
| **Job application** | `src/showcase/job-application/` | Persistence | `WizardProvider` + `createPersistencePlugin` on `localStorage`. A "draft saved" indicator, "Resume your application?" after a reload, "Discard draft", and a button that reloads the page |
| **Product configurator** | `src/showcase/product-configurator/` | Dependent data | `useWizard` + `onDataChange`. Pickers whose options depend on earlier answers, a note of what a new model cleared, a live summary, and a review that runs `validateAll()` and leads to the first step that needs another look |

How an example is laid out:

- `index.tsx`: the example. It builds the wizard (`WizardProvider` or `useWizard`), handles
  `onError`, and holds the form with its navigation handlers.
- `wizard.ts`: the scenario's definition and what the UI adds to it (labels, prices).
- `steps.tsx`: one small component per step.
- Whatever is particular to the theme: `checkout-stepper.tsx`, `use-booking-navigation.ts`,
  `draft-tracker.ts`, `use-configuration-check.ts`, `review-step.tsx`.

`src/showcase/shared/` holds what all four use: the form controls (label, `aria-invalid` and
`aria-describedby` tied to the control), `useField` / `useFieldOf` (one field of the wizard
as props for a control), `useNavigationFocus` (the focus goes to the step heading after a
move and to the first invalid field after a refusal), the stepper and the navigation bar.

Code that is only there because of a known library defect gets a one-line comment that
starts with the id of its entry in
[`docs/superpowers/plans/2026-12-02-example-scenarios-findings.md`](../../docs/superpowers/plans/2026-12-02-example-scenarios-findings.md),
for example `// FINDING-<n>: …`, so it can be found and removed when the library is fixed.
The workarounds the showcase had are gone with their fixes; this finds any new one:

```sh
grep -rn "FINDING-" examples/react-examples/src/showcase
```

## Run

```sh
pnpm --filter @wizardkit/react-example dev
```

## Build And Typecheck

```sh
pnpm --filter @wizardkit/react-example typecheck
pnpm --filter @wizardkit/react-example build
```

## Tests

```sh
pnpm --filter @wizardkit/react-example test
```

`tests/scenario-runner.test.tsx` runs every walkthrough of the catalog and the runner
probes through the runner in jsdom, once plainly and once under StrictMode. The tests use
the built `@wizardkit/*` packages, so build those first (`pnpm build` at the repo root).

`tests/showcase-<scenario-id>.test.tsx` drive the Showcase examples the way a user does, by
role and by label: the happy path of each (plainly and under StrictMode), every branch the
UI renders differently, the failure paths, and what the generic runner cannot have, such
as controls that are disabled while a request is in flight, where the focus goes, and the
draft surviving an unmount and a new mount. The mock services answer when a test opens
their gate, so no test waits for a clock.
