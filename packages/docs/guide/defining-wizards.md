---
title: Defining Wizards
description: Learn different ways to define wizards and when to use each approach
---

# Defining Wizards

This guide covers the different ways to define wizards and when to use each approach.

## Overview

You can define wizards in three ways:

1. **Declarative** - Write the `WizardDefinition` object directly
2. **Builder Pattern** - Use fluent API with `createWizard()`
3. **Linear Helper** - Use `createLinearWizard()` for simple linear flows

## 1. Declarative Definition

Write the raw `WizardDefinition` object directly. Use this for:

- Complex wizards with lots of conditional logic
- When you want to serialize/deserialize the definition (e.g., from a server)
- When you need the clearest representation of wizard structure

```typescript
import type { WizardDefinition } from "@wizardkit/core";

type CheckoutData = {
  email: string;
  needsInvoice: boolean;
  invoiceCompany?: string;
  cardNumber: string;
};

const checkoutWizard: WizardDefinition<CheckoutData> = {
  id: "checkout",
  initialStepId: "email",

  steps: {
    email: {
      id: "email",
      meta: {
        title: "Email Address",
        description: "We'll send your receipt here",
      },
      validate: (data) => ({
        valid: data.email?.includes("@") ?? false,
        errors: data.email?.includes("@")
          ? undefined
          : { email: "Invalid email address" },
      }),
      next: { type: "static", to: "payment" },
    },

    payment: {
      id: "payment",
      meta: {
        title: "Payment",
        description: "Enter your card details",
      },
      validate: (data) => ({
        valid: data.cardNumber?.length === 16,
        errors:
          data.cardNumber?.length === 16
            ? undefined
            : { cardNumber: "Card number must be 16 digits" },
      }),
      previous: { type: "static", to: "email" },
      next: {
        type: "conditional",
        branches: [
          { when: (d) => d.needsInvoice, to: "invoice" },
          { when: () => true, to: "summary" },
        ],
      },
    },

    invoice: {
      id: "invoice",
      meta: {
        title: "Invoice Details",
        description: "Company information for your invoice",
      },
      enabled: (data) => data.needsInvoice,
      validate: (data) => ({
        valid: Boolean(data.invoiceCompany),
        errors: data.invoiceCompany
          ? undefined
          : { invoiceCompany: "Company name is required" },
      }),
      previous: { type: "static", to: "payment" },
      next: { type: "static", to: "summary" },
    },

    summary: {
      id: "summary",
      meta: {
        title: "Order Summary",
        description: "Review your order",
      },
      onSubmit: async (data, ctx) => {
        const response = await (ctx as any).api.processPayment(data);
        if (!response.success) {
          throw new Error("Payment failed");
        }
      },
    },
  },

  onComplete: async (data, ctx) => {
    console.log("Order completed:", data);
    await (ctx as any).router.navigate("/order-confirmation");
  },
};
```

## 2. Builder Pattern

Use `createWizard()` for a fluent, chainable API. Use this for:

- Building wizards programmatically
- When you prefer method chaining
- Most everyday use cases

```typescript
import { createWizard, requiredFields } from "@wizardkit/core";

type CheckoutData = {
  email: string;
  needsInvoice: boolean;
  invoiceCompany?: string;
  cardNumber: string;
};

const checkoutWizard = createWizard<CheckoutData>("checkout")
  .initialStep("email")

  // First step: email
  .step("email", (step) =>
    step
      .title("Email Address")
      .description("We'll send your receipt here")
      .validate((data) => ({
        valid: data.email?.includes("@") ?? false,
        errors: data.email?.includes("@")
          ? undefined
          : { email: "Invalid email address" },
      }))
      .next("payment"),
  )

  // Second step: payment
  .step("payment", (step) =>
    step
      .title("Payment")
      .description("Enter your card details")
      .previous("email")
      .validate((data) => ({
        valid: data.cardNumber?.length === 16,
        errors:
          data.cardNumber?.length === 16
            ? undefined
            : { cardNumber: "Card number must be 16 digits" },
      }))
      .nextWhen([
        { when: (d) => d.needsInvoice, to: "invoice" },
        { when: () => true, to: "summary" },
      ]),
  )

  // Optional step: invoice (conditionally shown)
  .step("invoice", (step) =>
    step
      .title("Invoice Details")
      .description("Company information for your invoice")
      .enabled((data) => data.needsInvoice)
      .required("invoiceCompany")
      .previous("payment")
      .next("summary"),
  )

  // Final step: summary
  .step("summary", (step) =>
    step
      .title("Order Summary")
      .description("Review your order")
      .onSubmit(async (data, ctx) => {
        const response = await (ctx as any).api.processPayment(data);
        if (!response.success) {
          throw new Error("Payment failed");
        }
      }),
  )

  .onComplete(async (data, ctx) => {
    console.log("Order completed:", data);
    await (ctx as any).router.navigate("/order-confirmation");
  })

  .build();
```

### Builder Method Reference

#### Step Configuration

```typescript
.step("step-id", (step) =>
  step
    // Metadata
    .title("Step Title")
    .description("Step description")
    .icon("checkout") // Custom metadata

    // Navigation
    .previous("prev-step-id")
    .next("next-step-id")
    .nextWhen([
      { when: (d) => d.isPremium, to: "premium-path" },
      { when: () => true, to: "standard-path" },
    ])
    .nextResolver(async (data, ctx) => {
      const path = await api.determinePath(data);
      return path;
    })

    // Validation
    .validate(customValidator)
    .required("field1", "field2")
    .validateWithSchema(mySchema)

    // Lifecycle
    .onEnter(async (data, ctx) => { /* ... */ })
    .onLeave(async (data, ctx) => { /* ... */ })
    .onSubmit(async (data, ctx) => { /* ... */ }) // may return patchData({ ... })

    // Availability
    .enabled(true) // or (data) => boolean

    // Lazy implementation (validate / onEnter / onLeave / onSubmit)
    .lazy(() => import("./steps/documents"))
)
```

