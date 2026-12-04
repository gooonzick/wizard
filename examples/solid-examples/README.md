# @wizardkit/solid-example

A deliberately minimal Vite + Solid app demonstrating
[`@wizardkit/solid`](../../packages/solid).

```bash
pnpm --filter @wizardkit/solid-example dev
pnpm --filter @wizardkit/solid-example build
pnpm --filter @wizardkit/solid-example test   # needs built packages: run `pnpm build` first
```

## What it shows

| Tab | File | Covers |
| --- | ---- | ------ |
| **createWizard** | `src/BasicExample.tsx` | `createWizard`, reactive getters, `field()` two-way binding, `<Switch>/<Match>` on `currentStepId`, progress, validation errors, `isNavigating`, `submit()`, `reset()` |
| **Context** | `src/ContextExample.tsx` + `src/ContextChild.tsx` | `<WizardProvider>` / `useWizardContext()` — the child binds a field without receiving a single prop |
| **Scenarios** | `src/scenarios/ScenariosExample.tsx` + `src/scenarios/ScenarioRunner.tsx` | The catalog of [`@wizardkit/example-scenarios`](../scenarios): one generic runner renders every scenario from its field specs. `tests/` runs each scenario's walkthroughs and the runner probes through it |

The wizard definition itself is framework-agnostic and lives in `src/wizard/` (identical to the Svelte example).

## Notes

- **Never mutate `wizard.data.x`.** Snapshots are frozen; bind through `wizard.field(key)`.
- **Do not destructure the wizard** (`const { canGoNext } = wizard`) — it reads once and loses reactivity, like Solid props.
- Each demo creates its wizard inside the component, so unmounting the tab destroys it.
