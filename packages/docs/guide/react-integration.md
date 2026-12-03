---
title: React Integration
description: How to use the useWizard hook to integrate wizards into your React application
---

# React Integration Guide

This guide covers how to use the `useWizard` hook to integrate wizards into your React application.

## Installation

```bash
npm install @wizardkit/core @wizardkit/react
```

## Basic Usage

The `useWizard()` hook connects a wizard definition to React state and provides everything you need to build a wizard UI.

```tsx
import { useWizard } from "@wizardkit/react";
import { createLinearWizard } from "@wizardkit/core";

type SignupData = {
  name: string;
  email: string;
};

const wizard = createLinearWizard<SignupData>({
  id: "signup",
  steps: [
    {
      id: "personal",
      title: "Personal Info",
      validate: (data) => ({
        valid: Boolean(data.name),
        errors: data.name ? undefined : { name: "Required" },
      }),
    },
    {
      id: "contact",
      title: "Contact Info",
      validate: (data) => ({
        valid: Boolean(data.email),
        errors: data.email ? undefined : { email: "Required" },
      }),
    },
  ],
  onComplete: (data) => {
    console.log("Completed!", data);
  },
});

export function SignupForm() {
  const { state, navigation, actions, validation, loading } = useWizard({
    definition: wizardDef,
    initialData: { name: "", email: "" },
    onComplete: (data) => {
      console.log("Form completed:", data);
    },
  });

  return (
    <div>
      <h2>{state.currentStep.meta?.title}</h2>

      {state.currentStepId === "personal" && (
        <input
          value={state.data.name}
          onChange={(e) => actions.updateField("name", e.target.value)}
          placeholder="Name"
        />
      )}

      {state.currentStepId === "contact" && (
        <input
          value={state.data.email}
          onChange={(e) => actions.updateField("email", e.target.value)}
          placeholder="Email"
        />
      )}

      {validation.validationErrors && (
        <div className="errors">
          {Object.entries(validation.validationErrors).map(([field, error]) => (
            <p key={field}>{error}</p>
          ))}
        </div>
      )}

      <button
        onClick={() => navigation.goPrevious()}
        disabled={!navigation.canGoPrevious || loading.isNavigating}
      >
        Previous
      </button>
      <button
        onClick={() => navigation.goNext()}
        disabled={loading.isNavigating}
      >
        {/* On the last step goNext() completes the wizard; canGoNext is false there. */}
        {navigation.isLastStep ? "Complete" : "Next"}
      </button>
    </div>
  );
}
```

## useWizard Hook API

### Options

```typescript
interface UseWizardOptions<T> {
  definition: WizardDefinition<T>;
  initialData: T;
  context?: WizardContext;
  onStateChange?: (state: WizardState<T>) => void;
  onStepEnter?: (stepId: string, data: T) => void;
  onStepLeave?: (stepId: string, data: T) => void;
  onComplete?: (data: T) => void;
  onCancel?: (data: T) => void | Promise<void>;
  onReset?: () => void;
  onError?: (error: Error) => void;
  onDataChange?: (prevData: T, nextData: T, changedFields: (keyof T)[]) => void;
  /** Reference-stable — read once, attached when the component commits. */
  plugins?: WizardPlugin<T>[];
}
```

### Return Value

The hook returns an organized object with state grouped into five logical slices:

```typescript
const { state, validation, navigation, loading, actions } = useWizard({ ... });
```

#### State Slice

```typescript
state.currentStepId; // Current step ID
state.currentStep; // Current step definition
state.data; // Current wizard data
state.isCompleted; // Has wizard completed?
state.stepStatuses; // Record<StepId, StepStatus> — status of every step
state.progress; // WizardProgress — computed totals, index, percentage
```

#### Validation Slice

```typescript
validation.isValid; // Is current step valid?
validation.validationErrors; // Field-level errors
```

#### Navigation Slice

