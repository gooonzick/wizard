---
title: Vue API
description: API reference for the @wizardkit/vue package
---

# Vue Package (`@wizardkit/vue`)

## useWizard Composable

```ts
function useWizard<T extends Record<string, unknown>>(
  options: UseWizardOptions<T>,
): UseWizardReturn<T>;
```

### UseWizardOptions&lt;T&gt;

```ts
interface UseWizardOptions<T> {
  definition: WizardDefinition<T>;
  initialData: T;
  context?: WizardContext;
  onStateChange?: (state: WizardState<T>) => void;
  onStepEnter?: (stepId: StepId, data: T) => void;
  onStepLeave?: (stepId: StepId, data: T) => void;
  onComplete?: (data: T) => void;
  onCancel?: (data: T) => void | Promise<void>;
  onReset?: () => void;
  onError?: (error: Error) => void;
  onDataChange?: (prevData: T, nextData: T, changedFields: (keyof T)[]) => void;
  /**
   * Plugins registered once at machine creation (reference-stable — read once,
   * NOT reactive). Define them outside setup or hoist them.
   */
  plugins?: WizardPlugin<T>[];
}
```

**Reactive inputs.** `initialData` may be a `reactive()` object or a `ref()`'s value. The machine deep-clones data with `structuredClone`, which rejects Vue proxies, so `useWizard` strips Vue reactivity (refs and proxies, including nested ones) to plain data first. The same unwrapping applies to `actions.setData(data)`, `actions.reset(data)`, `actions.restore(state)`, `actions.updateField(field, value)` and the value returned by the `actions.updateData` updater. Plain data is passed through by reference, so `updateField`'s `Object.is` no-op check is unchanged. After unwrapping, the data must still be structured-cloneable (no functions, symbols or class instances).

```ts
const form = ref({ name: "", email: "" });
const wizard = useWizard({ definition, initialData: form.value });
// later: load a draft kept in reactive state
wizard.actions.reset(form.value);
```

### UseWizardReturn&lt;T&gt;

The composable returns an organized object with five slices. All state values are `ComputedRef`.

```ts
interface UseWizardReturn<T> {
  state: UseWizardState<T>;
  validation: UseWizardValidation;
  navigation: UseWizardNavigation;
  loading: UseWizardLoading;
  actions: UseWizardActions<T>;
}

interface UseWizardState<T> {
  currentStepId: ComputedRef<StepId>;
  currentStep: ComputedRef<WizardStepDefinition<T>>;
  data: ComputedRef<T>;
  isCompleted: ComputedRef<boolean>;
  stepStatuses: ComputedRef<Record<StepId, StepStatus>>;
  progress: ComputedRef<WizardProgress>;
}

interface UseWizardValidation {
  isValid: ComputedRef<boolean>;
  validationErrors: ComputedRef<Record<string, string> | undefined>;
}

interface UseWizardNavigation {
  // State (all ComputedRef)
  canGoNext: ComputedRef<boolean>;
  canGoPrevious: ComputedRef<boolean>;
  canGoBack: ComputedRef<boolean>; // true when history stack has > 1 entry
  isFirstStep: ComputedRef<boolean>;
  isLastStep: ComputedRef<boolean>;
  visitedSteps: ComputedRef<StepId[]>;
  availableSteps: ComputedRef<StepId[]>;
  stepHistory: ComputedRef<StepId[]>;
  // Actions
  /** Navigation resolves `true` when the wizard moved and `false` when it did not. It never rejects. */
  goNext(): Promise<boolean>;
  goPrevious(): Promise<boolean>;
  /** @deprecated Use goPrevious() instead */
  goBack(steps?: number): Promise<boolean>;
  goTo(stepId: StepId, options?: GoToOptions): Promise<boolean>;
  /** @deprecated Use goTo(stepId) instead */
  goToStep(stepId: StepId): Promise<boolean>;
}

interface UseWizardLoading {
  isValidating: ComputedRef<boolean>;
  isSubmitting: ComputedRef<boolean>;
  isNavigating: ComputedRef<boolean>;
  /** True while a lazy step's implementation loads (WIZ-013). Mirrored from the machine. */
  isLoadingStep: ComputedRef<boolean>;
  /** True while the first step is entered (after mount, reset, cancel): its onEnter or lazy load is pending. Mirrored from the machine; a flag, not a lock. */
  isEntering: ComputedRef<boolean>;
}

interface UseWizardActions<T> {
  updateData(updater: (data: T) => T): void;
  setData(data: T): void;
  updateField<K extends keyof T>(field: K, value: T[K]): void;
  validate(): Promise<void>;
  validateAll(options?: { updateStatuses?: boolean }): Promise<ValidationSummary>;
  canSubmit(): Promise<boolean>;
  /** Resolves `true` when the step was submitted, `false` when it was not. Never rejects. */
  submit(): Promise<boolean>;
  reset(data?: T): void;
  cancel(): Promise<void>;
  serialize(): WizardSerializedState<T>;
  restore(state: WizardSerializedState<T>): void;
  /** WIZ-013: prefetch a lazy step's implementation without navigating. Does not set isLoadingStep; never rejects (failures are reported by the navigation that needs the step). */
  preloadStep(stepId: StepId): Promise<void>;
}
```

