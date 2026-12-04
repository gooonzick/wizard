# @wizardkit/core

A framework-agnostic, type-safe state machine for building multi-step wizards in TypeScript.

## Features

- **Framework Agnostic** - Use with React, Vue, Svelte, Solid, vanilla JS, or any TypeScript project
- **Type Safe** - Full TypeScript generics support for your data types
- **Flexible Navigation** - Static, conditional, or dynamic step transitions
- **Navigation History** - Built-in history stack for reliable back navigation through conditional flows
- **Validation** - Built-in validators, schema support, and custom predicates
- **Extensible** - Context, guards, lifecycle hooks, and side effects
- **Lazy Steps** - Load a step's `validate` / lifecycle hooks on first use (`load` / `.lazy()`), with `preloadStep` and `isLoadingStep`
- **State Machine** - Predictable behavior based on finite state machine principles
- **Zero Dependencies** - Core library has no external dependencies (only for Standard Schema validation)

## Installation

```bash
npm install @wizardkit/core
```

## Quick Start

```typescript
import { WizardMachine, createLinearWizard } from "@wizardkit/core";

// 1. Define your data type
type SignupData = {
  name: string;
  email: string;
};

// 2. Create a wizard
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
      onSubmit: async (data) => {
        console.log("Form submitted:", data);
      },
    },
  ],
  onComplete: (data) => {
    console.log("Wizard complete:", data);
  },
});

// 3. Create a state machine
const machine = new WizardMachine(wizard, {}, { name: "", email: "" });

// 4. Navigate
console.log(machine.snapshot.currentStepId); // "name"
await machine.goNext();
console.log(machine.snapshot.currentStepId); // "email"
```

## Core Concepts

### Declarative Definitions

Define wizards as data, not imperative code:

```typescript
import type { WizardDefinition } from "@wizardkit/core";

const wizard: WizardDefinition<MyData> = {
  id: "my-wizard",
  initialStepId: "step1",
  steps: {
    step1: {
      /* ... */
    },
    step2: {
      /* ... */
    },
  },
};
```

### State Machine

All navigation and validation goes through `WizardMachine`:

```typescript
const machine = new WizardMachine(definition, context, initialData, {
  onStateChange: (state) => {
    // React to state changes
  },
});

await machine.goNext();
const current = await machine.validate(); // ValidationResult for the current step
const all = await machine.validateAll(); // ValidationSummary for every enabled step
await machine.cancel(); // onCancel handlers, then reset
const snapshot = machine.serialize(); // JSON-safe runtime state
machine.restore(snapshot);

await machine.destroy(); // when the wizard is no longer needed
```

