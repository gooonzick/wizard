---
title: Core Concepts
description: Understanding fundamental concepts to build effective wizards
---

# Core Concepts

Understanding these fundamental concepts will help you build effective wizards with WizardKit.

## 1. State Machine Architecture

WizardKit is built on **finite state machine** principles. This means:

- Your wizard has a well-defined set of states (steps)
- It starts in a known initial state
- It only moves between states in defined ways
- It emits predictable events as it changes state

This architecture makes wizard behavior predictable and testable.

```typescript
// The WizardMachine is the heart of the framework
const machine = new WizardMachine(definition, context, initialData, {
  onStateChange: (state) => {
    // Fired whenever the machine changes state
    console.log("Current step:", state.currentStepId);
  },
});

// Access state via getters (not methods)
console.log(machine.snapshot); // Get current state
console.log(machine.currentStep); // Get current step definition
console.log(machine.visited); // Get visited steps
console.log(machine.history); // Get navigation history
```

## 2. Wizard Definition

A `WizardDefinition` is a **declarative data structure** that describes your entire wizard:

```typescript
interface WizardDefinition<T> {
  id: string; // Unique identifier
  initialStepId: string; // Starting step
  steps: Record<string, WizardStepDefinition<T>>; // All steps
  onComplete?: (data: T) => void; // Called when finished
}
```

The definition is just **data**, not imperative code. This means:

- It's serializable (can be sent from a server)
- It's easy to test
- UI frameworks don't get coupled to it

## 3. Steps

Each step in a wizard is defined by a `WizardStepDefinition`. A step can have:

