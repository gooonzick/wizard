---
title: Solid API
description: API reference for the @wizardkit/solid package
---

# Solid Package (`@wizardkit/solid`)

API reference for `@wizardkit/solid`.

## `createWizard(options)`

```ts
function createWizard<T extends WizardData>(options: CreateWizardOptions<T>): Wizard<T>;
```

Creates a `WizardMachine` and a `WizardStateManager` and mirrors the manager's four channel snapshots into Solid signals.

### `CreateWizardOptions<T>`

| Option | Type | Default | Notes |
| ------ | ---- | ------- | ----- |
| `definition` | `WizardDefinition<T>` | — | Read once. |
| `initialData` | `T` | — | Read once. Also the default for `actions.reset()`. |
| `context` | `WizardContext` | `{}` | Read once. |
| `plugins` | `WizardPlugin<T>[]` | — | Registered once at creation. |
| `autoDestroy` | `boolean` | `true` | Registers `onCleanup(destroy)` when an owner exists. |
| `onStateChange` | `(state: WizardState<T>) => void` | — | |
| `onStepEnter` | `(stepId: StepId, data: T) => void` | — | |
| `onStepLeave` | `(stepId: StepId, data: T) => void` | — | |
| `onComplete` | `(data: T) => void` | — | |
| `onCancel` | `(data: T) => void \| Promise<void>` | — | |
| `onReset` | `() => void` | — | |
| `onError` | `(error: Error) => void` | — | Machine errors and effect errors thrown during signal updates. When omitted, effect errors, navigation failures other than validation or a refused move, and `reset`/`restore` failures are logged with `console.error`. |
| `onDataChange` | `(prev: T, next: T, changedFields: (keyof T)[]) => void` | — | |

### `Wizard<T>`

**Reactive getters (read-only)**

| Getter | Type | Channel |
| ------ | ---- | ------- |
| `currentStepId` | `StepId` | state |
| `currentStep` | `WizardStepDefinition<T>` | state |
| `data` | `T` | state |
| `isCompleted` | `boolean` | state |
| `stepStatuses` | `Record<StepId, StepStatus>` | state |
| `progress` | `WizardProgress` | state |
| `isValid` | `boolean` | validation |
| `validationErrors` | `Record<string, string> \| undefined` | validation |
| `canGoNext` | `boolean` | navigation (async) |
| `canGoPrevious` | `boolean` | navigation (async) |
| `canGoBack` | `boolean` | navigation |
| `isFirstStep` | `boolean` | navigation |
| `isLastStep` | `boolean` | navigation (async) |
| `visitedSteps` | `StepId[]` | navigation |
| `availableSteps` | `StepId[]` | navigation (async) |
| `stepHistory` | `StepId[]` | navigation |
| `isValidating` | `boolean` | loading |
| `isSubmitting` | `boolean` | loading |
| `isNavigating` | `boolean` | loading |
| `isLoadingStep` | `boolean` | loading — `true` while a lazy step's implementation loads (WIZ-013) |
| `isEntering` | `boolean` | loading — `true` while the first step is entered (after creation, `reset`, `cancel`): its `onEnter` or lazy load is pending. A flag, not a lock; `restore` turns it off |
| `state` | `WizardStoreState<T>` | state |
| `validation` | `WizardStoreValidation` | validation |
| `navigation` | `WizardStoreNavigation` | navigation |
| `loading` | `WizardStoreLoading` | loading |

**Navigation**

| Method | Returns | Notes |
| ------ | ------- | ----- |
| `goNext()` | `Promise<boolean>` | Validates, runs `onSubmit`, moves. Resolves `false` on an invalid step. Toggles `isNavigating`. |
| `goPrevious()` | `Promise<boolean>` | Toggles `isNavigating`. |
| `goTo(stepId, options?)` | `Promise<boolean>` | `GoToOptions`: `skipValidation`, `skipLifecycle`, `skipGuards`. |

Navigation and `actions.submit()` resolve `true` when the wizard moved (or submitted, or completed) and `false` when it did not: also for a move a plugin vetoed, a move a `reset()` / `cancel()` / `restore()` superseded or a change of the data dropped, a target whose `onEnter` threw (the wizard stays where it was) and Back on a completed wizard. They never reject. A thrown error goes to `onError`, or to `console.error` when no `onError` is set.

