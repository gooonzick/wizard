---
title: WizardKit vs Stepperize
description: A fair comparison of WizardKit and Stepperize for multi-step forms and wizards, covering branching, validation, persistence, bundle size, TypeScript and when to choose each.
---

# WizardKit vs Stepperize

[Stepperize](https://github.com/damianricobelli/stepperize) is the closest alternative to WizardKit. Both are type-safe, framework-agnostic at the core, support branching flows and validate steps with Standard Schema. They differ in what they add on top.

Compared: WizardKit 2.0 and Stepperize 9.1, checked on 1 December 2026.

## Which one should you choose?

**Choose Stepperize if:**

- You want ready-made, accessible stepper components (roles, keyboard navigation, focus handling) that you only need to style.
- Bundle size is critical. Stepperize reports 2.7 kB gzipped for its hooks; WizardKit's core plus React binding is about 19 kB gzipped before minification.
- You want TypeScript to infer step ids, so a typo in a step name is a compile error.
- You use Angular or Lit.
- You want a full set of shadcn-compatible stepper components. WizardKit offers one ready [shadcn/ui block](/recipes/shadcn-ui), not a component set.
- You want the more widely used library: about 1.26 million npm downloads in November 2026.

**Choose WizardKit if:**

- Steps turn on and off by rule and should be skipped automatically, with progress that counts only the steps this user will actually see.
- You want persistence, analytics or logging without writing them: they ship as plugins, and you can write your own.
- Step logic is heavy and you want to load it on demand (lazy steps).
- You need hooks on individual steps: `onEnter`, `onLeave`, `onSubmit`.
- You need to tell apart visited, completed, failed and skipped steps in the UI.
- You support Svelte 4. Stepperize's Svelte binding requires Svelte 5.

## Feature comparison

| | WizardKit | Stepperize |
| --- | --- | --- |
| Frameworks | React, Vue, Svelte 4 and 5, Solid | React, Vue, Svelte 5, Solid, Angular, Lit, plain HTML |
| UI components | None | Unstyled accessible primitives, plus a headless-only entry |
| Branching | Static, conditional and async resolver transitions | `next` map of functions returning a step id |
| Disabled steps | `enabled` guard; skipped automatically in both directions | No per-step rule; skip by branching |
| Validation | Functions, `requiredFields`, Standard Schema; composable | Standard Schema per step |
| Async validation | Yes | Yes |
| Validate every step at once | `validateAll()` | Not documented |
| Back through branches | History stack | History stack |
| Progress | Counts enabled steps only | Position in the step list |
| Step statuses | pristine, active, visited, completed, error, skipped | pending, current, complete, plus an invalid flag |
| Lifecycle hooks | Per step and per wizard | Per flow (`guard`, `onChange`, `onFinish`) |
| Persistence | Plugin with `localStorage` / `sessionStorage` adapters, debounced | `snapshot()` / `restore()`; you write the storage code |
| URL sync | Not built in | Built in |
| Plugins | Yes: logging, analytics, persistence, custom | No |
| Lazy step logic | Yes | No |
| TypeScript | Data typed by a generic; step ids are `string` | Data and step ids inferred from the definition |
| Reset / cancel | Both | Reset |

## The same flow in both

A signup where business accounts go through an extra company step.

**WizardKit**

```ts
import { createWizard } from "@wizardkit/core";

type Signup = { email: string; isBusiness: boolean; company: string };

export const signup = createWizard<Signup>("signup")
  .initialStep("account")
  .step("account", (s) => s.title("Account").required("email").next("company"))
  .step("company", (s) =>
    s
      .title("Company")
      .enabled((data) => data.isBusiness)
      .required("company")
      .previous("account")
      .next("review"),
  )
  .step("review", (s) => s.title("Review").previous("company"))
  .build();
```

The `company` step declares when it applies. Navigation skips it for personal accounts in both directions, and `state.progress` reports two steps instead of three.

**Stepperize**

```tsx
import { defineStepper } from "@stepperize/react";
import { z } from "zod";

const signup = defineStepper(
  [
    {
      id: "account",
      title: "Account",
      schema: z.object({ email: z.string().email(), isBusiness: z.boolean() }),
    },
    { id: "company", title: "Company", schema: z.object({ company: z.string().min(1) }) },
    { id: "review", title: "Review" },
  ],
  {
    next: {
      account: (data) => (data.isBusiness ? "company" : "review"),
    },
  },
);
```

Here a `next` map decides where each step leads. Step ids are checked by the compiler: returning `"reveiw"` would not build.

## Migrating from Stepperize

The concepts map closely:

| Stepperize | WizardKit |
| --- | --- |
| `defineStepper([...])` | `createWizard()` builder or a `WizardDefinition` |
| Step `schema` | `validateWithSchema(schema)` |
| `next` option: `{ stepId: (data) => id }` | `nextWhen([...])` or `nextResolver()` |
| `stepper.next(data)` | `actions.updateData((d) => ({ ...d, ...data }))` then `navigation.goNext()` |
| `stepper.prev()` | `navigation.goPrevious()` |
| `stepper.goTo(id)` | `navigation.goTo(id)` |
| `stepper.state(id)` | `state.stepStatuses[id]` |
| `snapshot()` / `restore()` | `actions.serialize()` / `actions.restore()`, or the persistence plugin |
| `Stepper.*` components | Your own markup |

See [Getting Started](/guide/getting-started) and [Defining Wizards](/guide/defining-wizards).
