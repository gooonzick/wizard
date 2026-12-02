---
title: Multi-step form with react-hook-form and Zod
description: Build a multi-step React form with react-hook-form, Zod and WizardKit. One schema per step, a conditional step, a Back button that follows the real path and a review screen.
---

# Multi-step form with react-hook-form and Zod

This recipe builds a three-step signup in React. react-hook-form handles the fields of each step, Zod validates them, and WizardKit decides which step comes next.

The company step appears only for business accounts. Nothing in the components knows about that rule: it lives in the wizard definition.

## Install

```bash
npm install @wizardkit/core @wizardkit/react react-hook-form @hookform/resolvers zod
```

You also need a `POST /api/signup` endpoint of your own. The recipe calls it when the user confirms the last step.

## 1. Define the flow

One Zod schema per step. The same schema validates the step in the wizard and the fields in react-hook-form, so each rule is written once.

```ts [signup.ts]
import { createWizard } from "@wizardkit/core";
import { z } from "zod";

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
  .onComplete(async (data) => {
    // Your own endpoint. It must validate the payload again on the server.
    const response = await fetch("/api/signup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    // fetch() resolves on 4xx and 5xx. Throw, so the wizard stays on the review step.
    if (!response.ok) throw new Error("Signup request failed");
  })
  .build();
```

What the definition does:

- `validateWithSchema` blocks `goNext()` until the step's data passes its schema. Any [Standard Schema](https://standardschema.dev) library works here, not only Zod.
- `enabled` turns the company step off for personal accounts. Navigation skips it in both directions.
- `onComplete` runs when the user confirms the last step. If it throws, the wizard is not completed and stays on the review step, so the user can try again.

The checks above run in the browser. Your endpoint must validate the whole payload again, including the rule that a business account needs a company name.

## 2. Build the steps

Each step is a small form of its own. On a valid submit it copies its values into the wizard and asks for the next step.

