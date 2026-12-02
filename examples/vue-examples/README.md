# Vue Examples

Demo app for `@wizardkit/core` + `@wizardkit/vue`.

## Available Demos

Switch approaches in the app UI:

| Approach | File | What it shows |
| --- | --- | --- |
| **useWizard** | `src/wizard-example/use-wizard-example.vue` | Full composable API, **`actions.validateAll()`** on review |
| **Provider** | `src/wizard-example/provider-example.vue` | `WizardProvider` / `createTypedWizardProvider` + granular composables |
| **useWizardField** | `src/wizard-example/field-binding-example.vue` | `v-model` via `useWizardField()` without a second reactive store |
| **History** | `src/wizard-example/history-example.vue` | Conditional branching + history stack |
| **Reset & Cancel** | `src/wizard-example/reset-cancel-example.vue` | `reset` / `cancel` and lifecycle events |
| **Persistence** | `src/wizard-example/state-persistence-example.vue` | `serialize` / `restore` with `localStorage` |
| **Plugins** | `src/wizard-example/plugins-example.vue` | `createLoggingPlugin` + custom `afterTransition` / `onError` plugin |
| **Analytics** | `src/wizard-example/analytics-example.vue` | `createAnalyticsPlugin` — step timings, backtracks, live `getReport()` |
| **Persistence Plugin** | `src/wizard-example/persistence-plugin-example.vue` | `createPersistencePlugin` + `localStorageAdapter` — auto-restore on reload, debounced save, clear on reset/cancel |
| **Data Change** | `src/wizard-example/data-change-example.vue` | `onDataChange` cascade + `updateField` no-op guard |
| **Scenarios** | `src/scenarios/scenarios-example.vue` + `src/scenarios/scenario-runner.vue` | The shared catalog of [`@wizardkit/example-scenarios`](../scenarios): one generic runner renders every scenario from its field specs through `useWizard` |

Shared definition/helpers live under `src/wizard-example/` (`wizard-definition.ts`, validators, guards).

## Run

```sh
pnpm --filter @wizardkit/vue-examples dev
```

## Build And Verify

```sh
pnpm --filter @wizardkit/vue-examples typecheck
pnpm --filter @wizardkit/vue-examples build-only
pnpm --filter @wizardkit/vue-examples lint
```

## Tests

```sh
pnpm --filter @wizardkit/vue-examples test
```

`tests/scenario-runner.test.ts` runs every walkthrough of the catalog and the runner
probes through the runner in jsdom. The tests use the built `@wizardkit/*` packages, so
build those first (`pnpm build` at the repo root).