## 3. Linear Wizard Helper

Use `createLinearWizard()` for simple step-by-step flows with no branching. Use this for:

- Simple questionnaires
- Linear registration flows
- Forms that go straight through with no conditional logic

```typescript
import { createLinearWizard } from "@wizardkit/core";

type SignupData = {
  name: string;
  email: string;
  password: string;
};

const signupWizard = createLinearWizard<SignupData>({
  id: "signup",
  steps: [
    {
      id: "personal",
      title: "Personal Info",
      description: "What should we call you?",
      validate: (data) => ({
        valid: Boolean(data.name),
        errors: data.name ? undefined : { name: "Name is required" },
      }),
    },
    {
      id: "contact",
      title: "Contact Info",
      description: "How can we reach you?",
      validate: (data) => ({
        valid: Boolean(data.email),
        errors: data.email ? undefined : { email: "Email is required" },
      }),
    },
    {
      id: "security",
      title: "Security",
      description: "Create a secure password",
      validate: (data) => ({
        valid: (data.password?.length ?? 0) >= 8,
        errors:
          (data.password?.length ?? 0) >= 8
            ? undefined
            : { password: "Password must be at least 8 characters" },
      }),
      onSubmit: async (data, ctx) => {
        await (ctx as any).api.createAccount(data);
      },
    },
  ],
  onComplete: async (data) => {
    console.log("Signup complete:", data);
  },
});
```

## Comparison: Which Approach?

| Use Case                     | Approach               | Reason                                                      |
| ---------------------------- | ---------------------- | ----------------------------------------------------------- |
| Simple 2-3 step flow         | Linear Helper          | Less boilerplate, clear intent                              |
| Standard multi-step form     | Builder Pattern        | Good balance of clarity and control                         |
| Server-side definition       | Declarative            | Can be serialized and sent from API                         |
| Complex branching logic      | Declarative or Builder | Both work, but declarative may be clearer for complex logic |
| Building wizards dynamically | Builder or Declarative | Both support programmatic construction                      |

## Advanced Patterns

### Combining Validators

```typescript
import {
  combineValidators,
  requiredFields,
  createValidator,
} from "@wizardkit/core";

type AccountData = { email?: string; age?: number };

const emailValidator = createValidator(
  (data: AccountData) => Boolean(data.email?.includes("@")),
  "Invalid email format",
  "email",
);

const ageValidator = createValidator(
  (data: AccountData) => (data.age ?? 0) >= 18,
  "Must be 18 or older",
  "age",
);

const step = (s) =>
  s
    .title("Account Setup")
    .validate(
      combineValidators(
        requiredFields("email", "age"),
        emailValidator,
        ageValidator,
      ),
    );
```

`combineValidators` runs the validators side by side and merges their errors. Two errors under one key are both kept: the messages are joined with `"; "` in the order of the validators. That matters for form-level rules: `createValidator(predicate, message)` without a field name files its error under `"general"`, so two such rules that fail together give `{ general: "First rule; Second rule" }`. A message that is already there for the key is not repeated.

### Using Schema Validation

```typescript
import { createStandardSchemaValidator } from "@wizardkit/core";
import * as v from "valibot"; // or any Standard Schema library

const schema = v.object({
  email: v.pipe(v.string(), v.email()),
  age: v.pipe(v.number(), v.minValue(18)),
  name: v.string(),
});

const step = (s) => s.title("Account Setup").validateWithSchema(schema);
```

Where the issues of a schema go:

- An issue is filed under the **first segment of its path**: `email` under `"email"`, and every issue inside a nested object (`address.city`, `address.postalCode`) under the top-level property, `"address"`. An issue without a path (a refinement of the whole object) goes under `"general"`.
- **Several issues under one key are all kept**, joined with `"; "` in the order the schema reported them: an empty password that is too short and lacks a digit shows `"Use at least 8 characters; Include at least one digit"`.
- `mapIssueToField` replaces the first-segment rule, for nested fields for example. Its answer is the key; `undefined` (or `""`) files the issue under `"general"`. A path segment is a key (Zod) or an object `{ key }` (Valibot): see [`createStandardSchemaValidator`](./api/core.md#createstandardschemavalidator-schema-options) for a mapping that handles both.

### Conditional Step Availability

```typescript
.step("enterprise-setup", (s) =>
  s
    .title("Enterprise Configuration")
    .enabled((data) => data.plan === "enterprise")
)
```

### Dynamic Navigation

```typescript
.step("route-decision", (s) =>
  s
    .title("Loading...")
    .nextResolver(async (data, ctx) => {
      // Ask your API which path to take
      const segment = await (ctx as any).api.determinePath(data.userId);
      return segment.nextStep;
    })
)
```

### Lazy Steps

Large wizards can defer a step's heavy implementation — validation schemas, lifecycle code — until the step is actually used. The step **skeleton** (`id`, `next`, `previous`, `enabled`, `meta`) stays in the definition, so progress, `isLastStep` and disabled-step skipping never wait for a download. Only `validate`, `onEnter`, `onLeave` and `onSubmit` are loaded lazily.

```typescript
// steps/documents.ts — becomes its own chunk
import type { LazyStepImplementation } from "@wizardkit/core";

export default {
  validate: createStandardSchemaValidator(heavyDocumentsSchema),
  onEnter: async (data, ctx) => { /* … */ },
} satisfies LazyStepImplementation<Application>;

// wizard.ts
createWizard<Application>("loan")
  .step("documents", (s) =>
    s
      .title("Documents")
      .previous("personal")
      .next("summary")
      .lazy(() => import("./steps/documents")),
  );
```

Declaratively, set `load: () => import("./steps/documents")` on the step definition. The loader may resolve to the implementation object or to a module namespace with a `default` export (an object `default` export wins over named exports). A hook defined on both the skeleton and the loaded implementation is **composed**, never replaced: `validate` becomes `combineValidators(skeleton, loaded)` (both must pass, their errors are merged) and `onEnter` / `onLeave` / `onSubmit` run the skeleton's hook first, then the loaded one (if the operation is superseded by `reset()`, `cancel()` or `restore()` while the skeleton's hook runs, the loaded one does not run). A hook only one side defines is used as-is, and a loaded key that is `undefined` keeps the skeleton's hook. So a builder's `.required(...)` keeps protecting the step after its implementation loads:

