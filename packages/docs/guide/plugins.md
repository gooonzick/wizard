---
title: Plugins
description: Intercept wizard transitions and lifecycle events globally with the plugin system
---

# Plugins

Plugins let you intercept wizard transitions and lifecycle events globally, across every step — ideal for analytics, logging, error reporting, and auto-save. A plugin is a plain object implementing the `WizardPlugin` interface; you register instances on the machine.

> `onDataChange(prevData, nextData, changedFields)` is part of the plugin interface (WIZ-010). It fires after any data mutation (`updateField` / `updateData` / `setData`) that changes at least one top-level field, with `DeepReadonly` data payloads. It is fire-and-forget (may be async) and isolated — a throw or rejection is routed to `onError` with `phase: "data"`. Every plugin is called once per change, in the order the changes were made, with the data before and after that change (see [Data Changes in Order](#data-changes-in-order)).

## The `WizardPlugin` Interface

```ts
import type { WizardPlugin } from "@wizardkit/core";

interface WizardPlugin<TData = unknown> {
  name: string; // unique; used by removePlugin

  onInit?(machine: WizardMachineReadonly<TData>): void | Promise<void>;

  /** Return `false` to veto the transition (silent cancel, no error thrown). */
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

  /** A serialized state was put back with `restore()`: a new session on `state.currentStepId`. */
  onRestore?(
    state: DeepReadonly<WizardSerializedState<TData>>,
  ): void | Promise<void>;

  /** Fired after a data mutation that changed at least one top-level field. */
  onDataChange?(
    prevData: DeepReadonly<TData>,
    nextData: DeepReadonly<TData>,
    changedFields: readonly (keyof TData)[],
  ): void | Promise<void>;

  destroy?(): void | Promise<void>;
}
```

Hook payloads (`data`, `snapshot`, `currentStep`) are typed `DeepReadonly<T>`: TypeScript prevents mutation at compile time. These are the machine's **live references** — they are never cloned at runtime.

### Supporting Types

```ts
/** Payload passed to beforeTransition / afterTransition. */
interface TransitionEvent<TData> {
  type: "next" | "previous" | "goTo";
  fromStepId: StepId;
  toStepId: StepId;
  data: DeepReadonly<TData>;
  timestamp: number;
}

/** Context passed to a plugin's onError hook. */
interface ErrorContext<TData> {
  stepId: StepId;
  phase: "validation" | "transition" | "lifecycle" | "submit" | "data" | "state" | "load";
  data: DeepReadonly<TData>;
}

/** Read-only machine view passed to onInit. */
interface WizardMachineReadonly<TData> {
  readonly snapshot: DeepReadonly<WizardState<TData>>;
  readonly currentStep: DeepReadonly<WizardStepDefinition<TData>>;
  getStepStatus(stepId: StepId): StepStatus;
}
```

---

## Registering Plugins

### Machine-level API

```ts
// Register at construction time (5th positional argument):
const machine = new WizardMachine(definition, context, initialData, events, [
  myPlugin,
  anotherPlugin,
]);

// Register after construction (chainable; throws WizardConfigurationError on duplicate name):
machine.use(analyticsPlugin).use(loggingPlugin);

// Remove by name: calls that plugin's destroy() and drops it. The promise
// waits for what destroy() returned:
await machine.removePlugin("analytics");

// Tear down all plugins (reverse registration order). Every destroy() has
// been called when this returns; the promise waits for what they returned:
await machine.destroy();
```

### In Your Framework

<FwTabs />

<Fw name="react">

Pass the `plugins` option to `useWizard` or `<WizardProvider>`. The array is read **once at machine creation** and is not reactive — wrap it in `useMemo`, or define it outside the render function when only one wizard at a time uses it (see [The Life of a Plugin on a Wizard](#the-life-of-a-plugin-on-a-wizard)).

```tsx
import { createLoggingPlugin } from "@wizardkit/core";

// Outside the component: one set of plugin objects for every mount of this
// wizard, which is fine while one of them at a time is mounted. Use useMemo
// inside the component for a set per mount.
const plugins = [createLoggingPlugin({ level: "debug" })];

function MyWizard() {
  const { state, navigation } = useWizard({
    definition,
    initialData,
    plugins,
  });
  // ...
}
```

Plugins are automatically destroyed (`machine.destroy()`) when the component unmounts: every plugin's `destroy()` has been called when the cleanup returns.

**With `WizardProvider`:**

```tsx
const plugins = [createLoggingPlugin()];

function App() {
  return (
    <WizardProvider definition={definition} initialData={initialData} plugins={plugins}>
      <MyWizardSteps />
    </WizardProvider>
  );
}
```

</Fw>

<Fw name="vue">

Pass the `plugins` option to `useWizard` or `<WizardProvider>`. Captured once at composable setup — not reactive.

```ts
import { createLoggingPlugin } from "@wizardkit/core";

// A module-level constant: one set of plugin objects for every mount of this
// wizard, which is fine while one of them at a time is mounted. Create the
// plugins inside setup() for a set per mount.
const plugins = [createLoggingPlugin({ level: "info" })];

export default defineComponent({
  setup() {
    const { state, navigation } = useWizard({
      definition,
      initialData,
      plugins,
    });
    return { state, navigation };
  },
});
```

Plugins are automatically destroyed via `onScopeDispose` when the component scope is disposed: every plugin's `destroy()` has been called when the scope is gone.

</Fw>

<Fw name="svelte">

Pass the `plugins` option to `createWizardStore` (or `createWizard` from `@wizardkit/svelte/runes`). The array is read once at creation and is not reactive.

```svelte
<script lang="ts">
  import { createLoggingPlugin } from "@wizardkit/core";
  import { createWizardStore } from "@wizardkit/svelte";

  const wizard = createWizardStore({
    definition,
    initialData,
    plugins: [createLoggingPlugin({ level: "debug" })],
  });
</script>
```

See the [Svelte integration guide](./svelte-integration) for when the wizard, and with it the plugins, is destroyed.

</Fw>

<Fw name="solid">

Pass the `plugins` option to `createWizard`. The array is read once at creation and is not reactive.

```tsx
import { createLoggingPlugin } from "@wizardkit/core";
import { createWizard } from "@wizardkit/solid";

function MyWizard() {
  const wizard = createWizard({
    definition,
    initialData,
    plugins: [createLoggingPlugin({ level: "debug" })],
  });
  // ...
}
```

Created inside a component, the wizard is destroyed with its owner and the plugins' `destroy()` hooks run in reverse order.

</Fw>

---

## The Life of a Plugin on a Wizard

A plugin's life on a wizard begins with `onInit` and ends with `destroy`, and **a plugin object serves one wizard at a time**. No hook but `onInit` says which wizard is calling, so two wizards calling into one object could not be told apart by it. The wizards see to it that this never happens:

- **`machine.destroy()` calls every plugin's `destroy()` before it returns**, in reverse registration order. The promise it returns only waits for what those calls returned (a flush to a server). A framework binding cannot await it (the cleanup of an effect is synchronous) and does not have to: a wizard that is built from the same plugin objects right afterwards, in the same task, finds every one of them torn down. That is what React StrictMode does, which mounts, unmounts and mounts again, and what any remount does with a `plugins` array that is defined outside the component. Each plugin sees `onInit`, `destroy`, `onInit`, whatever its place in the list.
- **Registering a plugin object that is still attached to another wizard takes it over.** That wizard calls the plugin's `destroy()` and goes on without it; then the plugin is initialised on the new wizard. Several plugins taken from one wizard are torn down there in the reverse of *that* wizard's registration order, as its own teardown would. A `destroy()` is user code: a plugin that is registered on yet another wizard from inside it stays there, and the registration that was taking it over goes on without it (the registration made last wins); a wizard that is destroyed during its own take-over registers nothing. In React the new wizard of a keyed remount gets its plugins when it commits, before the cleanup of the old one has run: the plugin still sees `onInit`, `destroy`, `onInit`, and no hook of the wizard it has left. A render that React does not commit (it suspends, is discarded or throws) takes no plugin at all.

Two wizards that are on screen at the same time therefore need a plugin object each: with one shared array, the wizard that was built last has the plugins and the other one has none. Create the plugins per mount (`useMemo` in React; inside `setup` or the component function in Vue, Svelte and Solid) unless only one wizard at a time uses them.

### An Asynchronous `destroy()`

`destroy()` may return a promise, and it may still be working when the plugin has already been initialised for the next wizard. Whatever it does after its first `await` must use what it captured before it, never state that `onInit` sets up again:

```ts
function createSyncPlugin<TData>(): WizardPlugin<TData> {
  let connection: Connection | null = null;
  return {
    name: "sync",
    onInit() {
      connection = openConnection();
    },
    async destroy() {
      const mine = connection; // captured before the first await
      connection = null;
      await mine?.flush();
      mine?.close(); // not `connection.close()`: that may be the next wizard's
    },
  };
}
```

The built-in plugins follow this rule. The persistence plugin writes the draft of the wizard that is torn down, also when that write is still in flight after the plugin has been initialised for the next wizard; the analytics plugin reports the drop-off of the wizard that is torn down, never of the one that replaced it.

---

## Hook Reference

| Hook | When it fires | Can veto? | Error handling |
|---|---|---|---|
| `onInit` | Once per life of the plugin on a wizard, after the machine state is seeded (fire-and-forget) | No | Isolated — reported through `onError` (phase `"lifecycle"`), does not throw to callers; the plugin stays registered |
| `beforeTransition` | Before every `goNext` / `goPrevious` / `goTo` (incl. `skipLifecycle`, and the deprecated `goBack` / `goToStep` aliases) | **Yes** — return `false` | Sequential — a throw aborts the transition and rethrows to the caller (`goNext`/`goPrevious`/`goTo` reject); reported once via `onError` with phase `"transition"` |
| `afterTransition` | After the transition succeeds | No | Isolated |
| `onError` | When any hook or validation throws | No | Single reporter — fires **exactly once** per failure |
| `onComplete` | When the wizard completes — after the committed `isCompleted` state change, **before** `events.onComplete`. All plugins are invoked synchronously in registration order; async work is not awaited between plugins | No | Isolated (sync throws and rejections each reported, phase `"lifecycle"`) |
| `onReset` | When the wizard resets or cancels. The wizard is on its initial step when it fires (read `machine.snapshot`). All plugins are invoked synchronously in registration order | No | Isolated (phase `"lifecycle"`) |
| `onRestore` | When `restore()` has put a serialized state back, whoever called it (the persistence plugin, `actions.restore()`, the application), after its `onStateChange`, with the state as the wizard holds it now. A restore begins a new session, as a reset does. All plugins whose `onInit` has been called are invoked synchronously in registration order: a plugin that an earlier plugin's `onInit` restored for (the persistence plugin over a synchronous adapter) finds the restored state in its own `onInit` instead | No | Isolated (phase `"lifecycle"`) |
| `onDataChange` | After a data mutation that changed at least one top-level field: once per change, in the order of the changes, after `events.onDataChange` and the field watchers. All plugins are invoked synchronously in registration order | No | Isolated (phase `"data"`) |
| `destroy` | When the plugin's life on the wizard ends: `machine.destroy()`, `removePlugin()`, or another wizard taking the plugin over. Invoked synchronously, in reverse registration order | No | Isolated; always reported, at once, also to the plugins that are still attached |

### Firing Order

When multiple plugins are registered, hooks fire in **registration order** (the order passed to the constructor array or the order of `use()` calls). The exception is `destroy`, which fires in **reverse** registration order for symmetric teardown.

For a single transition with two plugins A and B:

```
A.beforeTransition → B.beforeTransition
  ↓ (if neither returned false)
[transition executes]
  ↓
A.afterTransition → B.afterTransition
```

On completion (after `definition.onComplete` resolves):

```
[isCompleted + final step "completed" committed] → onStateChange
  ↓
A.onComplete → B.onComplete   (all invoked synchronously, no await in between)
  ↓
events.onComplete             (safe to destroy()/unmount here)
```

Every recipient of a completion gets the same data: the payload that was validated, captured before `definition.onComplete` was called, also when the wizard's data was written while that handler worked.

**A recipient that ends the session is the last one told.** Each of these calls is a call into user code, and the wizard looks again after each. A listener that resets, restores or destroys the wizard in the `onStateChange` above keeps every plugin's `onComplete` and `events.onComplete` from firing; a plugin that does so in its `onComplete` keeps the plugins after it and `events.onComplete` from firing. The same holds for `onDataChange` (config callback, then field watchers, then plugins), `onReset`, `onRestore` and `onError`: what belongs to a session that is over is not delivered into the one that follows. A plugin must not write wizard data from `beforeTransition`: the write drops the move it was asked about.

### Which Hooks Are Awaited

`beforeTransition` and `afterTransition` are part of a navigation: the wizard awaits each plugin before it asks the next. Every other hook (`onInit`, `onDataChange`, `onReset`, `onRestore`, `onComplete`, `onError`, `destroy`) is a **notification**: all plugins are called synchronously, one after the other, and a promise a hook returns is not waited for. So every plugin hears things in the same order, whatever the plugins before it do with their time: the second plugin hears a reset before the write that followed it, exactly like the first.

A failure of a notification hook (it throws, or the promise it returned rejects) is isolated and reported through `onError`:

- **with the step and the data the hook was called on** (`ErrorContext.stepId` / `data`), however late a rejection arrives;
- **once the notification has reached every plugin**: no plugin is told that another plugin's `onComplete` failed before it has heard of the completion itself, and a plugin that reports errors is not told of one before its own `onInit` has run;
- **not at all once the session the hook was called in has ended** (`reset()`, `cancel()`, `restore()`) **or the wizard was destroyed**. A request a plugin sent for a wizard the user has left fails quietly, like the late error of a superseded navigation. `onInit` is the exception: it belongs to the plugin's life on the wizard, not to a session, and is reported across a reset (see [`onInit` Fire-and-Forget](#oninit-fire-and-forget));
- **`destroy()` is the exception to all of it**: a failing `destroy()` is always reported, at once. During `machine.destroy()` the plugins that have not been torn down yet (the ones registered before it: teardown runs in reverse) hear of it through their `onError`, as they do for `removePlugin()`, and so does `events.onError`. A `destroy()` that rejects later reaches `events.onError` only: every plugin is gone by then.

### Data Changes in Order

`onDataChange` may write, which is how a dependent field is kept. Each write is a change of its own. The wizard commits it at once and announces the changes one at a time, **in the order they were made**: `events.onDataChange`, then the watchers of the changed fields, then every plugin. A write that is made from inside one of these calls is announced after the change it was made in has reached everyone.

```
updateField("plan", "pro")                       ← the user
  events.onDataChange(["plan"])                  → writes price
  watchField("plan") · A.onDataChange(["plan"]) · B.onDataChange(["plan"])
  events.onDataChange(["price"])                 → writes total
  watchField("price") · A.onDataChange(["price"]) · B.onDataChange(["price"])
  events.onDataChange(["total"])
  watchField("total") · A.onDataChange(["total"]) · B.onDataChange(["total"])
```

`prevData` and `nextData` are the data before and after the change the call is about. The wizard itself may already be further (`machine.snapshot.data` holds every write that was made), so a plugin that mirrors the data keeps the `nextData` of the last call, which is always the data the wizard settled in. All of it has happened when the first `updateField()` returns.

A write that a plugin makes from its own `onDataChange` comes back to it as a later change. Listeners that answer every change with another one never settle: a write that would be the 101st link of a chain of writes, each made in response to the one before, is not made, and the loop is reported through `onError` (phase `"data"`). Every write that is made is announced. Any number of writes made side by side in response to one change is fine.

### The `skipLifecycle` Rule

`before/afterTransition` fire on **all** navigation calls — including `goTo` with `skipLifecycle: true`. The `skipLifecycle` flag controls only step-level lifecycle hooks (`onEnter` / `onLeave`), not plugin hooks. Plugins always observe every navigation event.

### Veto Semantics

If `beforeTransition` returns `false`, the transition is **silently cancelled** — no error is thrown, no `afterTransition` fires. A veto is a clean no-op: the wizard's current step, navigation history, and **all step statuses** are left completely unchanged (the veto is checked before any `onLeave`, history, or status mutation, so nothing is partially applied). This holds for every navigation method — `goNext`, `goTo`, `goPrevious`, and `goBack`. Note that the navigation method still resolves rather than rejects on a veto, so callers awaiting the call will not see a rejection, and it says what happened: `await goTo(...)` (and `goNext`/`goPrevious`/`goBack`) resolves `"vetoed"` (a [`NavigationOutcome`](./api/core.md#what-a-navigation-resolves)) where a move that was made resolves `"done"`. A binding's navigation resolves `false` for a veto.

**A plugin that has left has no say.** A plugin that is removed (`removePlugin()`), taken over by another wizard, or removed and registered again while its `beforeTransition` is pending is no longer asked about this move: its answer is ignored (as if it had allowed the move), a rejection is not reported against the wizard it left, and the plugins after it are asked as usual.

**A veto guards navigation, not prior side effects.** `beforeTransition` is a *navigation gate*, not a pre-`onSubmit` gate. On `goNext` it fires **after** the current step's `validate()` and `onSubmit` have already run; on `goTo` it fires after the current step has been validated (unless you pass `skipValidation: true`). So while a veto reliably keeps the wizard on the current step (history, current step, and statuses stay put), it does **not** undo a `validate()` pass or an `onSubmit` that already executed. Put logic that must run *before* submit into the step's own `onSubmit`/validation, and use `beforeTransition` for cross-cutting navigation guards.

**An async `beforeTransition` and data that changes meanwhile.** `event.data` is the data the move was decided on. When the wizard data changes while a `beforeTransition` is awaiting (the user keeps typing during a licence check), a move that was validated (`goNext`, `goTo` without `skipValidation`) is dropped whatever the plugin answers: plugins registered after it are not asked, `onLeave` does not run and the wizard stays on its step. A plugin does not have to read `machine.snapshot.data` again to protect the wizard; it may still do so to decide what to log. `goPrevious` / `goBack` and `goTo` with `skipValidation` validate nothing and go on. See [Validation and data that changes while the wizard is working](./defining-wizards.md#validation-and-data-that-changes-while-the-wizard-is-working).

### Error Semantics — Exactly Once

Each error is reported to plugins **exactly once** regardless of where it originates. When a thrown error is first caught (e.g., inside a validator), `onError` fires immediately. The calling method (e.g., `goNext`) does not re-report the same error so your plugin's `onError` will not be called twice for the same failure.

Plugin hook errors themselves are **isolated**: if your plugin's `onComplete` throws, the error is routed through `onError` at phase `"lifecycle"` and does not propagate to the calling code.

A throwing `onStateChange` subscriber (the machine-level event, or a framework binding's listener) is isolated the same way: the error is routed through `onError` at phase `"state"` and the in-flight operation (e.g. `goNext()`, `updateField`) still completes. So is every other `events.*` listener (`onStepEnter`, `onStepLeave`, `onSubmit`, `onComplete`, `onReset`, `onCancel`, …): a listener is an observer, its failure is reported and the operation goes on to its end. A failing `onStepEnter` is reported after the plugins' `afterTransition`, so a plugin that follows the current step is on the new step when it hears of it. See [A listener is an observer](./api/core.md#a-listener-is-an-observer).

### Error Phases

`ErrorContext.phase` tells `onError` where a failure originated:

| Phase | Origin |
|---|---|
| `"validation"` | A step validator threw, or returned an invalid result during `goNext()` / `goTo()` / `submit()`. Each is reported once: a validator that throws under a navigation is reported as its own error and the refusal that follows is not reported again. An `onValidation` listener that threw is reported here too |
| `"transition"` | The default for navigation: a resolver, guard or `beforeTransition` failure, an `onLeave` / `onEnter` throw, a plugin `afterTransition` throw, guard / progress resolution errors, an `onStepLeave` / `onStepEnter` listener that threw (the move stands), and an `onSubmit` (or `definition.onComplete` / `events.onSubmit` / `events.onComplete`) throw inside `goNext()` |
| `"lifecycle"` | A plugin `onInit` / `onComplete` / `onReset` / `onRestore` / `destroy` failure (a `destroy` that fails during `machine.destroy()` reaches the plugins that have not been torn down yet), an error from `cancel()` handlers (`definition.onCancel` / `events.onCancel`), an `onReset` listener that threw (the reset goes on), or the initial step's `onEnter` (or its `onStepEnter` listener) |
| `"submit"` | `onSubmit` (or a completion handler, or an `onSubmit` / `onComplete` listener) threw inside `submit()` — only `submit()` uses this phase; the same throw inside `goNext()` is `"transition"` |
| `"data"` | An `onDataChange` handler or a `watchField` callback threw (plugin `onDataChange` too) |
| `"state"` | An `onStateChange` subscriber threw |
| `"load"` | A lazy step failed to load (WIZ-013) |

A failed lazy-step load is reported once (with a `WizardStepLoadError` whose message is `Failed to load step "<id>": <cause message>` and whose native `cause` is the original failure) even when several operations await the same failed attempt; a retry is a new attempt and is reported again. Plugins with an exhaustive `switch` on `phase` need a `"load"` case.

### Re-entrancy / Busy Guard

While any navigation (`goNext`, `goPrevious`, `goTo`), a `submit()` or a `cancel()` is in progress, the machine holds a busy lock. Attempting to call another navigation method from inside a plugin hook (e.g., calling `goNext()` inside `afterTransition`) throws a `WizardNavigationError` with `reason: "busy"`. Design plugins to be pure observers rather than initiators of navigation.

`reset()`, `restore()` and `destroy()` release the lock at once: the operation that held it is superseded and stops at its next step. A hook of that operation that is still awaited (`beforeTransition`, `afterTransition`) is not interrupted, but nothing follows it, and an error it throws late is not reported. After `destroy()` no hook of the plugin is called again, and the facade's `restore()` does nothing.

### `onInit` Fire-and-Forget

`onInit` is dispatched fire-and-forget: the machine does not await it before the first user interaction. Plugins must not assume `onInit` has fully completed before their first `beforeTransition` fires.

**An `onInit` that fails** (it throws, or the promise it returned rejects) is reported through `onError` with phase `"lifecycle"` and the step and data of the moment it was called, and changes nothing else: the plugin stays registered, its other hooks are called, and its `destroy()` runs at teardown. A plugin that cannot work without what its `onInit` sets up has to check for that in its own hooks. Because initialisation belongs to the plugin and not to a session of the wizard, the failure is reported also when the wizard was reset meanwhile; it is dropped once the plugin's life on the wizard is over (the plugin was removed or taken over by another wizard, or the wizard was destroyed).

---

## Import Paths

All plugin types, `createLoggingPlugin`, `createAnalyticsPlugin`, `createPersistencePlugin` and the built-in storage adapters are available from both the main barrel and a dedicated subpath:

```ts
// Main barrel — works for most cases:
import {
  createLoggingPlugin,
  createAnalyticsPlugin,
  createPersistencePlugin,
  localStorageAdapter,
  sessionStorageAdapter,
} from "@wizardkit/core";
import type { WizardPlugin, TransitionEvent, ErrorContext } from "@wizardkit/core";

// Dedicated subpath — useful for tree-shaking or plugin-only bundles:
import {
  createLoggingPlugin,
  createAnalyticsPlugin,
  createPersistencePlugin,
  localStorageAdapter,
  sessionStorageAdapter,
} from "@wizardkit/core/plugins";
import type {
  WizardPlugin,
  TransitionEvent,
  ErrorContext,
  WizardMachineReadonly,
  DeepReadonly,
  AnalyticsReport,
  BacktrackEntry,
  AnalyticsPluginConfig,
  AnalyticsPlugin,
  PersistedWizardSnapshot,
  PersistencePlugin,
  PersistencePluginConfig,
  PersistenceRestoreOutcome,
  PersistenceSkipReason,
  WizardPersistenceAdapter,
  StorageLike,
  WebStorageAdapterOptions,
} from "@wizardkit/core/plugins";
```

---

## Built-in Plugin: `createLoggingPlugin`

The logging plugin is a reference implementation that logs every hook to the console (or a custom logger). It never vetoes and never throws.

```ts
import { createLoggingPlugin } from "@wizardkit/core";

const logger = createLoggingPlugin({
  level: "debug", // "debug" | "info" | "warn" — default: "debug"
  logger: console, // any { log, warn, debug } object — default: console
});
```

**Log levels:**
- `"debug"` — logs everything via `logger.debug`
- `"info"` — logs via `logger.log`, suppresses verbose lines
- `"warn"` — only logs errors via `logger.warn`, suppresses all verbose output

**Example:**

```ts
const plugins = [createLoggingPlugin<MyData>({ level: "info" })];
```

Pass `plugins` to your binding as shown in [In Your Framework](#in-your-framework).

---

## Built-in Plugin: `createAnalyticsPlugin`

The analytics plugin is a second built-in. It automatically times each step, counts
backward navigations ("backtracks"), records drop-off on teardown, and fires optional
callbacks. Unlike `createLoggingPlugin`, the returned instance exposes a synchronous
`getReport()` method for reading aggregated metrics at any time. It never vetoes.

```ts
import { createAnalyticsPlugin } from "@wizardkit/core";
// or: import { createAnalyticsPlugin } from "@wizardkit/core/plugins";

const analytics = createAnalyticsPlugin<SignupData>({
  onStepView: (stepId, data) => track("step_view", { stepId }),
  onStepComplete: (stepId, durationMs) => track("step_complete", { stepId, durationMs }),
  onBacktrack: (from, to) => track("backtrack", { from, to }),
  onWizardComplete: (data, totalDurationMs) => track("wizard_complete", { totalDurationMs }),
  onDropOff: (stepId, durationMs) => track("drop_off", { stepId, durationMs }),
  // now: () => Date.now(), // injectable clock; defaults to Date.now
});

machine.use(analytics);

// Read aggregates at any time — includes the current step's live open-visit time:
const report = analytics.getReport();
```

### Config

All callbacks are optional; pass only what you need.

| Option | Signature | When it fires |
|---|---|---|
| `onStepView` | `(stepId, data) => void` | On init and on every step entered (including backtracks). |
| `onStepComplete` | `(stepId, durationMs) => void` | When a step is **left** — on each transition for the departing step, and on completion for the terminal step. |
| `onBacktrack` | `(fromStepId, toStepId) => void` | On a `previous` transition, or a `goTo` targeting an already-viewed step. |
| `onWizardComplete` | `(data, totalDurationMs) => void` | When the wizard completes. |
| `onDropOff` | `(stepId, durationMs) => void` | On teardown (`destroy`) **only if the wizard never completed**. |
| `now` | `() => number` | Injectable clock used for all timing. Defaults to `Date.now`. |

### `getReport()`

`analytics.getReport()` returns a snapshot of type `AnalyticsReport`:

```ts
interface AnalyticsReport {
  startedAt: number;                       // now() at session start (onInit / first hook / last reset or restore)
  stepTimings: Record<StepId, number>;     // accumulated ms per step, INCLUDING the current live visit
  backtrackCount: number;                  // number of backward navigations this session
  backtrackHistory: BacktrackEntry[];      // ordered list of { from, to, at }
  currentStep: StepId | null;              // the step the wizard is on (entered, restored or reset to), or null before any step
  completed: boolean;                      // true once onWizardComplete fired, or a completed state was restored (reset clears it)
  totalDuration: number;                   // completed ? completedAt - startedAt : now() - startedAt
}

interface BacktrackEntry {
  from: StepId;
  to: StepId;
  at: number;
}
```

### Semantics

- **Step timers.** Each step's open visit accumulates elapsed time. A step's timer
  closes on `afterTransition` (when you leave it); the final step's timer closes in
  `onComplete`. `getReport()` folds the current step's still-open visit into
  `stepTimings` and into `totalDuration`, so metrics are always live.
- **Backtracks.** A backtrack is any `previous` transition, or a `goTo` to a step you
  have already visited this session.
- **Drop-off.** `onDropOff` fires from `destroy()` **only if** the wizard was never
  completed — completed wizards never drop off, even when the app unmounts or calls
  `destroy()` from inside `events.onComplete` (plugin `onComplete` hooks run first, and
  `destroy()` also checks the machine's `snapshot.isCompleted`). In React/Vue this
  happens automatically on unmount.
- **Injectable clock.** All durations use `config.now` (default `Date.now`), not the
  transition `timestamp`, so tests can inject a deterministic clock.
- **Throw-safe.** The plugin updates its internal bookkeeping *before* invoking your
  callbacks, so a throwing callback can never corrupt the report.
- **One wizard after another.** `onInit` starts the report afresh and `destroy()` closes
  it, so one plugin object can serve several wizards in a row (React StrictMode, a remount
  with a hoisted plugin). Each teardown reports the drop-off of the wizard that is torn
  down, never of the one that replaced it. Under StrictMode that includes the wizard React
  mounts and unmounts as a probe: a drop-off after 0 ms on the first step.
- **React StrictMode in development.** React mounts, unmounts and mounts again only in a
  development build rendered inside `<StrictMode>`; a production build sees one
  `onInit`, one `onStepView` of the first step and no drop-off for one visible mount. In
  development the analytics plugin reports what React did: two `onInit`s, two
  `onStepView`s of the first step and one drop-off, for the probe. The probe is easy to
  tell: its drop-off is on the first step after (practically) 0 ms, because React mounts
  and unmounts the probe in one task, and in that same task the plugin hears `onInit` and
  `onStepView` of the first step again. To keep it out of a development dashboard, ignore
  a drop-off with `durationMs === 0` in development, or report drop-offs from production
  builds only (for example
  behind `import.meta.env.PROD` or `process.env.NODE_ENV === "production"`). This is
  intended, not a defect: the probe is a wizard of its own, and the plugin follows
  whichever wizard it is attached to.
- **Reset.** Resetting the wizard restarts the analytics session in place (timings,
  backtracks, and `completed` are cleared and the initial step's timer restarts). Reset
  does **not** re-emit `onStepView`. The initial step is the wizard's, also after a
  restored session: the plugin reads where the wizard stands when it hears of the reset.
- **A wizard found under way.** `onInit` seeds the session from the wizard as it finds it,
  as a restore does: the steps it has visited count as visited (a `goTo` back to one is a
  backtrack), and a completed wizard is a finished session (`completed: true`, no timer, no
  `onStepView`, no drop-off). That is what makes the report the same whichever of the
  persistence and the analytics plugin is registered first: a plugin whose `onInit` comes
  after the persistence plugin restored a draft over a synchronous storage is not told of
  that restore, and finds it in `onInit`.
- **Restore.** A state put back with `restore()` (the persistence plugin after a reload,
  or `actions.restore()`) starts the session afresh on the restored step: timings and
  backtracks are cleared, the restored step's timer starts, its `onStepView` fires, and
  the steps the restored state had visited count as visited (a `goTo` back to one is a
  backtrack). A restored completed state is a finished session: no timer, no drop-off.
  This does not depend on the order of the plugins: registered before the persistence
  plugin, the analytics plugin starts on the initial step (`onStepView` for it) and moves
  to the restored step when it hears of the restore; registered after it, it starts on
  the restored step in `onInit`.

**Example:**

```ts
import { createAnalyticsPlugin } from "@wizardkit/core";

// Create it once per wizard instance: in React wrap it in useMemo; in Vue,
// Svelte and Solid the component setup already runs only once.
const analytics = createAnalyticsPlugin<MyData>({
  onStepComplete: (stepId, ms) => console.log(stepId, "took", ms, "ms"),
});
const plugins = [analytics];

// Read live aggregates whenever you need them:
const onShowReport = () => console.log(analytics.getReport());
```

Pass `plugins` to your binding as shown in [In Your Framework](#in-your-framework).

---

## Built-in Plugin: `createPersistencePlugin`

The persistence plugin keeps the wizard's serialized state in a storage backend so a page
reload does not lose progress. It restores in `onInit`, saves debounced on data changes and
immediately after every committed transition, and clears the record when the wizard
completes or is reset.

```ts
import {
  createPersistencePlugin,
  localStorageAdapter,
} from "@wizardkit/core";

machine.use(
  createPersistencePlugin<MyData>({
    adapter: localStorageAdapter("wizard:signup"),
    debounceMs: 300,
    restoreOnInit: true,
  }),
);
```

### Config

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `adapter` | `WizardPersistenceAdapter<TData>` | **required** | Storage backend. |
| `name` | `string` | `"persistence"` | Plugin name; must be unique per machine. |
| `restoreOnInit` | `boolean` | `true` | Read and apply a stored snapshot in `onInit`. |
| `debounceMs` | `number` | `300` | Trailing-edge debounce for data-change writes. `0` (or negative) writes on the next microtask. |
| `version` | `number` | `1` | App-controlled schema version written into / checked against the envelope. |
| `maxAgeMs` | `number` | `undefined` | Discard snapshots older than this many ms. Unset means never expire. |
| `saveOnTransition` | `boolean` | `true` | Save after every committed transition. |
| `saveOnDataChange` | `boolean` | `true` | Save (debounced) after every data change. |
| `clearOnComplete` | `boolean` | `true` | Clear on completion, and refuse to restore a completed snapshot. |
| `clearOnReset` | `boolean` | `true` | Clear on `reset()` / `cancel()`. |
| `flushOnUnload` | `boolean` | `false` | Register a `pagehide` listener that flushes pending writes. |
| `beforeSave` | `(state) => state \| null` | — | Last chance to redact/transform before writing. Return `null` to skip the write. |
| `onRestored` | `(state) => void` | — | A snapshot was successfully applied. |
| `onRestoreSkipped` | `(reason) => void` | — | A snapshot was intentionally not applied. |
| `onRestoreError` | `(error, raw) => void` | — | Load / parse / validate / restore failed. `raw` is the untrusted adapter value. |
| `onSaveError` | `(error) => void` | — | A `save()` or `clear()` failed. |

The returned plugin is a `WizardPlugin` plus three members:

```ts
plugin.ready;    // Promise<PersistenceRestoreOutcome<TData>> — latest onInit's outcome, never rejects
await plugin.flush(); // cancel the debounce and write what is pending, now
await plugin.clear(); // drop any pending save and clear the stored record, now
```

With a synchronous adapter `flush()` and `clear()` have done their work when they return
(the promise is for an asynchronous adapter, and for a write of the record that is still
in flight, which they wait for).

`ready` resolves to `{ status: "restored", state }`, `{ status: "skipped", reason }` or
`{ status: "failed", error }`. Skip reasons are `"disabled"`, `"unsupported"`, `"empty"`,
`"version-mismatch"`, `"expired"`, `"completed"`, `"stale"` and `"destroyed"`.

`ready` tracks the **latest** `onInit`: when the same plugin instance is initialised again
after its previous attempt settled (a React StrictMode probe, or a remount that re-uses a
hoisted plugin after `destroy()` settled `{ status: "skipped", reason: "destroyed" }`), it is
re-armed with a fresh promise. Read `plugin.ready` **after** the `WizardMachine` constructor /
`use()` call; a reference captured earlier may still report the previous machine. A
superseded init's late load never settles the current `ready` and never releases the current
init's write suppression; nor does code of a previous init that is still running (an
`onRestored` callback that builds the next wizard from the same plugin): each init settles
its own `ready`.

### Adapters

An adapter is any object implementing the async-first `WizardPersistenceAdapter<TData>`
contract — every method may return a value **or** a promise, so `localStorage`, IndexedDB and
server backends share one interface:

```ts
interface WizardPersistenceAdapter<TData> {
  load(): PersistedWizardSnapshot<TData> | null | Promise<PersistedWizardSnapshot<TData> | null>;
  save(snapshot: PersistedWizardSnapshot<TData>): void | Promise<void>;
  clear(): void | Promise<void>;
  /** Optional: names the record, so that two adapter objects are known to share it. */
  readonly key?: string | object;
}
```

**`key` names the record.** Two adapters that are the same object, or whose `key` is the
same value, read and write the same record, and the plugins that use them then work
together across wizards (see "A wizard that replaces another one" below). The built-in
adapters set it, to an identity of their storage object and key (a string), and to `null`
where there is no storage (on the server): `null` says that the adapter addresses no
record, and the plugins share nothing through it, not even when they share the adapter
object. Give a custom adapter a
`key` when a new adapter object is created for every mount, and make it name the record
and nothing else: `` `draft:${userId}:${formId}` ``, not `"draft"`.

The value handed to the adapter is an envelope, not the raw machine state:

```ts
interface PersistedWizardSnapshot<TData> {
  envelope: 1;                          // library-owned envelope format
  version: number;                      // your `config.version`
  savedAt: number;                      // Date.now() at write time
  state: WizardSerializedState<TData>;  // machine.serialize() output
}
```

Two adapters ship with the core package:

```ts
localStorageAdapter<TData>(key: string, options?: { storage?: StorageLike }): WizardPersistenceAdapter<TData>;
sessionStorageAdapter<TData>(key: string, options?: { storage?: StorageLike }): WizardPersistenceAdapter<TData>;
```

Both resolve the storage global **lazily inside each call** and never touch it at import
time, so they are safe to import on the server. When storage is unavailable (SSR, private
mode, a hardened browser) `load()` returns `null` and `save()` / `clear()` are silent no-ops
— `save()` runs on every keystroke, so throwing there would be pure noise. Pass
`options.storage` to inject a fake in tests.

Writing your own is just the three methods above. `load()` returns `null` when nothing is
stored; throwing/rejecting from any method is reported through `onRestoreError` /
`onSaveError` and never reaches the machine's error channel. A `load()` that fails because
the stored record itself is corrupt should throw (or reject with) a `WizardRestoreError`, as
the built-in adapters do for a value that is not JSON: the plugin then clears the record. It
recognises one by its `name` as well (`"WizardRestoreError"`), so an error made by another
copy of the library, or in another realm (an iframe, a `vm` context), counts too.
Any other error (offline, a refused request, a server error) says nothing about the record,
and the plugin keeps it.

### Semantics

- **Restore ordering.** With a **synchronous** adapter (the built-ins) the snapshot is
  applied inside `onInit`, i.e. before `machine.use(...)` — or the `WizardMachine`
  constructor — returns, so the first snapshot the UI renders already contains the restored
  state. With an **asynchronous** adapter there is no ordering guarantee: `await plugin.ready`
  before enabling interaction.
- **A late async load is discarded, never force-applied**, when the plugin was destroyed or
  superseded, when the wizard already moved on (any transition, data change, complete,
  reset, or a `restore()` of the application's own), when `machine.isBusy` is true, or when the snapshot is a completed one. Overwriting
  live user input is worse than losing the snapshot; call `machine.restore(...)` yourself if
  you want different behaviour. While the load is in flight, writes are suppressed and drained
  as soon as it settles, so a save can never clobber a record before it has been read.
- **Which hooks write.** `afterTransition` saves immediately (and absorbs a pending debounced
  write); `onDataChange` saves debounced; `onComplete` clears (or saves when
  `clearOnComplete: false`) and then goes inert until the next reset or a restore of an
  unfinished state (a `restore()` puts the plugin in the state the restored wizard is in: an
  unfinished draft is saved again, a completed one is not, and a save still held back by the
  debounce is dropped and the record cleared, as on completion); a plugin that is attached
  to a wizard that is already completed (`use()` after the completion, or after an earlier
  plugin restored a completed state) is inert from the start; `onReset` — which also
  covers `cancel()` — drops the pending payload first, so a write scheduled just before a
  cancel can never land with pre-cancel data. `onInit` never saves. The plugin never vetoes a
  transition and never adds latency to navigation: no hook awaits the storage write.
- **A move that is still entering its target is not saved.** While the `onEnter` of a
  navigation's target is pending, `machine.serialize()` reports the step the move started
  from (with the data as it is), so a write made meanwhile (a field the `onEnter` fills in,
  a debounce that runs out, a teardown) stores that step. When the entry succeeds,
  `afterTransition` saves the target; when it fails, the move is taken back and the stored
  draft is already the state the wizard is in. A reload never skips an entry that failed.
- **Debounce.** Trailing edge only: N rapid `updateField` calls inside the window produce one
  write. The payload is built at flush time, not at schedule time, so the stored value is
  always the newest state. Writes are coalesced into a single-slot queue with a serialized
  tail — adapter calls never overlap and the last scheduled operation wins. That holds for
  a write asked for from inside an adapter call or `beforeSave` as well (a `plugin.clear()`
  from inside `save()`): it is made after the call it was asked for in.
- **Flush on destroy.** `destroy()` writes **only if a write is pending** (never
  speculatively), and it calls the adapter **before it returns**: with a synchronous adapter
  the record is written when `machine.destroy()` has been called, awaited or not; with an
  asynchronous one the request has been sent, and `await machine.destroy()` waits for it. A
  binding does not await its cleanup, so over an asynchronous adapter the last write of an
  unmounted wizard is sent and not waited for. `flushOnUnload: true` additionally registers
  a `pagehide` listener that writes the same way — only synchronous adapters can
  realistically finish during unload. For `visibilitychange` / `beforeunload`, wire them
  yourself to `flush()`.
- **A wizard that replaces another one** over the same record in the same task (a new `key`
  in React, a route change, a "start over" that remounts) starts from the draft of the one
  it replaces, also inside the debounce window, when what was typed last has not been
  written yet. Two things make that hold in every binding. Vue, Svelte and Solid take the
  old wizard down first: its `destroy()` writes the pending save before the new wizard
  loads. React attaches the plugins of the new wizard when it commits, before the cleanup of
  the old one runs: the plugin of the new wizard then starts from the snapshot the old one still holds
  back (as that plugin would write it, `beforeSave` included), without calling an adapter,
  and the old wizard writes it when it is taken down. A write that is held back is dropped
  as soon as another wizard schedules a newer write of the record, so a draft the new
  wizard discarded is not written back by the teardown of the old one. For this the plugins
  must know that their adapters name one record: see `key` under [Adapters](#adapters). The
  built-in adapters do when they are given the same storage **object** and key; a storage
  that is wrapped per mount is another storage for every mount.
- **Over an asynchronous adapter** the same holds with two differences. A new wizard that
  finds a write of its record in flight (the teardown of the old one) waits for it before it
  loads, and is restored when `plugin.ready` resolves, as always with such an adapter. And
  two adapter objects without a common `key` are two records to the plugin: the load of the
  new wizard and the last save of the old one are then sent side by side, and the new
  wizard may start without the draft and overwrite it with its first save. Give the adapter
  a `key`, or share one adapter object.
- **In tests**, destroy a wizard (or unmount its component) before the next test builds one
  over the same storage object and key: a wizard that is still alive and holds a save back
  hands that snapshot to the next wizard of the same record. A storage object per test
  (`localStorageAdapter(key, { storage })`) keeps the tests apart as well.
- **Versioning and TTL.** Bump `config.version` on a deploy that changes `TData`'s shape or
  the step graph: old records are discarded (`"version-mismatch"`) and cleared. `maxAgeMs`
  expires stale records (`"expired"`). A record that a load throws away (of another version,
  expired, malformed, or of a completed wizard) is cleared only while nobody has scheduled a
  write of it since that load began: a wizard over the same record that saved meanwhile
  keeps its draft. The inner `WizardSerializedState.version` is the
  library format version and is enforced by `machine.restore()`.
- **Failures are swallowed.** A failed load is reported via `onRestoreError` and the
  wizard starts clean. A record that is **known to be corrupt** is cleared so it cannot
  re-fail on every mount: one that is not JSON (the built-in adapters throw a
  `WizardRestoreError` for it), a malformed envelope, a state `machine.restore()` refuses
  (an unknown step). A load that fails for any other reason (a custom adapter that cannot
  reach its server, or is not allowed to) **keeps the record**: the draft is still there
  for the next page load, and the new wizard's first save overwrites it. Like every
  clearing of a load, it happens only while nobody has scheduled a write of the record
  since the load began. `onInit` never throws and never returns a promise, so persistence failures
  never reach the machine's `onError` or other plugins' `onError`. Supply `onRestoreError` /
  `onSaveError`; without them the plugin logs at most one `console.warn` per category.
- **Key collisions are yours to avoid.** The plugin cannot auto-namespace (the read-only
  facade does not expose the definition id). Two wizards sharing a key destroy each other's
  progress, so use a per-wizard key: ``localStorageAdapter(`wizard:${definition.id}`)``.
- **Persisted data must be JSON-safe.** `machine.serialize()` uses `structuredClone`, but the
  web-storage adapters use `JSON.stringify`: a `Date` round-trips as a string, `undefined`
  values disappear and a cycle throws. Normalise in `beforeSave` (which is also the right
  place to strip passwords and other PII before they reach `localStorage`).

**Example:**

```ts
import {
  createPersistencePlugin,
  localStorageAdapter,
} from "@wizardkit/core";

// Create it once per wizard instance: in React wrap it in useMemo; in Vue,
// Svelte and Solid the component setup already runs only once.
const plugins = [
  createPersistencePlugin<MyData>({
    adapter: localStorageAdapter<MyData>("wizard:signup"),
    debounceMs: 300,
    beforeSave: (state) => ({
      ...state,
      data: { ...state.data, password: "" }, // never persist secrets
    }),
    onRestoreError: (err) => console.warn("could not restore", err),
  }),
];
```

Pass `plugins` to your binding as shown in [In Your Framework](#in-your-framework).

---

## Writing Your Own Plugin

A plugin is a plain object with a `name` and any subset of the optional hooks. (For
built-in analytics use `createAnalyticsPlugin` above; the example below shows how you
would build a custom tracking plugin from scratch.) Here is a minimal tracking
plugin:

```ts
import type { WizardPlugin, TransitionEvent, DeepReadonly } from "@wizardkit/core";

interface TrackingConfig {
  track: (event: string, props?: Record<string, unknown>) => void;
}

function createTrackingPlugin<TData>(
  config: TrackingConfig,
): WizardPlugin<TData> {
  return {
    name: "tracking",

    onInit(machine) {
      config.track("wizard_init", {
        step: machine.snapshot.currentStepId,
      });
    },

    afterTransition(e: TransitionEvent<TData>) {
      config.track("wizard_step_change", {
        type: e.type,
        from: e.fromStepId,
        to: e.toStepId,
      });
    },

    onComplete(data: DeepReadonly<TData>) {
      config.track("wizard_complete");
    },

    onError(error, ctx) {
      config.track("wizard_error", {
        phase: ctx.phase,
        step: ctx.stepId,
        message: error.message,
      });
    },

    destroy() {
      // Release any subscriptions or timers here.
    },
  };
}
```

**Register it:**

```ts
const machine = new WizardMachine(definition, context, initialData, events, [
  createTrackingPlugin({ track: myAnalyticsLib.track }),
  createLoggingPlugin({ level: "warn" }),
]);
```

Or through a framework binding: pass the same array as `plugins`, as shown in [In Your Framework](#in-your-framework).

### Plugin Checklist

- Give your plugin a unique `name` — duplicate names throw `WizardConfigurationError`.
- All hooks are optional; implement only what you need.
- Never mutate the `data`, `snapshot`, or `currentStep` payloads — they are typed `DeepReadonly<T>`.
- Do not call navigation methods (`goNext`, `goTo`, etc.) from inside a hook — the machine is busy and the call will throw.
- Clean up timers, subscriptions, and external state in `destroy`, and start from a clean state in `onInit`: one plugin object may serve several wizards in a row.
- A plugin object serves one wizard at a time. Do not share one between two wizards that are on screen together.
- In an asynchronous `destroy`, use after the first `await` only what you captured before it: by then `onInit` may have run for the next wizard.
- If your plugin is async, make sure rejected promises do not escape — the machine isolates hook errors but a top-level unhandled rejection still reaches the runtime.
