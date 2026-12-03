# 🧙‍♂️ WizardKit

**Headless, type-safe engine for complex multi-step forms and wizards. For React, Vue, Svelte and Solid.**

[![CI](https://github.com/gooonzick/wizardkit/actions/workflows/ci.yml/badge.svg)](https://github.com/gooonzick/wizardkit/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/gooonzick/wizardkit/branch/main/graph/badge.svg)](https://codecov.io/gh/gooonzick/wizardkit)
[![npm version](https://badge.fury.io/js/@wizardkit%2Fcore.svg)](https://www.npmjs.com/package/@wizardkit/core)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

WizardKit is a TypeScript library for building multi-step forms, onboarding flows, checkouts and other wizards. You describe the steps as data — transitions, conditional branches, validation, lifecycle hooks — and one framework-agnostic state machine runs them. It is headless: you bring your own UI and form library.

📖 **Documentation: [wizardkit.dev](https://wizardkit.dev)** · LLM-friendly docs: [llms.txt](https://wizardkit.dev/llms.txt), [llms-full.txt](https://wizardkit.dev/llms-full.txt)

Using shadcn/ui? Add a ready multi-step form block: `npx shadcn@latest add https://wizardkit.dev/r/multi-step-form.json` ([details](https://wizardkit.dev/recipes/shadcn-ui)).

| Package | Use it for |
| --- | --- |
| [`@wizardkit/core`](https://www.npmjs.com/package/@wizardkit/core) | Framework-agnostic wizard state machine |
| [`@wizardkit/react`](https://www.npmjs.com/package/@wizardkit/react) | React hooks (`useWizard`, granular hooks, provider) |
| [`@wizardkit/vue`](https://www.npmjs.com/package/@wizardkit/vue) | Vue 3 composables |
| [`@wizardkit/svelte`](https://www.npmjs.com/package/@wizardkit/svelte) | Svelte stores and Svelte 5 runes |
| [`@wizardkit/solid`](https://www.npmjs.com/package/@wizardkit/solid) | Solid.js signals |
| [`@wizardkit/state`](https://www.npmjs.com/package/@wizardkit/state) | State manager for building your own binding |

> **Renamed:** WizardKit was previously published as `@gooonzick/wizard-*`. See [Migrating from `@gooonzick/wizard-*`](#migrating-from-gooonzickwizard-) below.

## Why WizardKit

Most stepper libraries track which step is active. WizardKit is for flows where that is not enough:

- **Steps that turn on and off by rule.** Give a step an `enabled` guard and navigation skips it in both directions. Progress counts only the steps this user will actually see.
- **Persistence, analytics and logging as plugins.** Save and restore progress by registering a plugin, or write your own plugin against the same lifecycle events.
- **Lazy-loaded steps.** Load a step's validation and lifecycle code when the user reaches it, not up front.
- **Hooks on every step.** `onEnter`, `onLeave` and `onSubmit`, plus six step statuses (pristine, active, visited, completed, error, skipped) for your UI.
- **Back that follows the real path.** A history stack returns the user to the step they came from, even after the route branched.

Not sure it is the right tool? See [WizardKit vs Stepperize, XState, react-use-wizard and react-hook-form](https://wizardkit.dev/compare/), including when to pick one of them instead.

## ✨ Features

- **Fully Type-Safe**: Complete TypeScript support with generics
- **Declarative API**: Define wizards as data, not imperative logic
- **State Machine Architecture**: Built on finite state machine principles
- **Dynamic Routing**: Support for static, conditional, and resolver-based transitions
- **Navigation History**: Built-in history stack for reliable back navigation through conditional flows
- **Extensible**: Guards, validators, lifecycle hooks, and side effects
- **Framework Agnostic**: Core logic works with any UI framework
- **React Integration**: Ready-to-use React hook included
- **Vue Integration**: Vue 3 Composition API support
- **Svelte Integration**: Svelte stores + Svelte 5 runes
- **Solid Integration**: Signal-backed `createWizard()` for Solid 1.x
- **Builder Pattern**: Fluent API for easy wizard creation
- **Lazy Steps**: Load a step's validation and lifecycle code on first use with `load` / `.lazy()`, with `isLoadingStep` and `preloadStep` in every binding

## 📦 Installation

```bash
# Install core package
npm install @wizardkit/core

# For React integration
npm install @wizardkit/core @wizardkit/react

# For Vue integration
npm install @wizardkit/core @wizardkit/vue

# For Svelte integration
npm install @wizardkit/core @wizardkit/svelte

# For Solid integration
npm install @wizardkit/core @wizardkit/solid
```

## 🚀 Quick Start

### 1. Define Your Data Type

```typescript
type SignupData = {
  name: string;
  email: string;
  plan: "basic" | "pro";
  needsInvoice: boolean;
  termsAccepted: boolean;
};
```

### 2. Create Wizard Definition (Declarative)

```typescript
import { WizardDefinition } from "@wizardkit/core";

const signupWizard: WizardDefinition<SignupData> = {
  id: "signup",
  initialStepId: "personal",
  steps: {
    personal: {
      id: "personal",
      next: { type: "static", to: "plan" },
      validate: (data) => ({
        valid: Boolean(data.name && data.email),
        errors: !data.name ? { name: "Required" } : undefined,
      }),
      meta: { title: "Personal Info" },
    },
    plan: {
      id: "plan",
      previous: { type: "static", to: "personal" },
      next: {
        type: "conditional",
        branches: [
          { when: (d) => d.needsInvoice, to: "invoice" },
          { when: () => true, to: "summary" },
        ],
      },
      meta: { title: "Choose Plan" },
    },
    invoice: {
      id: "invoice",
      enabled: (d) => d.needsInvoice,
      previous: { type: "static", to: "plan" },
      next: { type: "static", to: "summary" },
      meta: { title: "Invoice Details" },
    },
    summary: {
      id: "summary",
      previous: {
        type: "resolver",
        resolve: (data) => (data.needsInvoice ? "invoice" : "plan"),
      },
      validate: (data) => ({
        valid: data.termsAccepted,
        errors: !data.termsAccepted ? { terms: "Must accept" } : undefined,
      }),
      onSubmit: async (data, ctx) => {
        // Submit to backend
      },
      meta: { title: "Review & Confirm" },
    },
  },
};
```

### 3. Or Use Builder Pattern

```typescript
import { createWizard } from "@wizardkit/core";

const wizard = createWizard<SignupData>("signup")
  .initialStep("personal")
  .step("personal", (step) => {
    step.title("Personal Info").required("name", "email").next("plan");
  })
  .step("plan", (step) => {
    step
      .title("Choose Plan")
      .previous("personal")
      .nextWhen([
        { when: (d) => d.needsInvoice, to: "invoice" },
        { when: () => true, to: "summary" },
      ]);
  })
  .build();
```

### 4. Use with React

```typescript
import { useWizard } from "@wizardkit/react";

function WizardComponent() {
  const { state, navigation, actions, validation, loading } = useWizard({
    definition: signupWizard,
    initialData: {
      name: "",
      email: "",
      plan: "basic",
      needsInvoice: false,
      termsAccepted: false,
    },
    onComplete: (data) => {
      console.log("Wizard completed!", data);
    },
  });

  return (
    <div>
      <h2>{state.currentStep.meta?.title}</h2>
      <p>Step {state.currentStepId}</p>

      {/* Render step content */}
      {state.currentStepId === "personal" && (
        <div>
          <input
            value={state.data.name}
            onChange={(e) => actions.updateField("name", e.target.value)}
            placeholder="Name"
          />
          <input
            value={state.data.email}
            onChange={(e) => actions.updateField("email", e.target.value)}
            placeholder="Email"
          />
        </div>
      )}

      {/* Validation errors */}
      {validation.validationErrors && (
        <div className="errors">
          {Object.values(validation.validationErrors).map((error) => (
            <p key={error}>{error}</p>
          ))}
        </div>
      )}

      {/* Navigation */}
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

### 5. Or Use Runtime Machine Directly

```typescript
import { WizardMachine, createWizardContext } from "@wizardkit/core";

const context = createWizardContext({
  logger: console,
  api: myApiClient,
});

const machine = new WizardMachine(signupWizard, context, initialData, {
  onStateChange: (state) => console.log("State:", state),
  onComplete: (data) => console.log("Complete:", data),
});

// Navigate
await machine.goNext();
await machine.goPrevious();

// Update data
machine.updateData((data) => ({ ...data, name: "John" }));

// Validate current step
const result = await machine.validate();

// Submit current step
await machine.submit();
```

## 📚 Core Concepts

### Step Transitions

Three types of transitions between steps:

#### Static Transition

```typescript
next: { type: 'static', to: 'nextStep' }
```

#### Conditional Transition

```typescript
next: {
  type: 'conditional',
  branches: [
    { when: (data) => data.isPremium, to: 'premiumFlow' },
    { when: (data) => data.isBasic, to: 'basicFlow' },
    { when: () => true, to: 'defaultFlow' }, // fallback
  ],
}
```

#### Resolver Transition

```typescript
next: {
  type: 'resolver',
  resolve: async (data, ctx) => {
    const result = await ctx.api.checkUserType(data.email);
    return result.isPremium ? 'premiumStep' : 'basicStep';
  },
}
```

### Guards

Control step availability:

```typescript
{
  id: 'optionalStep',
  enabled: (data) => data.hasFeatureFlag,
  // or static
  enabled: false,
}
```

### Validators

```typescript
validate: (data, ctx) => {
  const errors: Record<string, string> = {};

  if (!data.email?.includes("@")) {
    errors.email = "Invalid email";
  }

  return {
    valid: Object.keys(errors).length === 0,
    errors: Object.keys(errors).length > 0 ? errors : undefined,
  };
};
```

### Lifecycle Hooks

```typescript
{
  onEnter: async (data, ctx) => {
    // Called when entering step
    await ctx.api.trackStep('entered', data);
  },

  onLeave: async (data, ctx) => {
    // Called when leaving step
    await ctx.api.saveProgress(data);
  },

  onSubmit: async (data, ctx) => {
    // Called on step submission
    await ctx.api.submitStepData(data);
  },
}
```

## 🛠️ Advanced Features

### Custom Validators

```typescript
import {
  combineValidators,
  requiredFields,
  createValidator,
} from "@wizardkit/core";

const emailValidator = createValidator(
  (data) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email),
  "Invalid email format",
  "email",
);

const step = {
  validate: combineValidators(requiredFields("name", "email"), emailValidator),
};
```

### Standard Schema Validators

WizardKit understands any validator that implements the [Standard Schema](https://standardschema.dev/) contract. Wrap your favorite schema library (Valibot, ArkType, Zod adapters, etc.) with `createStandardSchemaValidator` and WizardMachine will handle the rest.

```typescript
import { createStandardSchemaValidator } from "@wizardkit/core";
import { mySchema } from "./schema"; // Anything exposing the ~standard interface

const step = {
  // Issues go under the first segment of their path (`address.city` under
  // "address"); several messages under one key are joined with "; ".
  validate: createStandardSchemaValidator(mySchema),
};

// Your own keys: a path segment is a key (Zod) or an object { key } (Valibot).
// Returning undefined files the issue under "general".
const dotted = createStandardSchemaValidator(mySchema, {
  mapIssueToField: (issue) =>
    issue.path?.map((s) => String(typeof s === "object" ? s.key : s)).join("."),
});
```

### Guard Combinators

```typescript
import { andGuards, orGuards, notGuard } from "@wizardkit/core";

const isPremium = (data) => data.plan === "premium";
const hasInvoice = (data) => data.needsInvoice;
const isEligible = (data) => data.age >= 18;

// Combine guards
enabled: andGuards(isPremium, orGuards(hasInvoice, isEligible));
// Equivalent to: isPremium && (hasInvoice || isEligible)
```

### Context Extensions

```typescript
interface MyContext extends WizardContext {
  api: ApiClient;
  router: Router;
  analytics: Analytics;
}

const context: MyContext = {
  api: new ApiClient(),
  router: appRouter,
  analytics: new Analytics(),
};

// Use in validators/hooks
validate: async (data, ctx: MyContext) => {
  const isValid = await ctx.api.validateEmail(data.email);
  ctx.analytics.track("email_validated", { valid: isValid });
  return { valid: isValid };
};
```

### Linear Wizard Helper

For simple linear flows:

```typescript
import { createLinearWizard } from "@wizardkit/core";

const wizard = createLinearWizard({
  id: "onboarding",
  steps: [
    {
      id: "welcome",
      title: "Welcome",
      validate: (data) => ({ valid: true }),
    },
    {
      id: "profile",
      title: "Create Profile",
      validate: (data) => ({
        valid: Boolean(data.name),
        errors: !data.name ? { name: "Required" } : undefined,
      }),
    },
    {
      id: "done",
      title: "Complete",
      onSubmit: async (data) => {
        await saveProfile(data);
      },
    },
  ],
  onComplete: async (data) => {
    window.location.href = "/dashboard";
  },
});
```

## 📂 Project Structure

```
wizard-vite/
├── packages/
│   ├── core/                    # Framework-agnostic core
│   │   └── src/
│   │       ├── types/           # TypeScript type definitions
│   │       │   ├── base.ts      # Base utility types
│   │       │   ├── transitions.ts # Transition types
│   │       │   ├── step.ts      # Step definition types
│   │       │   ├── definition.ts # Wizard definition types
│   │       │   └── context.ts   # Context types and utilities
│   │       ├── machine/         # Runtime engine
│   │       │   ├── wizard-machine.ts # Core state machine
│   │       │   ├── validators.ts     # Validator utilities
│   │       │   └── transitions.ts    # Transition resolvers
│   │       ├── builders/        # Fluent API builders
│   │       │   ├── create-step.ts    # Step builder
│   │       │   └── create-wizard.ts  # Wizard builder
│   │       └── index.ts         # Public API exports
│   ├── react/                   # React integration
│   │   └── src/
│   │       ├── use-wizard.tsx   # Main React hook
│   │       ├── use-wizard-granular.tsx # Granular hooks
│   │       └── wizard-provider.tsx # Context provider
│   ├── vue/                     # Vue 3 integration
│   │   └── src/
│   │       ├── use-wizard.ts    # Main Vue composable
│   │       ├── use-wizard-granular.ts # Granular composables
│   │       └── wizard-provider.ts # Provide/inject provider
│   ├── svelte/                  # Svelte integration
│   │   └── src/
│   │       ├── create-wizard-store.ts # Store-based API (Svelte 4 + 5)
│   │       ├── context.ts             # setWizardContext / getWizardContext
│   │       └── runes/                 # Svelte 5 runes API (published uncompiled)
│   └── solid/                   # Solid.js integration
│       └── src/
│           ├── create-wizard.ts # Signal-backed createWizard()
│           └── context.ts       # WizardProvider / useWizardContext
├── examples/
│   ├── react-examples/          # React example application
│   ├── vue-examples/            # Vue example application
│   ├── svelte-examples/         # Svelte example application
│   └── solid-examples/          # Solid example application
└── docs/                        # Documentation
```

## 🎯 Design Principles

1. **Declarative Over Imperative**: Define what, not how
2. **Type Safety First**: Full TypeScript support
3. **Separation of Concerns**: UI logic separate from wizard logic
4. **Extensible by Design**: Easy to add custom behaviors
5. **Framework Agnostic Core**: Works with any UI framework
6. **State Machine Architecture**: Predictable state transitions

## 🔄 Migration Guide

### Upgrading to 2.0

In the framework bindings (`@wizardkit/react`, `@wizardkit/vue`, `@wizardkit/svelte`, `@wizardkit/solid`), `goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep` and `submit` now return `Promise<boolean>` and never reject:

- `true`: the wizard moved, submitted or completed.
- `false`: it did not. Either validation failed (the messages are in `validationErrors`), the move was refused (another navigation or a `cancel()` is in flight, there is no step to go to, or the target is disabled), or something threw. A thrown error goes to the `onError` option, or to `console.error` when no `onError` is set.

Remove the `try`/`catch` and `.catch(() => {})` around these calls.

Before:

```tsx
try {
  await navigation.goNext();
  track("step-completed");
} catch (error) {
  if (!(error instanceof WizardValidationError)) {
    setFailure("Something went wrong. Please try again.");
  }
}
```

After:

```tsx
const wizard = useWizard({
  definition,
  initialData,
  onError: (error) => {
    // onError also receives validation failures. Those are already in validationErrors.
    if (!(error instanceof WizardValidationError)) {
      setFailure("Something went wrong. Please try again.");
    }
  },
});

if (await wizard.navigation.goNext()) {
  track("step-completed");
}
```

`cancel()`, `validate()` and `validateAll()` keep their signatures, and the methods of `WizardMachine` still throw `WizardValidationError` and `WizardNavigationError`, so keep `try`/`catch` where you call the machine directly.

2.0 also makes `destroy()` terminal (a destroyed wizard runs nothing more: on the machine navigation, `submit` and `cancel` reject with `WizardDestroyedError`, and `validate()` answers "not valid" without running a validator), lets `cancel()` hold the wizard while its handlers run, frees the wizard at once after `reset()` / `cancel()` / `restore()`, and no longer reports the late error of an operation one of them superseded. See the [2.0 migration guide](https://wizardkit.dev/guide/migrating-to-v2).

### Migrating from `@gooonzick/wizard-*`

The packages were renamed. The rename itself did not change the API. Replace the package names in `package.json` and in your imports:

| Old | New |
| --- | --- |
| `@gooonzick/wizard-core` | `@wizardkit/core` |
| `@gooonzick/wizard-react` | `@wizardkit/react` |
| `@gooonzick/wizard-vue` | `@wizardkit/vue` |
| `@gooonzick/wizard-svelte` | `@wizardkit/svelte` |
| `@gooonzick/wizard-solid` | `@wizardkit/solid` |
| `@gooonzick/wizard-state` | `@wizardkit/state` |

Subpath imports keep their names: `@gooonzick/wizard-core/plugins` becomes `@wizardkit/core/plugins`, `@gooonzick/wizard-svelte/runes` becomes `@wizardkit/svelte/runes`.

### From Imperative Code

Before:

```typescript
// Imperative approach
if (currentStep === 1) {
  if (validateStep1()) {
    if (data.needsInvoice) {
      currentStep = 2; // invoice
    } else {
      currentStep = 3; // payment
    }
  }
}
```

After:

```typescript
// Declarative approach
{
  next: {
    type: 'conditional',
    branches: [
      { when: d => d.needsInvoice, to: 'invoice' },
      { when: () => true, to: 'payment' },
    ],
  },
  validate: validateStep1,
}
```

## 📝 License

MIT

## 🤝 Contributing

Contributions are welcome! Please read our contributing guidelines.

## 🔗 Links

- [Documentation](./docs)
- [Examples](./examples)
- [API Reference](./docs/api-reference.md)
