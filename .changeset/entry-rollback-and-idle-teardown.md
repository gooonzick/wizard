---
"@wizardkit/core": major
"@wizardkit/state": major
"@wizardkit/react": major
"@wizardkit/vue": major
"@wizardkit/svelte": major
"@wizardkit/solid": major
---

A move that is taken back finishes the entry of the first step, a left entry stays silent, `restore()` takes plain data only, reporting never throws, and no loading flag outlives a destroyed wizard.

**A move that is taken back finishes the entry of the first step.** When a navigation leaves the first step while its entry is pending and is then taken back (its target failed to enter), the entry is given back. If it settled while the target was being entered, it is now finished right after the rollback, as if it had settled in place: `onStepEnter` of the first step is announced (or the failure of its `onEnter` is reported, phase `"lifecycle"`), its function guards are asked, and a state change says `isEntering: false`. A lazy first step whose load settled meanwhile goes on to its `onEnter`. Before, such an entry was lost: nothing was announced and `isEntering` stayed `true` for good.

**A left entry stays silent.** An entry of the first step whose function `enabled` guards were still deciding when the user left the step no longer emits a state change on the step the wizard moved to, nor reports a failure of those guards.

**`restore()` takes plain data only.** `data` must be a plain object: its prototype `null` or the `Object.prototype` of any realm (a payload parsed in an iframe still passes). An instance of a class is refused with `WizardRestoreError` before any change; it used to be installed as a copy of its own fields, its prototype silently dropped. A value that cannot even be looked at (a revoked `Proxy`) is refused with `WizardRestoreError` instead of a `TypeError`.

**Reporting never throws.** A revoked `Proxy` thrown or rejected by a hook, a validator, a loader or an adapter no longer makes `reset()`, `validate()`, a lazy load's `WizardStepLoadError` or the persistence plugin throw a `TypeError` (`instanceof Error` itself throws for it): it is reported as an `Error` with the message `"A value that is not an Error was thrown"` and the value as `cause`, like a value that cannot be printed. `toError()` of `@wizardkit/state` does the same.

**No loading flag outlives a destroyed wizard.** `WizardStateManager.destroy()` turns every loading flag off (`isNavigating`, `isValidating`, `isSubmitting`, `isLoadingStep`, `isEntering`), tells the subscribers it still has once, before it drops them, and keeps the slice all-idle: the operation that was in flight turns nothing back on when it ends. The Vue binding destroys the manager before it stops mirroring the slice. Before, a flag that was on when a component unmounted stayed `true` for good in the refs, stores and signals that outlived it (Vue, both Svelte APIs, Solid).

**Migration.** Pass `restore()` a plain object (`{ ...model }`, or the parsed JSON) instead of an instance of a class. Code that waited for `onStepEnter` of the first step after a failed move no longer waits for ever. See "`isEntering`", "A refused `restore()` changes nothing, and the whole payload is checked" and "Loading flags follow the session that owns them" in the migration guide.
