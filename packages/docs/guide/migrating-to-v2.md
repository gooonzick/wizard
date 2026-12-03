---
title: Migrating to 2.0
description: What changed in WizardKit 2.0 and how to update your code. Navigation and submit in the framework bindings now resolve a boolean and never reject, and reset, cancel and destroy mean what they say while the wizard is working.
---

# Migrating to 2.0

WizardKit 2.0 changes two things:

- In the framework bindings (`@wizardkit/react`, `@wizardkit/vue`, `@wizardkit/svelte` and `@wizardkit/solid`), navigation and submit resolve a boolean and never reject. This is the change most applications have to act on, and most of this page is about it.
- In every package, `destroy()`, `cancel()`, `reset()` and `restore()` are stricter about a wizard that is in the middle of something. See [Reset, cancel and destroy](#reset-cancel-and-destroy).

## What changed

`goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep` and `submit` now return `Promise<boolean>` and never reject. In 1.x they returned `Promise<void>` and rejected when the wizard did not move.

- `true`: the wizard moved, submitted or completed.
- `false`: it did not. There are three reasons:
  - Validation failed. The messages are in `validationErrors`.
  - The move was refused: another navigation or a `cancel()` is in flight, there is no step to go to, or the target is disabled.
  - Something threw: `onComplete`, a lifecycle hook, a resolver or a lazy step load. The error goes to the `onError` option. When no `onError` is set, it is logged with `console.error`.

You can call these methods from an event handler without `await` or `catch`.

One side effect: without an `onError` option, errors thrown inside your own callbacks (for example `onStateChange`) are now logged with `console.error`. In 1.x they were dropped silently.

## What did not change

- `cancel()` still rejects if `onCancel` throws.
- `validate()` and `validateAll()` behave as before.
- `WizardMachine` still throws. `machine.goNext()` rejects with `WizardValidationError` or `WizardNavigationError`, so keep `try`/`catch` where you use the machine directly.

```ts
import { WizardValidationError } from "@wizardkit/core";

try {
  await machine.goNext();
} catch (error) {
  if (error instanceof WizardValidationError) {
    console.log(error.errors);
  }
}
```

## Update your code

### Remove empty catches

Before:

```tsx
<button onClick={() => void navigation.goNext().catch(() => {})}>Next</button>
```

After:

```tsx
<button onClick={() => navigation.goNext()}>Next</button>
```

### Replace try/catch with the result

Code that ran after a successful move used to sit after the `await` inside a `try`. Check the result instead.

Before:

```tsx
try {
  await navigation.goNext();
  setSaved(true);
} catch {
  // the wizard did not move
}
```

After:

```tsx
if (await navigation.goNext()) {
  setSaved(true);
}
```

### Show a failure message

In 1.x you caught the rejection and skipped `WizardValidationError`. In 2.0, do the same check in `onError`. `onError` receives validation failures too, and those are already shown from `validationErrors`. A move refused because another navigation is in flight does not reach `onError`.

Before:

```tsx
const [failure, setFailure] = useState<string>();
const wizard = useWizard({ definition, initialData });

const next = async () => {
  setFailure(undefined);
  try {
    await wizard.navigation.goNext();
  } catch (error) {
    if (!(error instanceof WizardValidationError)) {
      setFailure("Something went wrong. Please try again.");
    }
  }
};
```

After:

```tsx
const [failure, setFailure] = useState<string>();
const wizard = useWizard({
  definition,
  initialData,
  onError: (error) => {
    if (!(error instanceof WizardValidationError)) {
      setFailure("Something went wrong. Please try again.");
    }
  },
});

const next = () => {
  setFailure(undefined); // clear the old message before a retry
  void wizard.navigation.goNext();
};
```

With `WizardProvider`, pass `onError` as a prop of the provider. The [react-hook-form recipe](/recipes/react-hook-form-zod) shows the full pattern.

`onError` is also an option of `useWizard` in Vue, of `createWizardStore` and `createWizard` in Svelte, and of `createWizard` in Solid.

### Update type annotations

If you typed a helper that takes a navigation method, change its return type:

```ts
// 1.x
const move = (go: () => Promise<void>) => { /* ... */ };

// 2.0
const move = (go: () => Promise<boolean>) => { /* ... */ };
```

## Reset, cancel and destroy

These changes are in `@wizardkit/core` and reach every binding. They close gaps in 1.x, so most applications need no change, but each of them is a change of behaviour. The full contract is in [Reset, cancel and destroy while the wizard is working](./defining-wizards.md#reset-cancel-and-destroy-while-the-wizard-is-working).

### `destroy()` is terminal

In 1.x `destroy()` tore down the plugins and left a working wizard behind: a `submit()` that was waiting for its validator when a component unmounted went on to run `onSubmit` and `onComplete`, and every method could still be called.

In 2.0 a destroyed wizard does nothing more, from the call to `destroy()` on:

- An operation in flight stops at its next step: no further hook, no `onComplete`, no event. Its promise resolves.
- `goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep`, `submit` and `cancel` reject with the new `WizardDestroyedError`. In a binding, navigation and `submit` resolve `false`, as they do for every other refusal; `cancel` rejects.
- `validate()` and `validateAll()` run no validator and answer "not valid": `validate()` resolves `{ valid: false, errors: { general: "Validation error occurred" } }` and `validateAll()` a summary with `valid: false` and no steps. `canSubmit()` resolves `false`.
- `updateData`, `updateField`, `setData`, `reset`, `restore`, `setStepStatus` and `clearHistory` do nothing and do not throw.
- Reads (`snapshot`, `serialize()`, …) keep answering.

**What to change:**

- If you kept a "still mounted" flag or compared machine instances to ignore a completion that arrived after an unmount, you can remove it.
- If you call a machine after `destroy()` on purpose, for example to read a last value and then `reset()` it for reuse, create a new machine instead. A destroyed one cannot be revived.
- If you cancel a wizard in the cleanup of an effect, move the call. By the time the cleanup runs the wizard is destroyed, so `cancel()` rejects with `WizardDestroyedError` and `onCancel` (your server-side cleanup) does not run. In 1.x this worked by accident, on a wizard that had lost its plugins. Call `cancel()` where the user leaves, before the component unmounts:

```tsx
// 1.x: ran onCancel on a wizard that was already torn down
useEffect(() => () => void actions.cancel(), [actions]);

// 2.0: cancel first, then let the component go
const close = async () => {
  await actions.cancel();
  onClose();
};
```

### `cancel()` owns the wizard while its handlers run

In 1.x a wizard could be navigated, and even completed, while `definition.onCancel` was still running, and a second `cancel()` ran the handlers a second time.

In 2.0:

- While a cancel is pending, `machine.isBusy` is `true` (a binding shows `isNavigating`), and navigation and `submit()` are refused as busy: the machine rejects with `WizardNavigationError`, reason `"busy"`, a binding resolves `false`.
- A second `cancel()` while one is pending joins it. It returns the same promise and the handlers run once.
- A `reset()` or a `restore()` during a pending cancel supersedes it: the cancel does not reset a second time when its handler answers, `events.onCancel` is not called if it had not been yet, and the promise of `cancel()` resolves. In 1.x the late reset wiped whatever had been entered since.

**What to change:** nothing, unless your UI relied on a wizard that stays usable during a slow cancel. Disable your navigation with `isNavigating` (or `isBusy`), which is on for the whole of the cancel now. If you call `cancel()` twice on purpose to run the handler twice, await the first call before the second.

### `reset()`, `cancel()` and `restore()` free the wizard at once

In 1.x a navigation that one of these superseded kept the busy lock until its own code returned. Until then every `goNext()` of the new session was refused as busy, with nothing in `onError` and no loading flag on. If the abandoned request never returned, the wizard never recovered.

In 2.0 the lock goes with the operation that held it: `isBusy` is `false` as soon as `reset()` or `restore()` returns, and after `cancel()` has finished. The abandoned operation still runs to its next `await` and stops there; it can neither write to the new session nor block it.

**What to change:** nothing in most applications. If you waited for the abandoned call before touching the wizard again, you no longer have to. Keep in mind that its request is still on its way: the wizard drops its interest in the answer, not the request.

### A superseded operation fails quietly

In 1.x, when the request of a superseded operation failed after the reset (a hook's `fetch` answering `401` because the session had ended), the error was delivered to `onError` and to the plugins' `onError` with the step and the data of the **new** session, and the machine's promise rejected.

In 2.0 a superseded operation reports nothing, whether its request succeeds or fails, and its promise resolves. This covers `onSubmit`, `onLeave`, `onEnter`, `onComplete`, a transition resolver, a guard, a plugin's `beforeTransition`, a cancel handler and the `onEnter` of the first step; a superseded validator was already silent.

**What to change:** if you relied on `onError` to learn that a request of an abandoned session failed, report it from the hook itself (`try`/`catch` around the request), where you still know which session it belonged to.
