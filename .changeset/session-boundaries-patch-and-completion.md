---
"@wizardkit/core": major
"@wizardkit/state": major
"@wizardkit/react": major
"@wizardkit/vue": major
"@wizardkit/svelte": major
"@wizardkit/solid": major
---

Every call into user code is a session boundary, `onSubmit` may return a patch of the data, and a completion is not taken back once its handler has been called.

**A callback that ends the session is obeyed at once.** The wizard looked at where it stood after every `await`, and not after the calls it makes synchronously: an event, a field watcher, an `updateData` updater, the first part of a hook or a plugin. A listener that called `reset()`, `restore()`, `cancel()` or `destroy()` from there was half obeyed. A `goNext()` whose `onStepLeave` listener reset the wizard still arrived on the next step (after a `destroy()`: on a destroyed wizard) and could write into the history of a move the listener had started; `onComplete` fired with the data of the reset wizard; `validate()` resolved "valid" for a wizard its `onValidation` listener had destroyed. Now each such call is followed by a check before anything is written, announced or asked:

- the operation that called the listener commits nothing more, and resolves;
- no further recipient is told: an event of a session that is over is never delivered into the one that follows (the plugins and the `onComplete` event after a reset from `onStateChange`, the watchers and plugins after a reset from `onDataChange`, the plugins after a reset from `onError`);
- `validate()` and `validateAll()` resolve "not valid"; an `updateData` updater that ends the session writes nothing; a `reset()` whose own listener resets again is taken over by that reset, and the first step is entered once.

**Loops stop.** `validateAll()`, a conditional transition, the walk over disabled steps, the walk over the history of `goPrevious()`, `getAvailableSteps()` and `canSubmit()` asked the next guard, resolver or validator after the wizard had been destroyed or reset. They stop now. A `validateAll()` that is superseded resolves `{ valid: false, steps: [], firstInvalidStepId: null, invalidStepIds: [] }` (it used to finish, with the remaining validators running on the data of the reset wizard). `resolveTransition()` takes an optional fourth argument, a predicate that ends a conditional transition between two branches.

**A destroyed wizard runs none of your code.** `getNextStepId()` and `getPreviousStepId()` resolve `null`, `getAvailableSteps()` resolves `[]` and `canNavigateToStep()` resolves `false` on a destroyed wizard, without calling a guard or a resolver; reading `snapshot` calls none either (`progress.isLastStep` is what was last found out, or `false`). `destroy()` drops the field watchers, `watchField()` on a destroyed wizard registers nothing, an updater that destroys the wizard writes nothing, and a lazy step whose load answers after the destroy is not installed, so `currentStep` does not change.

**A request that fails after the data changed is dropped with its operation.** An `onSubmit` or `onLeave` that rejects, a plugin or a resolver that throws, and a lazy target that fails to load are no longer reported, and no longer reject the call, when the data has changed since the operation validated: the move is dropped anyway, exactly as an invalid verdict about data that is gone is not shown. Once the step has been left, or the completion handler has been called, a failure is reported whatever was typed meanwhile.

**`onSubmit` may return a patch of the data.** `SubmitHandler<T>` returns `void | DataPatch<T>`, directly or as a promise, also for a lazily loaded `onSubmit`, and the new `patchData(fields)` makes the patch: `return patchData({ orderId: order.id })`. The wizard applies it as a write of the operation itself, if the data is still what the operation validated: the write is announced like any other, does not drop the operation, is not validated again, and the transition, the plugins, `onLeave` and `onComplete` see the result. This is the supported way for `onSubmit` to store what its request produced (the id of a record). A write with `updateField()` from a validator, a guard, a resolver, `beforeTransition`, `onLeave` or `onSubmit` still drops the move.

**The completion boundary.** The payload that was validated is captured before `definition.onComplete` is called, and the handler, every plugin's `onComplete` and the `onComplete` event receive it. Once the handler has answered, the wizard is completed, whatever was written to the data while it worked; such a write stays in `snapshot.data`. (The first 2.0 pre-releases dropped the completion instead: the handler had run, the wizard stayed open, and the next submit ran the handler again.) A handler that throws is reported also when the data changed. `reset()`, `restore()`, `cancel()` and `destroy()` during the handler still supersede the completion.

**`cancel()` from inside its own handler no longer hangs.** `onCancel: () => machine.cancel()` was handed the promise that waits for that very handler. A `cancel()` made while a cancel handler is being called now resolves at once and does nothing. A handler must still not call `cancel()` after an `await`.

**Loading flags follow the session that owns them** (bindings). `reset()` and `restore()` retired the loading references before *and after* the machine's reset, and the end of a `cancel()` forced every flag off: a navigation that `onReset` or `onStateChange` had started as the first move of the new session lost `isNavigating` while it ran. The references of a session are retired once now, when it ends. `reset()` and `restore()` notify the loading slice once; when a `cancel()` starts, `isValidating` and `isSubmitting` of the work it supersedes go off at once; a `restore()` with a payload the wizard refuses leaves the flags of the work in flight alone.

**One precedence for how an operation ended.** Superseded first, then outdated (the data changed), then vetoed: a plugin that says no after the data has changed did not veto a move that was dropped already. The outcome is internal for now and decides nothing a `Promise<void>` shows.

**Migration**

- An `onSubmit` that writes what it learned with `updateField()` returns it instead: `return { orderId: order.id }`.
- Nothing for an `onSubmit` that returns something by accident (`(data) => api.save(data)`): only a value made by `patchData()` is a patch, and anything else it returns is ignored, a plain object too, as in 1.x.
- Type your definitions (`createWizard<MyData>(...)`). `WizardDefinition<T>` and `WizardStepDefinition<T>` are invariant in `T`: a definition typed for `WizardData` is not assignable where one for your data type is expected, and `new WizardMachine(definition, ctx, data)` takes its data type from the definition.
- Start over from the `onComplete` event, not from an `onStateChange` that sees `isCompleted`: a listener that ends the session is the last one told, and `onComplete` is the last recipient of a completion.
- Read what was sent from the payload of `onComplete`, not from the wizard's data, if inputs can be edited while the completion handler runs.
- Read `getNextStepId()` / `getAvailableSteps()` / `canNavigateToStep()` before you destroy a wizard, not after.
- Do not rely on the summary of a `validateAll()` that a `reset()` overtook, or on `onError` for a request whose data was edited while it was on its way: report that from the hook.

See [Migrating to 2.0](https://wizardkit.dev/guide/migrating-to-v2#reset-cancel-and-destroy).
