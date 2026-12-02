# @wizardkit/svelte-example

A deliberately minimal Vite + Svelte 5 app demonstrating **both layers** of
[`@wizardkit/svelte`](../../packages/svelte).

```bash
pnpm --filter @wizardkit/svelte-example dev
pnpm --filter @wizardkit/svelte-example build
```

## What it shows

| Tab | File | Covers |
| --- | ---- | ------ |
| **Store API** | `src/StoreExample.svelte` | `createWizardStore`, `$wizard` auto-subscription, per-channel sub-stores (`navigation`, `loading`), `field()` two-way binding, progress, validation errors, `isNavigating`, `submit()`, `reset()` |
| **Runes API** | `src/RunesExample.svelte` | `createWizard` from `@wizardkit/svelte/runes`, flat rune getters, `bind:value={field.value}`, the same navigation/validation/submit/reset surface |
| **Context** | `src/ContextParent.svelte` + `src/ContextChild.svelte` | `setWizardContext` / `getWizardContext` — the child binds a field without receiving a single prop |
| **Scenarios** | `src/scenarios/` | Every wizard of the shared catalog ([`examples/scenarios`](../scenarios)), rendered by one generic runner. `ScenarioRunner.svelte` uses the runes API, `ScenarioRunnerStore.svelte` the store API |

The wizard definition itself is framework-agnostic and lives in `src/wizard/`.

## Tests

```bash
pnpm --filter @wizardkit/svelte-example test
```

`tests/scenario-runner.test.ts` runs every walkthrough of the catalog and the runner
probes through both runners in jsdom. The tests use the built `@wizardkit/*` packages, so build those first
(`pnpm build` at the repo root).

## Notes

- **Never `bind:` to `$wizard.data.x`.** The aggregate is a `Readable` on purpose; the
  binding would mutate `machine.snapshot.data` in place and bypass every hook. Both demos
  bind through `wizard.field(key)` instead.
- `vite.config.ts` sets `optimizeDeps.exclude: ["@wizardkit/svelte"]`. The `/runes`
  subpath ships uncompiled runes, and excluding the package from dependency pre-bundling
  removes a whole class of "`$state` is not defined" failures.
- The runes tab requires Svelte 5. The store tab works on Svelte 4 as well (with
  `on:click` instead of `onclick`).