```typescript
// State
navigation.canGoNext; // Can move to next step?
navigation.canGoPrevious; // Can move to previous step?
navigation.canGoBack; // Can go back via history stack?
navigation.isFirstStep; // Is on first step?
navigation.isLastStep; // Is on last step?
navigation.visitedSteps; // Array of visited step IDs
navigation.availableSteps; // Array of currently enabled steps
navigation.stepHistory; // Navigation history stack

// Actions
navigation.goNext(); // Go to next step
navigation.goPrevious(); // Go to previous step (pops from history)
navigation.goBack(steps); // Go back N steps (deprecated, use goPrevious)
navigation.goTo(stepId); // Jump to specific step (validates first)
```

#### Loading Slice

```typescript
loading.isValidating; // Validation in progress?
loading.isSubmitting; // Submission in progress?
loading.isNavigating; // Navigation in progress?
loading.isLoadingStep; // A lazy step's implementation is loading? (see Lazy Steps)
loading.isEntering; // The first step is still being entered? (see When the wizard is ready)
```

#### Actions Slice

```typescript
// Update data
actions.updateData((data) => ({ ...data, name: "John" }));
actions.setData(completeData);
actions.updateField("name", "John");
```

React to data changes by passing `onDataChange` to `useWizard`. It fires after any `updateField` / `updateData` / `setData` that changes a top-level field (after `onStateChange`; not on reset/restore/navigation):

```tsx
const { actions } = useWizard({
  definition,
  initialData,
  onDataChange: (prev, next, changedFields) => {
    if (changedFields.includes("plan")) {
      actions.updateField("price", PRICES[next.plan]);
    }
  },
});
```

