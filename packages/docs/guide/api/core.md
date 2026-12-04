---
title: Core API
description: API reference for the @wizardkit/core package
---

# Core Package (`@wizardkit/core`)

## Base Types

### WizardDefinition

Complete wizard configuration.

```ts
interface WizardDefinition<T> {
  id: string;
  initialStepId: StepId;
  steps: Record<StepId, WizardStepDefinition<T>>;
  /**
   * Awaited BEFORE `isCompleted` is committed (it observes `isCompleted: false`).
   * Calling it is the point of no return of a submit: it is handed the payload
   * that was validated (with the patch of `onSubmit`), captured before the
   * call, and once it resolves the wizard IS completed, whatever was written
   * to the data while it worked. A throw leaves `isCompleted: false` and
   * rejects `submit()`/`goNext()`, so the user can retry. A
   * reset()/cancel()/restore()/destroy() while it runs supersedes the
   * completion (no `onComplete` event, no plugin `onComplete`).
   *
   * Once it resolves: `isCompleted: true` and the final step's "completed"
   * status are committed in one write → `onStateChange` → every plugin's
   * `onComplete` (invoked synchronously, registration order) →
   * `events.onComplete`, both with the same payload. Plugins therefore see
   * completion before app code can tear the wizard down from
   * `events.onComplete`. A listener that resets or destroys earlier (in that
   * `onStateChange`) is the last one told.
   */
  onComplete?: CompleteHandler<T>;
  /** Invoked by `cancel()` before the machine is reset. */
  onCancel?: CompleteHandler<T>;
}
```

**Example:**

```ts
const definition: WizardDefinition<MyData> = {
  id: "my-wizard",
  initialStepId: "step1",
  steps: {
    /* ... */
  },
  onComplete: async (data, ctx) => {
    /* ... */
  },
  onCancel: async (data, ctx) => {
    /* cleanup drafts, analytics, etc. */
  },
};
```

### WizardStepDefinition

Configuration for a single step.

```ts
interface WizardStepDefinition<T> {
  id: StepId;
  previous?: StepTransition<T>;
  next?: StepTransition<T>;
  enabled?: boolean | StepGuard<T>;
  validate?: Validator<T>;
  onEnter?: LifecycleHook<T>;
  onLeave?: LifecycleHook<T>;
  onSubmit?: SubmitHandler<T>;
  meta?: StepMeta;
  /** WIZ-013: lazily loaded implementation (validate / onEnter / onLeave / onSubmit). */
  load?: StepLoader<T>;
}
```

### `StepLoader<T>` and `LazyStepImplementation<T>`

WIZ-013. The skeleton of a step (`id`, `next`, `previous`, `enabled`, `meta`) stays eager; only the four hooks below can be loaded lazily.

```ts
type LazyStepImplementation<T> = Pick<
  WizardStepDefinition<T>,
  "validate" | "onEnter" | "onLeave" | "onSubmit"
>;

type StepLoader<T> = () => Promise<
  LazyStepImplementation<T> | { default: LazyStepImplementation<T> }
>;
```

- The loader may resolve to the implementation or to a module namespace; an object `default` export wins over named exports.
- Every loaded hook must be a function — a non-function `validate` / `onEnter` / `onLeave` / `onSubmit` is a load error (`WizardStepLoadError`, `TypeError` cause).
- A hook defined on both the skeleton and the loaded implementation is **composed**, not replaced: `validate` becomes `combineValidators(skeleton, loaded)` (both must pass, errors merged); `onEnter` / `onLeave` / `onSubmit` run the skeleton's hook first, then the loaded one (both `onSubmit`s are handed the same data, and the [patches](#submithandler) they return are applied as one write, the loaded fields last). A hook only one side defines is used as-is (a loaded key that is `undefined` keeps the skeleton's hook), so `.required("x").lazy(...)` keeps its required check. The merged definition does not keep `load`.
- A successful load is cached for the lifetime of the machine; a failed load is not cached and is retried by the next attempt.

