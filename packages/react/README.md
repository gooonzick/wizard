# @wizardkit/react

React integration for the WizardKit state machine. Provides a convenient `useWizard()` hook that connects your wizard definitions to React state.

## Features

- **React Hook** - Simple `useWizard()` hook for React components
- **Organized API** - State grouped into logical slices (state, validation, navigation, loading, actions)
- **Navigation History** - `canGoBack` and `stepHistory` for history-based back navigation
- **Granular Hooks** - Fine-grained subscriptions with `useWizardData()`, `useWizardNavigation()`, etc.
- **Optional Provider** - `WizardProvider` for performance optimization in complex UIs
- **Full Type Safety** - TypeScript generics for your data types
- **State Management** - Built-in React state handling with zero configuration
- **Loading States** - Track validation, submission, and navigation
- **Backwards Compatible** - 100% compatible with existing code

## Installation

```bash
npm install @wizardkit/core @wizardkit/react
```

## Quick Start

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
      id: "name",
      title: "What's your name?",
      validate: (data) => ({
        valid: Boolean(data.name),
        errors: data.name ? undefined : { name: "Required" },
      }),
    },
    {
      id: "email",
      title: "What's your email?",
      validate: (data) => ({
        valid: data.email?.includes("@") ?? false,
        errors: data.email?.includes("@")
          ? undefined
          : { email: "Invalid email" },
      }),
    },
  ],
});

