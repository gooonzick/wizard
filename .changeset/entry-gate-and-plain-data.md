---
"@wizardkit/core": major
"@wizardkit/state": major
"@wizardkit/react": major
"@wizardkit/vue": major
"@wizardkit/svelte": major
"@wizardkit/solid": major
---

The entry of the first step goes on only on the state it belongs to, `restore()` tells plain data by its prototype, and an unreadable error message no longer replaces a load error.

**The entry of the first step goes on only on the state it belongs to.** Every wait of the entry (the load of a lazy first step, each part of its `onEnter`, the refresh of its function guards) is followed by one check of the session, of the entry and of a move that took it away, made right before the entry calls your code or announces anything. When a listener of a rollback's state change resets or restores the wizard first, the entry that was given back ends there: `onStepEnter` of the first step no longer fires on the restored step, and a lazy first step's `onEnter` no longer starts there. The loaded `onEnter` of a lazy first step whose skeleton has an `onEnter` too waits while a move that left the step is undecided, and runs only when the move is taken back (it used to run on the step the move went to). A `cancel()` whose handler is still pending ends an entry that was waiting for such a move. An `onEnter` of the first step that resets, restores or destroys the wizard and then throws at once no longer adds a state change (or a report) of the entry it ended to the new session. When a lazy first step's entry is replayed after a failed load, an operation that its own `onEnter` starts (a `validate()`, a `goNext()`) waits for the replay like any other, instead of validating while the hook is still pending.

**`restore()` tells plain data by its prototype.** `data` passes when its prototype is `null` or the `Object.prototype` of any realm, whatever its `Symbol.toStringTag` says (plain data with a tag of its own was refused). A prototype that only names `Object` as its constructor is no `Object.prototype` and is refused with `WizardRestoreError` (it was accepted and its inherited fields dropped). The copy that is installed must be a plain object too: a `Map`, a `Date` or another built-in object whose prototype was swapped for `null` or `Object.prototype` is refused (it was installed as the built-in it is). Every field of the payload, and every entry of its lists and records, is read once, so what is checked is what is installed, also for a getter or a proxy that answers differently the next time.

**An unreadable error message.** An `Error` whose `message` getter throws no longer replaces the `WizardStepLoadError` of a failed lazy load (`preloadStep()` rejected with the getter's error): the message says `"An error whose message cannot be read was thrown"` and the original stays its `cause`. The `_error` of `validateAll()` and the warnings of the logging and persistence plugins use the same text instead of throwing.

**Migration.** Nothing to change for code that passes `restore()` the parsed JSON or a spread object. A test that relied on the loaded `onEnter` of a lazy first step running while a move away from it was still entering its target waits for that move now.
