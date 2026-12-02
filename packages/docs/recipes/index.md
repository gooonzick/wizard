---
title: Recipes
description: Recipes for common multi-step form tasks with WizardKit, including react-hook-form with Zod, Next.js App Router, saving progress to localStorage and a ready shadcn/ui block.
---

# Recipes

Worked answers to common multi-step form tasks.

The code on these pages is type-checked against the published packages. The wizard flows were run against the core, including the failure paths, and the Next.js project was built with `next build`. The components were not tested in a browser, and the server endpoints are placeholders you replace with your own.

| Recipe | What it shows |
| --- | --- |
| [Multi-step form with react-hook-form and Zod](/recipes/react-hook-form-zod) | One Zod schema per step, react-hook-form for the fields, a conditional step and a review screen |
| [Multi-step form in Next.js App Router](/recipes/nextjs-app-router) | Client component, Server Action on completion, saved progress without hydration errors |
| [Save and restore form progress](/recipes/persist-progress) | Keep a half-finished form across reloads with the persistence plugin |
| [Multi-step form with shadcn/ui](/recipes/shadcn-ui) | A ready block installed with the shadcn CLI: conditional step, validation, progress bar, review step |

The first three use the same signup flow: an account step, a company step that only business accounts see, and a review step. The shadcn/ui block is a similar flow and was tested separately; its page says how.

For complete wizards rather than single tasks, see the [Examples](/examples/): a catalog of scenarios, each with its definition, its steps and transitions, and the walkthroughs that are run against it as tests.
