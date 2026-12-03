---
"@wizardkit/core": major
"@wizardkit/state": major
"@wizardkit/react": major
"@wizardkit/vue": major
"@wizardkit/svelte": major
"@wizardkit/solid": major
---

A validation writes only an answer that is still about the step and the question at hand, a validator that throws shows in the validation state, and a navigation or a submit never acts on data it did not validate.

**A navigation or a submit is dropped when its data changes.** In 1.x `goNext()`, `goTo()` and `submit()` validated the data they found when they started and went on with the data they found when the validator returned: what was typed during a slow check left the step unvalidated, and `onSubmit` and `onComplete` received values no validator had seen. Now the operation is decided on the data its validator was given. If the data changes (an `updateField` / `updateData` / `setData` that changes a top-level field, the changes `onDataChange` reports) after the validator was called and before the step has been left or the completion handler has been called, the operation is dropped at its next step:

- nothing further runs: no `onSubmit`, no plugin that has not been asked yet, no `onLeave`, no `onComplete`, and none of their events;
- the wizard stays on its step with the status and the validation state it had and reports nothing; the machine's promise resolves, as for an operation that a `reset()` superseded. The wizard notices the change when the code it was waiting for returns: a change of the data does not interrupt a hook and does not free the wizard before that;
- the same call made again starts from the validator. The machine does not retry on its own, so what had run (`onSubmit`, a plugin that said yes, `onLeave`) runs a second time only when the user asks again.

This holds wherever the operation was waiting before it was committed: the validator, `onSubmit`, an async resolver, the load of a lazy target, a plugin's `beforeTransition`, `onLeave`. A change during `onComplete` or during the `onEnter` of the target comes after the commit and drops nothing (see the changeset "Every call into user code is a session boundary" for the completion boundary). `goPrevious()`, `goBack()` and `goTo()` with `skipValidation` validate nothing and are never dropped. A dependent field written by an `onDataChange` listener in response to another write is part of that write.

**The validation state belongs to the latest validation of the current step.** A `validate()` that a newer validation of the step overtook (another `validate()`, or the validation of a navigation or a submit), or whose step was left meanwhile, no longer writes `isValid` / `validationErrors` and no longer clears an `"error"` mark; it resolves what its validator answered and fires no `onValidation`. The validation a navigation or a submit runs for itself is the one exception: the verdict it acts on is written whenever the data is still what it validated, also when a `validate()` started after it answered first, so that a refused move always shows why. In 1.x the older answer replaced the newer one, a late "valid" cleared the error of a refused move, and the errors of the step a user had left appeared on the step they were on.

**A validator that throws shows in the validation state.** `isValid` is `false` and `validationErrors` is `{ general: "Validation error occurred" }`, which is what `validate()` resolves and what the `WizardValidationError` of the refused move carries; `onValidation` fires with that verdict. In 1.x the state kept the verdict of the validation before, so a step could be `"error"` with `isValid: true`. `validate()` on a lazy step whose load fails writes its `{ general: "Failed to load step" }` the same way. The exception still goes to `onError`, once.

**Overlapping validations are reported correctly.** Whether a failure was reported already is known per call instead of in one flag of the machine: a `goNext()` that is refused while another `validate()` threw is no longer missing from `onError`, and one thrown validator is no longer reported twice when a `validate()` starts right after it.

**A superseded `machine.validate()` resolves `{ valid: false, errors: { general: "Validation error occurred" } }` in every case**, as the guide said: also when its validator answers after the `reset()`, `cancel()`, `restore()` or `destroy()`. In 1.x it resolved the validator's own answer then, so `if ((await machine.validate()).valid)` went on with a wizard that had been reset.

**Migration**

- Disable the inputs of a step while `isNavigating` or `isSubmitting` is on if your validators, hooks or plugins take time: a keystroke during a slow check now costs the user the click, where it slipped through unvalidated before.
- Do not write wizard data from a validator, a guard, a resolver, `beforeTransition` or `onLeave`: the write is a change and drops the operation that called the hook. An `onSubmit` that has something to store returns it as a patch (see the changeset "Every call into user code is a session boundary"); anything else a hook learns goes into the context, or is written in the `onEnter` of the next step.
- Derive dependent fields in `onDataChange` (it runs inside the write), or write a field and what depends on it in one `updateData()` before navigating; not in a framework effect that runs after a handler which wrote a field and navigated: a write that lands before the step has been left drops that navigation.
- Make `onSubmit` and `onLeave` safe to run twice for one step: a dropped operation has run them, and the next click runs them again.
- If you render every entry of `validationErrors`, decide what to show for the `general` entry of a failed check, which appears next to the error `onError` receives.
- Remove request counters and step comparisons that ignored stale validation answers, and `onError` counting that worked around the lost or doubled report.

See [Migrating to 2.0](https://wizardkit.dev/guide/migrating-to-v2#validation-and-data-that-changes).
