---
title: Save and restore multi-step form progress
description: Save multi-step form progress to localStorage and restore it after a page reload with WizardKit's persistence plugin, including what is saved, when, and how to handle sensitive data.
---

# Save and restore multi-step form progress

A long form should survive a page reload. WizardKit's persistence plugin saves the wizard's state to browser storage and restores it when the wizard is created again, with no effects or storage code in your components.

## Add the plugin

This continues the [react-hook-form and Zod recipe](/recipes/react-hook-form-zod). Only the `SignupForm` wrapper changes: it creates the plugin and passes it to the provider. Here the step components from that recipe have been moved to `Steps.tsx`, so this file contains the wrapper alone.

```tsx [SignupForm.tsx]
import {
  WizardValidationError,
  createPersistencePlugin,
  localStorageAdapter,
} from "@wizardkit/core";
import { WizardProvider } from "@wizardkit/react";
import { useMemo, useState } from "react";
import { Steps } from "./Steps";
import { type Signup, signup } from "./signup";

const ONE_WEEK = 7 * 24 * 60 * 60 * 1000;

export function SignupForm() {
  // One plugin per wizard, created once: `plugins` is read when the wizard is created.
  const plugins = useMemo(
    () => [
      createPersistencePlugin<Signup>({
        adapter: localStorageAdapter<Signup>("wizard:signup"),
        maxAgeMs: ONE_WEEK,
        flushOnUnload: true,
      }),
    ],
    [],
  );
  const [failure, setFailure] = useState<string>();

  return (
    <WizardProvider
      definition={signup}
      initialData={{ email: "", isBusiness: false, company: "" }}
      plugins={plugins}
      onError={(error) => {
        if (!(error instanceof WizardValidationError)) {
          setFailure("Something went wrong. Please try again.");
        }
      }}
    >
      <Steps clearFailure={() => setFailure(undefined)} />
      {failure && <p role="alert">{failure}</p>}
    </WizardProvider>
  );
}
```

## What the plugin does

- **Restores on creation.** With `localStorage` the saved state is applied before the first render, so the user lands on the step they left, with their data and history. Back still works after a restore. The step's validation state comes back as it was: a step the user had only arrived on shows no "required" messages, and one they had been refused on shows its messages again. Nothing is validated until the user tries to leave the step.
- **Survives a broken record.** A saved value that is not JSON (a write cut off by a crash) is reported to `onRestoreError` and removed, and the wizard starts clean, so it does not fail on every page load. A custom adapter whose `load()` fails for another reason (the server cannot be reached) keeps the saved draft.
- **Saves automatically.** Changes to the wizard's data are saved after a debounce (300 ms by default), and every step change is saved right away.
- **Cleans up.** The saved record is removed when the wizard completes and when you call `actions.reset()`.
- **Expires.** `maxAgeMs` discards a saved record older than the given age. Without it a record never expires.

Use a different storage key for each wizard. Two wizards sharing a key overwrite each other's progress.

## What is saved, and when

The plugin saves the wizard's data, not what is typed into a form library.

In the react-hook-form recipe, a step's values enter the wizard only when the step is submitted. So a reload brings the user back to the right step with every completed step filled in, but the step they were typing in starts from its last submitted values.

To keep a step while it is being typed, write its fields into the wizard as they change: use controlled inputs with `actions.updateField`, as the [Next.js recipe](/recipes/nextjs-app-router) does, or copy react-hook-form's values with `updateData` from a `watch` subscription.

Debounced saves can be lost if the tab closes within the debounce interval. `flushOnUnload: true`, used above, writes any pending save when the page is hidden.

Unmounting the wizard writes a pending save at once, and a wizard that replaces another one in the same render (a new `key`, a route change, a "start over" button that remounts) starts from what the first one had not saved yet. For that the two wizards must be given the same storage and key, which `localStorageAdapter("wizard:signup")` does. If you wrap the storage, hand every mount the same wrapper object.

## Sensitive data

Everything in the wizard's data is written to storage, where any script running on your site can read it.

- **Keep secrets out of the wizard's data when you can.** Card numbers belong in your payment provider's hosted fields, which give you a token to store instead.
- **Saved data stays on the device** until the wizard completes, is reset, or expires. The signup above saves an email address. On shared computers, set `maxAgeMs` and clear the record on sign-out with the plugin's `clear()` method.
- **If a secret must be in the data**, remove it before each write with `beforeSave`:

```ts [persistence.ts]
import { createPersistencePlugin, sessionStorageAdapter } from "@wizardkit/core";

type Signup = { email: string; password: string };

export const persistence = createPersistencePlugin<Signup>({
  adapter: sessionStorageAdapter<Signup>("wizard:signup"),
  beforeSave: (state) => ({
    ...state,
    data: { ...state.data, password: "" },
  }),
});
```

`beforeSave` affects future writes only. It does not remove a value that an earlier version of your code already saved.

`sessionStorageAdapter` keeps progress only until the tab is closed, which suits short-lived flows.

## Server rendering

The server cannot read `localStorage`, so it renders the first step while the browser may restore a later one. With server-side rendering, mount the wizard only in the browser. The [Next.js recipe](/recipes/nextjs-app-router) shows how.

## Saving somewhere else

An adapter is an object with `load`, `save` and `clear`. Write your own to store progress in a database or behind an API; asynchronous adapters are supported. See [the persistence plugin reference](/guide/plugins#built-in-plugin-createpersistenceplugin).
