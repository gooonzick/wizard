---
title: WizardKit vs XState
description: When to build a multi-step form with XState and when to use WizardKit. Compares what each gives you for wizards, with code for the same flow in both.
---

# WizardKit vs XState

[XState](https://github.com/statelyai/xstate) is a general-purpose state machine and actor library. You can build a wizard with it, and many teams do. WizardKit is a state machine built for one job: step-by-step flows. The question is whether you want the general tool or the specific one.

Compared: WizardKit 2.0 and XState 5.33, checked on 1 December 2026.

## Which one should you choose?

**Choose XState if:**

- The wizard is one part of larger logic you already model as machines.
- You need statechart features: parallel states, nested states, spawned actors, long-running workflows.
- You want visual tooling. Stately Studio lets you draw and inspect machines; WizardKit has no visual editor.
- Your team already knows XState.

**Choose WizardKit if:**

- You are building a form flow and do not want to design the machine yourself.
- You want validation, field errors, progress, step statuses, history and persistence as ready features rather than as things to model.
- You want people who do not know statecharts to read and change the flow.

## What you write yourself

XState provides the primitives. For a wizard, these parts are yours to build:

| Wizard feature | WizardKit | XState |
| --- | --- | --- |
| Branching | `nextWhen([...])` | Guarded transitions |
| Steps disabled by a rule | `enabled` guard | Guards on every transition into the step |
| Step validation with field errors | Built in, with Standard Schema | Invoke a promise actor and store errors in context |
| Back to the step actually visited | Built in | Keep your own stack in context |
| Jump to a step | `goTo(stepId)` | An event and transition per target |
| Progress | `state.progress` | Compute from context |
| Step statuses | `state.stepStatuses` | Track in context |
| Enter / leave hooks | `onEnter`, `onLeave` | `entry` and `exit` actions |
| Persistence | Plugin with storage adapters | `getPersistedSnapshot()`, plus your storage code |
| Lazy-loaded step logic | Built in | Not provided |

XState's history states remember the last active child of a parent state. That is a different thing from a stack of visited wizard steps, so a Back button in a branched flow still needs your own bookkeeping.

## The same flow in both

A signup where business accounts get an extra step, and Back returns to wherever the user came from.

**WizardKit**

```ts
import { createWizard } from "@wizardkit/core";

type Signup = { email: string; isBusiness: boolean; company: string };

export const signup = createWizard<Signup>("signup")
  .initialStep("account")
  .step("account", (s) => s.required("email").next("company"))
  .step("company", (s) =>
    s.enabled((d) => d.isBusiness).required("company").next("review"),
  )
  .step("review", (s) => s)
  .build();
```

Call `navigation.goPrevious()` and the history stack does the rest.

**XState**

```ts
import { and, assign, setup } from "xstate";

type Signup = { email: string; isBusiness: boolean; company: string };

export const signup = setup({
  types: {
    context: {} as { data: Signup; history: string[] },
    events: {} as
      | { type: "UPDATE"; data: Partial<Signup> }
      | { type: "NEXT" }
      | { type: "BACK" },
  },
  guards: {
    hasEmail: ({ context }) => Boolean(context.data.email),
    hasCompany: ({ context }) => Boolean(context.data.company),
    isBusiness: ({ context }) => context.data.isBusiness,
    cameFromCompany: ({ context }) => context.history.at(-1) === "company",
  },
  actions: {
    update: assign({
      data: ({ context, event }) =>
        event.type === "UPDATE" ? { ...context.data, ...event.data } : context.data,
    }),
    push: assign({
      history: ({ context }, params: { step: string }) => [...context.history, params.step],
    }),
    pop: assign({ history: ({ context }) => context.history.slice(0, -1) }),
  },
}).createMachine({
  context: { data: { email: "", isBusiness: false, company: "" }, history: [] },
  initial: "account",
  on: { UPDATE: { actions: "update" } },
  states: {
    account: {
      on: {
        NEXT: [
          {
            guard: and(["hasEmail", "isBusiness"]),
            target: "company",
            actions: { type: "push", params: { step: "account" } },
          },
          {
            guard: "hasEmail",
            target: "review",
            actions: { type: "push", params: { step: "account" } },
          },
        ],
      },
    },
    company: {
      on: {
        NEXT: {
          guard: "hasCompany",
          target: "review",
          actions: { type: "push", params: { step: "company" } },
        },
        BACK: { target: "account", actions: "pop" },
      },
    },
    review: {
      on: {
        BACK: [
          { guard: "cameFromCompany", target: "company", actions: "pop" },
          { target: "account", actions: "pop" },
        ],
      },
    },
  },
});
```

This is a reasonable XState machine, and it still has no field errors, progress or persistence. None of it is hard; it is simply yours to write, test and maintain.

## Using them together

They can coexist. If your app is orchestrated with XState, a WizardKit wizard can live inside one state of the parent machine: start it on entry and send an event to the parent from `onComplete`.
