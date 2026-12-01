---
title: WizardKit vs Alternatives
description: How WizardKit compares with Stepperize, react-use-wizard, XState and hand-rolled react-hook-form wizards for multi-step forms, with a feature table and guidance on when to pick each.
---

# WizardKit vs Alternatives

There are several good ways to build a multi-step form. This page compares WizardKit with the libraries people most often consider instead, and says plainly when another one is the better choice.

Data on this page was checked against each project's documentation and npm metadata on 1 December 2026. Libraries change; if something here is out of date, [open an issue](https://github.com/gooonzick/wizardkit/issues).

## The short version

| If you need… | Pick |
| --- | --- |
| A step-flow engine with plugins (persistence, analytics), lazy-loaded steps, per-step lifecycle hooks and steps that turn on and off by rule | **WizardKit** |
| Accessible, unstyled stepper components, the smallest bundle, step ids inferred by TypeScript, or Angular / Lit support | [Stepperize](/compare/stepperize) |
| Three or four fixed screens in React and nothing else | [react-use-wizard](/compare/react-use-wizard) |
| A full statechart: parallel states, actors, visual editor, logic far beyond a form | [XState](/compare/xstate) |
| One React form split across a few screens, with no branching | [react-hook-form on its own](/compare/react-hook-form) |

WizardKit and react-hook-form are not rivals: react-hook-form manages fields, WizardKit manages the flow between steps. Many apps use both.

## Feature comparison

"Manual" means the library gives you the primitives and you write that part yourself.

| | WizardKit | Stepperize 9 | react-use-wizard | XState 5 | react-hook-form |
| --- | --- | --- | --- | --- | --- |
| Frameworks | React, Vue, Svelte, Solid | React, Vue, Svelte, Solid, Angular, Lit, plain HTML | React | React, Vue, Svelte, Solid | React |
| Ships UI components | No | Yes, unstyled and accessible | Wrapper only | No | No |
| Branching (next step depends on data) | Yes | Yes | Manual | Yes, as generic guarded transitions | Manual |
| Steps enabled or disabled by a rule, skipped automatically | Yes | Manual | No | Manual | Manual |
| Per-step validation | Yes | Yes | Manual | Manual | Manual, with `trigger()` |
| Schema validation (Zod, Valibot, ArkType) | Yes, Standard Schema | Yes, Standard Schema | No | No | Yes, via resolvers |
| Async validation | Yes | Yes | Manual | Manual | Yes |
| Back returns to the step actually visited | Yes | Yes | No | Manual | No |
| Jump to a step | Yes | Yes | Yes, by index | Manual | Manual |
| Progress | Yes, counts only enabled steps | Yes, by list position | Manual | No | Manual |
| Step statuses | 6: pristine, active, visited, completed, error, skipped | 3: pending, current, complete (+ invalid flag) | No | No | No |
| Per-step lifecycle hooks | `onEnter`, `onLeave`, `onSubmit` | Flow-level only | Before-next handler | Entry / exit actions | No |
| Persistence | Plugin with storage adapters, debounced auto-save | Snapshot / restore, URL sync; storage is manual | No | Snapshot; storage is manual | No |
| Plugin system | Yes | No | No | No | No |
| Lazy-loaded step logic | Yes | No | No | No | No |
| Wizard-level data store | Yes | Yes | No | Yes, generic context | Form values |
| TypeScript | Data typed; step ids are strings | Data and step ids inferred | Numeric indices | Typed with `setup()` | Data typed |
| Reset / cancel | Both | Reset | No | Manual | Form reset |

## Size and adoption

Be aware of the trade-offs before choosing WizardKit:

- **Bundle size.** The published files of `@wizardkit/core` are about 14 kB gzipped, and the React binding with its state manager adds about 5 kB. They are not minified, so your bundler will shrink them, but WizardKit is still several times larger than Stepperize, which reports 2.7 kB for its hooks. If every kilobyte counts and you do not need plugins or lazy steps, Stepperize is lighter.
- **Adoption.** Stepperize had about 1.26 million npm downloads in November 2026 and react-hook-form about 270 million. WizardKit is a young project with a small user base. You will find fewer answers on forums and fewer third-party examples.
- **No UI.** WizardKit does not render anything. You write every button and input.

## Detailed comparisons

- [WizardKit vs Stepperize](/compare/stepperize)
- [WizardKit vs react-use-wizard](/compare/react-use-wizard)
- [WizardKit vs XState](/compare/xstate)
- [WizardKit vs react-hook-form](/compare/react-hook-form)
