---
title: WizardKit vs react-use-wizard
description: Compare WizardKit with react-use-wizard for React multi-step forms, including branching, validation, data handling, maintenance status and a migration guide.
---

# WizardKit vs react-use-wizard

[react-use-wizard](https://github.com/devrnt/react-use-wizard) is a small React library that turns the children of a `<Wizard>` component into steps and tracks which one is active. WizardKit is a flow engine: it also owns the data, validation, branching and history.

Compared: WizardKit 2.0 and react-use-wizard 2.3.0, checked on 1 December 2026.

## Which one should you choose?

**Choose react-use-wizard if:**

- The flow is a short, fixed sequence of screens in React.
- Each step keeps its own state, or you already have a form library holding the data.
- You want the smallest possible API: one component and one hook, with no dependencies.

**Choose WizardKit if:**

- The next step depends on what the user entered.
- Steps need validation that blocks navigation and reports field errors.
- You need a Back button that retraces the user's actual path, progress, step statuses or saved progress.
- You use Vue, Svelte or Solid, or share one flow across frameworks.

One more factor: react-use-wizard's latest release, 2.3.0, was published in February 2024. It still works with current React, but it is not being actively developed.

## Feature comparison

| | WizardKit | react-use-wizard |
| --- | --- | --- |
| Frameworks | React, Vue, Svelte, Solid | React |
| How steps are defined | As data, outside components | As children of `<Wizard>` |
| Steps identified by | String id | Numeric index |
| Branching | Conditional and async transitions | Manual, with `goToStep(index)` |
| Validation | Built in, with Standard Schema | Manual: throw inside `handleStep` |
| Field errors | `validation.validationErrors` | Yours to manage |
| Wizard data | Stored and typed by the wizard | Not handled |
| Back through branches | History stack | Previous index |
| Progress and step statuses | Built in | `activeStep` and `stepCount` only |
| Persistence | Plugin | No |
| Reset / cancel | Both | `goToStep(0)` |
| Dependencies | `@standard-schema/spec` (types) | None |

## The same flow in both

**react-use-wizard**

```tsx
import { useState } from "react";
import { Wizard, useWizard } from "react-use-wizard";

const App = () => (
  <Wizard>
    <Account />
    <Review />
  </Wizard>
);

const Account = () => {
  const { handleStep, nextStep } = useWizard();
  const [email, setEmail] = useState("");

  handleStep(() => {
    if (!email) throw new Error("Email is required");
  });

  return (
    <>
      <input value={email} onChange={(e) => setEmail(e.target.value)} />
      <button onClick={() => nextStep()}>Next</button>
    </>
  );
};
```

The email lives in the step component, so the review step cannot see it unless you lift the state up yourself.

**WizardKit**

```tsx
import { createWizard } from "@wizardkit/core";
import { useWizard } from "@wizardkit/react";

type Signup = { email: string };

const signup = createWizard<Signup>("signup")
  .initialStep("account")
  .step("account", (s) => s.required("email").next("review"))
  .step("review", (s) => s.previous("account"))
  .build();

function App() {
  const { state, actions, navigation, validation } = useWizard({
    definition: signup,
    initialData: { email: "" },
  });

  return (
    <>
      {state.currentStepId === "account" && (
        <input
          value={state.data.email}
          onChange={(e) => actions.updateField("email", e.target.value)}
        />
      )}
      {state.currentStepId === "review" && <p>{state.data.email}</p>}
      {validation.validationErrors?.email && <p>{validation.validationErrors.email}</p>}
      <button onClick={() => navigation.goNext()}>Next</button>
    </>
  );
}
```

More code for two steps, but the data, the rule and the error are in one place, and adding a branch is one line in the definition.

## Migrating from react-use-wizard

| react-use-wizard | WizardKit |
| --- | --- |
| `<Wizard>` with child steps | A definition plus `useWizard()` or `<WizardProvider>` |
| `nextStep()` / `previousStep()` | `navigation.goNext()` / `navigation.goPrevious()` |
| `goToStep(index)` | `navigation.goTo(stepId)` |
| `handleStep(fn)` | `validate` for checks, `onLeave` for side effects |
| `activeStep`, `stepCount` | `state.currentStepId`, `state.progress` |
| `isFirstStep`, `isLastStep` | `navigation.isFirstStep`, `navigation.isLastStep` |
| `isLoading` | `loading.isNavigating`, `loading.isValidating` |
| `onStepChange` | `onStepEnter` |

Steps: move each step's local state into the wizard's data type, turn each `handleStep` check into a validator, and replace child order with explicit `next` transitions. See the [React integration guide](/guide/react-integration).
