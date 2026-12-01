---
title: WizardKit vs react-hook-form
description: Should you build a multi-step form with react-hook-form alone or add WizardKit? What each one handles, when the hand-rolled approach is enough, and how to combine them.
---

# WizardKit vs react-hook-form

[react-hook-form](https://react-hook-form.com) and WizardKit solve different problems, so this is less a choice between them than a question: is react-hook-form on its own enough for your multi-step form?

- **react-hook-form** manages fields: registration, values, errors, focus, submission.
- **WizardKit** manages the flow: which step comes next, whether the user may leave the current one, how Back behaves, how far along they are.

Compared: WizardKit 1.13 and react-hook-form 7.92, checked on 1 December 2026.

## react-hook-form on its own

react-hook-form has an official guide, [Multi-step forms](https://react-hook-form.com/advanced-usage/multi-step-forms). Its core is a step index in component state and `trigger()` to validate only the current step's fields:

```tsx
const [step, setStep] = useState(0);

const next = async () => {
  if (await trigger(steps[step].fields, { shouldFocus: true })) {
    setStep(step + 1);
  }
};
```

For keeping a draft across page reloads, the guide uses a separate store, `little-state-machine`.

**This is enough if:**

- The steps always come in the same order.
- The whole flow is one form on one page.
- You do not need progress that adapts, step statuses or saved progress beyond a draft.

For a three-step signup, adding another library would be overkill.

## When to add WizardKit

The hand-rolled approach grows awkward when the flow stops being a straight line:

| Requirement | With react-hook-form alone | With WizardKit |
| --- | --- | --- |
| Next step depends on answers | `if` / `else` around `setStep` | Declared in the definition |
| A step applies only to some users | Conditions in several places | One `enabled` guard |
| Back after a branch | Track the path yourself | History stack |
| Progress bar that ignores skipped steps | Compute it yourself | `state.progress` |
| Show which steps have errors | Derive from field errors | `state.stepStatuses` |
| Save and restore progress | Add a store | Persistence plugin |
| Async decision about the next step | Custom code | Resolver transition |
| Same flow in Vue, Svelte or Solid | Rewrite | Reuse the definition |

A useful rule: once you have written the second `if` that decides which step comes next, the flow deserves its own definition.

## Using them together

Keep react-hook-form for the fields and let WizardKit run the flow. Each step is a small form; on a valid submit it hands its values to the wizard and moves on.

```tsx
import { useForm } from "react-hook-form";
import { useWizard } from "@wizardkit/react";
import { signup, type Signup } from "./signup";

function AccountStep({ wizard }: { wizard: ReturnType<typeof useWizard<Signup>> }) {
  const { register, handleSubmit, formState } = useForm<Pick<Signup, "email">>({
    defaultValues: { email: wizard.state.data.email },
  });

  const onValid = handleSubmit(async (values) => {
    wizard.actions.updateData((data) => ({ ...data, ...values }));
    await wizard.navigation.goNext();
  });

  return (
    <form onSubmit={onValid}>
      <input {...register("email", { required: "Email is required" })} />
      {formState.errors.email && <p>{formState.errors.email.message}</p>}
      <button type="submit">Next</button>
    </form>
  );
}

export function SignupFlow() {
  const wizard = useWizard({
    definition: signup,
    initialData: { email: "", isBusiness: false, company: "" },
  });

  return (
    <>
      <p>{wizard.state.progress.percentage}% complete</p>
      {wizard.state.currentStepId === "account" && <AccountStep wizard={wizard} />}
      {/* other steps */}
    </>
  );
}
```

In this split, react-hook-form validates the fields of the visible step, and the wizard decides where `goNext()` leads. You can validate in either place; pick one so a rule is not written twice.

## Feature comparison

| | WizardKit | react-hook-form |
| --- | --- | --- |
| Purpose | Flow between steps | Fields within a form |
| Frameworks | React, Vue, Svelte, Solid | React, React Native |
| Field registration, focus, dirty state | No | Yes |
| Schema validation | Standard Schema | Resolvers (Zod, Valibot, ArkType and others) |
| Step concept | Yes | No |
| Branching, guards, history | Yes | Manual |
| Progress and step statuses | Yes | Manual |
| Persistence | Plugin | Not included |
| Adoption | Small, young project | About 270 million npm downloads a month |
