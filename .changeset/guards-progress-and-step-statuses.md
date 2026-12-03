---
"@wizardkit/core": major
"@wizardkit/state": major
"@wizardkit/react": major
"@wizardkit/vue": major
"@wizardkit/svelte": major
"@wizardkit/solid": major
---

A guard or a resolver that fails while the wizard only describes its state is reported once and never as an unhandled rejection, guard combinators stay synchronous, and the progress and the step statuses agree with each other on a finished wizard.

**No unhandled rejection from reading the state.** For `progress.isLastStep` the wizard calls the `next` transition of the current step and the `enabled` guard of the step it leads to when its state is read, and cannot wait for a promise there. In 1.x it dropped that promise: an `async` resolver or guard that rejected was an unhandled rejection on every read of a new state, in a binding on every keystroke. Now the promise is handled, and a failure found there, by a throw or by a rejection, is reported through `onError` (plugins: phase `"transition"`) once for the step and the data it failed for. A rejection that arrives when the wizard has left that state (another step, other data, a `reset()` / `cancel()` / `restore()` / `destroy()`) is dropped. The transition and the guard are called once per step and data, where 1.x called them, and reported a throw, once per state change: a validation verdict or a status written on the same step asks and reports nothing again, and a `goTo()` that leaves a step whose resolver fails no longer reports that failure during a move that goes through. The navigation that needs the answer still asks again and reports its own failure.

**`andGuards`, `orGuards` and `notGuard` are as synchronous as their parts.** They returned an `async` function whatever their parts were. Now a combined guard returns a boolean while every guard it asks returns one, and a promise from the first guard on that returns one; the guards are asked in order and no further than the one that decides, as before. A wizard guarded with combinators of plain functions is a synchronous graph: `progress.isLastStep` is `true` on its last step, where it was `false`. The type is unchanged (`StepGuard<T>`).

**Completing the wizard asks the guards again.** The function `enabled` guards are asked about the final data, before `definition.onComplete`, and the answers are applied in the state change that announces the completion: a step the last answer closes is `"skipped"`, where it stayed `"pristine"` and counted in the progress. A guard that fails there does not fail the completion and is reported once.

**A completed wizard reports `progress.percentage === 100`.** In 1.x a wizard that ended early, jumped over steps with `goTo()` or left a step with Back completed below 100%, against the documentation. The other fields stay truthful: `completedSteps` counts the steps whose status is `"completed"` and is not raised to `enabledSteps`. Before completion the percentage is `completedSteps / enabledSteps` as before, so 100 does not imply `isCompleted`.

**`clearHistory()` keeps disabled steps skipped.** A step that a function guard had closed stays `"skipped"` in the state change of the call, where it became `"pristine"` and counted in the progress until the next navigation, and the function guards are asked again with the current data, as after `reset()`. An answer about data that was written while the guard was deciding is not used: the guards are asked again about the data as it is.

**`validateAll({ updateStatuses: true })` takes its marks off again.** It only ever added `"error"` marks. Now a call also takes off the marks an earlier such call put on steps that are valid now, or no longer validated because their guard says no, and gives each step back the status the mark replaced (`"completed"`, `"visited"`, `"pristine"`, and `"active"` or `"completed"` for the current step; `"skipped"` at once for a step that is disabled now). `validate()` on the current step takes such a mark off the same way. Marks that are not its own stay: from a refused `goNext()` / `goTo()` / `submit()`, from `setStepStatus()`, from a `restore()`d state.

**Migration**

- Remove `.catch(() => {})` wrappers, `unhandledRejection` filters and "always throw synchronously" rules for resolvers and guards. If you count `onError` calls: a rejecting `async` resolver or guard is now reported when a bare machine's snapshot is read (once per step and data), and in a binding once by the machine next to the report of the navigation slice; a throwing one is reported once per step and data instead of once per state change.
- If you call a combined guard yourself and use `.then()` on its result, `await` it or use `evaluateGuard()`. Remove workarounds for `isLastStep: false` on a last step guarded with a combinator.
- Remove code that forced a progress bar to 100% on `isCompleted`. If you derived "every step was completed" from `percentage === 100`, compare `completedSteps` with `enabledSteps`.
- A wizard with function guards asks them once more on completion, before `onComplete`; a change of the data while they answer drops the `submit()` / `goNext()`.
- Remove code that cleared `validateAll`'s marks by hand. A mark you want to keep whatever the next run finds is set with `setStepStatus(stepId, "error")`.
- `clearHistory()` on a wizard with function guards may emit a second `onStateChange` when the data changed since the last navigation.

See [Migrating to 2.0](https://wizardkit.dev/guide/migrating-to-v2#guards-progress-and-step-statuses).
