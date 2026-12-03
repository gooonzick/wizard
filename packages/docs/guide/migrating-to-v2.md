---
title: Migrating to 2.0
description: What changed in WizardKit 2.0 and how to update your code. Navigation and submit in the framework bindings now resolve a boolean and never reject, reset, cancel and destroy mean what they say while the wizard is working, a validation or a navigation no longer acts on data or a step that has changed under it, and guards, progress and step statuses agree with each other on a finished wizard.
---

# Migrating to 2.0

WizardKit 2.0 changes four things:

- In the framework bindings (`@wizardkit/react`, `@wizardkit/vue`, `@wizardkit/svelte` and `@wizardkit/solid`), navigation and submit resolve a boolean and never reject. This is the change most applications have to act on, and most of this page is about it.
- In every package, `destroy()`, `cancel()`, `reset()` and `restore()` are stricter about a wizard that is in the middle of something. See [Reset, cancel and destroy](#reset-cancel-and-destroy).
- In every package, a validation writes its answer only while the answer is still about the step and the question at hand, a validator that throws shows in the validation state, and a navigation or a submit is dropped when the data changes while it is being decided. See [Validation and data that changes](#validation-and-data-that-changes).
- In every package, a guard or a resolver that fails while the wizard only describes its state is reported once and never as an unhandled rejection, guard combinators stay synchronous, a completed wizard reports 100% with its closed steps skipped, and `validateAll({ updateStatuses: true })` takes its marks off again. See [Guards, progress and step statuses](#guards-progress-and-step-statuses).

## What changed

`goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep` and `submit` now return `Promise<boolean>` and never reject. In 1.x they returned `Promise<void>` and rejected when the wizard did not move.

- `true`: the wizard moved, submitted or completed.
- `false`: it did not. There are three reasons:
  - Validation failed. The messages are in `validationErrors`.
  - The move was refused: another navigation or a `cancel()` is in flight, there is no step to go to, or the target is disabled.
  - Something threw: `onComplete`, a lifecycle hook, a resolver or a lazy step load. The error goes to the `onError` option. When no `onError` is set, it is logged with `console.error`.

You can call these methods from an event handler without `await` or `catch`.

One side effect: without an `onError` option, errors thrown inside your own callbacks (for example `onStateChange`) are now logged with `console.error`. In 1.x they were dropped silently.

## What did not change

- `cancel()` still rejects if `onCancel` throws.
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

- An operation in flight stops at its next step: no further hook, no `onComplete`, no event. Its promise resolves.
- `goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep`, `submit` and `cancel` reject with the new `WizardDestroyedError`. In a binding, navigation and `submit` resolve `false`, as they do for every other refusal; `cancel` rejects.
- `validate()` and `validateAll()` run no validator and answer "not valid": `validate()` resolves `{ valid: false, errors: { general: "Validation error occurred" } }` and `validateAll()` a summary with `valid: false` and no steps. `canSubmit()` resolves `false`.
- `updateData`, `updateField`, `setData`, `reset`, `restore`, `setStepStatus` and `clearHistory` do nothing and do not throw.
- Reads (`snapshot`, `serialize()`, …) keep answering.

**What to change:**

- If you kept a "still mounted" flag or compared machine instances to ignore a completion that arrived after an unmount, you can remove it.
- If you call a machine after `destroy()` on purpose, for example to read a last value and then `reset()` it for reuse, create a new machine instead. A destroyed one cannot be revived.
- If you cancel a wizard in the cleanup of an effect, move the call. By the time the cleanup runs the wizard is destroyed, so `cancel()` rejects with `WizardDestroyedError` and `onCancel` (your server-side cleanup) does not run. In 1.x this worked by accident, on a wizard that had lost its plugins. Call `cancel()` where the user leaves, before the component unmounts:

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

## Validation and data that changes

These changes are in `@wizardkit/core` and reach every binding. The full contract is in [Validation and data that changes while the wizard is working](./defining-wizards.md#validation-and-data-that-changes-while-the-wizard-is-working).

### A navigation or a submit is dropped when its data changes

In 1.x `goNext()`, `goTo()` and `submit()` validated the data they found when they started and went on with the data they found when the validator returned. What a user typed while a slow check was running was committed without ever having been validated: the step was left and marked `"completed"`, and `onSubmit` and `onComplete` received values no validator had seen.

In 2.0 such an operation is decided on the data its validator was given. If the wizard data changes after the validator was called and before the step has been left (or the wizard completed), the operation is dropped at its next step:

- Nothing further runs: no `onSubmit`, no plugin that has not been asked yet, no `onLeave`, no `onComplete`, and none of their events.
- The wizard stays on its step, with the status and the validation state it had. A verdict about data that is gone is not written, and an invalid one does not mark the step.
- Nothing is reported to `onError`, and the machine's promise resolves, as it does for an operation that a `reset()` superseded.
- The same call made again starts from the validator, with the data as it is then. What had already run (the validator, `onSubmit`, a plugin that said yes, `onLeave`, `onComplete`) runs again.

This holds wherever the operation was waiting: in the validator, in `onSubmit`, in an async transition resolver, in the load of a lazy target, in a plugin's `beforeTransition`, in `onLeave` and in `onComplete`. A change during the `onEnter` of the target comes after the move and drops nothing. `goPrevious()`, `goBack()` and `goTo()` with `skipValidation` validate nothing and are never dropped for a change.

A change is what `onDataChange` reports: an `updateField()`, `updateData()` or `setData()` that changes at least one top-level field. A dependent field that your `onDataChange` writes in response to another write is written inside that write and is not a change "during" the navigation that follows.

**What to change:**

- Disable the inputs of a step while `isNavigating` or `isSubmitting` is on, if your validators, hooks or plugins take time. Nothing breaks without it, but a keystroke during a slow check now costs the user the click, where in 1.x it slipped through unvalidated.
- If a hook of yours writes wizard data while its step is being left (`machine.updateField()` or an action called from a validator, `onSubmit`, a resolver, `beforeTransition`, `onLeave` or `onComplete`), move the write. It is a change like any other and drops the operation that called the hook, every time. Keep what the hook learns in the context, or write it in the `onEnter` of the next step, which runs after the step has been left:

```ts
// 1.x: worked, because nothing looked at the data again
.step("slot", (s) =>
  s.next("contact").onSubmit(async (data) => {
    const hold = await api.holdSlot(data.slot);
    wizard.updateField("holdId", hold.id); // 2.0: drops the goNext() that called onSubmit
  }),
)

// 2.0: remember it outside the wizard data, and write it once the step is left
.step("slot", (s) =>
  s.next("contact").onSubmit(async (data, ctx) => {
    (ctx as BookingContext).hold = await api.holdSlot(data.slot);
  }),
)
.step("contact", (s) =>
  s.onEnter((_data, ctx) => {
    wizard.updateField("holdId", (ctx as BookingContext).hold.id);
  }),
)
```

- If you derive wizard data in a framework effect (`useEffect`, `watch`, `$effect`) and have a handler that writes a field and navigates in one go, move the derivation into `onDataChange`. The effect runs after the handler, so its write can land while the navigation is being decided, and then drops it; `onDataChange` runs inside the write.
- Make `onSubmit`, `onLeave` and `onComplete` safe to run twice for one step, if they were not already: a dropped operation has run them, and the second click runs them again. A change during `onComplete` leaves the wizard not completed although the handler has run.

### The validation state belongs to the latest validation of the current step

In 1.x a `validate()` wrote its answer into whatever the state was when its validator returned. Two checks of one field answered out of order left the older answer on screen, a late "valid" cleared the error and the `"error"` mark of a move that had just been refused, and a check that was answered after the user had gone Back put its errors on the step they had gone to.

In 2.0 an answer is written only while it is the answer of the latest validation of the step the wizard is on. A `validate()` that a newer validation overtook, or whose step was left, resolves what its validator answered and writes nothing; no `onValidation` fires for it.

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

In 2.0 such a step stays `"skipped"` in the state change of the call, and the function guards are asked again with the current data right after, as after `reset()`. A second `onStateChange` follows only if an answer differs from what the statuses said.

**What to change:** nothing, unless you counted on exactly one `onStateChange` per `clearHistory()` in a wizard with function guards whose data changed since the last navigation.

### `validateAll({ updateStatuses: true })` takes its marks off again

In 1.x the option only ever added `"error"` marks. A step that a later call found valid kept its mark until the user entered it, and so did a step that was no longer validated because its guard had turned false: a review page showed red steps under a summary that said everything was valid.

In 2.0 a call with `updateStatuses: true` also takes off the marks that an earlier such call put on steps that are valid or disabled now, and gives each step back the status its mark replaced: `"completed"`, `"visited"`, `"pristine"`, and `"active"` or `"completed"` for the current step. A step that is disabled now becomes `"skipped"` at once; a step that was `"skipped"` when it was marked and is enabled now becomes `"pristine"`. `validate()` on the current step takes such a mark off the same way.

Only the marks of `validateAll` itself are taken off. An `"error"` from a refused `goNext()` / `goTo()` / `submit()`, one you set with `setStepStatus()`, and one that came with a `restore()`d state stay. See [Validating All Steps](./core-concepts.md#validating-all-steps).

**What to change:**

- Remove code that cleared the marks by hand after a valid run (`setStepStatus()` in a loop, a walk through the steps).
- If you want a mark to stay whatever the next run finds, set it with `setStepStatus(stepId, "error")`: that mark is yours.
- A run that finds nothing to mark and nothing to take off still emits no `onStateChange`; a run that takes marks off emits one, where in 1.x a valid run emitted none.