```tsx [SignupForm.tsx]
import { zodResolver } from "@hookform/resolvers/zod";
import { WizardValidationError } from "@wizardkit/core";
import {
  WizardProvider,
  useWizardActions,
  useWizardData,
  useWizardLoading,
  useWizardNavigation,
} from "@wizardkit/react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { type Signup, accountSchema, companySchema, signup } from "./signup";

/** Each step calls `clearFailure` before it moves, so an old message does not stay on screen. */
type StepProps = { clearFailure: () => void };

function AccountStep({ clearFailure }: StepProps) {
  const { data } = useWizardData<Signup>();
  const { updateData } = useWizardActions<Signup>();
  const { goNext } = useWizardNavigation();
  const { isNavigating } = useWizardLoading();

  const { register, handleSubmit, formState } = useForm<z.infer<typeof accountSchema>>({
    resolver: zodResolver(accountSchema),
    defaultValues: { email: data.email, isBusiness: data.isBusiness },
  });
  const { errors, isSubmitting } = formState;

  const onSubmit = handleSubmit(async (values) => {
    clearFailure();
    updateData((current) => ({ ...current, ...values }));
    await goNext();
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <label htmlFor="email">Email</label>
      <input
        id="email"
        type="email"
        autoComplete="email"
        aria-invalid={Boolean(errors.email)}
        aria-describedby={errors.email ? "email-error" : undefined}
        {...register("email")}
      />
      {errors.email && (
        <p id="email-error" role="alert">
          {errors.email.message}
        </p>
      )}

      <label>
        <input type="checkbox" {...register("isBusiness")} /> This is a business account
      </label>

      <button type="submit" disabled={isSubmitting || isNavigating}>
        Next
      </button>
    </form>
  );
}

function CompanyStep({ clearFailure }: StepProps) {
  const { data } = useWizardData<Signup>();
  const { updateData } = useWizardActions<Signup>();
  const { goNext, goPrevious } = useWizardNavigation();
  const { isNavigating } = useWizardLoading();

  const { register, handleSubmit, formState } = useForm<z.infer<typeof companySchema>>({
    resolver: zodResolver(companySchema),
    defaultValues: { company: data.company },
  });
  const { errors, isSubmitting } = formState;
  const busy = isSubmitting || isNavigating;

  const onSubmit = handleSubmit(async (values) => {
    clearFailure();
    updateData((current) => ({ ...current, ...values }));
    await goNext();
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <label htmlFor="company">Company name</label>
      <input
        id="company"
        autoComplete="organization"
        aria-invalid={Boolean(errors.company)}
        aria-describedby={errors.company ? "company-error" : undefined}
        {...register("company")}
      />
      {errors.company && (
        <p id="company-error" role="alert">
          {errors.company.message}
        </p>
      )}

      <button type="button" onClick={() => goPrevious()} disabled={busy}>
        Back
      </button>
      <button type="submit" disabled={busy}>
        Next
      </button>
    </form>
  );
}

function ReviewStep({ clearFailure }: StepProps) {
  const { data } = useWizardData<Signup>();
  const { goNext, goPrevious } = useWizardNavigation();
  const { isNavigating } = useWizardLoading();

  // On the last step goNext() runs onComplete, then completes the wizard.
  // If onComplete throws, goNext() resolves false and the error goes to onError.
  const createAccount = async () => {
    clearFailure();
    await goNext();
  };

  return (
    <div>
      <p>{data.email}</p>
      {data.isBusiness && <p>{data.company}</p>}

      <button type="button" onClick={() => goPrevious()} disabled={isNavigating}>
        Back
      </button>
      <button type="button" onClick={createAccount} disabled={isNavigating}>
        Create account
      </button>
    </div>
  );
}

export function Steps({ clearFailure }: StepProps) {
  const { currentStepId, progress, isCompleted } = useWizardData<Signup>();

  if (isCompleted) return <p>Done. Check your inbox.</p>;

  return (
    <>
      <progress aria-label="Signup progress" value={progress.percentage} max={100} />
      {currentStepId === "account" && <AccountStep clearFailure={clearFailure} />}
      {currentStepId === "company" && <CompanyStep clearFailure={clearFailure} />}
      {currentStepId === "review" && <ReviewStep clearFailure={clearFailure} />}
    </>
  );
}

export function SignupForm() {
  const [failure, setFailure] = useState<string>();

  return (
    <WizardProvider
      definition={signup}
      initialData={{ email: "", isBusiness: false, company: "" }}
      onError={(error) => {
        // Validation errors also arrive here. They are already shown next to the fields.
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

## How it works

- **`WizardProvider`** creates the wizard once and makes it available to the hooks below it.
- **`updateData` then `goNext()`.** The wizard's data is updated synchronously, so `goNext()` validates the values the user just submitted.
- **Navigation can fail.** `goNext()` and `goPrevious()` return `Promise<boolean>` and never reject. They resolve `false` when the wizard did not move: invalid data, a second click while a move is in flight, or an error thrown by `onComplete`. A thrown error goes to the provider's `onError`, where the recipe sets a retry message. `onError` also receives validation failures as `WizardValidationError`. Those need no extra message because the fields already show them.
- **The retry message is cleared on the next attempt.** Each step calls `clearFailure` before it moves.
- **Buttons are disabled while a move is pending**, using both `formState.isSubmitting` (the resolver is running) and `isNavigating` (the wizard is moving).
- **`goPrevious()`** returns to the step the user came from. For a personal account, Back on the review step goes to the account step, not to the skipped company step.
- **`progress.percentage`** counts only enabled steps: two for a personal account, three for a business one. The count is refreshed when the user moves between steps, not on every keystroke.
- **Default values** come from the wizard's data, so a step shows the values the user last submitted when they return to it. Text typed into a step but not submitted is lost when the user presses Back, because the form unmounts.
- **`noValidate`** turns off the browser's built-in email check so Zod's message is the one the user sees.

## Variations

**Validate in one place only.** Here both react-hook-form and the wizard check each schema. That is deliberate: react-hook-form gives per-field messages and focus, and the wizard guards navigation that does not go through the form, such as `goTo()`. If you prefer a single check, remove `validateWithSchema` from the definition.

**Keep progress across reloads.** Add the persistence plugin: see [Save and restore form progress](/recipes/persist-progress). It saves the values of submitted steps; see that page for how to save a step while it is being typed.

**Other frameworks.** The definition in `signup.ts` is framework-independent. The same file works with the [Vue](/guide/vue-integration), [Svelte](/guide/svelte-integration) and [Solid](/guide/solid-integration) bindings.
