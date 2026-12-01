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
    await fetch("/api/signup", { method: "POST", body: JSON.stringify(data) });
  })
  .build();
```

What the definition does:

- `validateWithSchema` blocks `goNext()` until the step's data passes its schema. Any [Standard Schema](https://standardschema.dev) library works here, not only Zod.
- `enabled` turns the company step off for personal accounts. Navigation skips it in both directions.
- `onComplete` runs when the user confirms the last step.

## 2. Build the steps

Each step is a small form of its own. On a valid submit it copies its values into the wizard and asks for the next step.

```tsx [SignupForm.tsx]
import { zodResolver } from "@hookform/resolvers/zod";
import {
  WizardProvider,
  useWizardActions,
  useWizardData,
  useWizardNavigation,
} from "@wizardkit/react";
import { useForm } from "react-hook-form";
import type { z } from "zod";
import { type Signup, accountSchema, companySchema, signup } from "./signup";

function AccountStep() {
  const { data } = useWizardData<Signup>();
  const { updateData } = useWizardActions<Signup>();
  const { goNext } = useWizardNavigation();

  const { register, handleSubmit, formState } = useForm<z.infer<typeof accountSchema>>({
    resolver: zodResolver(accountSchema),
    defaultValues: { email: data.email, isBusiness: data.isBusiness },
  });

  const onSubmit = handleSubmit(async (values) => {
    updateData((current) => ({ ...current, ...values }));
    await goNext();
  });

  return (
    <form onSubmit={onSubmit}>
      <input type="email" placeholder="Email" {...register("email")} />
      {formState.errors.email && <p role="alert">{formState.errors.email.message}</p>}

      <label>
        <input type="checkbox" {...register("isBusiness")} /> This is a business account
      </label>

      <button type="submit">Next</button>
    </form>
  );
}

function CompanyStep() {
  const { data } = useWizardData<Signup>();
  const { updateData } = useWizardActions<Signup>();
  const { goNext, goBack } = useWizardNavigation();

  const { register, handleSubmit, formState } = useForm<z.infer<typeof companySchema>>({
    resolver: zodResolver(companySchema),
    defaultValues: { company: data.company },
  });

  const onSubmit = handleSubmit(async (values) => {
    updateData((current) => ({ ...current, ...values }));
    await goNext();
  });

  return (
    <form onSubmit={onSubmit}>
      <input placeholder="Company name" {...register("company")} />
      {formState.errors.company && <p role="alert">{formState.errors.company.message}</p>}

      <button type="button" onClick={() => goBack()}>
        Back
      </button>
      <button type="submit">Next</button>
    </form>
  );
}

function ReviewStep() {
  const { data } = useWizardData<Signup>();
  const { goNext, goBack } = useWizardNavigation();

  return (
    <div>
      <p>{data.email}</p>
      {data.isBusiness && <p>{data.company}</p>}

      <button type="button" onClick={() => goBack()}>
        Back
      </button>
      {/* On the last step goNext() completes the wizard and runs onComplete. */}
      <button type="button" onClick={() => goNext()}>
        Create account
      </button>
    </div>
  );
}

function Steps() {
  const { currentStepId, progress, isCompleted } = useWizardData<Signup>();

  if (isCompleted) return <p>Done. Check your inbox.</p>;

  return (
    <>
      <progress value={progress.percentage} max={100} />
      {currentStepId === "account" && <AccountStep />}
      {currentStepId === "company" && <CompanyStep />}
      {currentStepId === "review" && <ReviewStep />}
    </>
  );
}

export function SignupForm() {
  return (
    <WizardProvider
      definition={signup}
      initialData={{ email: "", isBusiness: false, company: "" }}
    >
      <Steps />
    </WizardProvider>
  );
}
```

## How it works

- **`WizardProvider`** creates the wizard once. The hooks below it subscribe only to what they read, so typing in one step does not re-render the others.
- **`updateData` then `goNext()`.** The wizard's data is updated synchronously, so `goNext()` validates the values the user just submitted.
- **`goBack()`** returns to the step the user came from. For a personal account, Back on the review step goes to the account step, not to the skipped company step.
- **`progress.percentage`** counts only enabled steps: two for a personal account, three for a business one.
- **Default values** come from the wizard's data, so a step shows what the user typed when they return to it.

## Variations

**Validate in one place only.** Here both react-hook-form and the wizard check each schema. That is deliberate: react-hook-form gives per-field messages and focus, and the wizard guards navigation that does not go through the form, such as `goTo()`. If you prefer a single check, remove `validateWithSchema` from the definition.

**Keep progress across reloads.** Add the persistence plugin: see [Save and restore form progress](/recipes/persist-progress).

**Other frameworks.** The definition in `signup.ts` is framework-independent. The same file works with the [Vue](/guide/vue-integration), [Svelte](/guide/svelte-integration) and [Solid](/guide/solid-integration) bindings.
