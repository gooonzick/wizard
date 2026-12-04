---
"@wizardkit/core": major
"@wizardkit/state": major
"@wizardkit/react": major
"@wizardkit/vue": major
"@wizardkit/svelte": major
"@wizardkit/solid": major
---

`destroy()` is terminal, `cancel()` owns the wizard while it runs, and a superseded operation neither blocks nor reports into the session after it.

**`destroy()` is terminal.** In 1.x it tore down the plugins and left a working wizard: a `submit()` that was waiting for its validator when a component unmounted went on to run `onSubmit` and `onComplete`, and every method could still be called. Now a destroyed wizard does nothing more, from the call on:

- an operation in flight stops at its next step (no further hook, no `onComplete`, no event) and its promise resolves;
- `goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep`, `submit` and `cancel` reject with the new `WizardDestroyedError`, without running user code and without calling `onError`. In a binding, navigation and `submit` resolve `false`;
- `validate()` and `validateAll()` run no validator and answer "not valid" (`{ valid: false, errors: { general: "Validation error occurred" } }` and `{ valid: false, steps: [], firstInvalidStepId: null, invalidStepIds: [] }`); `canSubmit()` resolves `false`; `preloadStep()` resolves without loading;
- `updateData`, `updateField`, `setData`, `reset`, `restore`, `setStepStatus` and `clearHistory` do nothing and do not throw;
- the frozen state (`snapshot`, `currentStep`, `serialize()`, `getStepStatus()`, `visited`, `history`) keeps answering, without calling any code of the application. The questions that are answered by calling guards and resolvers (`getNextStepId()`, `getPreviousStepId()`, `getAvailableSteps()`, `canNavigateToStep()`) answer "none" without calling them.

**`cancel()` owns the wizard while its handlers run.** `isBusy` is `true` (a binding shows `isNavigating`, which no longer turns off when another call settles meanwhile), and navigation and `submit()` are refused as busy, so a wizard that is being abandoned cannot complete. A second `cancel()` while one is pending joins it: it returns the same promise and the handlers run once. A `reset()` or a `restore()` during a pending cancel supersedes it: the cancel does not reset a second time, so what is entered after the reset stays.

**`reset()`, `cancel()` and `restore()` free the wizard at once.** The busy lock belongs to the operation that took it and goes with it. In 1.x a superseded navigation kept the lock until its own code returned, and a wizard whose abandoned request hung refused every move for good.

**A superseded operation fails quietly.** When the request of an operation that a `reset()`, `cancel()`, `restore()` or `destroy()` superseded fails late, the error is no longer delivered to `onError` and to plugin `onError` with the step and data of the new session, and the machine's promise resolves instead of rejecting. This covers `onSubmit`, `onLeave`, `onEnter`, `onComplete`, resolvers, guards, a plugin's `beforeTransition`, cancel handlers and the `onEnter` of the first step.

**Migration**

- Remove "still mounted" flags and instance checks that ignored a completion arriving after an unmount. Do not reuse a machine after `destroy()`: create a new one.
- A `cancel()` that runs after the owner of the wizard has destroyed it rejects with `WizardDestroyedError` without calling `onCancel`. That is usually the case for the cleanup of an effect in the component that created the wizard, or below it. Call `cancel()` in the handler that closes the wizard, before the unmount.
- Disable navigation with `isNavigating` / `isBusy` during a slow cancel; both are on for the whole of it. Await the first `cancel()` if you mean to run the handlers a second time.
- If you relied on `onError` to learn that a request of an abandoned session failed, report it from the hook itself.

See [Migrating to 2.0](https://wizardkit.dev/guide/migrating-to-v2#reset-cancel-and-destroy).
