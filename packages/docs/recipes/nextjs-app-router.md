---
title: Multi-step form in Next.js App Router
description: Build a multi-step form in Next.js App Router with WizardKit. Client component for the wizard, a Server Action on completion and saved progress without hydration errors.
---

# Multi-step form in Next.js App Router

This recipe adds a multi-step signup to a Next.js App Router project. The wizard runs in a client component, the final submit goes to a Server Action, and progress is saved to `localStorage` without hydration errors.

Tested with Next.js 16 and React 19: the project below builds, and the page is prerendered as static content.

## Install

```bash
npm install @wizardkit/core @wizardkit/react zod
```

## File layout

```
app/signup/
├── page.tsx         # Server Component
├── signup-form.tsx  # Client Component with the wizard
├── signup.ts        # Wizard definition
└── actions.ts       # Server Action
```

## 1. The Server Action

```ts [app/signup/actions.ts]
"use server";

import type { Signup } from "./signup";

export async function createAccount(data: Signup) {
  // Validate again on the server: never trust data sent from the browser.
  // await db.accounts.create(data);
  console.log("createAccount", data.email);
}
```

## 2. The wizard definition

The definition is plain TypeScript. `onComplete` calls the Server Action when the user confirms the last step.

```ts [app/signup/signup.ts]
import { createWizard } from "@wizardkit/core";
import { z } from "zod";
import { createAccount } from "./actions";

export const accountSchema = z.object({
  email: z.string().email("Enter a valid email"),
  isBusiness: z.boolean(),
});

export const companySchema = z.object({
  company: z.string().min(1, "Company name is required"),
});

export type Signup = z.infer<typeof accountSchema> & z.infer<typeof companySchema>;

export const signup = createWizard<Signup>("signup")
  .initialStep("account")
  .step("account", (s) => s.title("Account").validateWithSchema(accountSchema).next("company"))
  .step("company", (s) =>
    s
      .title("Company")
      .enabled((data) => data.isBusiness)
      .validateWithSchema(companySchema)
      .previous("account")
      .next("review"),
  )
  .step("review", (s) => s.title("Review").previous("company"))
  .onComplete((data) => createAccount(data))
  .build();
```

## 3. The client component

```tsx [app/signup/signup-form.tsx]
"use client";

import { createPersistencePlugin, localStorageAdapter } from "@wizardkit/core";
import { useWizard } from "@wizardkit/react";
import { useMemo, useSyncExternalStore } from "react";
import { type Signup, signup } from "./signup";

const subscribe = () => () => {};

/** False on the server and during hydration, true afterwards. */
function useIsClient() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}

function SignupWizard() {
  const plugins = useMemo(
    () => [
      createPersistencePlugin<Signup>({
        adapter: localStorageAdapter<Signup>("wizard:signup"),
      }),
    ],
    [],
  );

  const { state, actions, navigation, validation, loading } = useWizard({
    definition: signup,
    initialData: { email: "", isBusiness: false, company: "" },
    plugins,
  });

  if (state.isCompleted) return <p>Account created.</p>;

  return (
    <div>
      <h2>{state.currentStep.meta?.title}</h2>

      {state.currentStepId === "account" && (
        <>
          <input
            type="email"
            value={state.data.email}
            onChange={(event) => actions.updateField("email", event.target.value)}
          />
          <label>
            <input
              type="checkbox"
              checked={state.data.isBusiness}
              onChange={(event) => actions.updateField("isBusiness", event.target.checked)}
            />
            This is a business account
          </label>
        </>
      )}

      {state.currentStepId === "company" && (
        <input
          value={state.data.company}
          onChange={(event) => actions.updateField("company", event.target.value)}
        />
      )}

      {state.currentStepId === "review" && <p>{state.data.email}</p>}

      {validation.validationErrors &&
        Object.entries(validation.validationErrors).map(([field, message]) => (
          <p key={field} role="alert">
            {message}
          </p>
        ))}

      <button type="button" onClick={() => navigation.goBack()} disabled={!navigation.canGoBack}>
        Back
      </button>
      <button type="button" onClick={() => navigation.goNext()} disabled={loading.isNavigating}>
        {navigation.isLastStep ? "Create account" : "Next"}
      </button>
    </div>
  );
}

export function SignupForm() {
  const isClient = useIsClient();

  // Saved progress lives in localStorage, which the server cannot read.
  // Render the wizard only in the browser so server and client HTML match.
  if (!isClient) return <p>Loading…</p>;

  return <SignupWizard />;
}
```

## 4. The page

```tsx [app/signup/page.tsx]
import { SignupForm } from "./signup-form";

export const metadata = { title: "Sign up" };

export default function SignupPage() {
  return (
    <main>
      <h1>Create your account</h1>
      <SignupForm />
    </main>
  );
}
```

## Why the wizard renders only in the browser

Saved progress is in `localStorage`. The server cannot read it, so it would render the first step. A returning user's browser restores a later step before React's first render. The two results differ, and React reports a hydration mismatch.

`useIsClient` avoids that: the server and the hydration pass both render the placeholder, and the wizard mounts right after. The page shell, including the heading, is still server-rendered.

If you do not persist progress, you can drop `useIsClient` and render `<SignupWizard />` directly. Without saved state the server and the browser render the same first step.

## Notes

- **`"use client"` is required** in the file that calls `useWizard`. The definition file needs no directive.
- **Create plugins inside `useMemo`**, not at module level. A module-level plugin would be shared between requests on the server.
- **Validate again in the Server Action.** The wizard's validation runs in the browser and can be bypassed.
- **One step per URL?** This recipe keeps all steps on one route. If each step needs its own URL, call `router.replace` from an `onStepEnter` handler to mirror the current step in the address bar.
