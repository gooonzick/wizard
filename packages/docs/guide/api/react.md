---
title: React API
description: API reference for the @wizardkit/react package
---

# React Package (`@wizardkit/react`)

## useWizard Hook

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
   * NOT reactive). Define them outside render or memoize them.
   */
  plugins?: WizardPlugin<T>[];
}
```

### UseWizardReturn&lt;T&gt;

The hook returns an organized object with five slices:

```ts
interface UseWizardReturn<T> {
  state: UseWizardState<T>;
  validation: UseWizardValidation;
  navigation: UseWizardNavigation;
  loading: UseWizardLoading;
  actions: UseWizardActions<T>;
}

interface UseWizardState<T> {
  currentStepId: StepId;
  currentStep: WizardStepDefinition<T>;
  data: T;
  isCompleted: boolean;
  stepStatuses: Record<StepId, StepStatus>;
  progress: WizardProgress;
}

interface UseWizardValidation {
  isValid: boolean;
  validationErrors?: Record<string, string>;
}

interface UseWizardNavigation {
  // State
  canGoNext: boolean;
  canGoPrevious: boolean;
  canGoBack: boolean; // true when history stack has > 1 entry
  isFirstStep: boolean;
  isLastStep: boolean;
  visitedSteps: StepId[];
  availableSteps: StepId[];
  stepHistory: StepId[];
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
  isValidating: boolean;
  isSubmitting: boolean;
  isNavigating: boolean;
  /** True while a lazy step's implementation loads (WIZ-013). Not an operation flag: mirrored from the machine. */
  isLoadingStep: boolean;
  /** True while the first step is entered (after mount, reset, cancel): its onEnter or lazy load is pending. Mirrored from the machine; a flag, not a lock. */
  isEntering: boolean;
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

- `reset(data)` makes `data` the new reset baseline: a later `reset()` (or `cancel()`) restores `data`, not the original `initialData` prop.
- `cancel()` owns the wizard while its handlers run: `isNavigating` is `true`, navigation and `submit` resolve `false`, a second `cancel()` joins the first (the handlers run once), and a `reset()` during it takes the wizard over (the cancel does not reset a second time).
- After the wizard is destroyed (its component unmounted) the actions are inert: navigation, `submit` and `canSubmit` resolve `false`, the data actions, `reset` and `restore` do nothing, `validate` and `validateAll` run no validator (`validateAll` resolves a summary with `valid: false` and no steps), and `cancel` rejects with `WizardDestroyedError`, because the cancel handlers did not run.
- `goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep` and `submit` resolve `true` when the wizard moved (or submitted, or completed) and `false` when it did not: also for a move a plugin vetoed, a move a `reset()` / `cancel()` / `restore()` superseded or a change of the data dropped, a target whose `onEnter` threw (the wizard stays where it was) and Back on a completed wizard. They never reject. On a validation failure the messages are in `validationErrors`. A thrown error (from the definition's `onComplete`, a hook, a resolver or a lazy step load) goes to `onError`, or to `console.error` when no `onError` is set. A callback that throws (`onStepEnter`, `onComplete`, …) is reported there too, and the move or the completion stands.
- `isValidating` / `isSubmitting` / `isNavigating` are reference-counted. A second `goNext()` refused because a navigation is already in flight resolves `false` and does not clear `isNavigating` early.

**Example:**

```ts
import { useWizard } from "@wizardkit/react";

const { state, navigation, actions, validation, loading } = useWizard({
  definition: myWizard,
  initialData: { name: "", email: "" },
  onComplete: (data) => {
    console.log("Completed:", data);
  },
});

// Use state.currentStep, state.data, navigation.goNext(), actions.updateField(), etc.
```

## Granular Hooks

For fine-grained subscriptions, use `WizardProvider` with these hooks:

```ts
// Only subscribes to data changes
const { data, currentStepId, currentStep, isCompleted } = useWizardData<T>();

// Only subscribes to navigation changes
const { canGoNext, canGoPrevious, goNext, goPrevious, goTo, ... } = useWizardNavigation();

// Only subscribes to validation changes
const { isValid, validationErrors } = useWizardValidation();

// Only subscribes to loading changes
const { isValidating, isSubmitting, isNavigating, isLoadingStep, isEntering } = useWizardLoading();

// Actions (stable, doesn't cause re-renders)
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

Context provider for sharing wizard state:

```ts
interface WizardProviderProps<T> {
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
  /** Reference-stable — read once at machine creation. */
  plugins?: WizardPlugin<T>[];
  children: React.ReactNode;
}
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
} from "@wizardkit/react";
```
