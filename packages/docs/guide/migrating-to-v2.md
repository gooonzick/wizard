---
title: Migrating to 2.0
description: What changed in WizardKit 2.0 and how to update your code. Navigation and submit in the framework bindings now resolve a boolean and never reject.
---

# Migrating to 2.0

WizardKit 2.0 has one breaking change. It affects the framework bindings: `@wizardkit/react`, `@wizardkit/vue`, `@wizardkit/svelte` and `@wizardkit/solid`.

## What changed

`goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep` and `submit` now return `Promise<boolean>` and never reject. In 1.x they returned `Promise<void>` and rejected when the wizard did not move.

- `true`: the wizard moved, submitted or completed.
- `false`: it did not. There are three reasons:
  - Validation failed. The messages are in `validationErrors`.
  - The move was refused: another navigation is in flight, there is no step to go to, or the target is disabled.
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
