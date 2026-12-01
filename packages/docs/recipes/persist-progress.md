---
title: Save and restore multi-step form progress
description: Save multi-step form progress to localStorage and restore it after a page reload with WizardKit's persistence plugin, including how to keep secrets out of storage.
---

# Save and restore multi-step form progress

A long form should survive a page reload. WizardKit's persistence plugin saves the wizard's state to browser storage and restores it when the wizard is created again, with no effects or storage code in your components.

## Add the plugin

```tsx [PersistentSignup.tsx]
import { createPersistencePlugin, localStorageAdapter } from "@wizardkit/core";
import { useWizard } from "@wizardkit/react";
import { useMemo } from "react";
import { type Signup, signup } from "./signup";

export function PersistentSignup() {
  // Create the plugin once: `plugins` is read a single time, when the wizard is created.
  const plugins = useMemo(
    () => [
      createPersistencePlugin<Signup>({
        adapter: localStorageAdapter<Signup>("wizard:signup"),
        debounceMs: 300,
      }),
    ],
    [],
  );

  const { state, actions, navigation } = useWizard({
    definition: signup,
    initialData: { email: "", isBusiness: false, company: "" },
    plugins,
  });

  return (
    <div>
      <p>
        Step {state.progress.currentStepIndex + 1} of {state.progress.enabledSteps}
      </p>

      {state.currentStepId === "account" && (
        <input
          type="email"
          value={state.data.email}
          onChange={(event) => actions.updateField("email", event.target.value)}
        />
      )}
      {/* other steps */}

      <button type="button" onClick={() => navigation.goBack()} disabled={!navigation.canGoBack}>
        Back
      </button>
      <button type="button" onClick={() => navigation.goNext()}>
        {navigation.isLastStep ? "Create account" : "Next"}
      </button>
      <button type="button" onClick={() => actions.reset()}>
        Start over
      </button>
    </div>
  );
}
```

The `signup` definition is the one from the [react-hook-form and Zod recipe](/recipes/react-hook-form-zod#_1-define-the-flow).

## What the plugin does

- **Restores on creation.** With `localStorage` the saved state is applied before the first render, so the user lands on the step they left, with their data and history. Back still works after a restore.
- **Saves automatically.** Data changes are saved after the debounce interval, and every step change is saved immediately.
- **Cleans up.** The saved record is removed when the wizard completes and when you call `actions.reset()`.

Use a different storage key for each wizard. Two wizards sharing a key overwrite each other's progress.

## Keep secrets out of storage

Anything in the wizard's data is saved unless you remove it. Strip sensitive fields with `beforeSave`:

```ts [checkout.ts]
import { createPersistencePlugin, sessionStorageAdapter } from "@wizardkit/core";

type Checkout = { email: string; cardNumber: string };

export const persistence = createPersistencePlugin<Checkout>({
  adapter: sessionStorageAdapter<Checkout>("wizard:checkout"),
  beforeSave: (state) => ({
    ...state,
    data: { ...state.data, cardNumber: "" },
  }),
});
```

`sessionStorageAdapter` keeps progress only until the tab is closed, which suits checkouts and other short-lived flows.

## Server rendering

The server cannot read `localStorage`, so it renders the first step while the browser may restore a later one. With server-side rendering, mount the wizard only in the browser. The [Next.js recipe](/recipes/nextjs-app-router) shows how.

## Saving somewhere else

An adapter is an object with `load`, `save` and `clear`. Write your own to store progress in a database or behind an API; asynchronous adapters are supported. See [the persistence plugin reference](/guide/plugins#built-in-plugin-createpersistenceplugin).