**`actions: WizardStoreActions<T>`**

| Action | Signature | Notes |
| ------ | --------- | ----- |
| `updateField` | `<K extends keyof T>(field: K, value: T[K]) => void` | No-op when `Object.is`-equal. |
| `updateData` | `(updater: (data: T) => T) => void` | |
| `setData` | `(data: T) => void` | |
| `validate` | `() => Promise<void>` | Toggles `isValidating`. Resolves on an invalid step; rejects only if aborted. |
| `validateAll` | `(options?: { updateStatuses?: boolean }) => Promise<ValidationSummary>` | Toggles `isValidating`. Resolves even with invalid steps (a throwing validator counts as invalid); so does a step whose `enabled` guard throws or rejects (`errors._error`); rejects only if aborted. With `updateStatuses: true`, statuses are not written if `reset()` / `cancel()` / `restore()` / `destroy()` happened while it was running. |
| `canSubmit` | `() => Promise<boolean>` | |
| `submit` | `() => Promise<boolean>` | Toggles `isSubmitting`. Resolves `false` when the step was not submitted. |
| `reset` | `(data?: T) => void` | Fire-and-forget; errors → `onError` (else `console.error`). |
| `cancel` | `() => Promise<void>` | Calls `onCancel`, then resets. Holds `isNavigating` and refuses navigation and `submit` (they resolve `false`) until then. A second call joins the pending one; a `reset()` during it supersedes it. Rejects if the definition's `onCancel` throws; an `onCancel` callback that throws is reported to `onError` and the cancel resolves. |
| `serialize` | `() => WizardSerializedState<T>` | |
| `restore` | `(state: WizardSerializedState<T>) => void` | Fire-and-forget; `WizardRestoreError` → `onError` (else `console.error`). |
| `preloadStep` | `(stepId: StepId) => Promise<void>` | Prefetches a lazy step's implementation (WIZ-013). Does not set `isLoadingStep`; never rejects (safe to fire and forget — failures are reported by the navigation that needs the step). |

**Other members**

| Member | Type | Notes |
| ------ | ---- | ----- |
| `field(key)` | `<K extends keyof T>(key: K) => WizardField<T[K]>` | Stable per key. |
| `getMachine()` | `WizardMachine<T>` | |
| `getManager()` | `WizardStateManager<T>` | |
| `destroy()` | `Promise<void>` | Idempotent. Terminal: afterwards navigation, `submit` and `canSubmit` resolve `false`, the data actions, `reset`, `restore` and a field's setter do nothing, `validate` and `validateAll` run no validator (`validateAll` resolves a summary with `valid: false` and no steps), and `cancel` rejects with `WizardDestroyedError`. |
| `isDestroyed` | `boolean` | |

### `WizardField<V>`

```ts
interface WizardField<V> {
	get value(): V; // reactive
	set value(v: V); // machine.updateField(key, v)
}
```

## Context

### `WizardProvider`

```ts
function WizardProvider<T extends WizardData>(props: WizardProviderProps<T>): JSX.Element;

interface WizardProviderProps<T extends WizardData> {
	wizard: Wizard<T>; // read once; never destroyed by the provider
	children?: JSX.Element;
}
```

### `useWizardContext<T>()`

Returns the nearest provided `Wizard<T>`. Throws `Error("useWizardContext() must be called inside a <WizardProvider wizard={...}>.")` when there is none.

### `hasWizardContext()`

Returns `true` when a `WizardProvider` is above the caller, otherwise `false`. Never throws.

## Re-exports

For convenience the package re-exports `WizardProgress`, `WizardSerializedState` and `WizardRestoreError` from `@wizardkit/core`, and `WizardStateManager`, `LoadingState`, `NavigationState`, `StateSnapshot`, `SubscriptionChannel`, `ValidationState` from `@wizardkit/state`.

## Related Documentation

- See the [Solid Integration guide](/guide/solid-integration) for usage patterns
- See the [Core API](/guide/api/core) for the framework-agnostic wizard engine
- See the [React API](/guide/api/react), [Vue API](/guide/api/vue) and [Svelte API](/guide/api/svelte) for the other bindings