See [Lazy Steps](../defining-wizards.md#lazy-steps) for when loads happen.

**Example:**

```ts
const step: WizardStepDefinition<MyData> = {
  id: "personal",
  meta: { title: "Personal Info" },
  validate: (data) => ({
    valid: Boolean(data.name),
    errors: data.name ? undefined : { name: "Required" },
  }),
  next: { type: "static", to: "contact" },
};
```

### WizardState

Current snapshot of wizard state.

```ts
interface WizardState<T> {
  currentStepId: StepId;
  data: T;
  isValid: boolean;
  isCompleted: boolean;
  canGoBack: boolean; // true when history stack has > 1 entry; false on a completed wizard
  validationErrors?: Record<string, string>;
  stepStatuses: Record<StepId, StepStatus>; // Status of every step
  progress: WizardProgress; // Computed progress snapshot
  isLoadingStep: boolean; // true while a lazy step's implementation loads (WIZ-013)
  isEntering: boolean; // true while the step a session starts on is entered (after construction, reset, cancel)
}
```

### WizardSerializedState

Plain JSON-safe runtime state returned by `machine.serialize()` and accepted by
`machine.restore(state)`.

```ts
interface WizardSerializedState<T> {
  version: 1;
  currentStepId: StepId;
  data: T;
  isValid: boolean;
  isCompleted: boolean;
  validationErrors?: Record<string, string>;
  stepStatuses: Record<StepId, StepStatus>;
  visitedSteps: StepId[];
  history: StepId[];
}
```

`progress` is not stored because it is derived from `stepStatuses` and the
current wizard definition.

### WizardProgress

Derived progress information, recomputed on every `onStateChange`.

```ts
interface WizardProgress {
  totalSteps: number; // all steps in the definition
  enabledSteps: number; // steps not currently skipped (function guards refreshed at navigation time)
  completedSteps: number; // enabled steps with status "completed"
  currentStepIndex: number; // 0-based index among enabled steps (-1 if current step is skipped)
  enabledStepIds: StepId[]; // ordered list of enabled step ids
  percentage: number; // 0–100: completedSteps / enabledSteps * 100, rounded; 100 on a completed wizard
  isFirstStep: boolean; // currentStepId === definition.initialStepId
  isLastStep: boolean; // no next step, as far as it can be told without waiting
}
```

**On a completed wizard** (`isCompleted: true`):

| Field | Meaning |
| --- | --- |
| `percentage` | `100`, whatever the counts say. A wizard can complete without every enabled step being `"completed"`: it ended early on a step with no next step, a `goTo()` jumped over steps, or a step was left with Back or a jump. |
| `completedSteps` | The enabled steps whose status is `"completed"`: the steps left with `goNext()` and the step the wizard completed on. Not raised to `enabledSteps`. |
| `enabledStepIds`, `enabledSteps` | The steps that are not `"skipped"`. Completing asks the function `enabled` guards about the final data, in the state change that announces the completion, so a step the last answers close is not among them. |
| `currentStepIndex` | The index of the step the wizard completed on, among the enabled steps. |
| `totalSteps`, `isFirstStep`, `isLastStep` | As before completion. |

Before completion `percentage` is `completedSteps / enabledSteps` (`0` when no step is enabled). It can be `100` on a wizard that is not finished: every enabled step is `"completed"` while the user is back on one of them. `isCompleted` says that the wizard is finished; `percentage === 100` does not.

**`isLastStep` and what computing it calls.** `isLastStep` is `true` only when the way forward from the current step ends, as far as that can be told synchronously: it is `false` when the `next` transition or the guard of the step it leads to returns a promise or fails (use `await getNextStepId()` for the answer). To find out, the machine calls that transition and that guard itself when the snapshot is read:

- **once for a step and the data object it holds**. A later read, and a state change that touched neither (a validation verdict, a step status, the completion), calls nothing again;
- **a failure is reported, once**. A callback that throws, and a promise that rejects, go to `onError` (plugins: phase `"transition"`) a moment after the read, once for that step and data, and never surface as an unhandled rejection. A rejection that arrives when the wizard has left that state (another step, other data, `reset()` / `cancel()` / `restore()` / `destroy()`) is dropped;
- the navigation that needs the answer asks again and reports its own failure (`goNext()` rejects).

A binding's navigation slice asks separately, in the background, and reports what fails there through the same `onError`.

### `ValidationResult`

Result of validation.

```ts
interface ValidationResult {
  valid: boolean;
  errors?: Record<string, string>;
}
```

### `ValidationSummary`

Aggregate result of validating every enabled step (returned by `validateAll`).

```ts
interface ValidationSummary {
  valid: boolean;                    // true iff all validated steps are valid
  steps: StepValidationSummary[];    // one entry per validated (enabled) step
  firstInvalidStepId: StepId | null; // first invalid step in definition order
  invalidStepIds: StepId[];          // all invalid step ids, in definition order
}
```

### `StepValidationSummary`

Per-step entry inside a `ValidationSummary`.

```ts
interface StepValidationSummary {
  stepId: StepId;
  valid: boolean;
  errors?: Record<string, string>;
}
```

### `WizardContext`

Context passed to validators, hooks, and transitions. Extensible.

```ts
interface WizardContext {
  debug?: boolean;
  signal?: AbortSignal;
  [key: string]: unknown;
}
```

### `StepMeta`

Metadata for step display.

```ts
interface StepMeta {
  [key: string]: unknown;
}
```

### SyncOrAsync

Type alias for sync or async operations.

```ts
type SyncOrAsync<T> = T | Promise<T>;
```

---

## Validator Types

### Validator

Function that validates step data.

```ts
type Validator<T> = (
  data: T,
  ctx: WizardContext,
) => SyncOrAsync<ValidationResult>;
```

### Validator Utilities

#### `combineValidators(...validators)`

Combine multiple validators (all must pass). They run side by side, and the errors of the ones that fail are merged.

```ts
const combined = combineValidators(
  requiredFields("name", "email"),
  createValidator((data) => data.age >= 18, "Must be 18+", "age"),
);
```

**Several messages under one key are all kept.** When two validators report an error under the same key — two form-level rules made with `createValidator(predicate, message)`, which both use `"general"`, or two rules of one field — the key holds both messages, joined with `"; "` in the order of the validators (not the order they answered in). A message that is already there for that key is not repeated.

```ts
const rules = combineValidators(
  createValidator((d) => d.rating !== null || d.comment !== "", "Give a rating or write a comment"),
  createValidator((d) => d.severity !== "blocker" || d.wantsReply, "Allow a reply for a blocker"),
);
// both broken:
// { valid: false, errors: { general: "Give a rating or write a comment; Allow a reply for a blocker" } }
```

#### `requiredFields(...fields, options?)`

Create validator for required fields.

```ts
const validator = requiredFields("name", "email");
```

**Options:**

```ts
interface RequiredFieldsOptions<T> {
  /** Custom error messages per field */
  messages?: Partial<Record<keyof T, string>>;
  /** Default message template. Use {field} as placeholder; every occurrence is replaced */
  defaultMessage?: string;
}
```

**Example:**

```ts
// Default messages
requiredFields("name", "email");

// Custom messages per field
requiredFields("name", "email", {
  messages: {
    name: "Your name is required",
    email: "Email address is required",
  },
});

// Custom default message template: every {field} is replaced
requiredFields("name", "email", {
  defaultMessage: "{field} cannot be empty. Enter your {field}.",
});
```

#### `createValidator(predicate, errorMsg, fieldName?)`

Create a simple predicate-based validator.

```ts
const emailValidator = createValidator(
  (data) => data.email?.includes("@"),
  "Invalid email format",
  "email",
);
```

#### `alwaysValid`

Validator that always passes.

```ts
const step = {
  validate: alwaysValid,
};
```

#### `createStandardSchemaValidator(schema, options?)`

Wrap Standard Schema validators (Zod, Valibot, ArkType, etc.).

```ts
import { createStandardSchemaValidator } from "@wizardkit/core";

const validator = createStandardSchemaValidator(mySchema);
```

**Where an issue goes.**

- **By default under the first segment of its path.** An issue of `email` goes under `"email"`; an issue inside a nested object (`address.city`, `address.postalCode`) goes under the top-level property, `"address"`. The default understands both kinds of path segment: a property key (Zod) and an object `{ key }` (Valibot).
- **An issue without a path** (a refinement of the whole object) goes under `"general"`.
- **Several issues under one key are all kept**: their messages are joined with `"; "`, in the order the schema reported them. Two broken rules of one field, two properties of one nested object and two form-level refinements each give one message that names both. A message that is already there for the key is not repeated.
- **`mapIssueToField`** replaces the default for every issue. Whatever it returns is the key; when it returns `undefined` (or `""`), the issue goes under `"general"` — it does not fall back to the default.

```ts
import type { StandardSchemaV1 } from "@standard-schema/spec";

// A path segment is a property key (Zod) or an object { key } (Valibot):
// normalise it before you use it.
const segmentKey = (segment: PropertyKey | StandardSchemaV1.PathSegment) =>
  String(typeof segment === "object" ? segment.key : segment);

// Nested issues under their dotted path: "address.city", "address.postalCode".
// An issue without a path gives "" and goes under "general".
const custom = createStandardSchemaValidator(mySchema, {
  mapIssueToField: (issue) => issue.path?.map(segmentKey).join("."),
  formatMessage: (issue) => `⚠ ${issue.message}`,
});
```

**Options:**

```ts
interface StandardSchemaValidatorOptions {
  /** The key an issue is filed under; undefined or "" → "general". Default: the first path segment. */
  mapIssueToField?: (issue: StandardSchemaV1.Issue) => string | undefined;
  /** The message of an issue. Default: issue.message, or "Invalid value". */
  formatMessage?: (issue: StandardSchemaV1.Issue) => string;
}
```

---

## Transition Types

### StepTransition

Union of transition types.

```ts
type StepTransition<T> =
  | StaticTransition
  | ConditionalTransition<T>
  | ResolverTransition<T>
  | null;
```

### `StaticTransition`

Direct transition to a step.

```ts
interface StaticTransition {
  type: "static";
  to: StepId;
}
```

**Example:**

```ts
next: { type: "static", to: "contact-info" }
```

### ConditionalTransition

Branch based on conditions.

```ts
interface ConditionalTransition<T> {
  type: "conditional";
  branches: ConditionalBranch<T>[];
}

interface ConditionalBranch<T> {
  when: StepGuard<T>;
  to: StepId;
}
```

### ResolverTransition

Dynamic resolution via async function.

### StepGuard

Predicate for step availability.

```ts
type StepGuard&lt;T&gt; = (data: T, ctx: WizardContext) => SyncOrAsync&lt;boolean&gt;;
```

---

## Transition Utilities

### `resolveTransition(transition, data, ctx, shouldStop?)`

Resolve a transition to a step ID.

```ts
const nextStepId = await resolveTransition(step.next, data, context);
```

`shouldStop` is optional, for a caller that may lose interest while a branch of a conditional transition is answering (its wizard was reset or destroyed): it is asked after every branch, and once it says yes no further branch is asked and the result is `null`. The caller checks the same thing before it uses the result.

```ts
let cancelled = false;
const nextStepId = await resolveTransition(step.next, data, context, () => cancelled);
if (!cancelled) {
  // use nextStepId
}
```

### `evaluateGuard(guard, data, ctx)`

Evaluate a guard (handles boolean or function).

```ts
const isEnabled = await evaluateGuard(step.enabled, data, context);
```

### `andGuards(...guards)`

Combine guards with AND logic. The guards are asked in order; the first that says no decides and the rest is not asked.

The result is **as synchronous as its parts**, and the same holds for `orGuards` and `notGuard`: it returns a boolean while every guard it asks returns one, and a promise from the first guard on that returns a promise. Built from plain functions it keeps the graph synchronous (`progress.isLastStep` can decide), and a guard that throws inside it throws; behind an asynchronous guard it rejects. Its type is `StepGuard<T>` (`boolean | Promise<boolean>`): `await` it, or use `evaluateGuard()`, when you call it yourself.

```ts
const isPremium = (d) => d.plan === "premium";
const hasAccess = (d) => d.accessLevel >= 2;

enabled: andGuards(isPremium, hasAccess);
```

### `orGuards(...guards)`

Combine guards with OR logic. The guards are asked in order; the first that says yes decides. Synchronous while its parts are, see [`andGuards`](#andguards-guards).

```ts
const isPremium = (d) => d.plan === "premium";
const isAdmin = (d) => d.role === "admin";

enabled: orGuards(isPremium, isAdmin);
```

### `notGuard(guard)`

Negate a guard. Synchronous when the guard is, see [`andGuards`](#andguards-guards).

```ts
const isBeta = (d) => d.beta === true;

enabled: notGuard(isBeta); // Only show if NOT beta
```

---

## WizardMachine

The state machine that orchestrates the wizard.

```ts
class WizardMachine<T> {
  // State accessors
  snapshot: WizardState<T>; // getter
  visited: StepId[]; // getter
  history: StepId[]; // getter
  /**
   * True while a navigation, a submit() or a cancel() owns the wizard: another
   * navigation or submit is refused with reason "busy". reset(), restore() and
   * destroy() free the wizard at once; cancel() holds it until its handlers
   * have answered.
   */
  isBusy: boolean; // getter
  /** True after destroy(). Terminal. */
  isDestroyed: boolean; // getter
  currentStep: WizardStepDefinition<T>; // getter

  // Lazy steps (WIZ-013)
  /**
   * Starts (or joins) loading a lazy step's implementation without navigating.
   * Never sets isLoadingStep and never reports through onError — the caller owns
   * the returned promise (add `.catch(() => {})` for fire-and-forget; bindings'
   * `actions.preloadStep` already never rejects). Rejects with
   * WizardNavigationError (reason "not-found") for an unknown id and with
   * WizardStepLoadError when the load fails. Resolves immediately for a step
   * without `load` or one that is already loaded.
   *
   * When the loaded step is the CURRENT step, emits one onStateChange so bindings
   * pick up the new `currentStep` definition (skipped while a foreground load of
   * that step is in flight, and after destroy()).
   */
  preloadStep(stepId: StepId): Promise<void>;

  // Persistence
  /**
   * A state to resume from. While the onEnter of a navigation's target is
   * pending, the step the move started from (what a rollback would leave),
   * with the data as it is now.
   */
  serialize(): WizardSerializedState<T>;
  /**
   * Puts the state back as serialized, validation state included (no validator
   * runs; one onStateChange; serialize() afterwards returns it). Then tells every
   * initialised plugin (onRestore). Like reset(), supersedes in-flight
   * transitions, a pending cancel() and a pending initial-step onEnter, and frees
   * the wizard at once.
   */
  restore(state: WizardSerializedState<T>): void;

  // Data operations
  /**
   * An in-place updater that returns the same object is committed as a shallow copy (new reference).
   * An updater that ends the session before it returns (reset / restore / cancel / destroy) writes nothing.
   * The write is made when the updater returns, and what it returns is the new data, whole. A write
   * the updater makes itself (updateField() from inside it) is announced first and then replaced by
   * the updater's result, which is announced against it: changedFields names the fields it takes back.
   */
  updateData(updater: (data: T) => T): void;
  setData(data: T): void;
  /** Update one top-level field. Object.is no-op guard. Fires onDataChange with changedFields=[field]. (WIZ-010) */
  updateField<K extends keyof T>(field: K, value: T[K]): void;
  /**
   * Subscribe to one field. Returns an unsubscribe function. (WIZ-010)
   * Called once per change of the field, in the order the changes were made, with the value
   * after and before that change: after onDataChange, before the plugins.
   * destroy() drops every watcher; on a destroyed wizard nothing is registered.
   */
  watchField<K extends keyof T>(field: K, callback: (newValue: T[K], oldValue: T[K]) => void): () => void;

  // Validation & submission
  /**
   * Validates the current step and writes the verdict (isValid,
   * validationErrors). A passing result also clears an "error" status on the
   * current step: it becomes "active", or, for a mark of
   * validateAll({ updateStatuses: true }), the status that mark replaced.
   * A validator that throws is reported to onError and resolves,
   * and writes, { valid: false, errors: { general: "Validation error occurred" } }.
   * Takes no lock. Its answer is written only while it is the latest
   * validation of the step the wizard is on: after a newer validation started,
   * or after the wizard moved, the call resolves what its validator answered
   * and nothing is written. (The validation a navigation or a submit runs
   * for itself is the exception: see "Validation and outdated operations".)
   * Superseded by reset() / cancel() / restore() / destroy(), also from a
   * listener of its own verdict, it resolves { valid: false, errors: {
   * general: "Validation error occurred" } } whatever its validator answers.
   */
  validate(): Promise<ValidationResult>;
  /**
   * Validates ALL enabled steps without navigating (a dry run by default).
   * With updateStatuses: true every invalid step is marked "error", and a
   * mark an earlier such call put on a step that is valid now, or disabled
   * now, is taken off again. See "The marks of validateAll" below.
   * A step whose validator throws, or whose enabled guard throws or rejects,
   * is invalid with the message under errors._error; nothing
   * reaches onError and the call still resolves its summary. It rejects only
   * when the context's signal was already aborted.
   * A run that reset() / cancel() / restore() / destroy() supersedes stops
   * (no further guard, load or validator) and resolves
   * { valid: false, steps: [], firstInvalidStepId: null, invalidStepIds: [] }.
   */
  validateAll(options?: { updateStatuses?: boolean }): Promise<ValidationSummary>;
  /** Resolves false when the session ends while it works; the transition is then not asked. */
  canSubmit(): Promise<boolean>;
  /**
   * A validation failure marks the current step "error". Decided on the data
   * its validator was given: dropped (the promise resolves "outdated",
   * nothing further runs, the wizard is not completed) when the data changes
   * before definition.onComplete is called. Once that handler has been
   * called, the wizard is completed when it answers, whatever was written
   * meanwhile. Resolves the NavigationOutcome, see "What a navigation
   * resolves" below, and "Validation and outdated operations".
   */
  submit(): Promise<NavigationOutcome>;

  // Navigation
  /**
   * Validates, runs onSubmit (and applies the patch it returns), resolves the
   * next step, asks the plugins, runs onLeave and moves (or completes the
   * wizard when there is no next step). A validation failure marks the
   * current step "error". Decided on the data its validator was given:
   * dropped (the promise resolves "outdated", nothing further runs, the
   * wizard stays) when the data changes before the step has been left. A
   * request of it that fails after the data changed is dropped with it,
   * unreported. A target whose onEnter fails is taken back: the wizard is
   * on the step it left and the promise rejects (see "A target that fails
   * to enter" below).
   */
  goNext(): Promise<NavigationOutcome>;
  /**
   * History-first: goes to the nearest earlier history entry whose `enabled`
   * guard is true (throws reason "disabled" if none); falls back to the
   * `previous` transition only when history holds just the current step.
   * Rejects with "Wizard is already completed" on a completed wizard, like
   * every other move.
   */
  goPrevious(): Promise<NavigationOutcome>;
  /** @deprecated Use goPrevious() instead */
  goBack(steps?: number): Promise<NavigationOutcome>;
  /**
   * A validation failure (unless skipValidation) marks the current step
   * "error". With validation it is dropped like goNext() when the data
   * changes before the step has been left; with skipValidation nothing is
   * validated and a change drops nothing.
   */
  goTo(stepId: StepId, options?: GoToOptions): Promise<NavigationOutcome>;
  /** @deprecated Use goTo(stepId) instead */
  goToStep(stepId: StepId): Promise<NavigationOutcome>;
  /**
   * Clears the history to the current step and resets the step statuses to
   * their initial values: "active" for the current step, "skipped" for a
   * disabled step, "pristine" otherwise. A step whose function guard had
   * closed it stays "skipped" in the one state change of the call; the
   * function guards are then asked again with the current data, as after
   * reset(), and a second state change follows only if an answer differs.
   */
  clearHistory(): void;

  // Reset / Cancel
  /**
   * Starts over. Whatever was in flight (a navigation, a submit(), a
   * validate(), a cancel()) is superseded: it stops at its next step, its
   * promise resolves, a late error of it is not reported, and the wizard is
   * free at once.
   */
  reset(data?: T): void;
  /**
   * Awaits definition.onCancel, then events.onCancel, then resets. Owns the
   * wizard meanwhile: isBusy is true and navigation and submit() are refused
   * as busy. A second cancel() while one is pending joins it (same promise,
   * the handlers run once). A reset() or restore() while it is pending
   * supersedes it: it does not reset again and its promise resolves. Rejects
   * when definition.onCancel throws, after it has reset; a failing
   * events.onCancel is reported (phase "lifecycle") and the cancel resolves. A cancel() that one of its own
   * handlers makes while it is being called (before its first await) resolves
   * at once and does nothing; after an await it would wait for itself.
   */
  cancel(): Promise<void>;

  // Step Status
  getStepStatus(stepId: StepId): StepStatus;
  /** A status set here is yours: validateAll() never takes an "error" off that was set with it. */
  setStepStatus(stepId: StepId, status: StepStatus): void;

  // Query. These four call your guards and transition resolvers, each about
  // the one data object the wizard holds when the call is made. On a
  // destroyed wizard they call nothing and answer "none" (see below).
  getNextStepId(): Promise<StepId | null>;
  /** Exactly the step goPrevious() would navigate to (history-first, guard-aware); null if none. */
  getPreviousStepId(): Promise<StepId | null>;
  canNavigateToStep(stepId: StepId): Promise<boolean>;
  getAvailableSteps(): Promise<StepId[]>; // Note: async

  // Plugin registration (WIZ-007)
  /**
   * Chainable. Registers every plugin, then initialises them in order (as
   * the constructor does). Throws WizardConfigurationError, registering
   * none, on a duplicate name. A plugin object that is still attached to
   * another wizard is taken over: that wizard calls its destroy() (several
   * in its own reverse registration order) and goes on without it. A plugin
   * registered elsewhere from inside such a destroy() stays there.
   */
  use(plugin: WizardPlugin<T>, ...more: WizardPlugin<T>[]): this;
  /**
   * Calls the plugin's destroy() and removes it. No-op if absent. destroy()
   * has been called when this returns; the promise waits for what it returned.
   */
  removePlugin(name: string): Promise<void>;
  /**
   * Destroys the wizard and runs every plugin's destroy() in reverse
   * registration order. Terminal, and effective from the call on: operations
   * in flight stop at their next step, and every later call is refused (see
   * "After destroy()" below). Every plugin's destroy() has been called when
   * this returns; the promise waits for what they returned.
   */
  destroy(): Promise<void>;
}
```

### After `destroy()`

`destroy()` ends the wizard, not only its plugins.

- **Operations in flight** (a navigation, `submit()`, `validate()`, `validateAll()`, `canSubmit()`, `cancel()`, the entry of the first step) stop where they are waiting: no further hook, validator, guard or resolver, no `onComplete`, no event, no `onError`. Their promises resolve. A request a hook has already sent is not taken back. The same holds when the `destroy()` is called from a listener the wizard is calling: nothing is committed after it and no further recipient is told.
- **`goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep`, `submit`, `cancel`** reject with [`WizardDestroyedError`](#wizarddestroyederror). No user code runs and `onError` is not called.
- **`validate()`, `validateAll()`** run no validator and answer "not valid": `validate()` resolves `{ valid: false, errors: { general: "Validation error occurred" } }`, `validateAll()` resolves `{ valid: false, steps: [], firstInvalidStepId: null, invalidStepIds: [] }`.
- **`updateData`, `updateField`, `setData`, `reset`, `restore`, `setStepStatus`, `clearHistory`** do nothing and do not throw. An updater that destroys the wizard itself writes nothing.
- **`canSubmit()`** resolves `false`; **`preloadStep()`** resolves without loading. **`watchField()`**: `destroy()` drops every watcher, and a call afterwards registers nothing and returns an unsubscribe function that does nothing.
- **The frozen state keeps answering**, with the state the wizard was destroyed in and without calling any code of the application: `snapshot`, `currentStep`, `serialize()`, `getStepStatus()`, `visited`, `history`. `isBusy` is `false`. A lazy step whose load answers after the destroy is not installed, so `currentStep` stays the object it was. `snapshot.progress.isLastStep` is what the wizard last found out for that step and data, and `false` when nobody had read the snapshot since the last change: a destroyed wizard does not call the transition and the guard to find out.
- **The questions that are answered by calling the application's guards and transition resolvers** are answered "none" without calling them: `getNextStepId()` and `getPreviousStepId()` resolve `null`, `getAvailableSteps()` resolves `[]`, `canNavigateToStep()` resolves `false`. One that is in flight when the wizard is destroyed asks no further guard and resolves the same. (Until 2.0 these ran user code on a destroyed wizard.)

See [Reset, cancel and destroy while the wizard is working](../defining-wizards.md#reset-cancel-and-destroy-while-the-wizard-is-working).

### The marks of `validateAll`

`validateAll({ updateStatuses: true })` writes the statuses in one state change (none when there is nothing to mark and nothing to take off) and never writes `isValid` or `validationErrors`:

- **every invalid step is marked `"error"`**, and the status the mark replaces is remembered;
- **a mark of an earlier run is taken off** when this run finds the step valid, or does not validate it because its `enabled` guard says no. The step gets back the status the mark replaced: `"completed"` (the progress returns with it), `"visited"`, `"pristine"`, and for the current step `"active"` or `"completed"`. Where the run knows what the guard says now, it applies it as a navigation would: a step that is disabled is `"skipped"` (never the current step), and a step whose mark replaced `"skipped"` and that is enabled is `"pristine"`;
- **only its own marks.** An `"error"` from a refused `goNext()` / `goTo()` / `submit()`, from `setStepStatus()`, or from a `restore()`d state stays. A mark stops being `validateAll`'s as soon as anything else writes the status of the step (the wizard enters or leaves it, a guard refresh skips it, `setStepStatus()`), and `reset()`, `restore()` and `clearHistory()` forget the marks;
- `validate()` on the current step takes a mark of `validateAll` off the same way, giving the step back what it had;
- a run that `reset()` / `cancel()` / `restore()` / `destroy()` superseded writes nothing, calls no further guard or validator and resolves the summary of a destroyed wizard (`valid: false`, no steps).

### Validation and outdated operations

- **The validation state** (`isValid`, `validationErrors`) is written by the latest `validate()` of the step the wizard is on: not by a `validate()` that a newer validation overtook, and not by one whose step was left meanwhile. Such a call still resolves what its validator answered; no `onValidation` fires.
- **The validation of a navigation or a submit is the exception.** The verdict `goNext()`, `goTo()` or `submit()` acts on is written whenever the data is still what it validated, also when a `validate()` that was started after it answered first: a refused move always shows why it was refused. An older "invalid" of a `goNext()` therefore replaces a newer "valid" of a `validate()` about the same data (the step is marked `"error"`, the call rejects). A `validate()` that is still pending then, and was started last, writes when it answers.
- **A superseded `validate()`** (`reset()`, `cancel()`, `restore()`, `destroy()` while it waited) resolves `{ valid: false, errors: { general: "Validation error occurred" } }`, whatever its validator answers, and writes and reports nothing.
- **A validator that throws** is reported to `onError` (phase `"validation"`) once, and the verdict `{ valid: false, errors: { general: "Validation error occurred" } }` is what `validate()` resolves, what the state holds and what the `WizardValidationError` of a refused `goNext()` / `goTo()` / `submit()` carries. `validate()` on a lazy step whose load fails does the same with `{ general: "Failed to load step" }`.
- **`goNext()`, `goTo()` (without `skipValidation`) and `submit()` are decided on the data their validator was given.** When the data changes (an `updateField` / `updateData` / `setData` that changes a top-level field) after the validator was called and before the operation is committed (the step has been left, or `definition.onComplete` has been called), the operation is dropped at its next step: no `onSubmit`, no further `beforeTransition`, no `onLeave`, no `onComplete` and none of their events; the wizard stays where it is; nothing is reported; the promise resolves `"outdated"`. The wizard notices the change when the code it was waiting for returns: a change does not interrupt a hook and does not free the wizard before that. The same call made again starts from the validator. `goPrevious()`, `goBack()` and `goTo()` with `skipValidation` are never dropped for a data change.
- **A request that fails after the data changed** (a rejected `onSubmit` or `onLeave`, a plugin or a resolver that throws, a lazy target that fails to load) belongs to an operation that is dropped anyway: the promise resolves and `onError` hears nothing. After the commit there is no such thing: an `onEnter` of the target that fails (the move is then taken back), and a completion handler that fails, are reported whatever was written meanwhile.
- **The patch of `onSubmit`** ([`SubmitHandler`](#submithandler)) is the operation's own write: applied only when the data is still what was validated, announced like any write, not validated again, and not a change that drops the operation. Every other write before the step has been left drops it, whoever makes it: a validator, a guard, a resolver, `beforeTransition`, `onLeave`, `onSubmit` itself through `updateField()`, or a listener of `onValidation`, `onSubmit`, `onStepLeave` or `onStateChange`.
- **The completion boundary.** `definition.onComplete`, the plugins' `onComplete` and the `onComplete` event are handed the payload that was validated, captured before the handler is called. Once the handler has answered the wizard is completed, also when the data was written while it worked; such a write stays in `snapshot.data`.
- **A listener that ends the session** (`reset()` / `restore()` / `cancel()` / `destroy()` from an event, a watcher, an updater or the synchronous part of a hook or a plugin) is obeyed on the line after its call: the operation commits nothing more, no further recipient is told, and a `validate()` resolves the superseded result.

See [Validation and data that changes while the wizard is working](../defining-wizards.md#validation-and-data-that-changes-while-the-wizard-is-working).

### What a navigation resolves

`goNext()`, `goPrevious()`, `goBack()`, `goTo()`, `goToStep()` and `submit()` resolve a `NavigationOutcome` when they do not reject:

```ts
type NavigationOutcome = "done" | "vetoed" | "superseded" | "outdated";
```

| Outcome | Meaning |
| --- | --- |
| `"done"` | The move was made, or the wizard completed (`submit()` on a step with a next step: the step was submitted; `goTo()` the current step: nothing to do). Also when a listener of the state change that announced it, of `onComplete` or a plugin's `afterTransition` ended the session afterwards. |
| `"vetoed"` | A plugin's `beforeTransition` returned `false`. Nothing moved, nothing is reported. |
| `"superseded"` | `reset()`, `cancel()`, `restore()` or `destroy()` ended the session before the move or the completion was announced. Nothing more of it is committed or reported. |
| `"outdated"` | The data changed after the validator was called and before the operation was committed (see above). The same call made again validates the data as it is then. |

When more than one applies, the first in the order `"superseded"`, `"outdated"`, `"vetoed"`, `"done"` wins. A refusal (invalid data, no step to go to, a disabled target, a busy or a completed wizard) and a failure of user code reject, as before. Code that only awaits the promise can ignore the value. The bindings resolve `true` for `"done"` and `false` for everything else.

### A target that fails to enter

When the `onEnter` of the step a navigation goes to throws or rejects, the move is **taken back**: the wizard is on the step it left, with the statuses, the history, the visited list and the validation state it had before the attempt, and one `onStateChange` says so. The promise rejects with the hook's error, which is reported once (phase `"transition"`); `onStepEnter` and the plugins' `afterTransition` are not called. Data written during the `onEnter` stays.

The same call is a real retry. What ran on the way out of the source step has run and is not taken back: the validator, `onSubmit`, the plugins' `beforeTransition`, `onLeave` and the `onStepLeave` event. They run again on the retry, so they must be safe to run twice. A `reset()` (or a `cancel()`, `restore()`, `destroy()`) during the `onEnter` supersedes the move instead: nothing is taken back, and the error is not reported. (Until 2.0 the wizard stayed on the target step.)

### A completed wizard

A completed wizard refuses every move: `goNext()`, `goPrevious()`, `goBack()`, `goTo()`, `goToStep()` and `submit()` reject with `WizardNavigationError` ("Wizard is already completed") before any user code runs, and the refusal is reported through `onError`. `snapshot.canGoBack` is `false`. `reset()` starts the wizard again. (Until 2.0 Back moved a completed wizard, which then could not move forward.)

### Constructor

```ts
constructor(
  definition: WizardDefinition<T>,
  context: WizardContext = {},
  initialData: T,
  events?: WizardEvents<T>,
  plugins?: WizardPlugin<T>[]
)
```

### Events

```ts
interface WizardEvents<T> {
  /** Fired after every committed state change. Isolated: a throw is routed to onError (plugin phase "state") and never rejects the in-flight operation. */
  onStateChange?: (state: WizardState<T>) => void;
  onStepEnter?: (stepId: StepId, data: T) => void;
  onStepLeave?: (stepId: StepId, data: T) => void;
  onValidation?: (result: ValidationResult) => void;
  onSubmit?: (stepId: StepId, data: T) => void;
  /**
   * Fired last on completion: after the committed `isCompleted` state change and
   * after every plugin's `onComplete` has been invoked, so destroying/unmounting
   * the wizard here is safe (analytics reports completion, not a drop-off).
   */
  onComplete?: (data: T) => void;
  /** Fired by `cancel()` before the machine is reset. May be async: the cancel waits for it. */
  onCancel?: (data: T) => void | Promise<void>;
  /** Fired after `reset()` (and after `cancel()`'s implicit reset). */
  onReset?: () => void;
  onError?: (error: Error) => void;
  /**
   * Fired after a data mutation (updateField/updateData/setData) that changes
   * at least one top-level field. Fires after onStateChange; NOT fired on
   * reset(), restore(), or navigation. changedFields are the changed top-level
   * keys (Object.is). (WIZ-010)
   *
   * Once per change, in the order the changes were made, before the field
   * watchers and the plugins hear of the same change; prevData and nextData
   * are the data before and after that change. A write made from here is
   * made at once and announced as a change of its own, after this one has
   * reached everyone.
   */
  onDataChange?: (
    prevData: T,
    nextData: T,
    changedFields: (keyof T)[],
  ) => void;
}
```

**Example:**

```ts
const machine = new WizardMachine(definition, context, initialData, {
  onStateChange: (state) => {
    console.log("Current step:", state.currentStepId);
  },
  onError: (error) => {
    console.error("Error:", error);
  },
});
```

#### A listener is an observer

Every `events.*` listener observes the wizard; none of them can make an operation fail. A listener that throws (or an `onCancel` that rejects) is reported through `onError`, and through the plugins' `onError`, with the phase of what the wizard was doing, and the operation goes on to its documented end:

| Listener | Phase | What happens when it throws |
|---|---|---|
| `onStepLeave` | `"transition"` | The step is left and the target entered; the navigation resolves `"done"`. |
| `onStepEnter` | `"transition"` (`"lifecycle"` for the entry of the first step) | The entry stands: the state change that announces the move, the plugins' `afterTransition` and the refresh of the guards follow, and the error is reported after them. The navigation resolves `"done"`. The entry of the first step ends as usual (`isEntering` goes off). |
| `onSubmit` | `"submit"` in `submit()`, `"transition"` in `goNext()` | The operation goes on. |
| `onComplete` | `"submit"` in `submit()`, `"transition"` in `goNext()` | The completion stands: `submit()` resolves `"done"`, a binding `true`. |
| `onReset` | `"lifecycle"` | `reset()` does not throw: the plugins hear of the reset and the first step is entered. |
| `onCancel` | `"lifecycle"` | Reported after the reset, and `cancel()` resolves. (A failing `definition.onCancel` is a handler, not a listener: `cancel()` still rejects with it.) |
| `onValidation` | `"validation"` | The verdict is written and announced. |
| `onDataChange` | `"data"` | The other recipients of the change are told. |
| `onStateChange` | `"state"` | The operation goes on. |
| `onError` | — | Cannot be reported through itself: logged with `console.error`; the plugins still hear of the original error. |

A listener that ends the session (`reset()`, `restore()`, `cancel()` or `destroy()` from inside it) is obeyed first, and a throw that follows is not reported: it belongs to a session that is over. That holds for `onStateChange`, `onValidation` and `onDataChange` too, and for the error of a failing `onCancel` when a listener of the cancel's own reset starts yet another session.

A thrown value that is not an `Error` reaches `onError` (and the plugins' `onError`) as `new Error(String(value))`. A value that cannot be turned into a string (`Object.create(null)`, an object whose `toString` throws) or cannot even be looked at (a revoked `Proxy`, on which `instanceof` throws) arrives as an `Error` with the message `"A value that is not an Error was thrown"` and the value as its `cause`; reporting it never makes the call that reports it throw. Where the library needs the message of an `Error` whose `message` cannot be read (a getter that throws), it uses the text `"An error whose message cannot be read was thrown"`; the error itself is still the one reported, and the `cause` of a `WizardStepLoadError`. The same rule makes the message of a `WizardStepLoadError`, the `_error` of `validateAll()` and the errors of the persistence plugin (`onRestoreError`, `onSaveError`), and the bindings use it (`toError` of `@wizardkit/state`) for the errors they report themselves. A move or a completion that was announced resolves `"done"` whatever a listener does afterwards. Hooks are not listeners: a throwing `onEnter` of a target still takes the move back, and a throwing `onSubmit`, `onLeave` or `definition.onComplete` still fails the operation. (Until 2.0 a throwing `onStepEnter`, `onStepLeave`, `onSubmit`, `onComplete`, `onReset` or `onCancel` made the call reject, and could leave the wizard between a move and its announcement.)

### Persist and Restore State

```ts
const machine = new WizardMachine(definition, context, initialData);

localStorage.setItem("checkout-wizard", JSON.stringify(machine.serialize()));

const savedState = localStorage.getItem("checkout-wizard");
if (savedState) {
  machine.restore(JSON.parse(savedState));
}
```

`restore()` checks the whole payload before it changes anything: the version,
that every serialized step ID still exists in the wizard definition, and the
type of every field (`data` a plain object that can be cloned, whose prototype
is `null` or the `Object.prototype` of any realm: a payload parsed in an iframe
passes, an instance of a class does not, nor an object whose prototype only
names `Object` as its constructor; it is told by the prototype alone, so a
`Symbol.toStringTag` of the data's own does not matter, and the copy that is
installed must be a plain object too, so a `Map` or a `Date` whose prototype
was swapped for a plain one is refused; `isValid` and
`isCompleted` booleans, `validationErrors` absent, `null` or a record of
strings, `history` and `visitedSteps` arrays of step IDs, `history` ending with
the current step, `stepStatuses` a record of known statuses). Every field, and
every entry of its lists and records, is read once: what is checked is what is
installed, also when a getter or a proxy would answer differently the next
time. A payload that fails throws `WizardRestoreError` and **changes nothing at all**: a navigation
or a submit in flight is not superseded and goes on, no field is replaced and
nothing is announced. A payload that passes emits one `onStateChange` of its
own, and does not replay step lifecycle hooks; when the restored step is a lazy
step that has not been loaded yet, the load follows and is announced like any
other (`isLoadingStep` on, then off: two more state changes). It puts the state
back **as it was serialized, its validation state and every step status
included** (also an explicit status of the current step, such as `"skipped"`
set with `setStepStatus()`; a step the payload has no status for gets the one a
fresh wizard would give it): `isValid` and `validationErrors` are the stored ones, no
validator runs, and `serialize()` right afterwards returns what was restored. A
step that was saved before the user tried to leave it comes back without
messages; one that was refused comes back with its messages. A stale
`isValid: true` lets nothing through: `goNext()`, `goTo()`, `submit()` and
`canSubmit()` validate the step themselves. Call `validate()` after the restore
when you want the restored data checked at once. After the state change every
plugin whose `onInit` has run hears `onRestore(state)`. A lazy step that is
restored before it was loaded is loaded then (`isLoadingStep`).

`serialize()` is a state to resume from. **A move whose target is still being
entered is not in it**: while the `onEnter` of a navigation's target is
pending, the move can still be taken back, so `serialize()` reports the state a
rollback would leave (the step the move started from, with its statuses,
history, visited list and validation state, and the data as it is now), while
`snapshot` already shows the target. Once the entry has succeeded the move is
serialized like any other. A draft saved meanwhile (by the persistence plugin,
or by your own `onStateChange`) therefore never holds a step whose entry failed,
and a reload enters the target again. A wizard destroyed during the entry keeps
serializing the step the move started from.

The manual round-trip above stays supported, but the **recommended path is
`createPersistencePlugin`** (see below): it restores on init, debounces auto-save, clears on
complete/reset and swallows corrupt snapshots instead of throwing at your call site.

---

## Builders

### `createStep(id)`

Create a step using fluent API.

```ts
const step = createStep<MyData>("personal")
  .title("Personal Info")
  .description("Tell us about yourself")
  .required("name", "email")
  .next("contact")
  .onEnter(async (data, ctx) => {
    /* ... */
  })
  .build();
```

**Methods:**

- `.title(string)` - Set step title (metadata)
- `.description(string)` - Set step description (metadata)
- `.icon(string)` - Set step icon (metadata)
- `.meta(object)` - Set custom metadata
- `.enabled(boolean | StepGuard&lt;T&gt;)` - Set availability
- `.validate(Validator&lt;T&gt;)` - Set validator
- `.required(...fields, options?)` - Add required fields validator
- `.validateWithSchema(schema)` - Add schema validator
- `.next(StepId | StepTransition&lt;T&gt;)` - Set next transition
- `.nextWhen(ConditionalBranch&lt;T&gt;[])` - Set conditional next
- `.nextResolver(StepTransitionResolver&lt;T&gt;)` - Set resolver next
- `.previous(StepId | StepTransition&lt;T&gt;)` - Set previous transition
- `.onEnter(LifecycleHook&lt;T&gt;)` - Set enter hook
- `.onLeave(LifecycleHook&lt;T&gt;)` - Set leave hook
- `.onSubmit(SubmitHandler&lt;T&gt;)` - Set submit handler
- `.lazy(StepLoader&lt;T&gt;)` - Load `validate` / `onEnter` / `onLeave` / `onSubmit` on first use, e.g. `.lazy(() => import("./steps/documents"))` (WIZ-013)
- `.build()` - Return WizardStepDefinition&lt;T&gt;

### `createWizard(id)`

Create a wizard using fluent API.

```ts
const wizard = createWizard<MyData>("signup")
  .initialStep("personal")
  .step("personal", (s) => s.title("Personal").next("contact"))
  .step("contact", (s) => s.title("Contact").previous("personal"))
  .onComplete(async (data) => {
    /* ... */
  })
  .build();
```

**Methods:**

- `.initialStep(stepId)` - Set starting step
- `.step(stepId, configFn)` - Add/configure step
- `.addStep(definition)` - Add existing step definition
- `.sequence([...])` - Add multiple steps in sequence
- `.onComplete(CompleteHandler&lt;T&gt;)` - Set completion handler
- `.build()` - Return WizardDefinition&lt;T&gt;

### `createLinearWizard(config)`

Create a linear wizard (no branching).

```ts
const wizard = createLinearWizard<MyData>({
  id: "signup",
  steps: [
    {
      id: "personal",
      title: "Personal",
      validate: (data) => ({ valid: Boolean(data.name) }),
    },
    {
      id: "contact",
      title: "Contact",
      validate: (data) => ({ valid: Boolean(data.email) }),
    },
  ],
  onComplete: async (data) => {
    /* ... */
  },
});
```

**Config:**

```ts
interface LinearWizardConfig<T> {
  id: string;
  steps: LinearStep<T>[];
  onComplete?: CompleteHandler<T>;
}

interface LinearStep<T> {
  id: StepId;
  title?: string;
  description?: string;
  meta?: StepMeta;
  validate?: Validator<T>;
  onEnter?: LifecycleHook<T>;
  onLeave?: LifecycleHook<T>;
  onSubmit?: SubmitHandler<T>;
}
```

---

## Context Utilities

### `createWizardContext(values?)`

Create a base context with optional extensions.

```ts
const ctx = createWizardContext({
  debug: true,
  api: myApiClient,
});
```

### `ExtendContext`

Helper type that adds members to a context type.

```ts
type ExtendContext<Base extends WizardContext, Extra> = Base & Extra;

type MyContext = ExtendContext<RouterContext, { tenantId: string }>;
```

### `LoggerContext`

Helper type for logger context. The helpers are object type aliases, so a value of one of them (or of an intersection of them) is a `WizardContext` as it is.

```ts
type LoggerContext = {
  logger?: {
    log: (message: string, ...args: unknown[]) => void;
    error: (message: string, error?: unknown) => void;
    debug: (message: string, ...args: unknown[]) => void;
  };
};
```

### `RouterContext`

Helper type for router context. Both methods may return a promise, which a hook can await.

```ts
type RouterContext = {
  router?: {
    navigate: (path: string) => SyncOrAsync<void>;
    back: () => SyncOrAsync<void>;
  };
};
```

### `ApiContext`

Helper type for API context.

```ts
type ApiContext = {
  api?: {
    fetch: <T>(url: string, options?: RequestInit) => Promise<T>;
  };
};
```

Combine the helpers by intersection; the result is still a `WizardContext`:

```ts
type AppContext = RouterContext & LoggerContext & { currency: string };
const context: AppContext = { router, logger: console, currency: "EUR" };
const machine = new WizardMachine(definition, context, initialData);

// Members your hooks rely on, required:
type ShopContext = Required<ApiContext> & { currency: string };
```

Use a type alias, not an `interface ... extends RouterContext`, for your own context type: an interface has no implicit index signature and is not a `WizardContext` unless it also extends `WizardContext` (see [`WizardData`](#wizarddata)).

---

## Error Classes

### `WizardError`

Base error class.

```ts
class WizardError extends Error {
  constructor(message: string);
}
```

### `WizardValidationError`

Validation failed.

```ts
class WizardValidationError extends WizardError {
  errors: Record<string, string>;

  constructor(errors: Record<string, string>);
}
```

### `WizardNavigationError`

Navigation failed.

```ts
class WizardNavigationError extends WizardError {
  stepId?: StepId;
  reason?: "disabled" | "not-found" | "busy" | "circular";

  constructor(
    message: string,
    stepId?: StepId,
    reason?: "disabled" | "not-found" | "busy" | "circular",
  );
}
```

### `WizardConfigurationError`

Invalid configuration.

```ts
class WizardConfigurationError extends WizardError {
  constructor(message: string);
}
```

### `WizardDestroyedError`

What a destroyed wizard rejects with. After `destroy()`, `goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep`, `submit` and `cancel` reject with it, without running user code and without calling `onError`. In a binding, navigation and `submit` resolve `false` instead; `cancel` rejects there too.

```ts
class WizardDestroyedError extends WizardError {
  constructor(message?: string); // "The wizard has been destroyed"
}
```

### `WizardRestoreError`

Thrown by `restore()` when the serialized state is malformed or incompatible
with the current wizard definition (unknown step IDs, bad version, a field of
the wrong type, etc.), before anything is changed. Data that cannot be cloned
(a function, a class instance with private state) is refused with it as well,
the original `DataCloneError` as its `cause`. The persistence plugin takes it
for a corrupt record, and clears that record.

```ts
class WizardRestoreError extends WizardError {
  constructor(message: string, options?: { cause?: unknown });
}
```

### `WizardStepLoadError`

A lazy step's implementation failed to load (WIZ-013): the loader rejected or threw, or it resolved to something that is not a step implementation object (including a non-function `validate` / `onEnter` / `onLeave` / `onSubmit`). The original failure is the native `cause`, and its message is appended to this error's message: `Failed to load step "<id>": <cause message>` (just `Failed to load step "<id>"` without a cause). Navigation and `submit()` reject with it; `validate()` resolves `{ valid: false, errors: { general: "Failed to load step" } }`. Leaving a step whose own load fails is not blocked (only a failing target load blocks); see [Lazy Steps](../defining-wizards.md#lazy-steps).

```ts
class WizardStepLoadError extends WizardError {
  readonly stepId: StepId;
  cause?: unknown;

  constructor(stepId: StepId, options?: { cause?: unknown });
}
```

### `WizardAbortError`

Operation aborted via signal.

```ts
class WizardAbortError extends WizardError {
  constructor(message?: string);
}
```

---

## Type Aliases

### `WizardData`

The constraint of wizard data: an object type with string keys.

```ts
type WizardData = { [key: string]: unknown };
```

Declare your data with a **type alias**: an object type alias satisfies the index signature as it is. An **interface** does not (TypeScript gives it no implicit index signature, error TS2344) unless it extends `Record<string, unknown>`:

```ts
type SignupData = { name: string; email: string }; // works

interface CheckoutData extends Record<string, unknown> {
  // works
  total: number;
}
```

The same holds for a context type and `WizardContext`.

### `StepId`

Unique identifier for a step.

```ts
type StepId = string;
```

### CompleteHandler

Handler called when wizard completes.

```ts
type CompleteHandler<T> = (data: T, ctx: WizardContext) => SyncOrAsync<void>;
```

### SubmitHandler

Handler called when step is submitted: after the step's validation, before the wizard moves on or completes. It may return a patch of the wizard data, made with `patchData()`.

```ts
type SubmitHandler<T> = (
  data: T,
  ctx: WizardContext,
) => SyncOrAsync<void | DataPatch<T>>;

function patchData<T>(fields: Partial<T>): DataPatch<T>;
```

```ts
.onSubmit(async (data) => {
  const order = await api.createOrder(data);
  return patchData({ orderId: order.id });
})
```

- A patch made with `patchData()` is applied by the wizard as a write of the operation itself, **if the data is still what the operation validated**. When the user typed while the handler worked, the move is dropped and the patch is not applied.
- The write is announced like any other (`onStateChange`, `onDataChange`, field watchers, plugins) and does not drop the operation; a field a listener derives from it synchronously belongs to it. The `onSubmit` event, the `next` transition, the guards, `beforeTransition`, `onLeave` and `onComplete` are handed the data with the patch.
- The step is not validated again for the patch.
- A handler that throws or rejects applies nothing.
- A lazily loaded `onSubmit` may return a patch as well. When the skeleton's and the loaded hook both return one, both are handed the same data and the patches are applied as one write, the loaded fields last.
- Only a value made by `patchData()` is a patch. Any other return value is ignored, a plain object included (`undefined`, `null`, a primitive, an array, the response of a request), as in 1.x. `patchData()` throws a `TypeError` for anything but an object of fields. A write with `updateField()` / `updateData()` / `setData()` from inside the handler is a change of the data like the user's, and drops the move.

Because of the return type, `WizardStepDefinition<T>` and `WizardDefinition<T>` are **invariant** in `T`: a definition typed for a wider data type (`WizardDefinition<WizardData>`) is no longer assignable to one for a narrower type, and `new WizardMachine(definition, ctx, data)` takes its data type from the definition. Type the definition (`createWizard<MyData>(...)`).

### LifecycleHook

Hook called at step lifecycle events.

```ts
type LifecycleHook<T> = (data: T, ctx: WizardContext) => SyncOrAsync<void>;
```

---

## Common Usage Patterns

### Query Step Information

```ts
const machine = new WizardMachine(definition, context, initialData);

// Get current step (getter, not a method)
const step = machine.currentStep;

// Get current state snapshot
const state = machine.snapshot;

// Get available next steps
const nextId = await machine.getNextStepId();

// Check if can go to step
const canGo = await machine.canNavigateToStep("step-id");

// Get all available steps (async)
const available = await machine.getAvailableSteps();
```

### Update Data and Validate

```ts
// Update one field
machine.updateData((d) => ({ ...d, name: "John" }));

// Replace all data
machine.setData({ name: "Jane", email: "jane@example.com" });

// Update one field (no-op if the value is Object.is-equal to the current value)
machine.updateField("name", "John");

// React to changes of one field (after onStateChange and onDataChange; not on
// reset/restore/navigation). One call per change, in the order of the changes.
const stop = machine.watchField("name", (next, prev) => {
  console.log(`name: ${prev} → ${next}`);
});
stop(); // unsubscribe

// Validate
const result = await machine.validate();
if (result.valid) {
  await machine.goNext();
}
```

### Navigate Between Steps

```ts
// Go forward
await machine.goNext();

// Go backward
await machine.goPrevious();

// Jump steps
await machine.goBack(3);

// Jump to specific step (validates current step by default)
await machine.goTo("step-id");

// Skip validation when jumping
await machine.goTo("step-id", { skipValidation: true });

// Skip guards and validation
await machine.goTo("step-id", { skipValidation: true, skipGuards: true });
```

### Handle Events

```ts
const machine = new WizardMachine(definition, context, initialData, {
  onStateChange: (state) => {
    // React state update, Vue watch, etc.
  },
  onError: (error) => {
    // Show error to user
  },
  onComplete: (data) => {
    // Cleanup, redirect, etc.
  },
});
```

---

## Plugin Types (WIZ-007)

See the [Plugins guide](/guide/plugins) for full usage documentation.

### `WizardPlugin<TData>`

```ts
interface WizardPlugin<TData = unknown> {
  name: string;
  /** Once per life of the plugin on a wizard. A failure is reported; the plugin stays registered. */
  onInit?(machine: WizardMachineReadonly<TData>): void | Promise<void>;
  /** Return `false` to veto the transition (silent cancel). */
  beforeTransition?(
    e: TransitionEvent<TData>,
  ): boolean | undefined | Promise<boolean | undefined>;
  afterTransition?(e: TransitionEvent<TData>): void | Promise<void>;
  onError?(
    error: WizardError | Error,
    ctx: ErrorContext<TData>,
  ): void | Promise<void>;
  onComplete?(data: DeepReadonly<TData>): void | Promise<void>;
  onReset?(): void | Promise<void>;
  /**
   * A serialized state was put back with restore(), whoever called it: a new session on
   * state.currentStepId. A notification, after onStateChange; not sent to a plugin whose
   * onInit has not been called yet (its onInit finds the restored state).
   */
  onRestore?(
    state: DeepReadonly<WizardSerializedState<TData>>,
  ): void | Promise<void>;
  /**
   * Fired after a data mutation that changed ≥1 top-level field. Fire-and-forget; DeepReadonly
   * payloads; errors routed to onError phase "data". (WIZ-010) Once per change, in the order the
   * changes were made, with the data before and after that change.
   */
  onDataChange?(
    prevData: DeepReadonly<TData>,
    nextData: DeepReadonly<TData>,
    changedFields: readonly (keyof TData)[],
  ): void | Promise<void>;
  /** Ends the plugin's life on the wizard. Called before machine.destroy() / removePlugin() return. */
  destroy?(): void | Promise<void>;
}
```

A plugin object serves **one wizard at a time**: its life on a wizard is `onInit` … `destroy`, and
a wizard that is built from a plugin object another wizard still holds takes it over (the first
wizard calls its `destroy()` first, in its own reverse registration order; the registration made
last wins when a `destroy()` registers the plugin somewhere else). `beforeTransition` and `afterTransition` are awaited one
plugin after the other; every other hook is a notification, with all plugins called synchronously
in registration order (`destroy` in reverse) and nothing awaited. A notification hook that fails
is reported through `onError` with the step and the data it was called on, once the notification
has reached every plugin, and not at all once the session it was called in has ended or the wizard
was destroyed; a failing `destroy()` is always reported. See
[The Life of a Plugin on a Wizard](/guide/plugins#the-life-of-a-plugin-on-a-wizard).

### `TransitionEvent<TData>`

Payload passed to `beforeTransition` and `afterTransition`.

```ts
interface TransitionEvent<TData> {
  type: "next" | "previous" | "goTo";
  fromStepId: StepId;
  toStepId: StepId;
  data: DeepReadonly<TData>;
  timestamp: number;
}
```

### `ErrorContext<TData>`

Context passed to `onError`.

```ts
interface ErrorContext<TData> {
  stepId: StepId;
  phase: "validation" | "transition" | "lifecycle" | "submit" | "data" | "state" | "load"; // "load": a lazy step failed to load (WIZ-013)
  data: DeepReadonly<TData>;
}
```

### `WizardMachineReadonly<TData>`

Read-only view passed to `onInit`.

```ts
interface WizardMachineReadonly<TData> {
  readonly snapshot: DeepReadonly<WizardState<TData>>;
  readonly currentStep: DeepReadonly<WizardStepDefinition<TData>>;
  getStepStatus(stepId: StepId): StepStatus;
  /** True while a navigation, a submit or a cancel is in flight (WizardMachine.isBusy). */
  readonly isBusy?: boolean;
  /** JSON-safe snapshot of the runtime state (WizardMachine.serialize). */
  serialize?(): WizardSerializedState<TData>;
  /** Re-applies a serialized snapshot in place; throws WizardRestoreError when invalid. */
  restore?(state: WizardSerializedState<TData>): void;
}
```

`isBusy`, `serialize` and `restore` were added in WIZ-006 for `createPersistencePlugin`. They
are **optional** so facades written against the original three-member shape keep compiling —
the real `WizardMachine` facade always provides all three, but a plugin that needs them must
feature-detect and degrade gracefully.

### `DeepReadonly<T>`

Compile-time recursive readonly mapped type applied to all plugin hook payloads. Zero runtime cost — payloads are not cloned. Functions are left untouched.

```ts
type DeepReadonly<T> =
  T extends (...args: never[]) => unknown
    ? T
    : T extends ReadonlyArray<infer U>
      ? ReadonlyArray<DeepReadonly<U>>
      : T extends object
        ? { readonly [K in keyof T]: DeepReadonly<T[K]> }
        : T;
```

### `createLoggingPlugin`

Reference plugin that logs every hook. Never vetoes, never throws.

```ts
import { createLoggingPlugin } from "@wizardkit/core";
// or: import { createLoggingPlugin } from "@wizardkit/core/plugins";

function createLoggingPlugin<TData>(config?: {
  level?: "debug" | "info" | "warn"; // default: "debug"
  logger?: Pick<Console, "log" | "warn" | "debug">; // default: console
}): WizardPlugin<TData>;
```

### `createAnalyticsPlugin`

Built-in analytics collector. Auto-times each step, counts backtracks, records drop-off
on teardown, and fires optional callbacks. The returned instance adds a synchronous
`getReport()` method. Never vetoes. Timing uses `config.now` (default `Date.now`), not
`TransitionEvent.timestamp`, so durations are injectable in tests.

```ts
import { createAnalyticsPlugin } from "@wizardkit/core";
// or: import { createAnalyticsPlugin } from "@wizardkit/core/plugins";

function createAnalyticsPlugin<TData>(
  config?: AnalyticsPluginConfig<TData>,
): AnalyticsPlugin<TData>;

interface AnalyticsPluginConfig<TData> {
  onStepView?(stepId: StepId, data: DeepReadonly<TData>): void;
  onStepComplete?(stepId: StepId, durationMs: number): void;
  onWizardComplete?(data: DeepReadonly<TData>, totalDurationMs: number): void;
  /** Fired on destroy() only if the wizard was not completed. */
  onDropOff?(stepId: StepId, durationMs: number): void;
  onBacktrack?(fromStepId: StepId, toStepId: StepId): void;
  /** Injectable clock for testability. Defaults to Date.now. */
  now?: () => number;
}

type AnalyticsPlugin<TData> = WizardPlugin<TData> & {
  getReport(): AnalyticsReport;
};

interface AnalyticsReport {
  startedAt: number;
  stepTimings: Record<StepId, number>; // includes the current step's live open visit
  backtrackCount: number;
  backtrackHistory: BacktrackEntry[];
  currentStep: StepId | null;
  completed: boolean;
  totalDuration: number;
}

interface BacktrackEntry {
  from: StepId;
  to: StepId;
  at: number;
}
```

A step's timer closes on `afterTransition` (or in `onComplete` for the terminal step);
`getReport()` folds the current step's still-open visit into `stepTimings` and
`totalDuration`. A backtrack is any `previous` transition, or a `goTo` to a
previously-visited step. `onDropOff` fires from `destroy()` only when the wizard never
completed (checked against both the plugin's own `onComplete` bookkeeping and the
machine's `snapshot.isCompleted`). Resetting the wizard restarts the analytics session in place, on the wizard's initial step,
and does not re-emit `onStepView`. A `restore()` (`onRestore`) restarts it on the restored step
and emits `onStepView` for it, whichever of the analytics and the persistence plugin was
registered first.

### `createPersistencePlugin`

Built-in state persistence (WIZ-006). Restores a stored snapshot in `onInit`, auto-saves
(debounced on data changes, immediately after committed transitions) and clears the record on
completion / reset. Never vetoes. `onInit` never throws and never returns a promise, so
persistence failures never reach the machine's error channel.

```ts
import { createPersistencePlugin } from "@wizardkit/core";
// or: import { createPersistencePlugin } from "@wizardkit/core/plugins";

function createPersistencePlugin<TData>(
  config: PersistencePluginConfig<TData>,
): PersistencePlugin<TData>;

interface PersistencePluginConfig<TData> {
  /** REQUIRED storage backend. */
  adapter: WizardPersistenceAdapter<TData>;
  name?: string; // default: "persistence"
  restoreOnInit?: boolean; // default: true
  debounceMs?: number; // default: 300; 0 = next microtask
  version?: number; // app-controlled schema version; default: 1
  maxAgeMs?: number; // default: undefined (never expire)
  saveOnTransition?: boolean; // default: true
  saveOnDataChange?: boolean; // default: true
  clearOnComplete?: boolean; // default: true
  clearOnReset?: boolean; // default: true
  flushOnUnload?: boolean; // default: false ("pagehide" listener)
  /** Redact/transform before writing. Return null to skip this write. */
  beforeSave?(state: WizardSerializedState<TData>): WizardSerializedState<TData> | null;
  onRestored?(state: WizardSerializedState<TData>): void;
  onRestoreSkipped?(reason: PersistenceSkipReason): void;
  onRestoreError?(error: Error, raw: unknown): void;
  onSaveError?(error: Error): void;
}

type PersistencePlugin<TData> = WizardPlugin<TData> & {
  /**
   * Outcome of the LATEST onInit's restore attempt. NEVER rejects. Re-armed by
   * an onInit whose predecessor already settled (StrictMode re-init, remount with
   * a hoisted plugin), so read it after the machine / use() call.
   */
  readonly ready: Promise<PersistenceRestoreOutcome<TData>>;
  /**
   * Cancels the debounce and writes what is pending, now: a synchronous
   * adapter has been called when this returns.
   */
  flush(): Promise<void>;
  /** Cancels the debounce, drops any pending save and clears the stored record, now. */
  clear(): Promise<void>;
};

type PersistenceRestoreOutcome<TData> =
  | { status: "restored"; state: WizardSerializedState<TData> }
  | { status: "skipped"; reason: PersistenceSkipReason }
  | { status: "failed"; error: Error };

type PersistenceSkipReason =
  | "disabled"
  | "unsupported"
  | "empty"
  | "version-mismatch"
  | "expired"
  | "completed"
  | "stale"
  | "destroyed";
```

With a synchronous adapter the snapshot is applied **inside** `onInit`, i.e. before
`use()` / the constructor returns. With an asynchronous adapter there is no ordering
guarantee: a late load is discarded (`"stale"` / `"destroyed"`) when the wizard has moved on,
is busy, or the plugin was destroyed or superseded — `await plugin.ready` to observe the
outcome. Corrupt, expired, version-mismatched and completed records are cleared rather than
applied.

### `WizardPersistenceAdapter`

Async-first storage contract: every method may return a value **or** a promise.

```ts
interface WizardPersistenceAdapter<TData> {
  load():
    | PersistedWizardSnapshot<TData>
    | null
    | Promise<PersistedWizardSnapshot<TData> | null>;
  save(snapshot: PersistedWizardSnapshot<TData>): void | Promise<void>;
  clear(): void | Promise<void>;
  /**
   * Optional: names the record. Adapters that are the same object, or whose
   * key is the same value, read and write the same record.
   */
  readonly key?: string | object | null;
}

/** JSON-safe envelope actually handed to / returned by an adapter. */
interface PersistedWizardSnapshot<TData> {
  envelope: 1; // library-owned envelope format
  version: number; // PersistencePluginConfig.version
  savedAt: number; // Date.now() at write time
  state: WizardSerializedState<TData>;
}
```

`load()` returns `null` when nothing is stored. A throw/rejection from any method is caught
by the plugin and reported through `onRestoreError` / `onSaveError`; writes are never retried.
A `load()` failure clears the stored record only when it is a `WizardRestoreError` (the record
is corrupt, as a value that is not JSON is for the built-in adapters); any other failure keeps
the record.
The loaded value is treated as untrusted — the plugin validates the envelope and delegates
deep validation to `machine.restore()`.

`key` tells the persistence plugins of a page that two adapter objects name one record. They
then work together across wizards: a wizard that loads the record starts from the save another
wizard still holds back for it, a load waits for a write of the record that is in flight, a
held-back write is dropped once another wizard has scheduled a newer one, and no two adapter
calls for the record overlap. This is what lets a wizard that replaces another one in the same
task (a new `key` in React, a route change) start from the draft of the one it replaces. The
built-in adapters set `key` to an identity of their storage object and key (a string), and to
`null` when there is no storage: `null` names no record, and nothing is shared through the
adapter. A custom adapter
needs one when a new adapter object is created per mount; it must name the record and nothing
else (`` `draft:${userId}:${formId}` ``). See the
[plugin guide](/guide/plugins#built-in-plugin-createpersistenceplugin).

### `localStorageAdapter` / `sessionStorageAdapter`

Built-in web-storage adapters. Storage is resolved lazily inside every call (and guarded with
try/catch), so the module is SSR-safe and has no import-time side effects. When storage is
unavailable `load()` returns `null` and `save()` / `clear()` are silent no-ops.

```ts
import {
  localStorageAdapter,
  sessionStorageAdapter,
} from "@wizardkit/core";

function localStorageAdapter<TData>(
  key: string,
  options?: WebStorageAdapterOptions,
): WizardPersistenceAdapter<TData>;

function sessionStorageAdapter<TData>(
  key: string,
  options?: WebStorageAdapterOptions,
): WizardPersistenceAdapter<TData>;

interface WebStorageAdapterOptions {
  /** Explicit storage; when omitted the matching global is resolved lazily. */
  storage?: StorageLike;
}

/** Minimal structural subset of the Web Storage API (injectable for tests/SSR). */
interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}
```

`load()` throws `WizardRestoreError` when the stored string is not valid JSON, and the plugin
clears such a record; `save()`
propagates a `setItem` failure (e.g. quota) so the plugin can report it via `onSaveError`.
Namespace the key per wizard — ``localStorageAdapter(`wizard:${definition.id}`)`` — because
two wizards sharing a key destroy each other's progress. Persisted data must be JSON-safe.