- **Validation**: Rules that must pass before moving forward
- **Transitions**: Instructions on where to go next or come from
- **Lifecycle hooks**: onEnter, onLeave, onSubmit
- **Guards**: Conditions that determine if the step is available
- **Metadata**: Title, description, icons, etc.
- **Lazy implementation** (optional): `validate` and the lifecycle hooks can be loaded on first use via `load` / `.lazy()` — see [Lazy Steps](./defining-wizards.md#lazy-steps)

```typescript
const personalInfoStep: WizardStepDefinition<SignupData> = {
  id: "personal",
  title: "Personal Information",

  // Validation: must pass before going to next step
  validate: (data) => ({
    valid: Boolean(data.name && data.email),
    errors: {
      name: !data.name ? "Required" : undefined,
      email: !data.email ? "Required" : undefined,
    },
  }),

  // Navigation: where to go next
  next: { type: "static", to: "plan-selection" },

  // Lifecycle: called when entering this step
  onEnter: async (data, ctx) => {
    await ctx.analytics?.track("entered_personal_step");
  },

  // Can this step be accessed?
  enabled: true,
};
```

## 4. Transitions

A transition tells the wizard **how to navigate** between steps. There are three types:

### Static Transition

Always go to the same next step:

```typescript
next: { type: "static", to: "billing-info" }
```

Use when: There's only one logical next step.

### Conditional Transition

Branch based on data:

```typescript
next: {
  type: "conditional",
  branches: [
    { when: (data) => data.plan === "premium", to: "premium-setup" },
    { when: (data) => data.plan === "basic", to: "basic-setup" },
    { when: () => true, to: "default-setup" }, // fallback
  ],
}
```

Use when: The next step depends on user choices or data state.

### Resolver Transition

Dynamically resolve using async logic:

```typescript
next: {
  type: "resolver",
  resolve: async (data, ctx) => {
    // Ask your API which step to show next
    const userType = await ctx.api.getUserType(data.email);
    return userType === "premium" ? "premium-setup" : "basic-setup";
  },
}
```

Use when: You need to make an async call to determine the next step.

A resolver is called more often than the user presses Next, and before they do: the wizard also asks it to describe the state it is in. Keep it free of side effects. See [When the wizard asks on its own](#when-the-wizard-asks-on-its-own).

## 5. Validation

Validation ensures data is correct before moving forward. Every step can have a validator:

```typescript
interface Validator<T> {
  (data: T, ctx: WizardContext): SyncOrAsync<ValidationResult>;
}

interface ValidationResult {
  valid: boolean;
  errors?: Record<string, string>; // Field name -> error message
}
```

### Simple Field Validation

```typescript
validate: (data) => ({
  valid: data.email?.includes("@"),
  errors: !data.email?.includes("@") ? { email: "Invalid email" } : undefined,
});
```

### Using Validator Utilities

```typescript
import {
  combineValidators,
  requiredFields,
  createValidator,
} from "@wizardkit/core";

type SignupData = { name: string; email: string };

const emailValidator = createValidator(
  (data: SignupData) => data.email.includes("@"),
  "Invalid email format",
  "email",
);

const step = {
  validate: combineValidators(requiredFields("email", "name"), emailValidator),
};
```

### Schema Validation

Use validators from Valibot, ArkType, or any Standard Schema implementation:

```typescript
import { createStandardSchemaValidator } from "@wizardkit/core";

const step = {
  validate: createStandardSchemaValidator(myValibotSchema),
};
```

### Async Validation

```typescript
validate: async (data, ctx) => {
  const isAvailable = await ctx.api.checkEmailAvailable(data.email);
  return {
    valid: isAvailable,
    errors: isAvailable ? undefined : { email: "Email already taken" },
  };
};
```

### Validating All Steps

`validate()` only checks the current step. To check every enabled step at once —
useful on a final "Review/Summary" step — call `validateAll()`. It runs each
enabled step's validator, skips disabled steps and steps without a validator
(treated as valid), and returns a `ValidationSummary` without mutating live
validation state (it is a dry-run by default):

```ts
const summary = await machine.validateAll();
// summary.valid, summary.invalidStepIds, summary.firstInvalidStepId, summary.steps

// Optionally mark invalid steps with the "error" status:
await machine.validateAll({ updateStatuses: true });
```

**The marks follow the run.** `validateAll({ updateStatuses: true })` marks every
invalid step `"error"`, and it takes a mark of an earlier run off again when the step
is valid now, or is no longer validated because its `enabled` guard says no. A review
page can call it after every change and render `stepStatuses`: no step stays red under
a summary that says everything is fine.

| The step, when it was marked | What it gets back |
| --- | --- |
| Completed | `"completed"` (the progress returns with it) |
| Left with Back or a jump | `"visited"` |
| Never visited | `"pristine"` |
| The current step | What it had: `"active"`, or `"completed"` when the user is back on a completed step |
| Any, and its guard says no now | `"skipped"`, at once and without a navigation (never the current step) |
| `"skipped"` when it was marked, and its guard says yes now | `"pristine"` |

It only takes off its **own** marks. An `"error"` that a refused `goNext()` /
`goTo()` / `submit()` put on the current step, one you set with `setStepStatus()`, and
one that came with a `restore()`d state are not its own and stay. A mark stops being its
own as soon as anything else writes the status of the step: the wizard enters or leaves
it (entering a step that is marked `"error"` makes it `"active"`), a navigation's guard
refresh skips it, or you call `setStepStatus()` for it; `reset()`, `restore()` and
`clearHistory()` forget the marks altogether. `validate()` on the current step takes a
mark of `validateAll` off the same way, giving the step back what it had.

In the framework bindings, `validateAll` lives on `actions`:

<FwTabs />

<Fw name="react">

```ts
// React
const { actions, navigation } = useWizard({ definition, initialData });

const summary = await actions.validateAll();
if (!summary.valid) {
  navigation.goTo(summary.firstInvalidStepId!, { skipValidation: true });
}
```

</Fw>

<Fw name="vue">

```ts
// Vue
const { actions, navigation } = useWizard({ definition, initialData });

const summary = await actions.validateAll();
if (!summary.valid) {
  navigation.goTo(summary.firstInvalidStepId!, { skipValidation: true });
}
```

</Fw>

<Fw name="svelte">

```ts
// Svelte
const wizard = createWizardStore({ definition, initialData });

const summary = await wizard.actions.validateAll();
if (!summary.valid) {
  wizard.goTo(summary.firstInvalidStepId!, { skipValidation: true });
}
```

</Fw>

<Fw name="solid">

```ts
// Solid
const wizard = createWizard({ definition, initialData });

const summary = await wizard.actions.validateAll();
if (!summary.valid) {
  wizard.goTo(summary.firstInvalidStepId!, { skipValidation: true });
}
```

</Fw>

## 6. Guards

Guards control **whether a step is accessible**. Use them for conditional logic about step availability:

```typescript
const invoiceStep: WizardStepDefinition<SignupData> = {
  id: "invoice",
  // Only show this step if user selected it
  enabled: (data) => data.needsInvoice === true,
};
```

Guards can be:

- **Boolean**: `enabled: true`
- **Predicate**: `enabled: (data) => data.isDeveloper`
- **Async**: `enabled: async (data, ctx) => await ctx.api.checkAccess()`

A guard must have no side effects: the wizard asks it more often than the user
navigates. See [When the wizard asks on its own](#when-the-wizard-asks-on-its-own).

### Guard Combinators

Combine multiple guards:

```typescript
import { andGuards, orGuards, notGuard } from "@wizardkit/core";

type OrderData = { plan: string; needsInvoice: boolean; testMode: boolean };

const isPremium = (data: OrderData) => data.plan === "premium";
const hasInvoice = (data: OrderData) => data.needsInvoice;

// Show step if premium AND needs invoice
enabled: andGuards(isPremium, hasInvoice);

// Show step if premium OR enterprise
enabled: orGuards(isPremium, (data) => data.plan === "enterprise");

// Show step if NOT in test mode
enabled: notGuard((data: OrderData) => data.testMode);
```

The guards are asked in order, and no further than the one that decides. A combined
guard is **as synchronous as its parts**: built from plain functions it returns a
boolean at once, and it returns a promise from the first guard on that returns one.
A wizard whose guards are combinators of plain functions therefore keeps a
synchronous graph: `progress.isLastStep` can tell that a step is the last one, as it
can for a guard written as one function. A guard that throws inside a combinator throws
(behind an asynchronous guard it rejects); the wizard reports both the same way.

### When the wizard asks on its own

A transition and a guard are not only asked when the user navigates:

- **For `progress.isLastStep`**, when the state is read, the wizard calls the `next`
  transition of the current step and the `enabled` guard of the step it leads to,
  without waiting. It does so **once for a step and the data it holds**: reading the
  state again, and a state change that touched neither (a validation verdict, a step
  status), calls nothing a second time. A transition or a guard that returns a promise
  cannot be waited for there, so `isLastStep` is `false` (not known) and
  `await getNextStepId()` gives the answer.
- **For the step statuses**, the `enabled` guards of all steps are asked at navigation
  time (see [Step Status Tracking](#_12-step-status-tracking)).
- **In a binding**, the navigation slice (`canGoNext`, `canGoPrevious`, `isLastStep`,
  `availableSteps`) is computed in the background after every change of the data, the
  step, the statuses or the history, by asking the transitions and the guards again.

So a resolver that asks your API is called several times per step, and before anybody
presses Next. Keep guards and resolvers free of side effects, and let a service they
ask remember its answers.

**When one of them fails** while the wizard asks on its own, by throwing or by returning
a promise that rejects, nothing is thrown at you and nothing is left as an unhandled
rejection:

- the failure is reported through `onError` (plugins: phase `"transition"`), outside the
  read that found it, **once for the step and the data it failed for**;
- a rejection that arrives when the wizard is no longer in that state (another step,
  other data, after `reset()` / `cancel()` / `restore()` / `destroy()`) is dropped;
- `isLastStep` is `false` meanwhile;
- the navigation that needs the answer asks again and reports its own failure:
  `goNext()` rejects (a binding's `goNext()` resolves `false`) and `onError` is called;
- a binding's navigation slice reports a failure of its own background computation
  through the same `onError`. It asks separately from the machine, so in a binding a
  resolver that fails is reported once by each for a change of the data.

## 7. Lifecycle Hooks

Steps can execute code at key moments:

### onEnter

Called when the step becomes active:

```typescript
onEnter: async (data, ctx) => {
  // Load data from API
  const defaultValues = await ctx.api.getDefaults();
  // Track analytics
  ctx.logger?.log(`Entered step ${data.step}`);
};
```

**An `onEnter` that fails** (it throws or rejects) means the step was not entered: the move is taken back, and the wizard stays on the step it came from, with its status, history and validation state. The navigation is refused (`machine.goNext()` rejects with the error, a binding's `goNext()` resolves `false`), the error goes to `onError`, and the same button tries again. The step that was left has run its `onSubmit` and `onLeave` by then, and runs them again on the retry: keep them safe to run twice.

### onLeave

Called before leaving the step:

```typescript
onLeave: async (data, ctx) => {
  // Auto-save progress
  await ctx.api.saveProgress(data);
};
```

### onSubmit

Called when the step is submitted:

```typescript
onSubmit: async (data, ctx) => {
  // Send data to server
  await ctx.api.submitStep(data);
};
```

`onSubmit` may **return a patch** of the wizard data, made with `patchData()` from `@wizardkit/core`: what its request produced and the wizard should keep, such as the id of a record it created. Anything else it returns is ignored.

```typescript
onSubmit: async (data, ctx) => {
  const order = await ctx.api.createOrder(data);
  return patchData({ orderId: order.id });
};
```

The wizard applies the patch itself, if the data is still what it validated, and moves on with the result. This is the one way for a hook to change the data of the move it belongs to: a write with `updateField()` from a validator, a guard, a resolver, `onLeave` or `onSubmit` counts like the user typing and drops the move. See [Validation and data that changes while the wizard is working](./defining-wizards.md#validation-and-data-that-changes-while-the-wizard-is-working).

**Important**: Lifecycle order is: **onEnter → validation/submission → onLeave**

## 8. Context

`WizardContext` is how you pass utilities to validators and hooks:

```typescript
interface WizardContext {
  debug?: boolean;
  signal?: AbortSignal; // For cancellation
  [key: string]: unknown; // Extend with your own
}
```

### Creating a Custom Context

```typescript
interface MyContext extends WizardContext {
  api: ApiClient;
  logger: Logger;
  router: Router;
}

const ctx: MyContext = {
  api: new ApiClient(),
  logger: console,
  router: myRouter,
};

// Use with WizardMachine
const machine = new WizardMachine(definition, ctx, initialData, events);

// Or through a framework binding. The option is called `context` in
// useWizard (React, Vue), createWizardStore (Svelte) and createWizard (Solid).
useWizard({
  definition,
  initialData,
  context: ctx,
});
```

### Using Context in Validators

```typescript
validate: async (data, ctx) => {
  // Access custom context
  const myCtx = ctx as MyContext;
  const isValid = await myCtx.api.validate(data);
  return { valid: isValid };
};
```

## 9. Events and State

The wizard emits events as it processes:

```typescript
interface WizardEvents<T> {
  onStateChange?: (state: WizardState<T>) => void;
  onStepEnter?: (stepId: string, data: T) => void;
  onStepLeave?: (stepId: string, data: T) => void;
  onValidation?: (result: ValidationResult) => void;
  onSubmit?: (stepId: string, data: T) => void;
  onComplete?: (data: T) => void;
  onError?: (error: Error) => void;
  onDataChange?: (
    prevData: T,
    nextData: T,
    changedFields: (keyof T)[],
  ) => void;
}
```

Subscribe to these when creating the machine:

```typescript
const machine = new WizardMachine(definition, context, initialData, {
  onStateChange: (state) => {
    // React state, Vue reactivity, etc.
    updateUI(state);
  },
  onError: (error) => {
    // Handle errors
    showErrorMessage(error.message);
  },
});
```

### Loading state

`WizardState` carries `isLoadingStep: boolean` — `true` while a lazy step's implementation loads (WIZ-013). It is transient, never serialized, and flips back to `false` once the load settles. Only foreground loads (navigation, `submit()`, the initial step) set it; background loads (`preloadStep()`, `validateAll()`, `canSubmit()`) do not, but a background load that replaces the **current** step's definition emits one `onStateChange` so bindings refresh `currentStep`. See [Lazy Steps](./defining-wizards.md#lazy-steps).

`WizardState` also carries `isEntering: boolean` — `true` while the step a session starts on is being entered: after the machine was built, after `reset()` and after the reset that ends a `cancel()`, until that step's `onEnter` (and the load of a lazy initial step) has settled. Show a spinner for the first step with it. It is a flag, not a lock: nothing is refused while it is on. See [When the wizard is ready](./defining-wizards.md#when-the-wizard-is-ready).

### Reacting to data changes

`onDataChange` fires after any data mutation (`updateField`, `updateData`, or `setData`) that actually changes at least one top-level field, with the previous data, the next data, and the list of changed keys. It fires **after** `onStateChange`, and is **not** fired by `reset()`, `restore()`, or navigation. A no-op update (setting a field to its current value) fires nothing.

```typescript
const machine = new WizardMachine(definition, context, initialData, {
  onDataChange: (prev, next, changedFields) => {
    if (changedFields.includes("plan")) {
      // Recompute a dependent field when the plan changes.
      machine.updateField("price", PRICES[next.plan]);
    }
  },
});
```

A write from `onDataChange` is how a dependent field is kept, and each such write is a change of its own:

- **it is made at once.** `machine.snapshot.data` holds it when `updateField()` returns inside the listener, and `onStateChange` has fired for it;
- **it is announced in its turn.** The wizard tells `onDataChange`, the field watchers and the plugins of one change at a time, in the order the changes were made: the write you make from inside a listener is announced after the change you are answering has reached every watcher and plugin, and after `updateField()` has returned to you. A flag that you set around the write (`cascading = true; machine.updateField(…); cascading = false`) is therefore off again when your listener hears of its own write;
- **`prev` and `next` are the data before and after that one change**, also when the wizard has been written again meanwhile. `next` is the object the wizard committed for the change (for `updateData`, the object the updater returned), so a listener that has to know its own writes can remember that object and compare.

Everything a chain of dependent fields writes has been written and announced when the first `updateField()` returns. Listeners that answer every change with another one never settle; a write that would be the 101st link of a chain of writes, each made in response to the one before (from `onDataChange`, a watcher, a plugin or `onStateChange`), is not made, and the loop is reported through `onError`. Every write that is made is announced, and a listener may make any number of writes side by side in response to one change.

**An `updateData` updater should compute, and nothing else.** What it returns is the new data, whole, and the write is made when it returns. An updater that writes to the wizard itself (`machine.updateField()` from inside it) makes a write of its own, which is announced first; the updater's result, computed from the data it was handed, then replaces it, and that is announced as what it is: `prev` is the data with the inner write, and `changedFields` names every field that differs, the one the updater took back included. Return the field from the updater, or write it afterwards.

For a single field, `watchField` subscribes to just that key and returns an unsubscribe function (core-only; not exposed through the React/Vue hooks). A watcher is called once per change of its field, in the order of the changes, after `onDataChange` and before the plugins hear of the same change, so its last call always carries the value the data holds:

```typescript
const stop = machine.watchField("email", (newEmail, oldEmail) => {
  console.log(`email changed: ${oldEmail} → ${newEmail}`);
});
// later: stop();
```

## 10. Type Safety

The entire framework is generic over your data type `T`:

```typescript
// Define your data shape once
type SignupData = {
  name: string;
  email: string;
  plan: "basic" | "pro";
};

// TypeScript ensures data and validators match
const wizard: WizardDefinition<SignupData> = {
  id: "signup",
  steps: {
    personal: {
      validate: (data) => {
        // data is inferred as SignupData
        // TypeScript knows about data.name, data.email, data.plan
        return { valid: Boolean(data.name) };
      },
    },
  },
};
```

This prevents data mismatches and provides IDE autocomplete.

## 11. Navigation History Stack

WizardKit maintains a **navigation history stack** that tracks the actual path the user took through the wizard. This solves a fundamental problem with conditional transitions: when going backward, the wizard always returns to the step the user actually came from, regardless of how transitions are configured.

### The Problem

Consider a wizard where the `summary` step uses a resolver for its `previous` transition:

```typescript
summary: {
  previous: {
    type: "resolver",
    resolve: (data) => (data.needsInvoice ? "invoice" : "plan"),
  },
}
```

If the user navigated `personal → plan → invoice → summary`, then changed `needsInvoice` to `false`, pressing "Back" would take them to `plan` — skipping `invoice` even though they came from there.

### The Solution

The history stack records each step as you navigate forward. When `goPrevious()` is called, it pops the last step off the stack and navigates there directly, ignoring `previous` transitions entirely.

```typescript
const machine = new WizardMachine(definition, context, initialData, {
  onStateChange: (state) => console.log(state),
});

// Navigate forward: each step is pushed onto the history stack
await machine.goNext(); // history: ["personal", "plan"]
await machine.goNext(); // history: ["personal", "plan", "invoice"]

// Go back: pops from history, not from previous transition
await machine.goPrevious(); // history: ["personal", "plan"] — back to "plan"

// Check if history-based back navigation is possible
console.log(machine.snapshot.canGoBack); // true

// Access the full history stack
console.log(machine.history); // ["personal", "plan"]

// Clear history (useful for reset scenarios)
machine.clearHistory(); // history: ["plan"] (keeps current step)
```

### Key Behaviors

- **`goNext()`** pushes the current step onto the stack before navigating
- **`goPrevious()`** pops from the stack (history-first): it lands on the nearest earlier history entry whose `enabled` guard is currently true (disabled entries in between are popped too) and throws `WizardNavigationError` (reason `"disabled"`) if none is enabled. It falls back to the `previous` transition only when the history holds just the current step. `getPreviousStepId()` returns exactly the step `goPrevious()` would navigate to.
- **`goToStep(stepId)`** pushes the current step onto the stack
- **`clearHistory()`** resets the stack to just the current step, and the step statuses to their initial values (see [Step Status Tracking](#_12-step-status-tracking))
- **`canGoBack`** is `true` when the history stack has more than one entry

### In Your Framework

Every binding exposes the history stack:

<FwTabs />

<Fw name="react">

```ts
// React
const { navigation } = useWizard({ definition, initialData });

navigation.canGoBack; // boolean — can go back via history
navigation.stepHistory; // StepId[] — the full history stack
```

</Fw>

<Fw name="vue">

```ts
// Vue
const { navigation } = useWizard({ definition, initialData });

navigation.canGoBack.value; // boolean — can go back via history
navigation.stepHistory.value; // StepId[] — the full history stack
```

</Fw>

<Fw name="svelte">

```ts
// Svelte
const wizard = createWizardStore({ definition, initialData });

$wizard.canGoBack; // boolean — can go back via history
$wizard.stepHistory; // StepId[] — the full history stack
```

</Fw>

<Fw name="solid">

```ts
// Solid
const wizard = createWizard({ definition, initialData });

wizard.canGoBack; // boolean — can go back via history
wizard.stepHistory; // StepId[] — the full history stack
```

</Fw>

## 12. Step Status Tracking

WizardKit automatically tracks the **status** of every step throughout the wizard lifecycle. This powers navigation bars, progress indicators, and sidebar navigation without manual bookkeeping.

### Step Statuses

Each step has one of six possible statuses:

| Status      | Meaning                               |
| ----------- | ------------------------------------- |
| `pristine`  | Not yet visited                       |
| `active`    | Currently displayed                   |
| `visited`   | Was active, then user navigated away  |
| `completed` | Successfully submitted via `goNext()` |
| `error`     | Validation failed on `goNext()` / `goTo()` / `submit()` |
| `skipped`   | Disabled by its `enabled` guard (static `false`, or a function guard that returned false) |

### Automatic Transitions

Statuses update automatically as users navigate:

```
pristine ──(becomes currentStepId)──▶ active
active ──(goNext succeeds)──▶ completed
active ──(goNext / goTo / submit validation fails)──▶ error
error ──(validate() passes)──▶ active
active / error ──(goPrevious / goBack / goTo away)──▶ visited
completed ──(goPrevious / goBack / goTo away)──▶ completed (kept)
completed ──(navigated back to)──▶ completed (kept)
error / visited ──(navigated back to)──▶ active
* ──(guard enabled=false)──▶ skipped        (never the current step)
skipped ──(guard enabled=true)──▶ pristine
active ──(wizard completes)──▶ completed      (final step; progress is 100%)
error ──(validateAll({ updateStatuses: true }) finds the step valid or disabled)──▶ what its mark replaced
```

**When guards are re-evaluated.** Static `enabled: true/false` guards are applied
immediately, including on `updateData`/`setData`. Function (sync or async) `enabled`
guards are re-evaluated at **navigation time**: right after the initial step is entered
(on construction and after `reset()`, asynchronously), after every committed
`goNext` / `goPrevious` / `goTo`, folded into that navigation's single `onStateChange`
snapshot, and **when the wizard completes**, in the state change that announces the
completion (the answer that ends a wizard usually closes the steps after it). A data
change alone does not re-run them. For example, on a personal-account
path the `company` step (`enabled: (d) => d.accountType === "business"`) becomes
`skipped` — excluded from `progress.enabledSteps`; switching back to `"business"` and
navigating returns it to `pristine`.
A guard that throws during this refresh leaves that step's status unchanged, does not
fail the navigation or the completion, and is reported once via `onError` (phase
`"transition"`, after the plugins' `afterTransition`).

`clearHistory()` resets the statuses to these initial values as well: the current step
is `active`, a disabled step is `skipped`, every other step is `pristine`. A step whose
function guard had closed it stays `skipped` in the state change of the call, and the
function guards are then asked again with the current data, as after `reset()`.

**Progress on a completed wizard.** `progress.percentage` is `100` on a completed
wizard, however it was walked. The counts stay what the statuses say: a wizard that
ended early (a step with no next step), jumped over steps with `goTo()`, or left a step
with Back, completes with `completedSteps` below `enabledSteps`, and those steps keep
`pristine` / `visited`. The converse does not hold: before completion the percentage is
`completedSteps / enabledSteps`, which is 100 while the user is back on a step with
every enabled step completed. Use `isCompleted` to tell that the wizard is finished.

### Using Step Statuses

Access step statuses from the state:

```typescript
// Core
const machine = new WizardMachine(definition, context, initialData, {
  onStateChange: (state) => {
    console.log(state.stepStatuses);
    // { personal: "completed", plan: "active", review: "pristine" }
  },
});

// Query a single step
machine.getStepStatus("personal"); // "completed"

// Manual override (e.g., mark a step as needing review)
machine.setStepStatus("personal", "error");
```

### Building a Progress Bar

For a precomputed snapshot, read [`state.progress`](./api/core.md#wizardprogress)
(also exposed as `progress: WizardProgress` on `WizardState`). Step statuses
still make per-step indicators easy:

<FwTabs />

<Fw name="react">

```tsx
// React
const { state } = useWizard({ definition, initialData });
const { percentage, currentStepIndex, enabledSteps } = state.progress;

function StepIndicator({ stepId }: { stepId: string }) {
  const status = state.stepStatuses[stepId];

  return (
    <div className={`step step-${status}`}>
      {status === "completed" && <CheckIcon />}
      {status === "error" && <AlertIcon />}
      {status === "active" && <CurrentIcon />}
    </div>
  );
}
```

</Fw>

<Fw name="vue">

```vue
<script setup lang="ts">
const { state } = useWizard({ definition, initialData });
// state.progress.value → { percentage, currentStepIndex, enabledSteps, ... }
</script>

<template>
  <div
    v-for="(status, stepId) in state.stepStatuses.value"
    :key="stepId"
    :class="`step step-${status}`"
  >
    <CheckIcon v-if="status === 'completed'" />
    <AlertIcon v-else-if="status === 'error'" />
    <CurrentIcon v-else-if="status === 'active'" />
  </div>
</template>
```

</Fw>

<Fw name="svelte">

```svelte
<script lang="ts">
  const wizard = createWizardStore({ definition, initialData });
  // $wizard.progress → { percentage, currentStepIndex, enabledSteps, ... }
</script>

{#each Object.entries($wizard.stepStatuses) as [stepId, status] (stepId)}
  <div class={`step step-${status}`}>
    {#if status === "completed"}<CheckIcon />
    {:else if status === "error"}<AlertIcon />
    {:else if status === "active"}<CurrentIcon />{/if}
  </div>
{/each}
```

</Fw>

<Fw name="solid">

```tsx
// Solid
const wizard = createWizard({ definition, initialData });
// wizard.progress → { percentage, currentStepIndex, enabledSteps, ... }

function StepIndicator(props: { stepId: string }) {
  const status = () => wizard.stepStatuses[props.stepId];

  return (
    <div class={`step step-${status()}`}>
      <Switch>
        <Match when={status() === "completed"}><CheckIcon /></Match>
        <Match when={status() === "error"}><AlertIcon /></Match>
        <Match when={status() === "active"}><CurrentIcon /></Match>
      </Switch>
    </div>
  );
}
```

</Fw>

## Putting It Together

Here's how these concepts work together:

```typescript
import { createWizard } from "@wizardkit/core";

type OnboardingData = {
  name: string;
  companySize: "small" | "medium" | "large";
  wantsTraining: boolean;
};

const wizard = createWizard<OnboardingData>("onboarding")
  .initialStep("name")

  // Step 1: Get user name (static next)
  .step("name", (s) =>
    s.title("What's your name?").required("name").next("company"),
  )

  // Step 2: Get company size (conditional next)
  .step("company", (s) =>
    s
      .title("Company Size")
      .required("companySize")
      .nextWhen([
        { when: (d) => d.wantsTraining, to: "training" },
        { when: () => true, to: "summary" },
      ]),
  )

  // Step 3: Training (conditionally shown, resolver previous)
  .step("training", (s) =>
    s
      .title("Choose Training")
      .enabled((d) => d.wantsTraining)
      .previous({
        type: "resolver",
        resolve: (d) => (d.wantsTraining ? "company" : null),
      })
      .next("summary"),
  )

  // Step 4: Summary (async submit)
  .step("summary", (s) =>
    s.title("Review").onSubmit(async (data, ctx) => {
      await ctx.api.submitOnboarding(data);
    }),
  )

  .onComplete(async (data, ctx) => {
    await ctx.router.navigate("/dashboard");
  })

  .build();
```

This wizard demonstrates:

- **Static transitions** (name → company)
- **Conditional transitions** (company → training or summary based on `wantsTraining`)
- **Step guards** (training step only shows if `wantsTraining`)
- **Resolver transitions** (previous goes back to company if wantsTraining)
- **Async operations** (onSubmit sends data, onComplete redirects)
- **Type safety** (all steps know about OnboardingData fields)

For complete wizards that combine these concepts, see the [Examples](/examples/). Each scenario there has a table of its steps and transitions next to its definition, and the [feature index](/examples/#find-an-example-by-feature) says which scenario shows which part of the API.