**Navigation results.** `goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep` and `submit` resolve `true` when the wizard moved (or submitted, or completed) and `false` when it did not: also for a move a plugin vetoed, a move a `reset()` / `cancel()` / `restore()` superseded or a change of the data dropped, a target whose `onEnter` threw (the wizard stays where it was) and Back on a completed wizard. They never reject. On a validation failure the messages are in `validationErrors`. A thrown error (from the definition's `onComplete`, a hook, a resolver or a lazy step load) goes to `onError`, or to `console.error` when no `onError` is set. A callback that throws (`onStepEnter`, `onComplete`, …) is reported there too, and the move or the completion stands.

**`cancel()`.** `cancel()` owns the wizard while its handlers run: `isNavigating` is `true`, navigation and `submit` resolve `false`, a second `cancel()` joins the first (the handlers run once), and a `reset()` during it takes the wizard over (the cancel does not reset a second time).

**After unmount.** After the wizard is destroyed (its component unmounted) the actions are inert: navigation, `submit` and `canSubmit` resolve `false`, the data actions, `reset` and `restore` do nothing, `validate` and `validateAll` run no validator (`validateAll` resolves a summary with `valid: false` and no steps), and `cancel` rejects with `WizardDestroyedError`, because the cancel handlers did not run.

**Loading flags** mirror the shared `WizardStateManager` (the same manager every binding uses). Flags are reference-counted: a flag stays `true` until the last tracked operation holding it settles. So when a double-clicked Next is refused as busy (the second call resolves `false`), `isNavigating` stays `true` until the first navigation finishes. `reset()`, `restore()` and `cancel()` clear all flags.

**`reset(data?)`** passes `data` to the machine with Vue reactivity stripped (see **Reactive inputs** above). `reset(X)` makes `X` the new reset baseline, so a later `reset()` returns to `X`. `reset()` and `restore()` do not throw. A failure, such as a `WizardRestoreError` from a malformed snapshot, is sent to `onError` on the next microtask, or logged with `console.error` when there is no `onError`.

## useWizardField Composable

Writable computed ref for `v-model` binding. Two overloads:

```ts
// Inside WizardProvider — field only (uses inject)
function useWizardField<T extends WizardData, K extends keyof T>(
  field: K,
): WritableComputedRef<T[K]>;

// With an explicit useWizard() return value
function useWizardField<T extends WizardData, K extends keyof T>(
  wizard: UseWizardReturn<T>,
  field: K,
): WritableComputedRef<T[K]>;
```

Reads from wizard state and writes through `actions.updateField()` — no second reactive store.

**With `useWizard()`:**

```vue
<script setup lang="ts">
const wizard = useWizard({ definition, initialData });
const name = useWizardField(wizard, "name");
</script>

<template>
  <input v-model="name" />
</template>
```

**Inside `WizardProvider`:**

```vue
<script setup lang="ts">
// No wizard argument — resolves via provide/inject
const email = useWizardField<{ email: string }, "email">("email");
</script>

<template>
  <input v-model="email" />
</template>
```

## Granular Composables

For fine-grained subscriptions, use `WizardProvider` with these composables:

```ts
const { data, currentStepId, currentStep, isCompleted } = useWizardData<T>();
const { canGoNext, canGoPrevious, canGoBack, goNext, goPrevious, goTo, ... } = useWizardNavigation();
const { isValid, validationErrors } = useWizardValidation();
const { isValidating, isSubmitting, isNavigating, isLoadingStep, isEntering } = useWizardLoading();
const {
  updateField,
  updateData,
  setData,
  validate,
  validateAll,
  canSubmit,
  submit,
  reset,
  cancel,
  serialize,
  restore,
  preloadStep,
} = useWizardActions<T>();
```

## WizardProvider

Provider component for sharing wizard state via provide/inject. Props mirror
`UseWizardOptions` (`definition`, `initialData`, callbacks, `plugins`).

```vue
<template>
  <WizardProvider :definition="definition" :initial-data="initialData">
    <MyWizardForm />
  </WizardProvider>
</template>
```

### `createTypedWizardProvider`

Factory that returns a pre-typed `Provider` plus granular composables for a
specific data type (avoids casting at call sites):

```ts
const {
  Provider,
  useData,
  useActions,
  useNavigation,
  useValidation,
  useLoading,
} = createTypedWizardProvider<MyFormData>();
```

## Exported helper types

Action function aliases are exported for typing callbacks and wrappers:

```ts
import type {
  ValidateFn,
  ValidateAllFn,
  CanSubmitFn,
  CancelFn,
  SerializeFn,
  RestoreFn,
  // …
} from "@wizardkit/vue";
```

## Related Documentation

- See the [Core API](./core.md) for framework-agnostic wizard engine
- See the [React API](./react.md) for the React integration