```typescript
.step("documents", (s) =>
  s
    .required("passport") // skeleton validate — still enforced after the load
    .lazy(() => import("./steps/documents")), // its validate runs in addition
)
```

Every loaded hook must be a function — a non-function `validate`, `onEnter`, `onLeave` or `onSubmit` is a load error. The merged step definition does not keep `load`.

**When it loads.** The first time the implementation is needed: navigating into or out of the step (before `beforeTransition`, `onLeave` and any state change; a never-entered initial step is not loaded when left — see **Initial lazy step** below), validating or submitting it, or entering it as the initial step. `validateAll()` loads every enabled lazy step. A successful load is cached for the lifetime of the machine (it survives `reset()`); `goTo(id, { skipLifecycle: true })` does not load the target step; the current step is still loaded for validation unless `skipValidation` is also set.

**Loading state.** `snapshot.isLoadingStep` (and `isLoadingStep` in every binding's loading slice) is `true` while the current or target step loads in the foreground (navigation, `submit()`, the initial step) — show a spinner with it. Background loads (`preloadStep()`, `validateAll()`, `canSubmit()`) never set it. If the user moves to another step (for example with `goTo(id, { skipLifecycle: true })`) while the load for the step they left is still pending, that load's result is dropped, and `isLoadingStep` can stay `true` until the abandoned load settles. After `destroy()` no loading flag flips, and a navigation that was waiting for a load stops there (a loader that has started still runs to its end). A destroyed wizard starts no new load: see [Reset, cancel and destroy while the wizard is working](#reset-cancel-and-destroy-while-the-wizard-is-working).

**Prefetching.** `machine.preloadStep("documents")` starts the load without navigating — e.g. on hover of "Next". It does not set `isLoadingStep`, is not reported through `onError`, and **rejects** with `WizardStepLoadError` when the load fails (or `WizardNavigationError` for an unknown step id), so a fire-and-forget call on the machine must handle the rejection. In a binding, `actions.preloadStep(id)` is meant for exactly that use and **never rejects**: failures are swallowed there and reported by the navigation that needs the step.

```typescript
machine.preloadStep("documents").catch(() => {}); // core: you own the rejection
actions.preloadStep("documents"); // bindings: safe to fire and forget
```

When a background load (`preloadStep()` or `validateAll()`) replaces the definition of the **current** step, the machine emits one `onStateChange` so bindings pick up the loaded `currentStep` (`validateAll()` emits at most once in total). `canSubmit()` also loads a lazy current step in the background — no `isLoadingStep`, no `onError`; a failed load resolves `false`.

**Errors.** A failed load rejects the machine's navigation / `submit()` with `WizardStepLoadError` (`stepId`, original error as the native `cause`). In a binding the same call resolves `false` instead of rejecting, and the error goes to `onError`. Its message contains the cause: `Failed to load step "<id>": <cause message>` (just `Failed to load step "<id>"` when there is no cause), so showing `error.message` is enough. The failure is reported once through `onError` and plugin `onError` with `phase: "load"` — even when several operations await the same failed attempt. When the **target** step fails to load in `goNext()`, the wizard stays on the current step; the current step's `onSubmit` (and `events.onSubmit`) have already run, so a retry runs them again — the same as with a throwing `beforeTransition`; design `onSubmit` to be idempotent. Failed loads are not cached — the next attempt is a new attempt, retries the loader and is reported again.

**Leaving a step whose chunk failed.** Navigation loads the target as required and the current step as best-effort (for its `onLeave`): if the current step's own load fails, the failure is reported once with `phase: "load"`, the skeleton's `onLeave` runs and the navigation continues — a broken chunk never traps the user on its step. Only a failing *target* load blocks. `goNext()`, `goTo()` with validation and `submit()` still need the current step loaded before they validate it, so they reject with `WizardStepLoadError` until it loads.

**Initial lazy step.** If the initial step's load fails, its `onEnter` and `events.onStepEnter` have not run — the step has not been entered. They run once, the next time the step is used — validated by `validate()`, `canSubmit()`, or the validation in `goNext()`, `goTo()` and `submit()` — while it is still the current step. Only the operation that starts that entry waits for it. Operations that use the step while the entry is running (another `validate()`, `goNext()`, `submit()`, leaving the step) do not wait for its `onEnter` and do not run it again: they run next to it, as they do next to the `onEnter` of a first step that loaded at once. The hook may therefore await a `validate()` that it starts itself, and a navigation too when a `validate()` or `canSubmit()` started the entry; when a `goNext()`, `goTo()` or `submit()` started it, that operation holds the wizard and a navigation from the hook is refused as busy, like any second navigation. The validation that started the entry runs its validator after the hook, and its verdict is the one the state keeps. A move that leaves the step meanwhile ends the entry (`events.onStepEnter` is not fired for it, and a failure the hook ends with afterwards is not reported), unless the move is taken back because its target failed to enter. Lifecycle hooks of a step run only if the step was entered, so leaving it without validation (`goPrevious()`, `goTo(id, { skipValidation: true })`) does not load it and skips its `onLeave` and `events.onStepLeave` (a skeleton `onLeave` on that step does not run either); `beforeTransition` / `afterTransition`, history and statuses behave as usual. Coming back to it later loads it as the target and enters it normally. The same applies while the initial step's first load is still in flight: leaving it (without validation) does not wait for that load and skips its leave hooks, and when the load settles the step is not entered (a failure is not reported). `reset()`, `cancel()` and `restore()` discard the pending entry.

**Validation.** `validate()` on an unloaded lazy step resolves `{ valid: false, errors: { general: "Failed to load step" } }` when the load fails, and writes that verdict into the state (`isValid: false`), like every validation that could not be made; `validateAll()` marks the step invalid with `errors._error`. If the user moves to another step while `validate()` is waiting for the load, the step they left is neither validated nor reported — `validate()` validates the **new** current step instead. A `validate()` superseded by `reset()` / `cancel()` / `restore()` resolves `{ valid: false, errors: { general: "Validation error occurred" } }`, whatever its validator answers. The `AbortSignal` is checked only when `validate()` is called: aborting while it waits for the load does not reject it. See [Validation and data that changes while the wizard is working](#validation-and-data-that-changes-while-the-wizard-is-working).

### Reset, cancel and destroy while the wizard is working

A navigation (`goNext`, `goPrevious`, `goBack`, `goTo`) and a `submit()` own the wizard while they run. `machine.isBusy` is `true`, and a second navigation or submit is refused with a `WizardNavigationError` whose `reason` is `"busy"` (a binding resolves `false`). A busy refusal is not reported to `onError`.

Such an operation spends most of its time waiting for your code: a validator, `onSubmit`, a transition resolver, a plugin's `beforeTransition`, `onLeave`, a lazy load, `onEnter`, `onComplete`. This section says what happens when the wizard is reset, cancelled, restored or destroyed during that wait.

**`reset()`, `cancel()` and `restore()` start a new session.** The operation that was waiting is *superseded*:

- **The wizard is free at once.** After `reset()` or `restore()` returns, `isBusy` is `false` and the new session can navigate, whether the abandoned request answers a second later or never. (`cancel()` then holds the wizard itself, see below.)
- **The abandoned operation stops at its next step.** When its request answers, nothing more runs: no further hook, no `onComplete`, no event, no state change. The promise of the machine's method resolves `"superseded"` (a binding resolves `false`).
- **A late failure reaches nobody.** When the abandoned request fails instead (a `401` because the session it belonged to is over), `onError` and the plugins' `onError` are not called and the promise still resolves. The error belongs to a session that no longer exists. The same holds for the plugin hooks the wizard does not wait for (`onDataChange`, `onReset`, `onComplete`): a request one of them sent in a session that is over, or for a wizard that was destroyed, fails without a report. See [Which Hooks Are Awaited](./plugins.md#which-hooks-are-awaited).
- **The request itself is not taken back.** A hook that had already asked a server gets its answer. The wizard stops itself, not the network: make such requests safe to arrive late (an idempotency key, a session id the server checks), or pass an `AbortSignal` of your own to `fetch`.

`validate()` is not a navigation. It takes no lock and is not refused while the wizard is busy; one that is superseded writes nothing and resolves `{ valid: false, errors: { general: "Validation error occurred" } }`. `validateAll()` is the same: a run that is superseded asks no further guard, calls no further validator, writes no status and resolves the summary it resolves on a destroyed wizard (`valid: false`, no steps).

**Your own callback can be the one that ends the session.** The wizard calls your code in two ways: it awaits a hook, and it *calls* a listener: an event (`onStepLeave`, `onSubmit`, `onValidation`, `onStateChange`, `onComplete`, `onReset`, `onError`, `onDataChange`), a field watcher, an `updateData` updater, and the first, synchronous part of every hook and plugin. Any of them may call `reset()`, `restore()`, `cancel()` or `destroy()`, and the wizard obeys on the line after the call returns:

- an operation whose listener ended the session **commits nothing more**. A `goNext()` whose `onStepLeave` listener resets does not arrive on the next step, does not touch the history of the session that follows, and runs no `onEnter`; its promise resolves;
- **no further recipient is told.** The listeners and plugins that would have been called next are not: a completion whose `onStateChange` listener resets reaches neither the plugins' `onComplete` nor the `onComplete` event, a data change whose `onDataChange` listener resets reaches no watcher, an error whose `onError` listener destroys the wizard reaches no plugin. An event of a session that is over is never delivered into the one that follows;
- a verdict is **not handed back**: a `validate()` whose `onValidation` listener destroys the wizard resolves `{ valid: false, errors: { general: "Validation error occurred" } }`;
- an `updateData` updater that ends the session **writes nothing**.

**A listener is an observer.** A listener that throws (an event, not a hook) is reported through `onError` and changes nothing else: a `goNext()` whose `onStepEnter` or `onStepLeave` throws still makes the move and resolves `"done"`, a `submit()` whose `onComplete` throws still completes, a `reset()` whose `onReset` throws does not throw and still enters the first step, and a `cancel()` whose `onCancel` event fails still resets and resolves. See [A listener is an observer](./api/core.md#a-listener-is-an-observer) for the phases. A throwing hook (`onEnter`, `onLeave`, `onSubmit`, `definition.onComplete`, `definition.onCancel`) still fails its operation.

If you end the session from inside a completion, do it in the `onComplete` event: it is the last recipient, so the plugins (analytics, persistence) have heard of the completion by then. A session that ends after the state change that announced a move or a completion (from that `onStateChange`, from `onComplete` or from a plugin's `afterTransition`) does not undo the outcome: the move was made and announced, and the call resolves `"done"` (a binding resolves `true`).

**`cancel()` owns the wizard while its handlers run.** It supersedes whatever was in flight, awaits `definition.onCancel` and then `events.onCancel`, and resets.

- Until it has reset, `isBusy` is `true` and every navigation and `submit()` is refused as busy: a wizard that is being abandoned neither moves nor completes. Data can still be written and `validate()` still runs; the reset discards both.
- A second `cancel()` while one is pending **joins** it. It returns the same promise, and no handler runs twice.
- A `cancel()` that a cancel handler makes *while it is being called* (before its first `await`) is acknowledged and does nothing: it resolves at once. It cannot join, because the promise it would get is the one that waits for that very handler. The wizard can tell only while the handler is on the stack: a handler that awaits something and then awaits `cancel()` joins its own cancel and waits for itself, forever. Do not call `cancel()` from a cancel handler after an `await`.
- A `reset()` or a `restore()` while it is pending **supersedes** it, like any other operation: a handler that has not started is not called, the cancel does not reset a second time, a handler that fails late is not reported, and the promise resolves. What is entered after the reset stays.
- A handler that throws does not stop the reset. The error is reported (phase `"lifecycle"`) and `cancel()` rejects with it.

**`destroy()` is terminal.** A binding calls it when the component that created the wizard unmounts. It takes effect with the call, before the returned promise settles and before the plugins have finished their teardown. Every plugin's `destroy()` has been called when `destroy()` returns, in reverse registration order; the promise only waits for what they returned. So a wizard that is built from the same plugin objects in the same task (a remount) finds them torn down, and the persistence plugin has written a pending save to a synchronous storage. See [The Life of a Plugin on a Wizard](./plugins.md#the-life-of-a-plugin-on-a-wizard).

| | After `destroy()` |
| --- | --- |
| An operation in flight (a navigation, `submit()`, `validate()`, `validateAll()`, `canSubmit()`, `cancel()`, the entry of the first step) | Stops where it is waiting: no further hook, validator, guard or resolver, no `onComplete`, no event, no `onError`. Its promise resolves (`validate()`, `validateAll()` and `canSubmit()` with "not valid"). A request it had sent is not taken back. |
| `goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep`, `submit`, `cancel` | Reject with `WizardDestroyedError`: a command says that it was not carried out. No validator, hook, guard or handler runs, and `onError` is not called. |
| `validate()`, `validateAll()` | Answer "not valid" without running a validator: `validate()` resolves `{ valid: false, errors: { general: "Validation error occurred" } }`, `validateAll()` resolves `{ valid: false, steps: [], firstInvalidStepId: null, invalidStepIds: [] }`. Nothing is written. |
| `updateData`, `updateField`, `setData`, `reset`, `restore`, `setStepStatus`, `clearHistory` | Do nothing and do not throw. An `updateData` updater is not called, and one that destroys the wizard itself writes nothing. |
| `canSubmit()` | Resolves `false`. |
| `preloadStep()` | Resolves without loading anything. |
| `watchField()` | `destroy()` drops every watcher. A call afterwards registers nothing and returns an unsubscribe function that does nothing. |
| The frozen state: `snapshot`, `currentStep`, `serialize()`, `getStepStatus()`, `visited`, `history` | Keep answering, with the state the wizard was destroyed in, and without calling any of your code. `isBusy` is `false`, `isDestroyed` is `true`. A lazy step whose load answers later is not installed: `currentStep` stays the object it was. `snapshot.progress.isLastStep` is what the wizard last found out for that step and data, and `false` when nobody had read the snapshot since the last change. |
| The questions that are answered by calling your guards and resolvers: `getNextStepId()`, `getPreviousStepId()`, `getAvailableSteps()`, `canNavigateToStep()` | Answer "none" without calling them: `null`, `null`, `[]` and `false`. One that is in flight when the wizard is destroyed asks no further guard and resolves the same. |
| `use()` | Throws `WizardConfigurationError`. |

So an order is not placed for a user who has left the page: a `submit()` that was waiting for its validator when the component unmounted does not go on to `onSubmit` and `onComplete`. And actions that outlive their wizard (kept in a ref, a closure of a timer, a toast) are inert: in a binding, navigation and `submit` resolve `false`, the data actions and `reset` do nothing, `validate` and `validateAll` run no validator (`validateAll` resolves a summary with `valid: false` and no steps), and `cancel` rejects with `WizardDestroyedError`, because the cancel handlers did not run. No loading flag outlives the wizard either: a flag that was on (`isNavigating`, `isValidating`, `isSubmitting`, `isLoadingStep`, `isEntering`) goes off when the wizard is destroyed, in the slice your component (or a parent, a toast) still holds as well as in a read afterwards, and the operation that was in flight does not turn it back on when it ends.

The commands reject and the validations do not for a reason. An effect that validates when the data changes can run once more with the actions of a wizard that is gone (React StrictMode does exactly that), and nothing is lost when it gets "not valid" for an answer. A `cancel()` that arrives too late has lost something: `definition.onCancel`, the server-side half of the cancel, did not run, and the rejection says so. To cancel a wizard when its component goes away, call `cancel()` in the handler that closes it, before the unmount. What decides is whether the owner of the wizard has already destroyed it when your call runs, not where the call is written: the cleanup of an effect in the component that created the wizard (or in a child of it) usually runs after the binding's own teardown, and then the wizard is destroyed; a cleanup that is guaranteed to run before that teardown still cancels.

### When the wizard is ready

The first step is entered in the background: right after the machine is built, after `reset()`, and after the reset that ends a `cancel()`. Its `onEnter` (and, for a lazy first step, its load) runs while the step is already on screen. `snapshot.isEntering` — `isEntering` in every binding's loading slice — is `true` for exactly that time, and the state change that ends the entry says `false`:

```tsx
{loading.isEntering && <Spinner label="Preparing the form…" />}
```

- **It ends** when the entry has ended: `onEnter` settled and `onStepEnter` fired, or the entry failed (the error goes to `onError` as before) or was skipped because the load failed. An entry with nothing to wait for (no `onEnter`, no lazy load, no function `enabled` guard) ends within the call that starts it, and the flag is never on.
- **It is a flag, not a lock.** Nothing is refused while it is on: code that navigates right after construction works as before, and `isBusy` stays `false`. A navigation that leaves the first step during its entry has its own flags (`isNavigating`); `isEntering` is `false` on the step it arrives on.
- **Leaving the first step ends its entry.** When a navigation leaves the first step while its `onEnter` (or its lazy load, or the refresh of its function `enabled` guards) is pending, the entry is over, as for a `restore()` below: the hook runs to its end, but `onStepEnter` is not fired for it, a failure it ends with is not reported, and no state change of it reaches the step the wizard moved to. Coming back to the first step before the hook has settled is an entry of its own (its `onEnter` runs again, with its own `onStepEnter`), and `isEntering` stays `false`.
- **A move that is taken back gives the entry back.** When the move fails in the `onEnter` of its target and is taken back, the wizard is on the first step again and the entry is pending again (`isEntering: true` in the state change of the rollback). If the entry settled while the target was being entered, it is finished right after the rollback, as if it had settled in place: `onStepEnter` of the first step is announced (or the failure of its `onEnter` is reported, phase `"lifecycle"`), its function guards are asked, and a state change says `isEntering: false`. A lazy first step whose load settled meanwhile goes on to its `onEnter` (a load that failed is tried again). An entry that is still pending at the rollback simply goes on. While the move is undecided nothing more of the entry runs and nothing of it is announced: the loaded `onEnter` of a lazy first step whose skeleton has an `onEnter` too waits for the decision, and runs only when the move is taken back. When the move is kept, the entry is over as above. The entry goes on only on the state it belongs to: when a listener of the rollback's state change resets or restores the wizard first, the entry ends there and announces nothing on the restored step.
- **A `restore()` during the entry drops it.** This is what the persistence plugin does with a stored draft, in `onInit`, exactly while the first step is entered. The `onEnter` that was called runs to its end, but nothing comes of it: `onStepEnter` is not fired for it, a failure it ends with is not reported, and the restored step is not entered (a restore replays no hook). The restore's one state change already says `isEntering: false`, so a spinner built on the flag ends there — one built on `onStepEnter` would wait for ever.
- **It says nothing about a persistence load.** A draft that an asynchronous storage adapter is still loading is not an entry: await `plugin.ready` (see [the persistence plugin](./plugins.md#built-in-plugin-createpersistenceplugin)).
- After `destroy()` it is `false`.

### When a navigation does not happen

`machine.goNext()`, `goPrevious()`, `goBack()`, `goTo()`, `goToStep()` and `submit()` reject when the move is refused (invalid data, no step to go to, a disabled target, a busy or a completed wizard) or when your code throws, and otherwise resolve what became of the move, a `NavigationOutcome`: `"done"` (it was made, or the wizard completed), `"vetoed"` (a plugin's `beforeTransition` said no), `"superseded"` (a `reset()`, `cancel()`, `restore()` or `destroy()` came first) or `"outdated"` (the data changed while it was being decided, see below). A binding turns that into a boolean: `true` for `"done"`, `false` for everything else. Do not compare `currentStepId` before and after to find out.

**A target that fails to enter.** When the `onEnter` of the step a navigation goes to throws or rejects, the move is taken back: the wizard is on the step it left, with its statuses, history, visited list and validation state, and the call rejects with the error (reported once to `onError`, phase `"transition"`). The same click is a real retry. What ran on the way out has run, and runs again on the retry: the validator, `onSubmit`, the plugins' `beforeTransition`, `onLeave` and the `onStepLeave` event. Keep them safe to run twice (an idempotency key, a request the server recognises), and release in `onLeave` only what that step acquired itself. A `reset()` during the `onEnter` supersedes the move instead; nothing is taken back then. While the `onEnter` is pending, `serialize()` reports the step the move started from: a draft saved meanwhile never holds a step whose entry may still fail.

**A completed wizard refuses every move**, Back included: `goPrevious()` and `goBack()` reject with "Wizard is already completed", like `goNext()`, `goTo()` and `submit()`, before any hook runs. `snapshot.canGoBack` is `false`, and a binding's navigation slice reports `canGoPrevious: false` and `canGoNext: false`. Use `reset()` to start again; a "review your answers" page that must be editable belongs before the completion, not after it.

### Validation and data that changes while the wizard is working

`validate()` takes no lock, a validator may ask a server, and nothing stops a user from typing while it does. Three rules say what the wizard shows and does then.

**The validation state belongs to the latest validation of the step the wizard is on.** `isValid` and `validationErrors` (and the `"error"` mark that a passing validation clears) are written by a validation only while it is still that one:

- When a newer validation of the step was started meanwhile (another `validate()`, or the validation inside `goNext()`, `goTo()` or `submit()`), the older answer is written nowhere, in whatever order the two arrive. A field never shows "taken" for a name it no longer holds, and a late "valid" for another value does not clear the error of a refused move.
- When the wizard has moved to another step, the answer is written nowhere either. The errors of the step that was left do not appear on the step the user is on, and a late "valid" does not wipe that step's own errors.
- `machine.validate()` still resolves what its validator answered in both cases. No `onValidation` fires. An exception of the validator is still reported to `onError`.
- **The one exception is the validation of a navigation or a submit.** "Latest" decides between `validate()` calls. The validation that `goNext()`, `goTo()` or `submit()` runs for itself writes its verdict whenever the data is still what it validated, also when a `validate()` that was started after it has already answered. The operation is about to act on that verdict, and a move that is refused must show why: a "Next" that does nothing, over a form that says "valid", is worse than a verdict that is one request older. So an older "taken" of a `goNext()` replaces a newer "available" of a `validate()` about the same name; the step is marked `"error"` and the move is refused. A `validate()` that is still pending then, and was started last, writes when it answers. When the data changed meanwhile, the operation is dropped and writes nothing (below).
- When `reset()`, `cancel()`, `restore()` or `destroy()` superseded the validation, `machine.validate()` resolves `{ valid: false, errors: { general: "Validation error occurred" } }`, **whatever its validator answers**, so `if ((await machine.validate()).valid)` never goes on with a wizard that was reset meanwhile. Nothing is written and nothing is reported.

The verdict follows the validation, not the data: `isValid` stays `false` after a field was corrected until something validates again, and the answer of a `validate()` about a value that was changed while its validator worked is written like any other.

**A validator that throws is a failed validation.** The exception goes to `onError` (plugin `onError` with `phase: "validation"`), `validate()` resolves `{ valid: false, errors: { general: "Validation error occurred" } }`, and the state holds the same: `isValid` is `false` and `validationErrors` is `{ general: "Validation error occurred" }`, in place of whatever the validation before had found. So `await actions.validate(); if (validation.isValid) …` does not take a check that could not be made for a check that passed. A `goNext()`, `goTo()` or `submit()` whose validator throws is refused with a `WizardValidationError` carrying those errors and marks the step `"error"`; the exception is reported once, as the error it is, and the refusal is not reported a second time. The same holds for `validate()` on a lazy step whose load fails, with `{ general: "Failed to load step" }`. `onValidation` fires for these verdicts as for any other.

**A navigation or a submit is decided on the data its validator was given.** `goNext()`, `goTo()` (without `skipValidation`) and `submit()` validate first and then run your code: `onSubmit`, a transition resolver, the plugins' `beforeTransition`, `onLeave`, `onComplete`. When the wizard data changes after the validator was called and before the operation is *committed* (the step has been left, or the completion handler has been called), the operation is **dropped** at its next step:

| The data changes while the wizard waits for | What happens when that answers |
| --- | --- |
| the validator | Nothing more runs. The verdict is about data that is gone: it is not written, and an invalid one neither marks the step nor is reported. (An exception of the validator is reported.) |
| `onSubmit` | The `onSubmit` event, the resolver, the plugins, `onLeave` and `onComplete` do not run, and a patch that `onSubmit` returns is not applied. |
| a transition resolver, a guard of `goTo()`, the load of a lazy target | The plugins, `onLeave` and `onComplete` do not run: the target was chosen for data the wizard no longer holds. |
| a plugin's `beforeTransition` | Plugins registered after it are not asked, and `onLeave` does not run. What the plugin answered does not count, also when it said no: the move was dropped for its data before it was vetoed. |
| `onLeave` | The step is not left. |
| the function guards that are asked before a completion | `onComplete` is not called. |
| `onComplete` | **Nothing is dropped**: the handler has been called with what was validated, and when it answers the wizard is completed (see "The completion boundary" below). |
| the `onEnter` of the target | Nothing is dropped: the step has been left, and the change is one of the new step. |

In every dropped case the wizard stays on its step with the status it had, `onError` hears nothing and the machine's promise **resolves** `"outdated"` (an operation that a `reset()` superseded resolves `"superseded"`; a binding resolves `false` for both). The user presses the button again, and that call starts from the validator with the data as it is then. The wizard does not retry on its own: what had already run (the validator, `onSubmit`, a plugin that said yes, `onLeave`) has run, and a retry would run it a second time without anybody having asked. Design those hooks for it, as for a [target that fails to load](#lazy-steps): an idempotency key, or a request the server recognises.

Two things a change of the data does **not** do:

- **It does not interrupt the code the wizard is waiting for**, and it does not free the wizard. The wizard notices the change when control comes back to it: when the validator, the hook or the plugin it was waiting for answers. Until then the operation is still in flight and `isBusy` is `true`; a hook that never answers keeps the wizard busy, whatever is typed. Only `reset()`, `cancel()`, `restore()` and `destroy()` free a wizard from a request that does not return.
- **It does not turn a failure into an error of the new data.** When the request the wizard was waiting for *fails* after the data changed (`onSubmit` rejects, a resolver throws, a lazy target fails to load), the operation is dropped like any other: the promise resolves and `onError` hears nothing, exactly as an invalid verdict about data that is gone is not shown. The request belonged to a move that is not going to be made. Report it from the hook itself if you need to know. (A validator that throws is the exception that was there before: its exception is reported, and nothing is written.)

**The completion boundary.** Calling `definition.onComplete` is the point of no return of a `submit()` (and of a `goNext()` on the last step). This is where an application places the order, and a completion that a keystroke could take back would leave the wizard open with the order placed, to be placed a second time by the next click. So:

- the wizard captures the **payload** before it calls the handler: the data that was validated, with the patch of `onSubmit`. The handler, every plugin's `onComplete` and the `onComplete` event are handed that payload, also when the data has been written meanwhile;
- when the handler has answered, the wizard **is completed**, whatever was typed while it worked. `submit()` is refused from then on ("Wizard is already completed"), so the handler does not run a second time;
- what was written meanwhile stays in `snapshot.data`. The data is your application's: it can be written on a completed wizard as well, and the wizard does not take a write back. What was completed is the payload, so read it from `onComplete` (or keep it in the handler) when a "thank you" page must show what was sent, and disable the inputs while `isSubmitting` is on;
- a handler that throws or rejects leaves the wizard open and is reported, also when the data changed meanwhile: that failure is a real one;
- `reset()`, `restore()`, `cancel()` and `destroy()` while the handler works still supersede the completion, as described [above](#reset-cancel-and-destroy-while-the-wizard-is-working).

The same line is drawn for a move: once the step has been left, an `onEnter` of the target that fails is reported whatever was typed meanwhile, and the move is taken back (see [When a navigation does not happen](#when-a-navigation-does-not-happen)).

What counts as a change is what `onDataChange` reports: an `updateField()`, `updateData()` or `setData()` that changes at least one top-level field (`Object.is`). Writing the value a field already holds is no change; changing a value and changing it back is one. Three consequences:

- **Dependent fields are safe when `onDataChange` writes them.** A field your `onDataChange` (or a `watchField()` callback) writes in response to another write is written, and announced in its turn, inside that write, before the outermost `updateField()` returns, so it is part of the data a validator sees when it is called afterwards. A dependent field written from a framework effect (`useEffect`, `watch`, `$effect`) is written later: a handler that writes a field and navigates in one go starts the navigation first, and when the effect's write lands before the step has been left, it drops that navigation. With a default Vue `watch`, `updateField("plan", "team"); goNext()` in one handler stays on the step for exactly this reason. Two ways out, the second being the simpler one where it fits: derive wizard data in `onDataChange`, or write the field and what depends on it **in one `updateData()`** before you navigate, so that there is no second write to arrive late.
- **Only `onSubmit` may change the data of the move it belongs to, and only by returning a patch.** The wizard cannot tell a hook's write from the user's typing, so before the step has been left a write counts whoever made it. A validator, a guard, a transition resolver, a plugin's `beforeTransition`, `onLeave`, and a listener of `onValidation`, `onSubmit`, `onStepLeave` or `onStateChange` must be free of writes: `updateField()`, `updateData()` or `setData()` from any of them drops the operation that called it, every time. The same call from inside `onSubmit` drops it too. What `onSubmit` *returns* is applied by the wizard itself, see below.
- **`goPrevious()`, `goBack()` and `goTo()` with `skipValidation` validate nothing**, so nothing they do depends on validated data, and a change meanwhile drops nothing: Back keeps what was typed.

In a UI, disable the inputs of a step while `isNavigating` or `isSubmitting` is on. Nothing breaks without it, but a keystroke during a slow check costs the user the click they made.

**Storing what `onSubmit` produced: return a patch.** An `onSubmit` often creates something on a server and needs its id in the wizard data: an order, an upload, a reservation. Return it:

```typescript
.step("slot", (s) =>
  s.next("contact").onSubmit(async (data) => {
    const hold = await api.holdSlot(data.slot);
    return patchData({ holdId: hold.id }); // fields of BookingData
  }),
)
```

`onSubmit` may return nothing, or a patch with the fields it wants to set, made with `patchData()` from `@wizardkit/core` (`SubmitHandler<T>` returns `void | DataPatch<T>`, directly or as a promise; a lazily loaded `onSubmit` may do the same, and when the skeleton and the loaded implementation both return a patch they are applied as one, the loaded fields last). The wizard then:

1. makes sure that the data is still what this operation validated. If the user typed while the request was on its way, the move is dropped as always and the patch is **not** applied: the request was made for data the step no longer holds;
2. applies the patch as **the operation's own write**. It reaches `onStateChange`, `onDataChange`, the field watchers and the plugins like any write, and it is not "a change of the data while the move was deciding". A field that an `onDataChange` listener or a watcher derives from it synchronously belongs to the same write;
3. goes on with the result: the `onSubmit` event, the `next` transition and the guards, `beforeTransition`, `onLeave`, the `onEnter` of the next step and `onComplete` see the data with the patch.

Why a return value, and not a rule that lets a hook write: the id arrives after an `await`, at a moment the wizard cannot tell from the moment a user types. A wizard that guessed "this write came from the hook" from the timing would guess wrong in both directions. And a hook that wrote the id with `updateField()` under the rule that drops a move for any write would never advance: every attempt gets a new id, and every new id drops the attempt.

The patched data is **not validated again**. The validator of the step judged what the user entered, before the request was sent; the patch is what the request produced. A verdict against it could only refuse a move whose side effect has already happened, and the retry would repeat that side effect. Return only fields the hook is the authority for, and check what a server sends you inside the hook, where you can still throw. A hook that throws or rejects applies nothing.

Only what `patchData()` made is a patch. Anything else `onSubmit` returns is ignored, as every return value was before 2.0: `undefined`, a number, an array, and a plain object too, so an `onSubmit` written as `(data) => api.save(data)` writes nothing when it resolves the server's response body. `patchData()` throws a `TypeError` for anything but an object of fields.

### Using Context in Validation

```typescript
.step("license-check", (s) =>
  s
    .title("License Verification")
    .validate(async (data, ctx) => {
      const api = (ctx as any).api;
      const isValid = await api.verifyLicense(data.licenseKey);
      return {
        valid: isValid,
        errors: isValid ? undefined : { license: "Invalid license key" },
      };
    })
)
```

### Lifecycle with Context

```typescript
.step("profile", (s) =>
  s
    .title("Your Profile")
    .onEnter(async (data, ctx) => {
      // Load user profile from API
      const profile = await (ctx as any).api.getProfile();
      // Note: You'd need to handle updating the data
    })
    .onLeave(async (data, ctx) => {
      // Auto-save progress
      await (ctx as any).api.saveProgress(data);
    })
)
```

## Converting Between Approaches

If you start with one approach and need another:

### Linear → Builder

```typescript
// From linear...
const linear = createLinearWizard({ ... });

// To builder...
const builder = createWizard("same-id")
  .initialStep(linear.steps[0].id)
  .step(linear.steps[0].id, (s) => { /* ... */ })
  // ... add each step
  .build();
```

### Builder → Declarative

The builder returns a `WizardDefinition`, so you can inspect it:

```typescript
const built = createWizard("id")
  .step("step1", (s) => s.next("step2"))
  .build();

// built is a WizardDefinition<T>, can be saved/serialized
const definition: WizardDefinition<MyData> = built;
```

## Best Practices

1. **Keep validators focused** - Each validator should validate one concern
2. **Use required fields helper** - Don't manually check for empty strings
3. **Combine complex validators** - Use `combineValidators` instead of one mega-validator
4. **Use schema validation for complex types** - Libraries like Valibot are powerful
5. **Name your steps clearly** - Use step IDs that describe purpose (not "step1", "step2")
6. **Keep metadata in meta** - Don't put display logic in the data type
7. **Use guards for conditional steps** - Makes intent clear: "this step shows if X"
8. **Store context in one place** - Create it once, pass it everywhere
9. **Test validators independently** - They're pure functions, easy to unit test
10. **Use TypeScript generics** - Let TypeScript catch data shape mismatches
