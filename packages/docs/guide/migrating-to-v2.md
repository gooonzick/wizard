---
title: Migrating to 2.0
description: What changed in WizardKit 2.0 and how to update your code. Navigation and submit in the framework bindings now resolve a boolean and never reject, reset, cancel and destroy mean what they say while the wizard is working, a validation or a navigation no longer acts on data or a step that has changed under it, guards, progress and step statuses agree with each other on a finished wizard, and plugins and data listeners hear of things in the order they happened, across a remount as well. A navigation says what became of it, a target that fails to enter is taken back, and a completed wizard refuses Back. A restore puts the state back as it was saved and tells the plugins, and only a corrupt stored draft is cleared. Validators keep every message, a failing guard no longer makes validateAll reject, the state says when the first step is still being entered, and the context helper types work as a context.
---

# Migrating to 2.0

WizardKit 2.0 changes eight things:

- In the framework bindings (`@wizardkit/react`, `@wizardkit/vue`, `@wizardkit/svelte` and `@wizardkit/solid`), navigation and submit resolve a boolean and never reject. This is the change most applications have to act on, and most of this page is about it.
- In every package, `destroy()`, `cancel()`, `reset()` and `restore()` are stricter about a wizard that is in the middle of something, also when one of your own callbacks calls them while the wizard is calling it. See [Reset, cancel and destroy](#reset-cancel-and-destroy).
- In every package, a validation writes its answer only while the answer is still about the step and the question at hand, a validator that throws shows in the validation state, and a navigation or a submit is dropped when the data changes while it is being decided. An `onSubmit` may return a patch of the data, which is how a hook stores what its request produced, and a completion is not taken back once its handler has been called. See [Validation and data that changes](#validation-and-data-that-changes).
- In every package, a guard or a resolver that fails while the wizard only describes its state is reported once and never as an unhandled rejection, guard combinators stay synchronous, a completed wizard reports 100% with its closed steps skipped, and `validateAll({ updateStatuses: true })` takes its marks off again. See [Guards, progress and step statuses](#guards-progress-and-step-statuses).
- In every package, a plugin object serves one wizard at a time and is torn down before the next wizard gets it, a wizard that replaces another one starts from the draft its predecessor had not saved yet, listeners, field watchers and plugins hear data changes in the order they were made, and a plugin hook that fails late is not reported against a session it does not belong to. See [Plugins and data notifications](#plugins-and-data-notifications).
- In every package, the machine's navigation methods resolve what became of the move, so a binding resolves `false` for a move that was vetoed, superseded or dropped; a move whose target fails to enter is taken back; Back is refused on a completed wizard; and a binding's navigation flags no longer wait for a step the wizard has left. See [Navigation outcome and availability](#navigation-outcome-and-availability).
- In every package, `restore()` puts the validation state back as it was serialized instead of validating the restored step, plugins hear of a restore through a new `onRestore` hook (the analytics report follows a resumed session), and the persistence plugin clears a stored draft after a failed load only when the record is corrupt. See [Restore and persistence](#restore-and-persistence).
- In every package, several error messages under one key are kept (joined with `"; "`) by `combineValidators` and the schema validator, `validateAll()` resolves its summary when an `enabled` guard fails, the state says when the first step is still being entered (`isEntering`), and the context helper types are wizard contexts. See [Validators, readiness and types](#validators-readiness-and-types).

## What changed

`goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep` and `submit` now return `Promise<boolean>` and never reject. In 1.x they returned `Promise<void>` and rejected when the wizard did not move.

- `true`: the wizard moved, submitted or completed.
- `false`: it did not. There are four reasons:
  - Validation failed. The messages are in `validationErrors`.
  - The move was refused: another navigation or a `cancel()` is in flight, the wizard is completed (Back included), there is no step to go to, or the target is disabled.
  - A plugin vetoed it, or it was dropped: a `reset()`, `cancel()` or `restore()` superseded it, or the data changed while it was being decided. Nothing is reported.
  - Something threw: the definition's `onComplete`, a lifecycle hook, a resolver or a lazy step load. The error goes to the `onError` option. When no `onError` is set, it is logged with `console.error`. When the `onEnter` of the target threw, the wizard is back on the step it left.

You can call these methods from an event handler without `await` or `catch`.

One side effect: without an `onError` option, errors thrown inside your own callbacks (for example `onStateChange`) are now logged with `console.error`. In 1.x they were dropped silently.

## What did not change

- `cancel()` still rejects if the definition's `onCancel` throws. (An `onCancel` *callback* that throws no longer makes it reject: see [A listener is an observer](#a-listener-is-an-observer).)
- `validate()` and `validateAll()` still resolve for an invalid step and never reject for one. What `validate()` writes into the state has changed: see [Validation and data that changes](#validation-and-data-that-changes).
- `WizardMachine` still throws. `machine.goNext()` rejects with `WizardValidationError` or `WizardNavigationError`, so keep `try`/`catch` where you use the machine directly.

```ts
import { WizardValidationError } from "@wizardkit/core";

try {
  await machine.goNext();
} catch (error) {
  if (error instanceof WizardValidationError) {
    console.log(error.errors);
  }
}
```

## Update your code

### Remove empty catches

Before:

```tsx
<button onClick={() => void navigation.goNext().catch(() => {})}>Next</button>
```

After:

```tsx
<button onClick={() => navigation.goNext()}>Next</button>
```

### Replace try/catch with the result

Code that ran after a successful move used to sit after the `await` inside a `try`. Check the result instead.

Before:

```tsx
try {
  await navigation.goNext();
  setSaved(true);
} catch {
  // the wizard did not move
}
```

After:

```tsx
if (await navigation.goNext()) {
  setSaved(true);
}
```

### Show a failure message

In 1.x you caught the rejection and skipped `WizardValidationError`. In 2.0, do the same check in `onError`. `onError` receives validation failures too, and those are already shown from `validationErrors`. A move refused because another navigation is in flight does not reach `onError`.

Before:

```tsx
const [failure, setFailure] = useState<string>();
const wizard = useWizard({ definition, initialData });

const next = async () => {
  setFailure(undefined);
  try {
    await wizard.navigation.goNext();
  } catch (error) {
    if (!(error instanceof WizardValidationError)) {
      setFailure("Something went wrong. Please try again.");
    }
  }
};
```

After:

```tsx
const [failure, setFailure] = useState<string>();
const wizard = useWizard({
  definition,
  initialData,
  onError: (error) => {
    if (!(error instanceof WizardValidationError)) {
      setFailure("Something went wrong. Please try again.");
    }
  },
});

const next = () => {
  setFailure(undefined); // clear the old message before a retry
  void wizard.navigation.goNext();
};
```

With `WizardProvider`, pass `onError` as a prop of the provider. The [react-hook-form recipe](/recipes/react-hook-form-zod) shows the full pattern.

`onError` is also an option of `useWizard` in Vue, of `createWizardStore` and `createWizard` in Svelte, and of `createWizard` in Solid.

### Update type annotations

If you typed a helper that takes a navigation method, change its return type:

```ts
// 1.x
const move = (go: () => Promise<void>) => { /* ... */ };

// 2.0
const move = (go: () => Promise<boolean>) => { /* ... */ };
```

## Reset, cancel and destroy

These changes are in `@wizardkit/core` and reach every binding. They close gaps in 1.x, so most applications need no change, but each of them is a change of behaviour. The full contract is in [Reset, cancel and destroy while the wizard is working](./defining-wizards.md#reset-cancel-and-destroy-while-the-wizard-is-working).

### `destroy()` is terminal

In 1.x `destroy()` tore down the plugins and left a working wizard behind: a `submit()` that was waiting for its validator when a component unmounted went on to run `onSubmit` and `onComplete`, and every method could still be called.

In 2.0 a destroyed wizard does nothing more, from the call to `destroy()` on:

- An operation in flight stops at its next step: no further hook, validator, guard or resolver, no `onComplete`, no event. Its promise resolves. A `validateAll()` or a `canSubmit()` in flight stops the same way and answers "not valid".
- `goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep`, `submit` and `cancel` reject with the new `WizardDestroyedError`. In a binding, navigation and `submit` resolve `false`, as they do for every other refusal; `cancel` rejects.
- `validate()` and `validateAll()` run no validator and answer "not valid": `validate()` resolves `{ valid: false, errors: { general: "Validation error occurred" } }` and `validateAll()` a summary with `valid: false` and no steps. `canSubmit()` resolves `false`.
- `updateData`, `updateField`, `setData`, `reset`, `restore`, `setStepStatus` and `clearHistory` do nothing and do not throw. `destroy()` drops the field watchers, and `watchField()` on a destroyed wizard registers nothing.
- The frozen state keeps answering, without calling any of your code: `snapshot`, `currentStep`, `serialize()`, `getStepStatus()`, `visited`, `history`. A lazy step whose load answers after the destroy is not installed, so `currentStep` stays the object it was.
- The questions that are answered by calling your guards and transition resolvers are answered "none" without calling them: `getNextStepId()` and `getPreviousStepId()` resolve `null`, `getAvailableSteps()` resolves `[]`, `canNavigateToStep()` resolves `false`. `snapshot.progress.isLastStep` is what the wizard last found out for that step and data, and `false` when nobody had read the snapshot since the last change.

**What to change:**

- If you kept a "still mounted" flag or compared machine instances to ignore a completion that arrived after an unmount, you can remove it.
- If you call a machine after `destroy()` on purpose, for example to read a last value and then `reset()` it for reuse, create a new machine instead. A destroyed one cannot be revived.
- If you read `getNextStepId()`, `getAvailableSteps()` or `canNavigateToStep()` from a machine after you destroyed it, read them before. A destroyed wizard no longer runs your guards and resolvers to answer.
- If you cancel a wizard in the cleanup of an effect, check when that cleanup runs. What decides is whether the owner of the wizard has already destroyed it by then, not that the call is in a cleanup. The cleanup of an effect in the component that created the wizard (or below it) usually runs after the binding's own teardown: the wizard is destroyed, so `cancel()` rejects with `WizardDestroyedError` and `onCancel` (your server-side cleanup) does not run. In 1.x this worked by accident, on a wizard that had lost its plugins. A cleanup that is guaranteed to run before the wizard's owner is torn down still cancels. The place that is always right is where the user leaves, before the component unmounts:

```tsx
// 1.x: ran onCancel on a wizard that was already torn down
useEffect(() => () => void actions.cancel(), [actions]);

// 2.0: cancel first, then let the component go
const close = async () => {
  await actions.cancel();
  onClose();
};
```

### `cancel()` owns the wizard while its handlers run

In 1.x a wizard could be navigated, and even completed, while `definition.onCancel` was still running, and a second `cancel()` ran the handlers a second time.

In 2.0:

- While a cancel is pending, `machine.isBusy` is `true` (a binding shows `isNavigating`), and navigation and `submit()` are refused as busy: the machine rejects with `WizardNavigationError`, reason `"busy"`, a binding resolves `false`.
- A second `cancel()` while one is pending joins it. It returns the same promise and the handlers run once.
- A `cancel()` that a cancel handler makes while it is being called (before its first `await`) resolves at once and does nothing: it cannot join the promise that waits for that very handler. A handler that calls `cancel()` after an `await` joins its own cancel and never returns; do not do that.
- A `reset()` or a `restore()` during a pending cancel supersedes it: the cancel does not reset a second time when its handler answers, `events.onCancel` is not called if it had not been yet, and the promise of `cancel()` resolves. In 1.x the late reset wiped whatever had been entered since.

**What to change:** nothing, unless your UI relied on a wizard that stays usable during a slow cancel. Disable your navigation with `isNavigating` (or `isBusy`), which is on for the whole of the cancel now. If you call `cancel()` twice on purpose to run the handler twice, await the first call before the second.

### `reset()`, `cancel()` and `restore()` free the wizard at once

In 1.x a navigation that one of these superseded kept the busy lock until its own code returned. Until then every `goNext()` of the new session was refused as busy, with nothing in `onError` and no loading flag on. If the abandoned request never returned, the wizard never recovered.

In 2.0 the lock goes with the operation that held it: `isBusy` is `false` as soon as `reset()` or `restore()` returns, and after `cancel()` has finished. The abandoned operation still runs to its next `await` and stops there; it can neither write to the new session nor block it.

**What to change:** nothing in most applications. If you waited for the abandoned call before touching the wizard again, you no longer have to. Keep in mind that its request is still on its way: the wizard drops its interest in the answer, not the request.

### A superseded operation fails quietly

In 1.x, when the request of a superseded operation failed after the reset (a hook's `fetch` answering `401` because the session had ended), the error was delivered to `onError` and to the plugins' `onError` with the step and the data of the **new** session, and the machine's promise rejected.

In 2.0 a superseded operation reports nothing, whether its request succeeds or fails, and its promise resolves. This covers `onSubmit`, `onLeave`, `onEnter`, `onComplete`, a transition resolver, a guard, a plugin's `beforeTransition`, a cancel handler and the `onEnter` of the first step; a superseded validator was already silent.

**What to change:** if you relied on `onError` to learn that a request of an abandoned session failed, report it from the hook itself (`try`/`catch` around the request), where you still know which session it belonged to.

### A callback that ends the session is obeyed at once

The wizard calls your listeners in the middle of what it does: `onStepLeave` right before it leaves a step, `onStateChange` after every write, `onComplete` after a completion, and so on. In 1.x, and in the first 2.0 pre-releases, a listener that called `reset()`, `restore()`, `cancel()` or `destroy()` there was half obeyed: the operation that had called it went on with the line after the call. A `goNext()` whose `onStepLeave` listener reset the wizard still arrived on the next step (after a `destroy()`: on a destroyed wizard), `onComplete` fired with the data of the reset wizard, and `validate()` resolved "valid" for a wizard its `onValidation` listener had destroyed.

In 2.0 every call into your code is a place where the session can end, and the wizard looks again before it does anything else:

- The operation that called the listener commits nothing more and resolves.
- The recipients that would have been called next are not: no further event, watcher or plugin hears of something that belongs to a session that is over.
- `validate()` and `validateAll()` resolve "not valid".
- An `updateData` updater that ends the session writes nothing, and a write that an `onDataChange` listener answers with a reset is not delivered to the watchers and plugins after it.
- A `reset()` whose own `onStateChange` or `onReset` listener resets, restores or destroys again is taken over by that call: its remaining announcements are not made, and the first step is entered once, by the session that replaced it.

**What to change:** nothing, unless you relied on an event arriving after your own listener had reset the wizard. The usual case is "start over when the wizard completes": do it in the `onComplete` event (the last recipient of a completion), not in an `onStateChange` that sees `isCompleted`, or the plugins and `onComplete` never hear of the completion.

### Loading flags follow the session that owns them

Bindings only. In 1.x, and in the first 2.0 pre-releases, `reset()` and `restore()` forced the loading flags off twice, before and after the machine's reset, and the end of a `cancel()` forced them off once more. A move that your `onReset` (or `onStateChange`) started right there, as the first move of the new session, lost its flag: `isNavigating` was `false` while the wizard was navigating.

In 2.0 the flags of the session that ends are retired once, when it ends:

- A navigation that `onReset` or `onStateChange` starts during a `reset()`, a `restore()` or the reset a `cancel()` ends with keeps `isNavigating` until it has finished.
- `reset()` and `restore()` notify the loading slice once, not twice.
- When a `cancel()` starts, `isValidating` and `isSubmitting` of the work it supersedes go off at once (they stayed on until the cancel had ended); `isNavigating` is on for the whole of the cancel, as before.
- A `restore()` with a payload the wizard refuses supersedes nothing, and the work in flight keeps its flags (they were forced off).
- `destroy()` ends the last session: every flag that is on (`isNavigating`, `isValidating`, `isSubmitting`, `isLoadingStep`, `isEntering`) goes off, once, for the subscribers the slice still has (the refs, stores and signals that outlive an unmounted component) and for a read afterwards, and the operation that was in flight does not turn it back on when it ends. In the first 2.0 pre-releases the flag stayed `true` for good there (Vue, both Svelte APIs, Solid; the Vue binding stopped mirroring the slice before the manager was destroyed).

**What to change:** nothing, unless a test counted the notifications of the loading slice around a reset, or asserted a flag that stayed on after an unmount.

## A listener is an observer

This change is in `@wizardkit/core` and reaches every binding through its callbacks (`onStepEnter`, `onStepLeave`, `onComplete`, `onReset`, `onCancel`, …), which are the machine's `events`.

In 1.x, and in the first 2.0 pre-releases, an `events.*` listener that threw could make the operation that called it fail half-way. A `goNext()` whose `onStepEnter` threw rejected with the wizard already on the target, its history updated, and neither the state change that announces the move nor the plugins' `afterTransition` ever coming. A `reset()` whose `onReset` threw threw itself, after the state change that said `isEntering: true`, and never entered the first step: `isEntering` stayed `true`. An `onStepLeave`, `onSubmit` or `onComplete` that threw made the move or the submit reject, and an `onComplete` that reset the wizard and then threw made a completion that had been announced resolve `"superseded"` (a binding `false`). A failing `onCancel` event made `cancel()` reject.

In 2.0 **every listener is an observer**. What it throws (or, for `onCancel`, rejects with) is reported through `onError` and the plugins' `onError`, and changes nothing else: the operation goes on to its documented end and resolves the outcome it reached.

- `onStepEnter`: the move stands and is announced; the plugins' `afterTransition` runs; the error is reported after it (phase `"transition"`; `"lifecycle"` for the entry of the first step, which ends as usual and turns `isEntering` off). The navigation resolves `"done"`, a binding `true`.
- `onStepLeave`: the step is left and the target entered (phase `"transition"`).
- `onSubmit` and `onComplete`: the submit goes on, a completion stands (phase `"submit"` in `submit()`, `"transition"` in `goNext()`).
- `onReset`: `reset()` does not throw; the plugins hear of the reset and the first step is entered (phase `"lifecycle"`).
- `onCancel`: the wizard is reset, the error is reported after the reset (phase `"lifecycle"`), and `cancel()` **resolves**. A failing `definition.onCancel` is a handler, not a listener: `cancel()` still rejects with it.
- `onError`: a throw cannot be reported through itself. It is logged with `console.error`, and the plugins still hear of the original error.
- `onValidation`, `onDataChange` and `onStateChange` were isolated already.

A listener that ends the session (`reset()`, `restore()`, `cancel()`, `destroy()`) is obeyed first, and what it throws afterwards is not reported: in the first 2.0 pre-releases an `onStateChange` that reset the wizard and then threw had its error delivered to the new session's `onError`. A thrown value that is not an `Error` is reported as `new Error(String(value))`, and one that cannot be turned into a string (`Object.create(null)`) or looked at (a revoked `Proxy`) as an `Error` with the message `"A value that is not an Error was thrown"` and the value as `cause`; it used to make `reset()` throw a `TypeError` instead. An `Error` whose `message` getter throws no longer replaces a lazy load's `WizardStepLoadError` (`preloadStep()` rejected with the getter's error in the first 2.0 pre-releases): the message says `"An error whose message cannot be read was thrown"` and the original stays its `cause`; `validateAll()` and the logging and persistence plugins use the same text. A move or a completion that has been announced resolves `"done"` whatever happens after it. Hooks are unchanged: a throwing `onEnter` of a target takes the move back, and a throwing `onLeave`, `onSubmit` or `definition.onComplete` fails the operation. See [A listener is an observer](./api/core.md#a-listener-is-an-observer).

**What to change:** code that caught the rejection of a navigation, a `submit()` or a `cancel()` to learn that one of your own callbacks had failed gets that error in `onError` instead. Do not throw from a callback to stop a move: refuse it in a validator, veto it in a plugin's `beforeTransition`, or throw from a hook (`onLeave`, `onSubmit`).

## Validation and data that changes

These changes are in `@wizardkit/core` and reach every binding. The full contract is in [Validation and data that changes while the wizard is working](./defining-wizards.md#validation-and-data-that-changes-while-the-wizard-is-working).

### A navigation or a submit is dropped when its data changes

In 1.x `goNext()`, `goTo()` and `submit()` validated the data they found when they started and went on with the data they found when the validator returned. What a user typed while a slow check was running was committed without ever having been validated: the step was left and marked `"completed"`, and `onSubmit` and `onComplete` received values no validator had seen.

In 2.0 such an operation is decided on the data its validator was given. If the wizard data changes after the validator was called and before the step has been left (or the completion handler was called), the operation is dropped at its next step:

- Nothing further runs: no `onSubmit`, no plugin that has not been asked yet, no `onLeave`, no `onComplete`, and none of their events.
- The wizard stays on its step, with the status and the validation state it had. A verdict about data that is gone is not written, and an invalid one does not mark the step.
- Nothing is reported to `onError`, and the machine's promise resolves `"outdated"` (an operation that a `reset()` superseded resolves `"superseded"`); a binding resolves `false`.
- The same call made again starts from the validator, with the data as it is then. What had already run (the validator, `onSubmit`, a plugin that said yes, `onLeave`) runs again.
- A request of the operation that **fails** after the data changed (a rejected `onSubmit`, a resolver that throws, a lazy target that fails to load) is dropped with it: nothing is reported and the promise resolves. It was made for a move that is not going to be made.

This holds wherever the operation was waiting before it was committed: in the validator, in `onSubmit`, in an async transition resolver, in the load of a lazy target, in a plugin's `beforeTransition` and in `onLeave`. Two points lie after the commit, and a change there drops nothing: the `onEnter` of the target (the step has been left) and `onComplete` (see [The completion boundary](#the-completion-boundary)). `goPrevious()`, `goBack()` and `goTo()` with `skipValidation` validate nothing and are never dropped for a change.

A change of the data does not interrupt anything. The wizard notices it when the code it is waiting for returns, and is busy until then: typing does not free a wizard whose `onSubmit` never answers. Only `reset()`, `cancel()`, `restore()` and `destroy()` do that.

A change is what `onDataChange` reports: an `updateField()`, `updateData()` or `setData()` that changes at least one top-level field. A dependent field that your `onDataChange` writes in response to another write is written inside that write and is not a change "during" the navigation that follows.

**What to change:**

- Disable the inputs of a step while `isNavigating` or `isSubmitting` is on, if your validators, hooks or plugins take time. Nothing breaks without it, but a keystroke during a slow check now costs the user the click, where in 1.x it slipped through unvalidated.
- If your `onSubmit` writes wizard data (`machine.updateField()` or an action, typically the id of what it created on the server), **return them as a patch instead**, with `patchData()`. A write from a hook is a change like any other and drops the operation that called the hook, every time; the patch `onSubmit` returns is applied by the wizard as the operation's own write (see [`onSubmit` may return a patch of the data](#onsubmit-may-return-a-patch-of-the-data)):

```ts
// 1.x: worked, because nothing looked at the data again
.step("slot", (s) =>
  s.next("contact").onSubmit(async (data) => {
    const hold = await api.holdSlot(data.slot);
    wizard.updateField("holdId", hold.id); // 2.0: drops the goNext() that called onSubmit
  }),
)

// 2.0: return what the request produced, as a patch
.step("slot", (s) =>
  s.next("contact").onSubmit(async (data) => {
    const hold = await api.holdSlot(data.slot);
    return patchData({ holdId: hold.id });
  }),
)
```

- If a validator, a guard, a transition resolver, a plugin's `beforeTransition`, `onLeave`, or a listener of `onValidation`, `onSubmit`, `onStepLeave` or `onStateChange` writes wizard data while a step is being left, move the write. These stay pure: there is no patch for them, and a write from any of them drops the move. Keep what they learn in the context, return it from `onSubmit`, or write it in the `onEnter` of the next step, which runs after the step has been left.
- If you derive wizard data in a framework effect (`useEffect`, `watch`, `$effect`) and have a handler that writes a field and navigates in one go, the effect's write can land while the navigation is being decided, and then drops it: the effect runs after the handler. (With a default Vue `watch`, `updateField("plan", "team"); goNext()` in one handler stays on the step.) Either move the derivation into `onDataChange`, which runs inside the write, or, simpler where it fits, write the field and what depends on it in one `updateData()` before you navigate.
- Make `onSubmit` and `onLeave` safe to run twice for one step, if they were not already: a dropped operation has run them, and the second click runs them again. `onComplete` is not among them: once it has been called, the wizard is completed when it answers.

### `onSubmit` may return a patch of the data

New in 2.0. `SubmitHandler<T>` returns `void | DataPatch<T>`, directly or as a promise, and `patchData()` (exported from `@wizardkit/core`) makes the patch:

```ts
import { patchData } from "@wizardkit/core";

.onSubmit(async (data) => {
  const order = await api.createOrder(data);
  return patchData({ orderId: order.id });
})
```

The wizard applies the patch as the operation's own write, **if the data is still what the operation validated** (if the user typed meanwhile, the move is dropped and the patch with it). The write reaches `onDataChange`, the watchers and the plugins like any other; the `onSubmit` event, the `next` transition, the guards, `beforeTransition`, `onLeave` and `onComplete` see the data with the patch; the step is not validated a second time. A lazily loaded `onSubmit` may return a patch as well.

**What to change:**

- Nothing for an `onSubmit` that returns something by accident. Only a value made by `patchData()` is a patch; anything else a handler returns is ignored, as in 1.x, a plain object too: `(data) => api.save(data)` writes nothing when it resolves the response body. In the first 2.0 pre-releases a returned plain object was applied as a patch: wrap it, `return patchData({ ... })`. `patchData()` throws a `TypeError` for anything but an object of fields.

- Type your definitions. Because a definition now also *produces* data of type `T`, `WizardDefinition<T>` and `WizardStepDefinition<T>` are invariant in `T`. A definition typed for `WizardData` (or `Record<string, unknown>`) is no longer assignable where one for your data type is expected, and `new WizardMachine(definition, ctx, data)` takes its data type from the definition, not from the data you pass: with a `WizardDefinition<WizardData>` the fields of `machine.snapshot.data` are `unknown`. Use `createWizard<MyData>(...)`, `createLinearWizard<MyData>(...)` or `WizardDefinition<MyData>`.

### The completion boundary

In 1.x a change of the data while `definition.onComplete` was running went through unnoticed: the wizard completed, and the `onComplete` event and the plugins were handed data that differed from what the handler had sent. The first 2.0 pre-releases dropped the completion instead, which was worse: the handler had run, the wizard stayed open, and the next submit ran the handler again.

In 2.0 calling the completion handler is the point of no return:

- The payload is captured before the handler is called: the data that was validated, with the patch of `onSubmit`. The handler, every plugin's `onComplete` and the `onComplete` event receive that payload.
- When the handler has answered, the wizard is completed, whatever was written to the data while it worked. A second `submit()` is refused as "already completed".
- What was written meanwhile stays in `snapshot.data`: the data is yours, and the wizard does not take a write back. What was completed is the payload.
- A handler that throws leaves the wizard open and is reported, also when the data changed meanwhile.
- `reset()`, `restore()`, `cancel()` and `destroy()` during the handler still supersede the completion.

**What to change:** if a page shows "what you sent" after completion, read it from the payload of `onComplete`, not from the wizard's data, or disable the inputs while `isSubmitting` is on. If your `onComplete` was written to be safe against a second run for the same submit, it no longer has to be for this reason; a retry after a *failed* handler still runs it again.

### The validation state belongs to the latest validation of the current step

In 1.x a `validate()` wrote its answer into whatever the state was when its validator returned. Two checks of one field answered out of order left the older answer on screen, a late "valid" cleared the error and the `"error"` mark of a move that had just been refused, and a check that was answered after the user had gone Back put its errors on the step they had gone to.

In 2.0 an answer is written only while it is the answer of the latest validation of the step the wizard is on. A `validate()` that a newer validation overtook, or whose step was left, resolves what its validator answered and writes nothing; no `onValidation` fires for it.

One exception, on purpose: the validation that `goNext()`, `goTo()` or `submit()` runs for itself writes the verdict it acts on whenever the data is still what it validated, also when a `validate()` that was started after it has answered first. A move that is refused always shows why. So when a slow check of a `goNext()` answers "taken" after a quicker `validate()` said "available" about the same value, the state shows "taken", the step is marked `"error"` and the move is refused; the user's next click validates again. (When the data changed in between, the move is dropped and writes nothing, see above.)

**What to change:** nothing. If you kept a request counter or compared step ids to ignore a stale answer, you can remove it.

### A validator that throws shows in the validation state

In 1.x a validator that threw made `validate()` resolve `{ valid: false, errors: { general: "Validation error occurred" } }` and left `isValid` and `validationErrors` as the validation before had left them: a step could be marked `"error"` with `isValid: true`, and `await actions.validate(); if (validation.isValid) …` took a check that had failed for one that had passed.

In 2.0 the state holds what the call resolves: `isValid` is `false` and `validationErrors` is `{ general: "Validation error occurred" }`. The exception still goes to `onError` (once, also when a `goNext()` or a `submit()` is refused for it), and `onValidation` fires with the failed verdict. `validate()` on a lazy step whose load fails does the same, with `{ general: "Failed to load step" }`.

**What to change:**

- If you render every entry of `validationErrors`, a failed check now shows "Validation error occurred" next to the message you show from `onError`. Render the `general` entry as it is, replace it with your own wording, or skip it where the `onError` message is enough.
- If you relied on `isValid` staying `true` through a failed check to keep a button enabled, enable it from your own state.

### Overlapping validations are reported correctly

In 1.x one flag of the machine recorded "this failure has been reported". Two validations in flight wrote it for each other: a `goNext()` that was refused while another `validate()` threw was missing from `onError`, and a `validate()` that started right after a validator had thrown made that one failure arrive twice.

In 2.0 every refused move is reported exactly once, and a validator that throws is reported exactly once.

**What to change:** nothing, unless you counted `onError` calls to work around it.

### A superseded `machine.validate()` resolves "not valid"

The guide already said that a `validate()` superseded by `reset()`, `cancel()` or `restore()` resolves `{ valid: false, errors: { general: "Validation error occurred" } }`. In 1.x it did so only when the supersession came during the load of a lazy step or when the validator threw; otherwise it resolved what the validator answered, so `if ((await machine.validate()).valid)` went on with a wizard that had been reset.

In 2.0 it resolves the documented result in every case, also after `destroy()`. Nothing is written and nothing is reported, as before. The bindings' `validate()` resolves nothing and is not affected.

`validateAll()` follows: a run that `reset()`, `cancel()`, `restore()` or `destroy()` supersedes asks no further guard, calls no further validator, and resolves `{ valid: false, steps: [], firstInvalidStepId: null, invalidStepIds: [] }`. In 1.x it finished, with the validators of the steps it had not reached yet running on the data of the reset wizard, and resolved a summary that mixed the two sessions.

**What to change:** nothing, unless you read the validator's own answer from a call you had superseded on purpose. Call the validator yourself for that.

## Guards, progress and step statuses

These changes are in `@wizardkit/core` and reach every binding.

### A guard or a resolver that fails outside a navigation

The wizard calls the `next` transition of the current step, and the `enabled` guard of the step it leads to, when its state is read: it needs them for `progress.isLastStep`. It cannot wait for a promise there. In 1.x it dropped the promise, and one that rejected was an **unhandled rejection** every time the state was read after a change, which in a binding is on every keystroke: a Node process exits on those, and an error tracker fills up. An `async` resolver or guard that could fail was enough, and so was any guard built with `andGuards` / `orGuards` / `notGuard`, because those were always asynchronous.

In 2.0:

- Such a promise is never an unhandled rejection.
- A failure found there, by a throw or by a rejection, is reported through `onError` (plugins: phase `"transition"`) **once for the step and the data it failed for**. In 1.x a callback that threw was reported once per state change, so a validation verdict or a status written on the same step reported it again; a rejection was not reported at all.
- A rejection that arrives when the wizard is no longer in that state (another step, other data, after `reset()` / `cancel()` / `restore()` / `destroy()`) is dropped.
- The transition and the guard are called once for a step and the data it holds, not once per state change. A `goTo()` that validates a step before it leaves it no longer asks that step's resolver once more, and no longer reports its failure during a move that goes through.

The navigation that needs the answer still asks again and reports its own failure: `machine.goNext()` rejects, a binding's `goNext()` resolves `false`, and `onError` is called. A binding's navigation slice still computes `canGoNext`, `isLastStep` and `availableSteps` in the background and reports what fails there.

**What to change:**

- Remove `.catch(() => {})` wrappers, `process.on("unhandledRejection")` filters and "never reject, always throw synchronously" rules that you added for this.
- If you count `onError` calls: an `async` resolver or guard that rejects for the state the wizard is in is now reported by a bare `WizardMachine` whose snapshot you read, where it was reported by nothing before. In a binding it is reported once by the machine in addition to the report of the navigation slice.
- Keep resolvers and guards free of side effects. They were always called more often than the user navigates; see [When the wizard asks on its own](./core-concepts.md#when-the-wizard-asks-on-its-own).

### `andGuards`, `orGuards` and `notGuard` are as synchronous as their parts

In 1.x the three combinators returned an `async` function whatever their parts were. A wizard guarded with them was an asynchronous graph: `progress.isLastStep` was `false` on a last step where the same guard written as one function gave `true`, and a guard that threw inside a combinator rejected.

In 2.0 a combined guard returns a boolean while every guard it asks returns one, and a promise from the first guard on that returns a promise. The guards are asked in order and no further than the one that decides, as before. The type is unchanged (`StepGuard<T>`, which returns `boolean | Promise<boolean>`).

```ts
const wantsInvoice = andGuards(isBusiness, (data) => data.needsInvoice);

wantsInvoice(data, ctx); // 1.x: Promise<boolean>   2.0: boolean
await wantsInvoice(data, ctx); // boolean in both
```

**What to change:**

- If you call a combined guard yourself and use `.then()` on the result, `await` it instead, or call `evaluateGuard(guard, data, ctx)`, which always returns a promise. TypeScript already refused `.then()` on a `StepGuard` result.
- `progress.isLastStep` (and the `canGoNext` / `isLastStep` a binding shows before its background computation has answered) can now be `true` on a step whose way forward is closed by combinator guards. If you worked around the `false`, for example with a button label of your own, you can remove that.
- A guard that throws inside a combinator of plain functions now throws. Inside the wizard nothing changes for you: it is reported the same way.

### A completed wizard reports 100%, and the steps its last answers close are skipped

In 1.x completing the wizard marked the last step `"completed"` and left everything else as the last navigation had left it:

- the function `enabled` guards were not asked about the final answers, so a step that the last answer closed stayed `"pristine"` and counted: a finished survey showed 91%, while `getAvailableSteps()` no longer listed the step;
- `progress.percentage` was `completedSteps / enabledSteps`, so a wizard that ended early, jumped over steps with `goTo()` or left a step with Back completed below 100%, against the documentation.

In 2.0:

- Completing asks the function guards once more, before `definition.onComplete` runs, and applies the answers in the state change that announces the completion: a step whose guard says no is `"skipped"`, a `"skipped"` step whose guard says yes is `"pristine"`. A guard that fails there never fails the completion; it is reported once (phase `"transition"`).
- `progress.percentage` is `100` on a completed wizard. The other fields stay truthful: `completedSteps` counts the steps whose status is `"completed"` and is not raised to `enabledSteps`, and a step that was jumped over or left with Back keeps `"pristine"` / `"visited"`.

`percentage` can still be `100` before completion (every enabled step completed while the user is back on one of them). `isCompleted` is what says the wizard is finished.

**What to change:**

- Remove code that forced a progress bar to 100% on `isCompleted`, and `setStepStatus(step, "completed")` calls made on completion for that purpose.
- If you derived "every step was completed" from `percentage === 100`, compare `completedSteps` with `enabledSteps`.
- A wizard with function guards now asks them once more on completion, before `onComplete`. A change of the data while they answer drops the `submit()` / `goNext()`, like a change during the validator does.

### `clearHistory()` keeps disabled steps skipped

In 1.x `clearHistory()` reset every status to `"pristine"` (or `"active"`, or `"skipped"` for a static `enabled: false`) and did not ask the function guards: a step whose guard says no counted in the progress until the next navigation.

In 2.0 such a step stays `"skipped"` in the state change of the call, and the function guards are asked again with the current data right after, as after `reset()`. A second `onStateChange` follows only if an answer differs from what the statuses said. An answer about data that was written while the guard was deciding is not used: the guards are asked again about the data as it is.

**What to change:** nothing, unless you counted on exactly one `onStateChange` per `clearHistory()` in a wizard with function guards whose data changed since the last navigation.

### `validateAll({ updateStatuses: true })` takes its marks off again

In 1.x the option only ever added `"error"` marks. A step that a later call found valid kept its mark until the user entered it, and so did a step that was no longer validated because its guard had turned false: a review page showed red steps under a summary that said everything was valid.

In 2.0 a call with `updateStatuses: true` also takes off the marks that an earlier such call put on steps that are valid or disabled now, and gives each step back the status its mark replaced: `"completed"`, `"visited"`, `"pristine"`, and `"active"` or `"completed"` for the current step. A step that is disabled now becomes `"skipped"` at once; a step that was `"skipped"` when it was marked and is enabled now becomes `"pristine"`. `validate()` on the current step takes such a mark off the same way.

Only the marks of `validateAll` itself are taken off. An `"error"` from a refused `goNext()` / `goTo()` / `submit()`, one you set with `setStepStatus()`, and one that came with a `restore()`d state stay. See [Validating All Steps](./core-concepts.md#validating-all-steps).

**What to change:**

- Remove code that cleared the marks by hand after a valid run (`setStepStatus()` in a loop, a walk through the steps).
- If you want a mark to stay whatever the next run finds, set it with `setStepStatus(stepId, "error")`: that mark is yours.
- A run that finds nothing to mark and nothing to take off still emits no `onStateChange`; a run that takes marks off emits one, where in 1.x a valid run emitted none.

## Plugins and data notifications

These changes are in `@wizardkit/core` and reach every binding. The contract is in the [Plugins guide](./plugins.md#the-life-of-a-plugin-on-a-wizard) and under [Reacting to data changes](./core-concepts.md#reacting-to-data-changes).

### A plugin object serves one wizard at a time

In 1.x `machine.destroy()` awaited each plugin's `destroy()` before it called the next one. A caller that could not wait (the cleanup of an effect) had destroyed one plugin, the last, when the next wizard was built from the same plugin objects in the same task: every other plugin saw `onInit`, `onInit`, `destroy`. React StrictMode does exactly that on every mount, and so does a remount with a `plugins` array that is defined outside the component. The persistence plugin then took itself for destroyed and silently saved nothing; the analytics plugin reported a drop-off for the wizard on screen.

In 2.0:

- **`machine.destroy()` and `removePlugin()` have called `destroy()` when they return**, in reverse registration order. The promise waits only for what those calls returned.
- **A wizard that is built from a plugin object another wizard still holds takes it over.** The first wizard calls the plugin's `destroy()` and goes on without it; several plugins taken from one wizard are torn down there in the reverse of that wizard's registration order. This is the order of a keyed remount in React, where the new wizard gets its plugins when it commits and the old one is destroyed afterwards. A plugin that a `destroy()` registers on yet another wizard stays there: the registration made last wins, and the one it interrupted goes on without that plugin.
- `machine.use()` takes several plugins (`machine.use(a, b, c)`): they are registered together and then initialised in order, as the plugins passed to the constructor are.
- So a plugin sees `onInit`, hooks, `destroy`, `onInit`, hooks, `destroy`, … and never two wizards at once, whatever its place in the list.

**What to change:**

- Two wizards that are **on screen at the same time** must not share plugin objects any more: the one that was built last has them, the other one has none. Create the plugins per mount (`useMemo` in React; inside `setup` or the component function elsewhere). In 1.x both wizards called into the one object, which mixed their state up.
- A plugin whose `destroy()` is `async` must use, after its first `await`, only what it captured before it: the plugin may have been initialised for the next wizard by then. See [An Asynchronous `destroy()`](./plugins.md#an-asynchronous-destroy).
- If you registered a stateful plugin **last** to make it survive StrictMode, you can register it where it belongs.
- A second `await machine.destroy()` resolves at once, as before; only the first one waits for the plugins.

### React attaches the plugins when the wizard commits

In 1.x `useWizard` and `WizardProvider` passed the plugins to the machine they built while rendering. React builds wizards it never shows: a render that suspends or is discarded (a transition to a component that suspends), a render that throws, the first render of a StrictMode mount under React 18. With the take-over above, such a wizard took the plugin objects away from the wizard on screen, whose edits then reached no persistence or analytics plugin, and nobody ever destroyed it.

In 2.0 (`@wizardkit/react`) the machine is built without its plugins while rendering, and they are attached (`machine.use(...plugins)`) in a layout effect when the component commits. A render that React does not commit takes and initialises nothing. A plugin that changes the wizard in its `onInit` (the persistence plugin restoring a draft from a synchronous storage) is shown in the first paint: the hook renders once more, before the browser paints, when the state changed. Vue, Svelte and Solid are unchanged.

**What to change:**

- Plugins are not initialised during the server render any more (layout effects do not run there). A plugin that did work on the server in `onInit` does it on the client.
- Code that read the restored state **during the first render pass** (a `useState` initializer that reads `state.data`) sees the initial data in that pass; the restored data arrives in the re-render before the paint. Derive from `state` on every render, or read it in an effect.
- `onInit` of the plugins, and the restore callbacks of the persistence plugin over a synchronous storage, run during the commit rather than during the render.

### Notification hooks are called synchronously, and fail quietly once their session is over

`beforeTransition` and `afterTransition` are awaited one plugin after the other, as before. Every other hook is a notification, and in 2.0 **all plugins are called synchronously, in registration order**: `onReset`, `onDataChange` and `onError` join `onInit` and `onComplete`, which already were. In 1.x the second plugin was called a microtask after the first, or after the promise the first one returned had settled, so a slow plugin delayed, and could reorder, what the plugins after it heard.

A notification hook that fails (it throws, or its promise rejects) is still isolated and reported through `onError`, with these changes:

- the report carries **the step and the data the hook was called on**, not those of the wizard at the time the rejection arrives;
- a hook that **throws** is reported once the notification has reached every plugin. A plugin registered after the failing one now hears "reset" and then "that plugin's `onReset` failed"; in 1.x it heard them the other way round for `onReset` and `onDataChange`;
- a failure that arrives **after the session has ended** (`reset()`, `cancel()`, `restore()`) or **after `destroy()`** is not reported at all, like the late error of a superseded navigation. In 1.x it was reported with the step and the data of the session after it, and it reached `onError` of a destroyed wizard;
- **`onInit`** is reported across a reset (it belongs to the plugin, not to a session), and not once the plugin was removed or the wizard destroyed. A plugin whose `onInit` failed stays registered, as before;
- **`destroy()`** is always reported. A `destroy()` that throws during `machine.destroy()` now also reaches the `onError` of the plugins registered before it, which are torn down after it; in 1.x no plugin heard of it.

**What to change:** nothing, unless a plugin relied on being called a microtask later than the one before it, or an error tracker counted the failures of requests that outlived their session. Report those from the plugin that sent the request.

### Data changes are announced in the order they were made

`onDataChange` may write, which is how a dependent field is kept. In 1.x that write was announced, to everyone, from inside the write: the field watchers and the plugins heard of the dependent field *before* the change that caused it, and their last call carried data that was already out of date (a plugin that mirrored the data ended up with a total the wizard never held).

In 2.0 every write is still made at once, and the changes are announced one at a time in the order they were made: `onDataChange`, the watchers of the changed fields, then the plugins, each with the data before and after that change. A write made from inside one of these calls, or from the `onStateChange` of a write, is announced after the change it was made in has reached everyone. Everything has been written and announced when the outermost `updateField()` / `updateData()` / `setData()` returns, so a dependent field still counts as part of the write that caused it.

**What to change:**

- A listener that **marked its own writes with a flag** has to do it differently: its own write is announced after `updateField()` has returned to it.

  ```ts
  // 1.x: the nested call arrived while the flag was on
  onDataChange: (prev, next, changed) => {
    if (!cascading) clearNotice();
    cascading = true;
    machine.updateData((data) => ({ ...data, ...derive(next, changed) }));
    cascading = false;
  },

  // 2.0: remember what was written
  onDataChange: (prev, next, changed) => {
    if (next !== ownWrite) clearNotice();
    machine.updateData((data) => (ownWrite = { ...data, ...derive(next, changed) }));
  },
  ```

- A watcher or a plugin that **compensated for the reversed order** (it read `machine.snapshot` and ignored its arguments) can use the arguments. Reading the snapshot still works: it holds every write that was made.
- Listeners that answer every change with another one, without ever settling, overflowed the stack in 1.x. In 2.0 a write that would be the 101st link of a chain of writes, each made in response to the one before (from `onDataChange`, a field watcher, a plugin or `onStateChange`), is not made, and the loop is reported through `onError` (phase `"data"`). Every write that is made is announced. A listener may make any number of writes side by side in response to one change: the limit is on the depth of the chain, not on the number of writes.

### A write from inside an `updateData` updater is announced as what it is

An updater that wrote to the wizard itself (`machine.updateField("y", 1)` from inside `updateData`) and then returned an object computed from the data it had been handed undid its own write, silently: every listener had been told `y: 1`, the data held `y: 0`, and the second `onDataChange` did not mention `y`.

In 2.0 the outcome is the same (the updater's result is the new data, whole), and nobody is misinformed: the write of the updater is announced against the data as it is when the updater returns, so `prevData.y` is `1` and `changedFields` contains `y`.

**What to change:** return every field you want to change from the updater, or write the other field after `updateData()` has returned. An updater should compute and nothing else.

### A wizard that replaces another one finds its draft

With `createPersistencePlugin`, what was typed inside the debounce window (300 ms by default) was written a microtask after `destroy()`, which a binding does not await. A wizard that was built in the same task (a new `key`, a route change, a "start over" that remounts) loaded before that write, started without what was typed last, and overwrote it with its first save.

In 2.0:

- `destroy()` calls the adapter before it returns: a synchronous storage has been written, an asynchronous one has been sent the request. `plugin.flush()` and `plugin.clear()` do the same.
- A plugin that loads a record first looks at the other persistence plugins of the page that keep **the same record**: it starts from the snapshot one of them still holds back, and waits for a write that is in flight. A held-back write is dropped once another wizard schedules a newer write of the record, so a draft that the new wizard discarded is not written back by the teardown of the old one.
- Which plugins keep the same record is said by the new optional `WizardPersistenceAdapter.key`. The built-in Web Storage adapters set it, for the same storage object and key, and set it to `null` where there is no storage (on the server): such an adapter names no record, and two plugins that share it share nothing, so one request's draft never reaches another.
- No two adapter calls for a record overlap, also when the adapter or `beforeSave` calls the plugin back (a `plugin.clear()` from inside `save()` is made after that save).
- A record that a load throws away (of another version, expired, malformed, or of a completed wizard) is cleared only while nobody has scheduled a write of it since that load began.

**What to change:**

- A **custom adapter** that is created per mount (`useMemo(() => createPersistencePlugin({ adapter: myAdapter(id) }), [])`) should get a `key` that names its record (`` key: `draft:${id}` ``), or be shared as one object. Without either, the plugin cannot know that two adapter objects are one record, and behaves as in 1.x for a same-task replacement.
- If you pass the built-in adapters a **storage wrapper**, hand every mount the same wrapper object: the identity of the record is the storage object and the key.
- Code that relied on a pending save being written *a microtask after* `destroy()` or `flush()` now finds it written when the call returns.
- **In tests**, destroy a wizard (or unmount its component) before the next test builds one over the same storage object and key. A wizard that is still alive and holds a save back hands that snapshot to the next wizard of the same record, whatever the test did to the storage in between. A storage object per test avoids it as well.
- A debounced save over a synchronous adapter is still written by a timer, and after a transition, a completion or a reset one microtask later, as before.

## Navigation outcome and availability

These changes are in `@wizardkit/core` and `@wizardkit/state` and reach every binding.

### The machine says what became of a move

`WizardMachine.goNext()`, `goPrevious()`, `goBack()`, `goTo()`, `goToStep()` and `submit()` resolve a `NavigationOutcome` (exported from `@wizardkit/core`) where they resolved `undefined`:

```ts
type NavigationOutcome = "done" | "vetoed" | "superseded" | "outdated";
```

- `"done"`: the move was made or the wizard completed (also `submit()` on a step with a next step, and `goTo()` the current step). Also when a listener of the state change that announced it, of `onComplete` or a plugin's `afterTransition` ends the session afterwards.
- `"vetoed"`: a plugin's `beforeTransition` returned `false`.
- `"superseded"`: `reset()`, `cancel()`, `restore()` or `destroy()` came before the move or the completion was announced.
- `"outdated"`: the data changed while the move was being decided (see [A navigation or a submit is dropped when its data changes](#a-navigation-or-a-submit-is-dropped-when-its-data-changes)).

Refusals and failures still reject. Before this change a binding could not tell these apart from a move that was made: `if (await goNext())` took a vetoed move, and a move that a `reset()` or `cancel()` superseded or a change of the data dropped, for one that happened. **A binding now resolves `false` for all three**, and `true` only for `"done"`.

**What to change:**

- In a binding, code that treated `true` as "the button was handled" and relied on it after a veto or a reset now gets `false`. If you vetoed moves from a plugin and compared `currentStepId` before and after to tell a veto from a move, drop the comparison.
- With `WizardMachine`, `await machine.goNext()` keeps working. A type annotation does not: a helper typed `() => Promise<void>` that is given a navigation method, or a class that overrides one with `Promise<void>`, fails to compile. Type it `Promise<NavigationOutcome>`, or `Promise<unknown>` where the value does not matter:

  ```ts
  // 1.x
  const run = (go: () => Promise<void>) => go();
  // 2.0
  const run = (go: () => Promise<NavigationOutcome>) => go();
  ```

### A target that fails to enter is taken back

In 1.x a navigation whose target step threw in its `onEnter` was refused (the machine rejected, a binding resolved `false`), and the wizard was on the target all the same: the step was shown without what its `onEnter` was to load, the next Next left it without trying again, and its `onLeave` ran for a step that had never finished entering.

In 2.0 the move is taken back: the wizard is on the step it left, with the statuses, history, visited list and validation state it had before the attempt, and one `onStateChange` says so. The error is still reported once (phase `"transition"`), and the call still rejects (a binding resolves `false`). Data written during the `onEnter` stays. The same click is a real retry.

**What to change:**

- What the source side ran before the target was entered has run and is not taken back: the validator, `onSubmit`, the plugins' `beforeTransition`, `onLeave` and the `onStepLeave` event. They run again on the retry. Make them safe to run twice (an idempotency key, a request the server recognises).
- Remove workarounds that kept "the step that failed to enter" and offered a retry by going back and forth (`goPrevious()` then `goNext()`): the user presses the same button again.
- An analytics or logging plugin that resynced to the target step on a `"transition"` error now finds the wizard on the step it was on. The built-in analytics plugin needs nothing.

### Back is refused on a completed wizard

In 1.x `goPrevious()` and `goBack()` moved a completed wizard, which `goNext()`, `goTo()` and `submit()` then refused for good, and ran the hooks of the steps again on the way. In 2.0 they reject with `WizardNavigationError` ("Wizard is already completed") before any hook runs, like the other moves, and the refusal is reported to `onError`. `snapshot.canGoBack` is `false` on a completed wizard, and a binding's navigation slice reports `canGoPrevious: false` and `canGoNext: false` (also when the data is changed after the end).

**What to change:** a page shown after the completion offers `reset()` (start again), not Back. If users must be able to correct an answer, show a review step before the completion.

### The navigation flags do not wait for a step the wizard has left

In 1.x a binding computed its navigation slice one computation at a time. While a slow `next` resolver of one step was waiting, nothing newer was computed: after a `reset()` the first step showed the `canGoPrevious` and `availableSteps` of the step before, and on the step with the resolver itself `canGoPrevious` and `availableSteps` were those of the step the wizard came from, until the resolver answered.

In 2.0 every change starts a computation and the latest one wins; an answer for a step or a session the wizard has left is dropped, and so is its failure. `canGoNext` and `isLastStep` wait for the `next` resolver; `canGoPrevious` and `availableSteps` land a task after they are answered when the resolver is still waiting.

**What to change:** nothing, unless a test counted navigation notifications: while a resolver is slow, the slice can now change twice (the answers that are in, then the resolver's). A resolver or a guard is asked once per change of the data, also while an older question is still waiting.

### A plugin that has left has no say in a move

A plugin's `beforeTransition` can be pending while the plugin leaves the wizard: it is removed, a wizard that is built from the same plugin object takes it over, or it is removed and registered again. In 2.0 such a plugin's answer is ignored, as if it had allowed the move, and its rejection is not reported against the wizard it left; the plugins after it are asked as usual. In the first 2.0 pre-releases its `false` still vetoed the move of the wizard it had left.

A plugin that an earlier plugin's `onInit` removes and registers again, during the initialisation of one batch (`machine.use(a, b)` or the constructor's plugins), is initialised once, by the registration that is current; it used to be initialised twice.

**What to change:** nothing.

### The analytics plugin starts from the wizard it finds

`createAnalyticsPlugin` seeds its session in `onInit` from the wizard as it finds it, as it does on a restore: the steps the wizard has visited count as visited (a `goTo` back to one is a backtrack), and a completed wizard is a finished session (`completed: true`, no timer, no `onStepView`, no drop-off). In the first 2.0 pre-releases a plugin registered after the persistence plugin, which restores a draft from a synchronous storage inside its own `onInit`, was not told of that restore and reported a restored completed wizard as active.

**What to change:** nothing. A plugin added with `machine.use()` to a wizard that is already under way no longer reports `onStepView` for a completed wizard.

## Restore and persistence

These changes are in `@wizardkit/core` and reach every binding through `actions.restore()` and the persistence plugin.

### `restore()` puts the validation state back as it was serialized

In 1.x `restore()` wrote the serialized state and then validated the restored step on its own, a moment later: a second `onStateChange`, and the "required" messages of a step the user had only just arrived on. `isValid` and `validationErrors` of the snapshot were overwritten, so `serialize()` after a `restore()` did not return what was restored.

In 2.0 `restore()` runs no validator. `isValid`, `validationErrors` and the step statuses come back as they were serialized (an explicit status of the current step as well: a `"skipped"` or `"pristine"` set with `setStepStatus()` used to come back as `"active"`), the restore emits one `onStateChange` of its own, and `serialize()` → `restore()` → `serialize()` is a round trip. A stale `isValid: true` on data that is not valid lets nothing through: `goNext()`, `goTo()`, `submit()` and `canSubmit()` validate the step themselves before they act. A lazy step that is restored before it was loaded is still loaded right away, without being validated; that load is announced like any other, so the restore's state change is followed by two more (`isLoadingStep` on, then off).

**What to change:** if you relied on the errors of the restored step being shown after a reload, call `validate()` (`actions.validate()` in a binding) after the restore. If you hid the messages of a restored step until the user pressed Next, you can drop that: they are the ones that were on screen when the draft was saved. A test that waited for the second state change of a restore no longer needs to.

### Plugins are told about a restore

`WizardPlugin` has a new optional hook, `onRestore(state)`. It is called after the `onStateChange` of every `restore()`, whoever called it (the persistence plugin, `actions.restore()`, your code), with the state as the wizard holds it now. It is a notification like `onReset`: every plugin synchronously in registration order, a failure reported with phase `"lifecycle"`, nothing delivered once a listener has ended the session. A plugin whose `onInit` has not been called yet is not told: that happens when an earlier plugin restores from its own `onInit` (the persistence plugin over a synchronous adapter), and the plugin's `onInit` then finds the restored state.

`createAnalyticsPlugin` uses it: a restore starts its session afresh on the restored step (with `onStepView` for it), whichever of the persistence and the analytics plugin is registered first, and `reset()` restarts it on the wizard's initial step, also after a restored session. In 1.x the report stayed on the initial step when the analytics plugin was registered first, and went back to the restored step after a reset when it was registered second, booking the time to the wrong step either way. `createLoggingPlugin` logs `restore @ step "<id>"`. A persistence plugin whose asynchronous load is still out when the application restores a state of its own drops that late load (`"stale"`).

**What to change:** nothing, unless you counted on the analytics report of a resumed session: `startedAt` and `stepTimings` now start at the restore. You no longer need to register the persistence plugin before the analytics plugin for the report to be right.

### A failed load clears the stored draft only when the record is corrupt

In 1.x a record that the built-in adapters could not parse (a write cut off by a crash) was reported and left in the storage, to fail again on every page load until the first save of a new wizard overwrote it.

In 2.0 the persistence plugin clears the stored record after a failed load **only when the failure says the record is corrupt**: a `WizardRestoreError`, which the built-in adapters throw for a value that is not JSON, and which the plugin raises itself for a malformed envelope or a state `restore()` refuses. Any other failure of `load()` (a server that cannot be reached, a refused request, an exception of your own adapter) keeps the record: the draft is there for the next page load. As before, nothing is cleared when a write of the record was scheduled while the load was out.

**What to change:** a custom adapter whose stored value can be corrupt should throw (or reject with) a `WizardRestoreError` for it, so that the plugin clears it; anything else it throws keeps the record. If your application removed an unreadable record itself in `onRestoreError`, it can stop doing so for the built-in adapters.

### `serialize()` leaves out a move whose target is still entering

While the `onEnter` of a navigation's target is pending, the move can still be taken back (see [A target that fails to enter is taken back](#a-target-that-fails-to-enter-is-taken-back)). In 2.0 `serialize()` reports meanwhile the state a rollback would leave: the step the move started from, with its statuses, history, visited list and validation state, and the data as it is now. `snapshot` already shows the target. Once the entry has succeeded, the move is serialized like any other; a wizard destroyed during the entry keeps serializing the step the move started from. In the first 2.0 pre-releases a draft saved during the entry (the persistence plugin with `debounceMs: 0`, or a debounce that ran out, while an `onEnter` that wrote a field was still waiting for its server) stored the target, and when the entry failed a reload put the user on a step whose `onEnter` had never succeeded.

**What to change:** nothing for the persistence plugin. If your own code saves `serialize()` from `onStateChange` while a target is entered, it now saves the step the move started from, and saves the target with the state change that follows a successful entry.

### A restore after a completion saves again

With `clearOnComplete` (the default) the persistence plugin clears the record when the wizard completes and stops saving. In 2.0 a `restore()` puts the plugin in the state of the restored wizard: an unfinished draft restored after the completion is saved again, a completed state is not. In the first 2.0 pre-releases only `reset()` started saving again, and every edit after such a restore was lost silently.

**What to change:** nothing.

### A refused `restore()` changes nothing, and the whole payload is checked

In 1.x, and in the first 2.0 pre-releases, `restore()` checked the step ids of a payload and little else, and some of what it refused was refused half-way: data that cannot be cloned (a function in it) threw a `DataCloneError` after the work in flight had been superseded and the history replaced, so a pending `goNext()` resolved `"superseded"` and the wizard reported a history that ended on a step it was not on. A payload of the wrong shape (`data: null`, `isValid: "false"`, a number in `history`) was accepted, and the wizard failed later, on the first `updateField()`.

In 2.0 `restore()` checks the whole payload before it changes anything: the version, the step ids, and the type of every field (`data` a plain object that can be cloned, whose prototype is `null` or the `Object.prototype` of any realm, told by the prototype alone, `isValid` and `isCompleted` booleans, `validationErrors` absent, `null` or a record of strings, `history` and `visitedSteps` arrays of step ids, `stepStatuses` a record of known statuses). A payload that fails throws `WizardRestoreError` (for data that cannot be cloned, with the original error as `cause`) and changes nothing at all: the work in flight goes on, nothing is replaced, nothing is announced, and in a binding the loading flags stay as they were. The persistence plugin takes such a stored record for corrupt and clears it, as for one that is not JSON.

**What to change:** code that caught a `DataCloneError` from `restore()` catches `WizardRestoreError` (the clone error is its `cause`). A hand-built payload must have the types `serialize()` produces. `data` that is an instance of a class (a form model with methods or getters) is refused: in the first 2.0 pre-releases its own fields were installed as a plain object and its prototype silently dropped. Pass a plain object (`{ ...model }`, or the parsed JSON). In the first 2.0 pre-releases plain data with a `Symbol.toStringTag` of its own was refused, and an object whose prototype was not `Object.prototype` but named `Object` as its constructor was accepted, its inherited fields dropped. A `Map`, a `Date` or another built-in object whose prototype had been swapped for `null` or `Object.prototype` was accepted and installed as the built-in it is; it is refused now. A payload whose fields are getters (or a proxy) is read once per field: in the first 2.0 pre-releases a field was read several times, and a value other than the one that was checked could be installed.

### Persistence on a completed wizard stays inert

With `clearOnComplete` (the default) a persistence plugin saves nothing for a completed wizard. In the first 2.0 pre-releases two ways round that were left: a save still held back by the debounce when a completed state was restored wrote the completed wizard (with data typed after the restore), and a plugin attached to a wizard that was already completed (`use()` after the completion, or after an earlier plugin restored a completed state) saved it on the next edit. In 2.0 a restore of a completed state drops the pending save and clears the record, as a completion does, and a plugin attached to a completed wizard is inert from the start. With `clearOnComplete: false` nothing changes.

**What to change:** nothing.

### A corrupt-record error is recognised across realms

The plugin takes a load failure for a corrupt record when the error is a `WizardRestoreError` or any object whose `name` is `"WizardRestoreError"`: one thrown by another copy of the library, or in another realm (an iframe, a `vm` context), where `instanceof Error` does not hold. Other errors still keep the record.

**What to change:** nothing.

## Validators, readiness and types

These changes are in `@wizardkit/core`; `isEntering` reaches every binding through its loading slice.

### Several messages under one key are kept

In 1.x `combineValidators` merged the errors of its validators with `Object.assign`: of two errors under one key the last one won. Two form-level rules made with `createValidator(predicate, message)` both use the key `"general"`, so a user who broke both was shown one, fixed it, and was refused again with the other. `createStandardSchemaValidator` kept the last issue of a field the same way (an empty password showed "Include at least one digit" and not "Use at least 8 characters"), and the last issue of a nested object.

In 2.0 both keep every message: the messages under one key are joined with `"; "`, in the order of the validators for `combineValidators` and in the order the schema reported the issues for the schema validator. A message that is already there for the key is not repeated. The default key of a schema issue is still the first segment of its path (`address.city` and `address.postalCode` both go under `"address"`, now with both messages), and an issue without a path still goes under `"general"`.

`requiredFields(…, { defaultMessage })` replaces every `{field}` of the template; 1.x replaced the first one only.

**What to change:** if your UI split or matched a message under a key, expect `"first; second"` where it found one message. If you gave form-level validators distinct keys to keep both messages, you may keep doing so.

### A `mapIssueToField` that returns `undefined` files the issue under `"general"`

In 1.x a `mapIssueToField` that returned `undefined` fell back to the default (the first path segment), so it could not make an issue form-level. In 2.0 what it returns is the key, and `undefined` (or `""`) files the issue under `"general"`.

**What to change:** a mapping that returned `undefined` to mean "use the default" must return the default itself. A path segment is a property key (Zod) or an object `{ key }` (Valibot); the reference of [`createStandardSchemaValidator`](./api/core.md#createstandardschemavalidator-schema-options) shows a mapping that handles both, and documents `formatMessage`.

### `validateAll()` resolves when an `enabled` guard fails

In 1.x `validateAll()` rejected with the error of an `enabled` guard that threw or rejected, without a summary and without `onError`, and with `updateStatuses: true` it wrote nothing. A review page that called it without a `catch` got an unhandled rejection.

In 2.0 the step of a failing guard counts as invalid, with the guard's message under `errors._error`, as a step whose validator throws always has: its validator is not called, nothing is reported to `onError` or the plugins, and the call resolves its summary (with `updateStatuses: true` the step is marked `"error"`). The same holds for a binding's `validateAll` action. It still rejects when the context's `signal` was already aborted.

**What to change:** a `catch` around `validateAll()` for a broken guard can go; look for `errors._error` in the summary instead.

### `isEntering`: the first step is still being entered

The first step is entered in the background after the machine is built, after `reset()` and after the reset of a `cancel()`. In 1.x nothing said so: every loading flag was off while the first step's `onEnter` ran, and a "loading" state built on `onStepEnter` never ended after a `restore()` had dropped the entry (the persistence plugin restores exactly then).

In 2.0 `WizardState` has `isEntering: boolean`, and every binding's loading slice has `isEntering` (React `loading.isEntering` and `useWizardLoading()`, Vue `loading.isEntering`, Svelte `$wizard.isEntering` and the runes getter, Solid `wizard.isEntering`). It is `true` from the start of the entry until its `onEnter` (and the load of a lazy first step) has settled; the state change that ends the entry says `false`, also when the entry failed. An entry with nothing to wait for never turns it on. It is a flag, not a lock: nothing is refused while it is on. A `restore()` during the entry drops the entry (its `onEnter` runs to its end, `onStepEnter` is not fired for it, a failure it ends with is not reported) and its one state change says `isEntering: false`. A navigation that leaves the first step during its entry ends the entry in the same way, also when the user comes back to the step before the hook has settled (the return enters the step again, with its own `onStepEnter`); in 1.x and the first 2.0 pre-releases the late entry of an eager first step announced `onStepEnter` for it after the user had left, and the refresh of its function guards emitted one more state change on the step the user had moved to. A move that is taken back (its target failed to enter) gives the entry back; one that settled while the target was being entered is finished right after the rollback, as if it had settled in place (`onStepEnter` of the first step, or the report of its failure, then a state change with `isEntering: false`). In the first 2.0 pre-releases such an entry was lost and `isEntering` stayed `true` for good. While the move is undecided nothing more of the entry runs: the loaded `onEnter` of a lazy first step whose skeleton has an `onEnter` too waits for the decision and runs only when the move is taken back (in the first 2.0 pre-releases it ran on the step the move went to). One more state change than in 1.x: an entry that fails now emits `onStateChange` (with `isEntering: false`) before its error is reported. See [When the wizard is ready](./defining-wizards.md#when-the-wizard-is-ready).

**What to change:** code that builds a `WizardState` or a `LoadingState` object literal (a test double, a mock of a binding) adds `isEntering`, and a test that compares a whole loading slice with `toEqual` adds `isEntering: false`. A spinner for the first step that you built from `onStepEnter`, `onReset` and `onError` can use the flag instead.

### No operation waits for the replayed entry of a lazy first step

When the load of a lazy first step fails, the step has not been entered: its `onEnter` and `onStepEnter` run later, in the next operation that validates the step (`validate()`, `canSubmit()`, or the validation of `goNext()`, `goTo()` and `submit()`). In 1.x every operation that used the step while that entry was running waited for its `onEnter`: a second `validate()`, a `goNext()`, a `submit()`, leaving the step. A hook that awaited an operation it had started itself therefore waited for itself. With `onEnter: async () => { await wizard.goNext(); }` the hook never ended, the `validate()` that had started the entry never resolved, and nothing was reported.

In 2.0 only the operation that starts the entry waits for it. Every other operation runs next to the hook, as it does next to the `onEnter` of a first step that loaded at once: a `validate()` runs the validator, a `goNext()` runs `onLeave` and moves. (A navigation is refused as busy while another one is in flight, as always: also when that other one is the `goNext()`, `goTo()` or `submit()` that started the entry and is waiting for the hook.) The operation that started the entry validates after the hook, and its verdict is the one the state keeps, whatever a validation that ran during the hook answered. A move that leaves the step ends the entry (`onStepEnter` is not fired for it, also when the user comes back before the hook has settled); a move that is taken back because its target failed to enter gives the entry back, and it goes on where it was.

**What to change:** nothing for a wizard whose first step is not lazy. For a lazy first step: a second operation that the user, a binding or the hook itself starts while the replayed `onEnter` is running no longer waits for it, so a validator that needs what `onEnter` prepares may be asked too early and answer "not valid" (a `goNext()` is then refused; the next click validates again). Prepare that data in the validator, or keep the controls disabled until the operation that entered the step has resolved. A failure of the replayed `onEnter` after the step was left is not reported.

### The context helper types are wizard contexts

In 1.x `RouterContext`, `LoggerContext` and `ApiContext` were interfaces without the index signature of `WizardContext`, so a value of one of them was refused as the context of a wizard (TS2345), and the API reference described other members than the source.

In 2.0 they are object type aliases, so a value of one of them, or of an intersection of them, is a `WizardContext` as it is. The members are those of the source: `RouterContext["router"]` has `navigate(path)` and `back()`, both of which may now return a promise (`SyncOrAsync<void>`); `LoggerContext["logger"]` has `log`, `error` and `debug`; `ApiContext["api"]` has `fetch`. `ExtendContext<Base, Extra>` is `Base & Extra`. The JSDoc of `WizardData` no longer shows an interface as wizard data: an interface has no implicit index signature and must extend `Record<string, unknown>`.

**What to change:** nothing for code that compiled. The intersection you may have written to make a helper usable (`WizardContext & RouterContext`) still works and can be shortened to `RouterContext`. A module augmentation of one of these interfaces (`declare module "@wizardkit/core" { interface RouterContext { … } }`) no longer merges: intersect your own type instead.
