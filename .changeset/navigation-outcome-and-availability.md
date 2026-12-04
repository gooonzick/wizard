---
"@wizardkit/core": major
"@wizardkit/state": major
"@wizardkit/react": major
"@wizardkit/vue": major
"@wizardkit/svelte": major
"@wizardkit/solid": major
---

A navigation says what became of it, a target that fails to enter is taken back, Back is refused on a completed wizard, and a binding's navigation flags no longer wait for a step the wizard has left.

**The machine resolves a `NavigationOutcome`.** `WizardMachine.goNext()`, `goPrevious()`, `goBack()`, `goTo()`, `goToStep()` and `submit()` resolve `"done"`, `"vetoed"`, `"superseded"` or `"outdated"` (the new exported type `NavigationOutcome`) where they resolved `undefined`. `"done"` is a move that was made or a completion (also when a listener of the state change that announced it, of `onComplete` or a plugin's `afterTransition` ends the session afterwards); `"vetoed"` is a plugin's `beforeTransition` that returned `false`; `"superseded"` is a `reset()`, `cancel()`, `restore()` or `destroy()` that came first; `"outdated"` is a move dropped because the data changed while it was being decided. Refusals and failures still reject.

**A binding resolves `false` for a vetoed, superseded or dropped move.** `goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep` and `submit` of every binding resolve `true` only for `"done"`. Before, they resolved `true` for any move the machine resolved, so `if (await goNext())` took a veto, a reset during the move and a move dropped for its data for a move that was made.

**A target whose `onEnter` fails is taken back.** The wizard stays on the step it left, with its statuses, history, visited list and validation state; one `onStateChange` says so; the error is reported once (phase `"transition"`) and the call rejects (a binding resolves `false`). The same call is a real retry. The source side has run by then (validator, `onSubmit`, `beforeTransition`, `onLeave`, `onStepLeave`) and runs again on the retry. In 1.x the wizard stayed on the half-entered target. Data written during the `onEnter` stays; a `reset()` during it supersedes the move and takes nothing back.

**Back is refused on a completed wizard.** `goPrevious()` and `goBack()` reject with "Wizard is already completed", like the other moves, before any hook runs. `snapshot.canGoBack` is `false` on a completed wizard, and the navigation slice of a binding reports `canGoPrevious: false` and `canGoNext: false` there.

**The navigation slice does not wait for a step the wizard has left.** `WizardStateManager` starts a computation on every change and lets the latest win: an answer (or a failure) that belongs to a step the wizard left, or to a session a `reset()` ended, is dropped. A slow `next` resolver holds up only `canGoNext` and `isLastStep`; `canGoPrevious` and `availableSteps` land a task after they are answered.

**Migration**

- `await machine.goNext()` keeps working. A type annotation that says a navigation method returns `Promise<void>` (a helper `(go: () => Promise<void>) => …`, a subclass that overrides one) has to say `Promise<NavigationOutcome>` or `Promise<unknown>`.
- In a binding, a vetoed, superseded or dropped move now resolves `false`. Drop comparisons of `currentStepId` that told a veto from a move.
- Make `onSubmit` and `onLeave` safe to run twice for one step: after a target fails to enter, the next click runs them again. Remove workarounds that kept "the step that failed to enter" and retried by going back and forth; the user presses the same button again.
- Offer `reset()`, not Back, after the completion.
- A test that counted navigation notifications may see the slice change twice while a resolver is slow.

See [Migrating to 2.0](https://wizardkit.dev/guide/migrating-to-v2#navigation-outcome-and-availability).
