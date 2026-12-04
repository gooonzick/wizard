---
"@wizardkit/core": major
"@wizardkit/state": major
"@wizardkit/react": major
"@wizardkit/vue": major
"@wizardkit/svelte": major
"@wizardkit/solid": major
---

`restore()` puts the state back as it was serialized and tells the plugins, and the persistence plugin clears a stored draft after a failed load only when the record is corrupt.

**`restore()` restores the validation state as serialized.** In 1.x `restore()` wrote the serialized state and then validated the restored step on its own: a second `onStateChange` a moment later, the "required" messages of a step the user had only just arrived on, and a `serialize()` that no longer returned what was restored. Now it runs no validator: `isValid`, `validationErrors` and every step status come back as they were serialized (an explicit status of the current step too, such as a `"skipped"` set with `setStepStatus()`), the restore emits one `onStateChange` of its own, and `serialize()` → `restore()` → `serialize()` is a round trip. A stale `isValid: true` lets nothing through, because `goNext()`, `goTo()`, `submit()` and `canSubmit()` validate the step themselves. A lazy step restored before it was loaded is still loaded at once, without being validated; its load is announced like any other, so the restore's state change is followed by two more (`isLoadingStep` on, then off). To show the verdict for the restored data right away, call `validate()` (`actions.validate()`) after the restore.

**Plugins are told about a restore.** `WizardPlugin` has a new optional hook, `onRestore(state)`, called after the `onStateChange` of every `restore()`, whoever called it, with the state as the wizard holds it. It is a notification like `onReset` (every plugin synchronously, in registration order; a failure is reported with phase `"lifecycle"`; nothing is delivered once a listener has ended the session), and a plugin whose `onInit` has not been called yet is not told (its `onInit` finds the restored state). `onReset` is documented to fire with the wizard on its initial step. `createAnalyticsPlugin` uses both: a restore starts its session on the restored step, whichever of the persistence and the analytics plugin is registered first, and `reset()` restarts it on the wizard's initial step, also after a restored session. `createLoggingPlugin` logs the restore. A persistence plugin whose asynchronous load is still out when the application restores a state of its own drops that late load (`"stale"`).

**Only a corrupt record is cleared after a failed load.** In 1.x a stored value the built-in adapters could not parse was reported and left in the storage, to fail on every page load. Now the persistence plugin clears the record after a failed load when the failure is a `WizardRestoreError` (what the built-in adapters throw for a value that is not JSON, and what the plugin raises for a malformed envelope or a state `restore()` refuses), and keeps it for every other failure of `load()`: a custom adapter that cannot reach its server keeps the draft. As before, nothing is cleared when a write of the record was scheduled while the load was out.

**Migration.** Call `validate()` after a restore if you relied on it; drop code that hid the messages of a restored step, or that removed an unreadable record itself. Make a custom adapter throw a `WizardRestoreError` for a stored value that is corrupt. The analytics report of a resumed session starts at the restore. See "Restore and persistence" in the migration guide.
