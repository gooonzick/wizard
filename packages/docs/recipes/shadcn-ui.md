---
title: Multi-step form with shadcn/ui
description: Add a multi-step form to a shadcn/ui project with one command. A ready block with a conditional step, Zod validation per step, a progress bar and a review step, powered by WizardKit.
---

# Multi-step form with shadcn/ui

shadcn/ui has form fields but no multi-step form. This block adds one: a signup flow with a step that only some users see, validation on every step, a progress bar and a review screen. It is installed with the shadcn CLI, and the code becomes yours to edit.

## Install

```sh
npx shadcn@latest add https://wizardkit.dev/r/multi-step-form.json
```

The CLI adds two files, installs `@wizardkit/core`, `@wizardkit/react` and `zod`, and adds the shadcn/ui components the block uses if you do not have them: `button`, `card`, `checkbox`, `input`, `label` and `progress`.

| File | What it holds |
| --- | --- |
| `components/multi-step-form.tsx` | The form: fields, errors, buttons, progress |
| `lib/signup-wizard.ts` | The flow: steps, validation, the conditional step, the submit request |

Then render it:

```tsx
import { MultiStepForm } from "@/components/multi-step-form";

export default function Page() {
  return <MultiStepForm />;
}
```

The component is a client component and starts with `"use client"`, so it works in the Next.js App Router as well as in Vite.

### Install by name

To install with a short name, register the WizardKit registry in `components.json`:

```json [components.json]
{
  "registries": {
    "@wizardkit": "https://wizardkit.dev/r/{name}.json"
  }
}
```

```sh
npx shadcn@latest add @wizardkit/multi-step-form
```

## The flow

Everything about the flow is in one file. The component only renders the current step.

```ts [lib/signup-wizard.ts]
import { createWizard } from "@wizardkit/core";
import { z } from "zod";

export const accountSchema = z.object({
  name: z.string().min(1, "Enter your name"),
  email: z.email("Enter a valid email"),
});

export const teamSchema = z.object({
  company: z.string().min(1, "Enter the company name"),
  seats: z
    .number("Enter the number of seats")
    .int("Enter a whole number")
    .min(2, "A team has at least 2 seats"),
});

export type SignupData = z.infer<typeof accountSchema> &
  z.infer<typeof teamSchema> & { isTeam: boolean };

export const initialSignupData: SignupData = {
  name: "",
  email: "",
  isTeam: false,
  company: "",
  seats: 2,
};

/**
 * Runs when the user confirms the last step. Replace the body with your own
 * request, and validate the data again on the server. If this throws, the
 * wizard stays on the review step so the user can try again.
 */
async function submitSignup(data: SignupData) {
  const response = await fetch("/api/signup", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  // fetch() resolves on 4xx and 5xx responses, so check the status.
  if (!response.ok) throw new Error("Signup request failed");
}

/**
 * The whole flow lives here, not in the component: the order of the steps,
 * what each one validates, and when the team step applies.
 */
export const signupWizard = createWizard<SignupData>("signup")
  .initialStep("account")
  .step("account", (step) =>
    step.title("Account").validateWithSchema(accountSchema).next("plan"),
  )
  .step("plan", (step) => step.title("Plan").previous("account").next("team"))
  .step("team", (step) =>
    step
      .title("Team")
      // Skipped in both directions for personal accounts, and left out of
      // the progress count.
      .enabled((data) => data.isTeam)
      .validateWithSchema(teamSchema)
      .previous("plan")
      .next("review"),
  )
  .step("review", (step) => step.title("Review").previous("team"))
  .onComplete(submitSignup)
  .build();
```

Three things to notice:

- **The team step declares when it applies.** `enabled((data) => data.isTeam)` is the only place that rule lives. For a personal account, Continue goes from the plan step to the review step, Back returns the same way, and the header reads "Step 3 of 3" instead of "Step 3 of 4".
- **Each step validates only its own fields.** A failed check blocks Continue and puts the messages in `validation.validationErrors`, keyed by field name.
- **A failed request keeps the user on the review step.** `submitSignup` throws, the wizard does not complete, and the form shows a message with the data still in place.

## Make it your own

**Replace the request.** `submitSignup` posts to `/api/signup`, which does not exist in your project yet. Point it at your endpoint or call a Server Action, and validate the data again on the server: checks in the browser can be bypassed.

**Add a step.** Add a schema, add the step to the chain, and add its fields to the component:

```ts
.step("team", (step) =>
  step.enabled((data) => data.isTeam).validateWithSchema(teamSchema).next("billing"),
)
.step("billing", (step) =>
  step.title("Billing").validateWithSchema(billingSchema).previous("team").next("review"),
)
```

**Branch on an answer.** Replace `next("review")` with `nextWhen([...])` to send users to different steps. See [Defining Wizards](/guide/defining-wizards).

**Keep progress across reloads.** Pass the persistence plugin to `useWizard`. See [Save and restore form progress](/recipes/persist-progress); in Next.js, read [the note on hydration](/recipes/nextjs-app-router) first.

**Use react-hook-form for the fields.** The block keeps field values in the wizard, which is the least code. If your project standardises on shadcn/ui's `Form` components and react-hook-form, combine them as shown in [react-hook-form and Zod](/recipes/react-hook-form-zod).

## Handling navigation errors

`navigation.goNext()` returns `Promise<boolean>` and never rejects. It resolves `false` when validation fails or the submit request throws. A thrown error goes to the `onError` option of `useWizard`, so that is where the failure message is set:

```tsx
const [failure, setFailure] = useState<string>();

const { state, navigation, actions, validation, loading } = useWizard({
  definition: signupWizard,
  initialData: initialSignupData,
  onError: (error) => {
    // Field errors are already in validation.validationErrors.
    if (!(error instanceof WizardValidationError)) {
      setFailure("Something went wrong. Please try again.");
    }
  },
});

// Clear the old message before each move.
function move(go: () => Promise<boolean>) {
  setFailure(undefined);
  return go();
}
```

Call `move` from your own buttons too, so an old message does not stay on screen.

## Compatibility

The block was installed with shadcn CLI 4.23 into two fresh Vite projects, one using Radix UI components and one using Base UI components. In both, it passed the TypeScript check, the project's ESLint rules and a test that walks through both paths of the form, including validation errors and a failed request. It uses only theme tokens (`text-muted-foreground`, `text-destructive`), so it follows your theme in light and dark mode.

The source is in the [WizardKit repository](https://github.com/gooonzick/wizardkit/tree/main/packages/docs/registry/new-york/blocks/multi-step-form).
