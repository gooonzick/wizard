---
"@wizardkit/core": major
"@wizardkit/state": major
"@wizardkit/react": major
"@wizardkit/vue": major
"@wizardkit/svelte": major
"@wizardkit/solid": major
---

Validators keep every message, a failing guard no longer makes `validateAll()` reject, the state says when the first step is still being entered, and the context helper types are wizard contexts.

**Several messages under one key are kept.** `combineValidators` merged with `Object.assign`, so of two errors under one key (two form-level rules made with `createValidator(predicate, message)`, which both use `"general"`) the user saw the last one. `createStandardSchemaValidator` kept the last issue of a field, and of a nested object. Both now join the messages under one key with `"; "`: in the order of the validators for `combineValidators` (not the order they answered in), in the order the schema reported the issues for the schema validator; a message that is already there for the key is not repeated. The default key of a schema issue stays the first segment of its path (Zod keys and Valibot `{ key }` segments alike), and an issue without a path goes under `"general"`. `requiredFields(…, { defaultMessage })` replaces every `{field}` of the template, not only the first.

**`mapIssueToField` decides alone.** A `mapIssueToField` that returns `undefined` (or `""`) files the issue under `"general"`; in 1.x it fell back to the first path segment. The API reference documents the default mapping, the joining, `formatMessage`, and a `mapIssueToField` that works with Valibot paths (the one it showed put every Valibot issue under `"[object Object]"`).

**`validateAll()` resolves when an `enabled` guard fails.** A guard that throws or rejects makes its step invalid with the guard's message under `errors._error`, as a validator that throws does: the validator of the step is not called, nothing reaches `onError` or a plugin, the summary resolves (on the machine and through a binding's `validateAll` action), and with `updateStatuses: true` the step is marked `"error"`. In 1.x the call rejected and wrote nothing. It still rejects when the context's `signal` was already aborted.

**`isEntering`.** `WizardState.isEntering` (`snapshot.isEntering`) and `isEntering` in every binding's loading slice (`LoadingState` of `@wizardkit/state`, React `loading.isEntering` / `useWizardLoading()`, Vue `loading.isEntering`, Svelte `$wizard.isEntering` and the runes getter, Solid `wizard.isEntering`) are `true` while the step a session starts on is being entered: after the machine is built, after `reset()` and after the reset of a `cancel()`, until that step's `onEnter` (and the load of a lazy first step, and the refresh of function guards) has settled. The state change that ends the entry says `false`, also when the entry failed; an entry that fails now emits that state change before its error is reported. An entry with nothing to wait for never turns the flag on. It is a flag, not a lock: nothing is refused while it is on, and `isBusy` stays `false`. A `restore()` during the entry drops it — the `onEnter` that was called runs to its end, `onStepEnter` is not fired for it, a failure it ends with is not reported, the restored step is not entered — and the restore's one state change says `isEntering: false`. It is `false` on a destroyed machine and is never serialized. `trackLoading()` and `setLoadingState()` do not accept it.

**Context helper types.** `RouterContext`, `LoggerContext` and `ApiContext` are object type aliases now, so a value of one of them (or of an intersection of them) is accepted as a `WizardContext`; in 1.x they were interfaces without the index signature and refused (TS2345). `RouterContext["router"]`'s `navigate` and `back` may return a promise (`SyncOrAsync<void>`). The API reference lists the members of the source, and the JSDoc of `WizardData` shows a type alias (an interface must extend `Record<string, unknown>`).

**Docs.** The Solid quick start uses one primary button, disabled only while navigating and labelled from `wizard.isLastStep`: its Next button was disabled on `canGoNext`, which is `false` on a step whose end is only found asynchronously, so the wizard could not be finished.

**Migration.** Expect `"first; second"` where a key held one message. Make a `mapIssueToField` that returned `undefined` for "use the default" return the default itself. Drop a `catch` around `validateAll()` for a broken guard and read `errors._error`. Add `isEntering` to `WizardState` / `LoadingState` object literals and to tests that compare a whole loading slice. A module augmentation of a context helper interface no longer merges: intersect your own type. See "Validators, readiness and types" in the migration guide.