`reset()`, `cancel()` and `restore()` supersede a navigation or a submit that is waiting
for your code: it stops at its next step, the wizard is free at once, and an error its
request raises later is not reported. `cancel()` holds the wizard (`isBusy`) until its
handlers have answered. `destroy()` is terminal: operations in flight stop, and afterwards
navigation, `submit` and `cancel` reject with `WizardDestroyedError`, `validate()` answers
"not valid" without running a validator, writes do nothing, and the questions that would
call your guards (`getNextStepId()`, `getAvailableSteps()`, ...) answer "none". See
[Reset, cancel and destroy while the wizard is working](https://wizardkit.dev/guide/defining-wizards#reset-cancel-and-destroy-while-the-wizard-is-working).

`isValid` and `validationErrors` hold the verdict of the latest validation of the step the
wizard is on: an answer that arrives after a newer validation was started, or after the
wizard moved, is written nowhere, and a validator that throws leaves
`{ general: "Validation error occurred" }` there (the exception goes to `onError`).
`goNext()`, `goTo()` and `submit()` are decided on the data their validator was given: when
the data changes before the step has been left or the completion handler has been called,
the operation is dropped (its promise resolves `"outdated"`) and `onSubmit`, `onLeave` and `onComplete`
are never handed data that was not validated. An `onSubmit` that has something to store
returns it as a patch (`return { orderId }`), which the wizard applies as the operation's
own write. Once `onComplete` has been called, the wizard is completed when it answers,
whatever was typed meanwhile. A listener that resets, cancels or destroys the wizard from
inside an event is obeyed at once: the operation that called it commits nothing more. See
[Validation and data that changes while the wizard is working](https://wizardkit.dev/guide/defining-wizards#validation-and-data-that-changes-while-the-wizard-is-working).

The navigation methods and `submit()` resolve what became of the move, a
`NavigationOutcome`: `"done"`, `"vetoed"` (a plugin's `beforeTransition` said no),
`"superseded"` (a `reset()`, `cancel()`, `restore()` or `destroy()` came first) or
`"outdated"` (the data changed meanwhile); a refusal or a failure rejects. A target whose
`onEnter` fails is taken back: the wizard stays on the step it left and the call rejects, so
the same click retries. A completed wizard refuses every move, Back included. See
[When a navigation does not happen](https://wizardkit.dev/guide/defining-wizards#when-a-navigation-does-not-happen).

For automatic persistence (restore on init + debounced auto-save) use
`createPersistencePlugin` instead of wiring `serialize` / `restore` by hand — see Plugins
below.

### Plugins

```typescript
import { createLoggingPlugin, type WizardPlugin } from "@wizardkit/core";
// or: import { createLoggingPlugin } from "@wizardkit/core/plugins";

const plugins: WizardPlugin<MyData>[] = [
  createLoggingPlugin({ level: "debug" }),
];

const machine = new WizardMachine(definition, {}, initialData, events, plugins);
// or: machine.use(createLoggingPlugin());
```

Built-in persistence (restore on init, debounced auto-save, clear on complete/reset):

```typescript
import {
  createPersistencePlugin,
  localStorageAdapter,
} from "@wizardkit/core";

machine.use(
  createPersistencePlugin<MyData>({
    adapter: localStorageAdapter(`wizard:${definition.id}`),
    debounceMs: 300, // trailing-edge debounce for data changes
  }),
);
```

A plugin object serves one wizard at a time: its life on a wizard is `onInit` … `destroy()`, `machine.destroy()` has called every plugin's `destroy()` when it returns (the promise only waits for what they returned), and a wizard that is built from plugin objects another wizard still holds takes them over. A wizard that replaces another one over the same stored record starts from the draft the first had not written yet.

See the [Plugins guide](https://wizardkit.dev/guide/plugins) for veto semantics and lifecycle hooks.

### Lazy Steps

Defer a step's heavy implementation (`validate`, `onEnter`, `onLeave`, `onSubmit`) to a dynamic `import()`. The step skeleton (`id`, `next`, `previous`, `enabled`, `meta`) stays eager, so progress, `isLastStep` and disabled-step skipping never wait for a download.

```typescript
createWizard<Application>("loan")
  .step("documents", (s) =>
    s
      .title("Documents")
      .previous("personal")
      .next("summary")
      .lazy(() => import("./steps/documents")), // default export: { validate, onEnter, ... }
  )
  .build();

machine.snapshot.isLoadingStep; // true while the current/target step loads
machine.snapshot.isEntering; // true while the first step's onEnter (or lazy load) is pending
machine.preloadStep("documents").catch(() => {}); // prefetch, e.g. on hover of "Next"
```

A hook defined on both the skeleton and the loaded implementation is composed, not replaced (`validate` via `combineValidators`, both must pass; `onEnter` / `onLeave` / `onSubmit` run the skeleton's first), so `.required("passport").lazy(...)` keeps its required check.

A failed load rejects the operation with `WizardStepLoadError` (message `Failed to load step "<id>": <cause message>`, native `cause`), is reported with `ErrorContext.phase === "load"`, leaves the wizard on its current step and is retried by the next attempt. Leaving a step whose own chunk failed is not blocked (its `onLeave` falls back to the skeleton's); only a failing target load blocks. `machine.preloadStep()` rejects, bindings' `actions.preloadStep()` never does. See the [Lazy Steps guide](https://wizardkit.dev/guide/defining-wizards#lazy-steps).

### Three Transition Types

Navigate between steps in different ways:

**Static** - Always go to the same step:

```typescript
next: { type: "static", to: "next-step" }
```

**Conditional** - Branch based on data:

```typescript
next: {
  type: "conditional",
  branches: [
    { when: (d) => d.isPremium, to: "premium-path" },
    { when: () => true, to: "standard-path" },
  ],
}
```

**Resolver** - Dynamic resolution with async logic:

```typescript
next: {
  type: "resolver",
  resolve: async (data, ctx) => {
    const plan = await ctx.api.getPlan(data.userId);
    return plan.recommended;
  },
}
```

### Type Safety

Your entire wizard is typed with your data:

```typescript
type CheckoutData = {
  email: string;
  cardNumber: string;
};

const wizard: WizardDefinition<CheckoutData> = {
  // TypeScript ensures all steps match CheckoutData
  steps: {
    payment: {
      validate: (data) => {
        // data is CheckoutData
        data.cardNumber; // ✅ TypeScript knows this exists
        data.unknownField; // ❌ TypeScript error
      },
    },
  },
};
```

## Building Wizards

### With Builders (Recommended)

Use fluent API for readability:

```typescript
import { createWizard } from "@wizardkit/core";

const wizard = createWizard<SignupData>("signup")
  .initialStep("personal")
  .step("personal", (s) =>
    s.title("Personal Info").required("name").next("contact"),
  )
  .step("contact", (s) =>
    s
      .title("Contact Info")
      .required("email")
      .previous("personal")
      .onSubmit(async (data) => {
        await api.submit(data);
      }),
  )
  .onComplete(async (data) => {
    console.log("Done!");
  })
  .build();
```

### With Raw Definitions

For complex logic or server-side generation:

```typescript
const wizard: WizardDefinition<SignupData> = {
  id: "signup",
  initialStepId: "personal",
  steps: {
    personal: {
      id: "personal",
      validate: (data) => ({
        valid: Boolean(data.name),
        errors: data.name ? undefined : { name: "Required" },
      }),
      next: { type: "static", to: "contact" },
    },
    contact: {
      id: "contact",
      validate: (data) => ({
        valid: data.email?.includes("@") ?? false,
        errors: data.email?.includes("@")
          ? undefined
          : { email: "Invalid email" },
      }),
      previous: { type: "static", to: "personal" },
    },
  },
};
```

### For Simple Linear Flows

Use the linear helper:

```typescript
const wizard = createLinearWizard<SignupData>({
  id: "signup",
  steps: [
    { id: "personal", title: "Name", validate: (d) => ({ valid: !!d.name }) },
    { id: "contact", title: "Email", validate: (d) => ({ valid: !!d.email }) },
    { id: "review", title: "Review" },
  ],
  onComplete: (data) => console.log("Done!", data),
});
```

## Validation

### Simple Validators

```typescript
validate: (data) => ({
  valid: data.name?.length > 0,
  errors: data.name?.length > 0 ? undefined : { name: "Required" },
});
```

### Using Utilities

```typescript
import {
  combineValidators,
  requiredFields,
  createValidator,
} from "@wizardkit/core";

const emailValidator = createValidator(
  (data) => data.email?.includes("@"),
  "Invalid email",
  "email",
);

step.validate = combineValidators(
  requiredFields("name", "email"),
  emailValidator,
);
```

### Schema Validation

```typescript
import { createStandardSchemaValidator } from "@wizardkit/core";

step.validate = createStandardSchemaValidator(myValibotSchema);
```

### Async Validation

```typescript
validate: async (data, ctx) => {
  const isAvailable = await ctx.api.checkEmail(data.email);
  return {
    valid: isAvailable,
    errors: isAvailable ? undefined : { email: "Already taken" },
  };
};
```

## Navigation

```typescript
const machine = new WizardMachine(definition, context, initialData);

// Move forward
await machine.goNext();

// Move backward (uses history stack — always returns to actual previous step)
await machine.goPrevious();

// Jump to specific step (validates current step, checks target guards)
await machine.goTo("step-id");

// Jump without validation
await machine.goTo("step-id", { skipValidation: true });

// @deprecated — use goTo() instead
await machine.goToStep("step-id");

// Navigation history
console.log(machine.snapshot.canGoBack); // true if history has entries
console.log(machine.history); // full history stack
machine.clearHistory(); // reset history to current step only

// Query navigation
const canGo = await machine.canNavigateToStep("step-id");
const nextId = await machine.getNextStepId();
const available = await machine.getAvailableSteps();
```

## Context and Dependencies

Pass utilities to validators and hooks via context:

```typescript
interface MyContext extends WizardContext {
  api: ApiClient;
  logger: Logger;
}

const context: MyContext = {
  api: new ApiClient(),
  logger: console,
};

const machine = new WizardMachine(definition, context, initialData);

// Use in validators
const step = {
  validate: async (data, ctx) => {
    const myCtx = ctx as MyContext;
    const isValid = await myCtx.api.validate(data);
    return { valid: isValid };
  },
};
```

## Events and Reactivity

Subscribe to state changes:

```typescript
const machine = new WizardMachine(definition, context, initialData, {
  onStateChange: (state) => {
    // Update UI
  },
  onStepEnter: (stepId, data) => {
    // Load data for step
  },
  onValidation: (result) => {
    // Show validation errors
  },
  onComplete: (data) => {
    // Handle completion
  },
  onError: (error) => {
    // Handle errors
  },
});
```

## TypeScript Support

Everything is generic over your data type:

```typescript
// Define once
type SignupData = {
  name: string;
  email: string;
  plan: "basic" | "pro";
};

// Use everywhere
const wizard: WizardDefinition<SignupData> = { /* ... */ };
const machine: WizardMachine<SignupData> = new WizardMachine(wizard, ...);

// Types are inferred
machine.snapshot.data.name; // ✅ Works
machine.snapshot.data.unknown; // ❌ TypeScript error
```

## Documentation

- [Getting Started](https://wizardkit.dev/guide/getting-started) - Quick introduction
- [Core Concepts](https://wizardkit.dev/guide/core-concepts) - Understand the fundamentals
- [Defining Wizards](https://wizardkit.dev/guide/defining-wizards) - Different definition patterns
- [API Reference](https://wizardkit.dev/guide/api/core) - Complete API documentation

## No Dependencies

The core library has **zero dependencies**. Optional schema validation requires Standard Schema implementations like:

- Valibot
- ArkType
- Zod (with adapter)

## License

MIT