A write from `onDataChange` is made at once and announced as a change of its own, after the change you are answering has reached every listener and plugin: `onDataChange` is called again for `price`, after `actions.updateField()` has returned. See [Reacting to data changes](./core-concepts.md#reacting-to-data-changes).

```typescript
// Validation
actions.validate(); // Manually validate (result goes to validation slice)
actions.validateAll(); // Dry-run all enabled steps → ValidationSummary
actions.validateAll({ updateStatuses: true }); // Also mark invalid steps as "error"
actions.canSubmit(); // Can current step be submitted?
actions.submit(); // Submit current step

// Reset / Cancel
actions.reset(); // Rewind to initial step + initial data, fires onReset
actions.reset(newData); // Rewind with replacement data
actions.cancel(); // Awaits definition.onCancel + onCancel event, then resets

// Persistence
actions.serialize(); // JSON-safe runtime snapshot
actions.restore(savedState); // Re-apply snapshot (throws WizardRestoreError if incompatible)
// (Prefer `createPersistencePlugin` for automatic save/restore — see "Persisting Progress".)

// Lazy steps
actions.preloadStep("documents"); // Prefetch a lazy step's implementation (never rejects)
```

Steps declared with `load` / `.lazy()` load their `validate` and lifecycle hooks on first use; show a spinner with `loading.isLoadingStep`. `actions.preloadStep` does not set the flag and never rejects (failures are reported by the navigation that needs the step), so it is safe to fire and forget from hover/focus handlers; `machine.preloadStep()` in core still rejects. See [Lazy Steps](./defining-wizards.md#lazy-steps).

## Reset & Cancel

Use `actions.reset()` to rewind the wizard to its initial step and original
data — for example after an error, or to let the user start over.

```tsx
<button onClick={() => actions.reset()}>Start over</button>
```

Use `actions.cancel()` to abandon the wizard. It awaits the optional
`definition.onCancel` handler (where you can run server-side cleanup, e.g.
delete a draft) and then resets.

```tsx
const handleCancel = async () => {
  if (!confirm("Discard your progress?")) return;
  await actions.cancel();
};
```

`reset()` does not wait for a navigation or a submit that is in flight. That call is
dropped at its next step, the wizard can be used at once, and an error its request raises
later is not reported.

`cancel()` owns the wizard while its handlers run: `loading.isNavigating` is `true`, and
navigation and `submit()` resolve `false` without validating anything, so a wizard that is
being abandoned cannot complete. A second `cancel()` during that time joins the first: the
handlers run once. A `reset()` during a pending cancel takes the wizard over, and the cancel
does not reset a second time, so what the user enters after the reset stays. `cancel()`
rejects if the definition's `onCancel` throws; the wizard is reset all the same. An `onCancel`
callback that throws is reported to `onError`, and the cancel resolves.

Observe both via the `onReset` and `onCancel` event hooks:

```tsx
useWizard({
  definition,
  initialData,
  onCancel: (data) =>
    analytics.track("wizard_cancelled", { email: data.email }),
  onReset: () => analytics.track("wizard_reset"),
});
```

Declarative server cleanup via the wizard definition:

```ts
createWizard<SignupData>("signup")
  // …steps…
  .onCancel(async (data) => {
    await api.deleteDraft(data.draftId);
  })
  .build();
```

## Common Patterns

### Conditional Rendering

```tsx
export function WizardForm() {
  const { state, actions } = useWizard({ definition, initialData });

  return (
    <div>
      <h2>{state.currentStep.meta?.title}</h2>

      {state.currentStepId === "personal" && (
        <PersonalForm data={state.data} onUpdate={actions.updateField} />
      )}

      {state.currentStepId === "address" && (
        <AddressForm data={state.data} onUpdate={actions.updateField} />
      )}

      {state.currentStepId === "review" && <ReviewForm data={state.data} />}
    </div>
  );
}
```

### Form Library Integration (React Hook Form)

Let react-hook-form manage the fields of a step and the wizard manage the flow. On a valid submit, copy the step's values into the wizard, then move on:

```tsx
import { useForm } from "react-hook-form";
import { useWizardActions, useWizardData, useWizardNavigation } from "@wizardkit/react";

type Signup = { email: string; company: string };

function AccountStep() {
  const { data } = useWizardData<Signup>();
  const { updateData } = useWizardActions<Signup>();
  const { goNext } = useWizardNavigation();

  const { register, handleSubmit, formState } = useForm<Pick<Signup, "email">>({
    defaultValues: { email: data.email },
  });

  const onSubmit = handleSubmit(async (values) => {
    updateData((current) => ({ ...current, ...values }));
    // goNext() resolves false when the wizard does not move; see "Handling Errors".
    await goNext();
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <label htmlFor="email">Email</label>
      <input id="email" type="email" {...register("email", { required: "Email is required" })} />
      {formState.errors.email && <p role="alert">{formState.errors.email.message}</p>}
      <button type="submit" disabled={formState.isSubmitting}>
        Next
      </button>
    </form>
  );
}
```

Render the step inside a `WizardProvider`. For a complete example with Zod schemas, a conditional step and a review screen, see the recipe [Multi-step form with react-hook-form and Zod](/recipes/react-hook-form-zod).

### Custom Context with API Client

```tsx
interface ApiContext extends WizardContext {
  api: ApiClient;
  onError?: (error: Error) => void;
}

const apiContext: ApiContext = {
  api: new ApiClient({
    baseURL: "https://api.example.com",
  }),
};

export function SignupWizard() {
  const { state, navigation, actions } = useWizard({
    definition: signupDefinition,
    initialData: { email: "", plan: "basic" },
    context: apiContext,
    onError: (error) => {
      console.error("Wizard error:", error);
    },
  });

  // The definition can now use apiContext in validators:
  // validate: async (data, ctx) => {
  //   const available = await (ctx as ApiContext).api.checkEmail(data.email);
  //   return { valid: available };
  // }
}
```

### Persisting Progress

The recommended path is the built-in persistence plugin — it restores on init, debounces
auto-save, and clears the record on completion / reset. See the
[Plugins guide](/guide/plugins#built-in-plugin-createpersistenceplugin) for the full contract.

```tsx
import { useMemo } from "react";
import {
  createPersistencePlugin,
  localStorageAdapter,
} from "@wizardkit/core";

export function PersistentWizard() {
  // Create the plugin ONCE: `plugins` is read a single time, at machine creation.
  const plugins = useMemo(
    () => [
      createPersistencePlugin<SignupData>({
        adapter: localStorageAdapter<SignupData>("wizard:signup"),
        debounceMs: 300,
        beforeSave: (state) => ({
          ...state,
          data: { ...state.data, password: "" }, // never persist secrets
        }),
      }),
    ],
    [],
  );

  // The plugins are attached when the component commits. With the synchronous
  // localStorage adapter the snapshot is applied inside `onInit`, before the
  // browser paints — no restore flash, no extra effect.
  const { state, actions, navigation } = useWizard({
    definition,
    initialData,
    plugins,
  });

  return <WizardForm state={state} actions={actions} navigation={navigation} />;
}
```

Keep `actions.serialize()` / `actions.restore()` for the manual case (a custom backend you
drive yourself, or restoring on demand rather than on mount):

```tsx
export function PersistentWizard() {
  const { state, actions, navigation } = useWizard({ definition, initialData });

  // Save the full runtime snapshot on every change.
  useEffect(() => {
    localStorage.setItem("wizard-state", JSON.stringify(actions.serialize()));
  }, [state, actions]);

  // Restore once on mount; clear storage if the saved draft is incompatible.
  useEffect(() => {
    const saved = localStorage.getItem("wizard-state");
    if (!saved) return;
    try {
      actions.restore(JSON.parse(saved));
    } catch {
      localStorage.removeItem("wizard-state");
    }
  }, [actions]);

  return (
    <WizardForm
      state={state}
      actions={actions}
      navigation={navigation}
    />
  );
}
```

See `examples/react-examples` for working demos:

- `src/wizard-example.tsx` — basic flow + `validateAll`
- `src/provider-example.tsx` — `WizardProvider` + granular hooks
- `src/state-persistence-example.tsx` — manual serialize / restore
- `src/persistence-plugin-example.tsx` — `createPersistencePlugin` + `localStorageAdapter`
- `src/plugins-example.tsx` — logging + custom plugins
- `src/analytics-example.tsx` — `createAnalyticsPlugin` + live `getReport()`
- `src/data-change-example.tsx` — `onDataChange` cascades
- `src/reset-cancel-example.tsx`, `src/history-example.tsx`

### Handling Errors

`goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep` and `submit` return `Promise<boolean>` and never reject. They resolve `true` when the wizard moved (or submitted, or completed) and `false` when it did not:

- Validation failed. The messages are in `validation.validationErrors`.
- The move was refused: another navigation or a `cancel()` is in flight, the wizard is completed (Back included), there is no step to go to, or the target is disabled.
- A plugin vetoed it, or it was dropped: a `reset()`, `cancel()` or `restore()` superseded it, or the data changed while it was being decided. Nothing is reported.
- Something threw: the definition's `onComplete`, a lifecycle hook, a resolver or a lazy step load. The error goes to `onError`, or to `console.error` when no `onError` is set. (A callback such as `onStepEnter` or `onComplete` that throws is reported the same way and does not count: the move or the completion stands.) When the `onEnter` of the target threw, the wizard is back on the step it left, and the same call tries again.
- The wizard was destroyed, which happens when its component unmounts. Nothing runs and nothing is reported.

After unmount a wizard does nothing more. A `submit()` that was waiting for a validator when the component unmounted does not go on to `onSubmit` and `onComplete`, and actions you kept (in a ref, a timer, a toast) are inert: navigation and `submit` resolve `false`, the data actions and `reset` do nothing, `validate` and `validateAll` run no validator (`validateAll` resolves a summary with `valid: false` and no steps), and `cancel` rejects with `WizardDestroyedError`, because the cancel handlers did not run.

**While Next or Finish is working.** A navigation or a submit is decided on the data its validator was given. If the data changes before the step has been left or the completion handler has been called (the user keeps typing during a slow check), the wizard drops the move: nothing further runs (`onSubmit`, `onLeave` and `onComplete` are never handed data that was not validated), nothing is reported, and the wizard stays on its step until the button is pressed again. Disable the inputs of a step while `loading.isNavigating` or `loading.isSubmitting` is on, so that a keystroke does not cost the user the click. A hook must not write wizard data while its step is being left, for the same reason; an `onSubmit` that has something to store (the id of what it created) returns it as a patch, which the wizard applies itself.

**The validation slice.** It shows the verdict of the latest validation of the step the wizard is on: an answer that arrives after a newer validation was started, or after the wizard moved to another step, is not written. A validator that throws is a failed validation: next to the error `onError` receives, `isValid` is `false` and `validation.validationErrors` is `{ general: "Validation error occurred" }`. See [Validation and data that changes while the wizard is working](./defining-wizards.md#validation-and-data-that-changes-while-the-wizard-is-working).

```tsx
if (await navigation.goNext()) {
  // the wizard moved
}
```

`onError` also receives validation failures, as a `WizardValidationError`. Skip those when you show a failure message, because the field messages are already on screen:

```tsx
import { WizardValidationError } from "@wizardkit/core";

export function SafeWizard() {
  const [error, setError] = useState<string | null>(null);

  const wizard = useWizard({
    definition,
    initialData: {
      /* ... */
    },
    onError: (error) => {
      if (!(error instanceof WizardValidationError)) {
        setError(error.message);
      }
    },
  });

  if (error) {
    return (
      <div className="error">
        <p>{error}</p>
        <button onClick={() => setError(null)}>Dismiss</button>
      </div>
    );
  }

  return (
    <WizardForm
      state={wizard.state}
      actions={wizard.actions}
      navigation={wizard.navigation}
    />
  );
}
```

### Tracking Progress

The `state.progress` slice exposes a precomputed [`WizardProgress`](./api/core.md#wizardprogress)
snapshot, so you don't need to derive totals or percentages by hand.

```tsx
export function ProgressWizard() {
  const { state } = useWizard({ definition, initialData });
  const { progress } = state;

  return (
    <div>
      <div
        className="progress-bar"
        style={{ width: `${progress.percentage}%` }}
      />
      <p>
        Step {progress.currentStepIndex + 1} of {progress.enabledSteps} ·{" "}
        {progress.completedSteps} completed ({progress.percentage}%)
      </p>

      {state.currentStepId === "review" && (
        <div className="review">
          {progress.enabledStepIds.map((stepId) => (
            <div key={stepId}>
              <h4>
                {stepId} — {state.stepStatuses[stepId]}
              </h4>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
```

### Loading and Busy States

```tsx
export function StepActions() {
  const { navigation, loading } = useWizard({ definition, initialData });

  return (
    <div>
      <button
        onClick={() => navigation.goPrevious()}
        disabled={!navigation.canGoPrevious || loading.isNavigating}
      >
        {loading.isNavigating ? "Loading..." : "Previous"}
      </button>

      <button
        onClick={() => navigation.goNext()}
        disabled={loading.isNavigating}
      >
        {loading.isValidating
          ? "Validating..."
          : navigation.isLastStep
            ? "Finish"
            : "Next"}
      </button>

      {loading.isSubmitting && <p>Submitting...</p>}
    </div>
  );
}
```

### Multi-step with Tabs

```tsx
export function TabWizard() {
  const { state, navigation } = useWizard({ definition, initialData });

  return (
    <div>
      <div className="tabs">
        {navigation.availableSteps.map((stepId) => {
          const step = definition.steps[stepId];
          const isActive = stepId === state.currentStepId;
          const isVisited = navigation.visitedSteps.includes(stepId);

          return (
            <button
              key={stepId}
              onClick={() => isVisited && navigation.goTo(stepId)}
              className={`tab ${isActive ? "active" : ""}`}
              disabled={!isVisited}
            >
              {step.meta?.title}
            </button>
          );
        })}
      </div>

      <div className="content">{/* Render current step */}</div>
    </div>
  );
}
```

## Organized Hook Return Value

The `useWizard()` hook returns an organized object with state grouped by concern:

```tsx
const { state, validation, navigation, loading, actions } = useWizard({
  definition,
  initialData,
});

// State slice - current step and data
state.data; // Current form data
state.currentStepId; // Current step
state.currentStep; // Current step definition
state.isCompleted; // Is wizard completed?

// Validation slice
validation.isValid; // Is current step valid?
validation.validationErrors; // Field validation errors

// Navigation slice - state and methods
navigation.canGoNext; // Can move forward?
navigation.canGoPrevious; // Can move backward?
navigation.canGoBack; // Can go back via history stack?
navigation.isFirstStep; // Is on first step?
navigation.isLastStep; // Is on last step?
navigation.visitedSteps; // Visited step IDs
navigation.availableSteps; // Enabled step IDs
navigation.stepHistory; // Navigation history stack
navigation.goNext(); // Navigate to next
navigation.goPrevious(); // Navigate to previous (pops history)
navigation.goBack(n); // Go back n steps (deprecated)
navigation.goTo(id); // Jump to specific step (validates first)

// Loading slice
loading.isValidating; // Validation in progress?
loading.isSubmitting; // Submission in progress?
loading.isNavigating; // Navigation in progress?

// Actions slice
actions.updateField("name", "John"); // Update form field
actions.updateData((d) => ({ ...d, name: "John" })); // Update with function
actions.setData(newData); // Replace all data
actions.validate(); // Trigger validation
actions.canSubmit(); // Check if can submit
actions.submit(); // Submit current step
actions.reset(); // Reset to initial data
```

## Granular Hooks (Optional Provider)

For fine-grained subscriptions that prevent unnecessary re-renders, wrap your component tree with `WizardProvider`:

```tsx
import {
  WizardProvider,
  useWizardData,
  useWizardNavigation,
  useWizardValidation,
  useWizardLoading,
  useWizardActions,
} from "@wizardkit/react";

function App() {
  return (
    <WizardProvider definition={myWizard} initialData={initialData}>
      <MyWizardForm />
    </WizardProvider>
  );
}

function MyWizardForm() {
  // Only subscribes to data changes
  const { data, currentStepId } = useWizardData<{ name: string }>();

  // Only subscribes to navigation changes
  const { isLastStep, goNext } = useWizardNavigation();

  // Only subscribes to validation changes
  const { isValid, validationErrors } = useWizardValidation();

  // Only subscribes to loading flags
  const { isNavigating } = useWizardLoading();

  // Actions don't cause re-renders
  const { updateField } = useWizardActions();

  return (
    <div>
      {currentStepId === "personal" && (
        <input
          value={data.name}
          onChange={(e) => updateField("name", e.target.value)}
        />
      )}

      {!isValid && validationErrors && (
        <p className="error">{Object.values(validationErrors).join(", ")}</p>
      )}

      {/* On the last step goNext() completes the wizard; canGoNext is false there. */}
      <button onClick={() => goNext()} disabled={isNavigating}>
        {isLastStep ? "Finish" : "Next"}
      </button>
    </div>
  );
}
```

### Available Granular Hooks

| Hook                    | Returns                                  | Use Case                  |
| ----------------------- | ---------------------------------------- | ------------------------- |
| `useWizardData<T>()`    | Current step, data, isCompleted          | Form inputs, step content |
| `useWizardNavigation()` | canGoNext, goNext, goBack, etc.          | Navigation buttons        |
| `useWizardValidation()` | isValid, validationErrors                | Error display             |
| `useWizardLoading()`    | isValidating, isSubmitting, isNavigating, isLoadingStep, isEntering | Loading indicators        |
| `useWizardActions<T>()` | updateField, validateAll, submit, reset, cancel, serialize, restore | Form handlers             |

### When to Use Granular Hooks

Use the **provider + granular hooks** pattern when:

- Your wizard has many components that only need specific slices of state
- You're experiencing performance issues from unnecessary re-renders
- You want to optimize rendering in large forms

Use the **standalone `useWizard()`** pattern when:

- You have a simple wizard with few components
- Performance is not a concern
- You prefer a simpler API

## Migration Guide

The `useWizard()` hook now returns an organized object with nested slices:

```tsx
// New API structure
const { state, validation, navigation, loading, actions } = useWizard({
  definition,
  initialData,
});

// Access state
const data = state.data;
const currentStepId = state.currentStepId;

// Access navigation
const canGoNext = navigation.canGoNext;
await navigation.goNext();

// Access actions
actions.updateField("name", "John");
```

To adopt granular hooks for performance optimization:

```tsx
// Step 1: Wrap with provider
<WizardProvider definition={...} initialData={...}>
  <MyComponent />
</WizardProvider>

// Step 2: Use granular hooks in nested components
const { data, currentStepId } = useWizardData();
const { canGoNext, goNext } = useWizardNavigation();
const { updateField } = useWizardActions();
```

## Best Practices

### 1. Separate Concerns

Keep the wizard logic separate from your UI component:

```tsx
// ❌ Don't: Logic mixed with UI
function MyWizard() {
  const { actions } = useWizard({ definition, initialData });
  return (
    <input onChange={(e) => actions.updateField("name", e.target.value)} />
  );
}

// ✅ Do: Use sub-components
function MyWizard() {
  const wizard = useWizard({ definition, initialData });
  return <PersonalStep state={wizard.state} actions={wizard.actions} />;
}

function PersonalStep({
  state,
  actions,
}: {
  state: UseWizardState<MyData>;
  actions: UseWizardActions<MyData>;
}) {
  return (
    <input onChange={(e) => actions.updateField("name", e.target.value)} />
  );
}
```

### 2. Handle Async Operations

Always await navigation and validation:

```tsx
// ❌ Don't: Fire and forget
const handleNext = () => {
  navigation.goNext(); // Don't await
};

// ✅ Do: Await navigation
const handleNext = async () => {
  await actions.validate();
  if (validation.isValid) {
    await navigation.goNext();
  }
};
```

### 3. Memoize Definition

Create the definition once, outside the component:

```tsx
// ❌ Don't: Recreate definition on every render
function MyWizard() {
  const definition = createWizard(...).build();
  const wizard = useWizard({ definition, ... });
}

// ✅ Do: Create once
const definition = createWizard(...).build();

function MyWizard() {
  const wizard = useWizard({ definition, ... });
}
```

### 4. Use TypeScript

Leverage the type system:

```tsx
// ✅ Do: Type your data and let TypeScript help
type MyData = {
  name: string;
  email: string;
};

const wizard = useWizard<MyData>({
  definition,
  initialData: { name: "", email: "" },
});

// TypeScript knows wizard.data.name exists
```

### 5. Validate Before Navigation

Check validity before moving to the next step:

```tsx
// ✅ Do: Validate first
const handleNext = async () => {
  await actions.validate();
  if (validation.isValid) {
    await navigation.goNext();
  }
};
```

## Debugging

### Log State Changes

```tsx
useWizard({
  definition,
  initialData,
  onStateChange: (state) => {
    console.log("State changed:", state);
  },
});
```

### Inspect Hook Return Value

```tsx
const wizard = useWizard({ definition, initialData });
console.log(wizard); // See all slices: state, validation, navigation, loading, actions
```

### Use React DevTools

Install React DevTools browser extension to inspect hook state in real-time.

### Enable Debug Mode

```tsx
const wizard = useWizard({
  definition,
  initialData,
  context: { debug: true },
});
```

## Troubleshooting

### Wizard won't move to next step

Check:

- Is validation passing? (`validation.isValid`)
- Are all required fields filled?
- Is there an `onError` handler showing errors?

### Data not updating

Check:

- Are you using `actions.updateField()` correctly?
- Is the field name correct?
- Use `console.log(state.data)` to inspect

### Context not available

Check:

- Did you pass `context` to `useWizard()`?
- Are you casting correctly? `ctx as MyContext`
- Is the context value set?

## Performance Optimization

### Memoize Sub-Components

```tsx
const PersonalStep = React.memo(({ data, onUpdate }: Props) => {
  return <form>{/* ... */}</form>;
});
```

### Use useCallback for Handlers

```tsx
const handleNameChange = useCallback(
  (e: React.ChangeEvent<HTMLInputElement>) => {
    actions.updateField("name", e.target.value);
  },
  [actions],
);
```

### Avoid Inline Object Creation

```tsx
// ❌ Don't: Creates new object every render
const wizard = useWizard({
  definition,
  initialData: { name: "", email: "" },
});

// ✅ Do: Move outside component
const initialData = { name: "", email: "" };
const wizard = useWizard({
  definition,
  initialData,
});
```