export function SignupForm() {
  const { state, navigation, actions, validation, loading } = useWizard({
    definition: wizard,
    initialData: { name: "", email: "" },
  });

  return (
    <div>
      <h2>{state.currentStep.meta?.title}</h2>

      {state.currentStepId === "name" && (
        <input
          value={state.data.name}
          onChange={(e) => actions.updateField("name", e.target.value)}
          placeholder="Name"
        />
      )}

      {state.currentStepId === "email" && (
        <input
          value={state.data.email}
          onChange={(e) => actions.updateField("email", e.target.value)}
          placeholder="Email"
        />
      )}

      {validation.validationErrors && (
        <ul className="errors">
          {Object.entries(validation.validationErrors).map(([field, error]) => (
            <li key={field}>{error}</li>
          ))}
        </ul>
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

## Core Concepts

### useWizard Hook

The `useWizard()` hook connects a wizard definition to React state and returns an organized object with state grouped into logical slices:

```tsx
const { state, validation, navigation, loading, actions } = useWizard({
  definition: wizardDefinition,
  initialData: myInitialData,
  context: myContext,
  onComplete: (data) => {
    // Handle completion
  },
});
```

### Organized State Structure

The hook returns state grouped into five logical slices for clarity:

```tsx
// State slice - current step and data
state.currentStepId;
state.currentStep;
state.data;
state.isCompleted;

// Validation slice
validation.isValid;
validation.validationErrors;

// Navigation slice (state + methods)
navigation.canGoNext;
navigation.canGoPrevious;
navigation.canGoBack;
navigation.isFirstStep;
navigation.isLastStep;
navigation.visitedSteps;
navigation.availableSteps;
navigation.stepHistory;
navigation.goNext();
navigation.goPrevious();
navigation.goBack(n); // deprecated
navigation.goTo(stepId); // validates current step first
navigation.goTo(stepId, options); // with GoToOptions
navigation.goToStep(stepId); // @deprecated — use goTo() instead

// Loading slice
loading.isValidating;
loading.isSubmitting;
loading.isNavigating;
loading.isLoadingStep; // a lazy step's implementation is loading
loading.isEntering; // the first step's onEnter (or lazy load) is still pending

// Actions slice
actions.updateField("name", "John");
actions.updateData((d) => ({ ...d, name: "John" }));
actions.setData(newData);
actions.validate();
actions.validateAll(); // dry-run all enabled steps → ValidationSummary
actions.canSubmit();
actions.submit();
actions.reset();
actions.cancel(); // onCancel + reset
actions.serialize(); // / actions.restore(saved)
actions.preloadStep("documents"); // prefetch a lazy step (never rejects)
```

### Plugins

Pass a **reference-stable** `plugins` array — read once at machine creation. `useMemo` gives every mounted wizard plugin objects of its own:

```tsx
const plugins = useMemo(() => [createLoggingPlugin({ level: "info" })], []);

useWizard({ definition, initialData, plugins });
```

A plugin object serves one wizard at a time. An array defined outside the component is fine as long as one wizard at a time uses it: a wizard that gets plugin objects another wizard still holds takes them over (the first wizard calls their `destroy()` and goes on without them). The plugins are attached when the component **commits** (a layout effect), not while it renders: a render that React does not commit (it suspends, is discarded or throws) takes nothing from the wizard on screen. Unmounting calls every plugin's `destroy()` before the cleanup returns, so a wizard that replaces another one in the same commit (a new `key`, StrictMode's remount) always finds its plugins torn down first, and the persistence plugin of the new wizard starts from the draft the old one had not written yet. A plugin that changes the wizard in `onInit` (a draft restored from `localStorage`) is in the first paint; plugins are not initialised during a server render.

## Hook API

### useWizard Options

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
  plugins?: WizardPlugin<T>[];
}
```

### useWizard Return Value

```typescript
interface UseWizardReturn<T> {
  state: UseWizardState<T>;
  validation: UseWizardValidation;
  navigation: UseWizardNavigation;
  loading: UseWizardLoading;
  actions: UseWizardActions<T>;
}

interface UseWizardState<T> {
  currentStepId: string;
  currentStep: WizardStepDefinition<T>;
  data: T;
  isCompleted: boolean;
  stepStatuses: Record<string, StepStatus>;
  progress: WizardProgress;
}

interface UseWizardValidation {
  isValid: boolean;
  validationErrors?: Record<string, string>;
}

interface UseWizardNavigation {
  canGoNext: boolean;
  canGoPrevious: boolean;
  canGoBack: boolean;
  isFirstStep: boolean;
  isLastStep: boolean;
  visitedSteps: string[];
  availableSteps: string[];
  stepHistory: string[];
  /** Navigation resolves `true` when the wizard moved and `false` when it did not. It never rejects. */
  goNext(): Promise<boolean>;
  goPrevious(): Promise<boolean>;
  /** @deprecated Use goPrevious() instead */
  goBack(steps?: number): Promise<boolean>;
  goTo(stepId: string, options?: GoToOptions): Promise<boolean>;
  /** @deprecated Use goTo(stepId) instead */
  goToStep(stepId: string): Promise<boolean>;
}

interface UseWizardLoading {
  isValidating: boolean;
  isSubmitting: boolean;
  isNavigating: boolean;
  isLoadingStep: boolean; // a lazy step's implementation is loading
  isEntering: boolean; // the first step is still being entered (after mount, reset, cancel)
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
  preloadStep(stepId: string): Promise<void>; // prefetch a lazy step; never rejects
}
```

## Granular Hooks (Optional Provider)

For performance-critical applications, use `WizardProvider` with granular hooks to subscribe only to relevant state changes:

```tsx
import {
  WizardProvider,
  useWizardData,
  useWizardNavigation,
  useWizardLoading,
  useWizardActions,
} from "@wizardkit/react";

function App() {
  return (
    <WizardProvider definition={wizard} initialData={initialData}>
      <MyWizardForm />
    </WizardProvider>
  );
}

function MyWizardForm() {
  // Only re-renders when data changes
  const { data, currentStepId } = useWizardData();

  // Only re-renders when navigation state changes
  const { isLastStep, goNext } = useWizardNavigation();

  // Only re-renders when loading flags change
  const { isNavigating } = useWizardLoading();

  // Always stable - doesn't cause re-renders
  const { updateField } = useWizardActions();

  return (
    <div>
      <input
        value={data.name}
        onChange={(e) => updateField("name", e.target.value)}
      />
      {/* On the last step goNext() completes the wizard; canGoNext is false there. */}
      <button onClick={() => goNext()} disabled={isNavigating}>
        {isLastStep ? "Finish" : "Next"}
      </button>
    </div>
  );
}
```

### Available Granular Hooks

- **`useWizardData<T>()`** - Current step ID, step definition, data, completion status
- **`useWizardNavigation()`** - Navigation state and methods (canGoNext, goNext, etc.)
- **`useWizardValidation()`** - Validation status and field errors
- **`useWizardLoading()`** - Loading flags (isValidating, isSubmitting, isNavigating, isLoadingStep, isEntering)
- **`useWizardActions<T>()`** - All wizard action methods (updateField, submit, reset, preloadStep, etc.)

### When to Use Granular Hooks

Use granular hooks when:

- Your wizard has many fields and complex components
- You want to prevent unnecessary re-renders
- You're optimizing a large or performance-critical form
- You want fine-grained control over which state changes trigger re-renders

**Note:** Granular hooks require `WizardProvider`. For simple wizards, `useWizard()` alone is sufficient.

## Common Patterns

### Conditional Step Rendering

```tsx
function MyWizard() {
  const { state, navigation, actions, loading } = useWizard({
    definition,
    initialData,
  });

  return (
    <>
      {state.currentStepId === "personal" && (
        <PersonalStep data={state.data} onUpdate={actions.updateField} />
      )}

      {state.currentStepId === "contact" && (
        <ContactStep data={state.data} onUpdate={actions.updateField} />
      )}

      {state.currentStepId === "review" && <ReviewStep data={state.data} />}

      <button
        onClick={() => navigation.goPrevious()}
        disabled={!navigation.canGoPrevious || loading.isNavigating}
      >
        Back
      </button>
      <button
        onClick={() => navigation.goNext()}
        disabled={loading.isNavigating}
      >
        {/* On the last step goNext() completes the wizard; canGoNext is false there. */}
        {navigation.isLastStep ? "Submit" : "Next"}
      </button>
    </>
  );
}
```

### With React Hook Form

```tsx
import { useForm } from "react-hook-form";
import { useWizard } from "@wizardkit/react";

function FormWizard() {
  const { register, watch, handleSubmit } = useForm({
    defaultValues: initialData,
  });

  const { state, navigation, actions, validation } = useWizard({
    definition,
    initialData,
  });
  const formData = watch();

  const handleNext = async () => {
    await actions.validate();
    if (validation.isValid) {
      actions.setData(formData);
      await navigation.goNext();
    }
  };

  return (
    <form onSubmit={handleSubmit(handleNext)}>
      {state.currentStepId === "personal" && (
        <>
          <input {...register("name")} />
          <input {...register("email")} />
        </>
      )}

      <button type="submit">Next</button>
    </form>
  );
}
```

### With Context (API Client)

```tsx
interface AppContext extends WizardContext {
  api: ApiClient;
}

const appContext: AppContext = {
  api: new ApiClient(),
};

function Wizard() {
  const { state, navigation, actions } = useWizard({
    definition,
    initialData,
    context: appContext,
  });

  // Definition can now use appContext in validators and hooks
}
```

### Persisting Progress

```tsx
function PersistentWizard() {
  const [savedData, setSavedData] = useState(() => {
    const saved = localStorage.getItem("wizard-data");
    return saved ? JSON.parse(saved) : initialData;
  });

  const wizard = useWizard({
    definition,
    initialData: savedData,
    onStateChange: (state) => {
      localStorage.setItem("wizard-data", JSON.stringify(state.data));
    },
  });

  return (
    <MyWizardForm
      state={wizard.state}
      actions={wizard.actions}
      navigation={wizard.navigation}
    />
  );
}
```

## Best Practices

### 1. Define Wizard Outside Component

```tsx
// ✅ Good - defined once
const wizard = createWizard(/* ... */).build();

function MyComponent() {
  const { state, actions, navigation } = useWizard({
    definition: wizard,
    initialData,
  });
}

// ❌ Bad - recreated every render
function MyComponent() {
  const wizard = createWizard(/* ... */).build();
  const { state, actions, navigation } = useWizard({
    definition: wizard,
    initialData,
  });
}
```

### 2. Use Separate Sub-components

```tsx
// ✅ Good - concerns separated
function WizardContainer() {
  const wizard = useWizard({ definition, initialData });
  return (
    <>
      <StepRenderer state={wizard.state} actions={wizard.actions} />
      <Navigation navigation={wizard.navigation} loading={wizard.loading} />
    </>
  );
}

// ❌ Bad - everything in one component
function WizardContainer() {
  const wizard = useWizard({ definition, initialData });
  return <div>{/* all UI here */}</div>;
}
```

### 3. Await Async Operations

```tsx
// ✅ Good - properly awaiting
const handleNext = async () => {
  await actions.validate();
  if (validation.isValid) {
    await navigation.goNext();
  }
};

// ❌ Bad - not awaiting
const handleNext = () => {
  actions.validate();
  navigation.goNext();
};
```

### 4. Handle Loading States

```tsx
// ✅ Good - disable while loading (not on !canGoNext: goNext() finishes the last step)
<button
  onClick={() => navigation.goNext()}
  disabled={loading.isNavigating}
>
  {loading.isNavigating
    ? "Loading..."
    : navigation.isLastStep
      ? "Finish"
      : "Next"}
</button>

// ❌ Bad - no feedback to user
<button onClick={() => navigation.goNext()}>Next</button>
```

Lock the inputs of a step for the same time (`loading.isNavigating || loading.isSubmitting`). A navigation or a submit is decided on the data its validator was given. If the data changes before the step has been left or the completion handler has been called (the user types during a slow check), the wizard drops the move: nothing further runs, nothing is reported, and it stays on its step. Lock a step's inputs while `loading.isNavigating` or `loading.isSubmitting` is on. A validator that throws shows as `isValid: false` with `validationErrors` set to `{ general: "Validation error occurred" }`, next to the error `onError` receives. See [Validation and data that changes while the wizard is working](https://wizardkit.dev/guide/defining-wizards#validation-and-data-that-changes-while-the-wizard-is-working).

### 5. Use TypeScript

```tsx
// ✅ Good - full type safety
type MyData = { name: string; email: string };
const { state, actions, navigation } = useWizard<MyData>({
  definition,
  initialData: { name: "", email: "" },
});

// ❌ Bad - no type safety
const { state, actions, navigation } = useWizard({ definition, initialData });
```

## Documentation

For more details, see:

- [React Integration Guide](https://wizardkit.dev/guide/react-integration) - Deep dive into React-specific features
- [Getting Started](https://wizardkit.dev/guide/getting-started) - Quick introduction
- [Core Concepts](https://wizardkit.dev/guide/core-concepts) - Understand the fundamentals
- [API Reference](https://wizardkit.dev/guide/api/react) - Complete API documentation

## Peer Dependencies

- React 18.0+ or React 19

**React 18 and StrictMode.** In development, React 18's `<StrictMode>` renders a component twice on mount and discards the first render together with its refs. The wizard machine created by that discarded render is never destroyed, but it never had any plugin either: plugins are attached when the component commits, so they go to the wizard of the committed render only. A plugin that releases in `destroy()` what it acquired in `onInit` needs nothing else.
- React-DOM 18.0+ or 19

## License

MIT
