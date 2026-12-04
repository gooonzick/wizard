---
"@wizardkit/core": major
"@wizardkit/state": major
"@wizardkit/react": major
"@wizardkit/vue": major
"@wizardkit/svelte": major
"@wizardkit/solid": major
---

A refused `restore()` changes nothing, the whole payload is checked, leaving the first step ends its entry, a persistence plugin on a completed wizard stays inert, and reporting an error never fails.

**A refused `restore()` changes nothing.** `restore()` prepares and checks everything it puts in place before it supersedes the work in flight or assigns anything. Data that cannot be cloned used to throw a `DataCloneError` after the pending navigation had been superseded and the history replaced; now it is refused with `WizardRestoreError` (the clone error as its `cause`), the navigation goes on, and in a binding no loading flag changes (`WizardStateManager.runRestore()` retires the loading references from the restore's own state change, which a refused restore never emits).

**The whole payload is checked.** Besides the version and the step ids, `restore()` checks the type of every field: `data` an object whose copy is a plain record, `isValid` and `isCompleted` booleans, `validationErrors` absent, `null` or a record of strings, `history` and `visitedSteps` arrays of step ids, `stepStatuses` a record of known statuses. A payload that fails throws `WizardRestoreError` before any change, and the persistence plugin clears such a stored record as corrupt. `WizardRestoreError` takes an optional `{ cause }`.

**Leaving the first step ends its entry.** A navigation that leaves the first step while its `onEnter` (or lazy load) is pending ends that entry, eager and lazy alike: the hook runs to its end, but `onStepEnter` is not fired for it and a failure it ends with is not reported, also when the user has come back to the step meanwhile (the return is an entry of its own). `isEntering` goes off with the move. A move that is taken back (its target failed to enter) leaves the entry pending.

**Persistence on a completed wizard stays inert.** With `clearOnComplete`, a restore of a completed state drops a save that is still held back by the debounce and clears the record, as a completion does; a plugin attached to a wizard that is already completed (`use()` after the completion, or after an earlier plugin restored a completed state) saves nothing.

**Observers that end the session, and values that are not Errors.** An `onStateChange` listener that resets, restores, cancels or destroys the wizard and then throws is obeyed, and its throw is no longer reported into the new session; nor is a failing `onCancel` event when a listener of the cancel's own reset began another session. A thrown value that cannot be turned into a string (`Object.create(null)`) no longer makes `reset()` (or a lazy load's `WizardStepLoadError`, `validateAll()`, the persistence plugin, the state manager) throw a `TypeError`: it is reported as an `Error` with the message `"A value that is not an Error was thrown"` and the value as `cause`. `@wizardkit/state` exports `toError()`, which the bindings use for the errors they report themselves.

**Migration.** Catch `WizardRestoreError` instead of a `DataCloneError` from `restore()`, and give a hand-built payload the types `serialize()` produces. Code that relied on `onStepEnter` of the first step after the user had already left it receives none. See "A refused `restore()` changes nothing, and the whole payload is checked", "Persistence on a completed wizard stays inert", "`isEntering`" and "A listener is an observer" in the migration guide.
