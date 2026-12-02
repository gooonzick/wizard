---
title: Multi-step form in Next.js App Router
description: Build a multi-step form in Next.js App Router with WizardKit. Client component for the wizard, a Server Action that validates on completion and saved progress without hydration errors.
---

# Multi-step form in Next.js App Router

This recipe adds a multi-step signup to a Next.js App Router project. The wizard runs in a client component, the final submit goes to a Server Action, and progress is saved to `localStorage` without hydration errors.

Built with Next.js 16 and React 19: the project below compiles with `next build`, and the page is prerendered as static content. The Server Action validates its input but does not create anything; replace the placeholder with your own code.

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
├── schema.ts        # Zod schemas shared by browser and server
└── actions.ts       # Server Action
```

## 1. The schemas

The step schemas drive the wizard. `signupSchema` describes the whole payload and is what the server checks.

```ts [app/signup/schema.ts]
import { z } from "zod";

export const accountSchema = z.object({
  email: z.string().email("Enter a valid email"),
  isBusiness: z.boolean(),
});

export const companySchema = z.object({
  company: z.string().min(1, "Company name is required"),
});

/** The whole signup, as the server must receive it. */
export const signupSchema = accountSchema
  .extend({ company: z.string() })
  .refine((data) => !data.isBusiness || data.company.trim().length > 0, {
    path: ["company"],
    message: "Company name is required",
  });

export type Signup = z.infer<typeof signupSchema>;
```

## 2. The Server Action

```ts [app/signup/actions.ts]
"use server";

import { signupSchema } from "./schema";

export async function createAccount(input: unknown) {
  // A Server Action is a public endpoint: anyone can call it with any payload.
  // Parse the input here; the wizard's checks ran in the browser only.
  const result = signupSchema.safeParse(input);
  if (!result.success) throw new Error("Invalid signup data");

  // Placeholder: create the account with result.data, for example
  // await db.accounts.create(result.data);
}
```

## 3. The wizard definition

The definition is plain TypeScript. `onComplete` calls the Server Action when the user confirms the last step.

```ts [app/signup/signup.ts]
import { createWizard } from "@wizardkit/core";
import { createAccount } from "./actions";
import { type Signup, accountSchema, companySchema } from "./schema";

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
  // If the action throws, the wizard stays on the review step.
  .onComplete((data) => createAccount(data))
  .build();
```

## 4. The client component

```tsx [app/signup/signup-form.tsx]
"use client";

import {
  WizardValidationError,
  createPersistencePlugin,
  localStorageAdapter,
} from "@wizardkit/core";
import { useWizard } from "@wizardkit/react";
import { useMemo, useState, useSyncExternalStore } from "react";
import type { Signup } from "./schema";
import { signup } from "./signup";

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
  // One plugin per wizard instance: it holds timers and a reference to the wizard.
  const plugins = useMemo(
    () => [
      createPersistencePlugin<Signup>({
        adapter: localStorageAdapter<Signup>("wizard:signup"),
      }),
    ],
    [],
  );

  const [failure, setFailure] = useState<string>();

  const { state, actions, navigation, validation, loading } = useWizard({
    definition: signup,
    initialData: { email: "", isBusiness: false, company: "" },
    plugins,
    // Called when something throws, such as the Server Action. Validation errors
    // also arrive here; they are rendered from `validation.validationErrors`.
    onError: (error) => {
      if (!(error instanceof WizardValidationError)) {
        setFailure("Something went wrong. Please try again.");
      }
    },
  });

  // goNext() and goPrevious() never reject. Clear the old message before each move.
  const move = (go: () => Promise<boolean>) => {
    setFailure(undefined);
    void go();
  };

  if (state.isCompleted) return <p>Thanks! Your account is ready.</p>;

  const errors = validation.validationErrors ?? {};

  return (
    <div>
      <h2>{state.currentStep.meta?.title}</h2>

      {state.currentStepId === "account" && (
        <>
          <label htmlFor="email">Email</label>
          <input
            id="email"
            type="email"
            autoComplete="email"
            value={state.data.email}
            aria-invalid={Boolean(errors.email)}
            aria-describedby={errors.email ? "email-error" : undefined}
            onChange={(event) => actions.updateField("email", event.target.value)}
          />
          {errors.email && (
            <p id="email-error" role="alert">
              {errors.email}
            </p>
          )}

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
        <>
          <label htmlFor="company">Company name</label>
          <input
            id="company"
            autoComplete="organization"
            value={state.data.company}
            aria-invalid={Boolean(errors.company)}
            aria-describedby={errors.company ? "company-error" : undefined}
            onChange={(event) => actions.updateField("company", event.target.value)}
          />
          {errors.company && (
            <p id="company-error" role="alert">
              {errors.company}
            </p>
          )}
        </>
      )}

      {state.currentStepId === "review" && (
        <>
          <p>{state.data.email}</p>
          {state.data.isBusiness && <p>{state.data.company}</p>}
        </>
      )}

      {failure && <p role="alert">{failure}</p>}

      <button
        type="button"
        onClick={() => move(navigation.goPrevious)}
        disabled={!navigation.canGoPrevious || loading.isNavigating}
      >
        Back
      </button>
      <button
        type="button"
        onClick={() => move(navigation.goNext)}
        disabled={loading.isNavigating}
      >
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

## 5. The page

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

- **Where `"use client"` goes.** Put it in the file the Server Component imports, here `signup-form.tsx`. Files imported from that file, such as `signup.ts`, become part of the client bundle without a directive of their own.
- **One persistence plugin per wizard.** The plugin holds timers and a reference to its wizard, so create it inside the component with `useMemo`. A plugin created at module level would be shared by every wizard that imports the module.
- **Show a message when a move fails.** `goNext()` and `goPrevious()` resolve `false` when the wizard did not move, and never reject. Validation errors are shown from `validation.validationErrors`. Other failures, such as the Server Action throwing, reach `onError`, which sets a retry message. The `move` helper clears that message before the next attempt.
- **The Server Action is a public endpoint.** It parses its input with `signupSchema` because the wizard's validation runs in the browser and can be bypassed.

## One URL per step

This recipe keeps all steps on one route. To show the current step in the address bar, call `router.replace` from a `useEffect` that depends on `state.currentStepId`. Do it in an effect rather than in an `onStepEnter` handler: that handler can fire while the component is rendering, and it does not fire when saved progress is restored.

Making the URL drive the wizard is a separate job. You would read the step from the URL on load and on browser Back and Forward, and call `navigation.goTo()`.
