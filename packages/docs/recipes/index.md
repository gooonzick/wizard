---
title: Recipes
description: Copy-paste recipes for common multi-step form tasks with WizardKit, including react-hook-form with Zod, Next.js App Router and saving progress to localStorage.
---

# Recipes

Complete, working answers to common multi-step form tasks. The code on these pages is type-checked against the published packages. The wizard flows were run against the core, and the Next.js project was built with `next build`.

| Recipe | What it shows |
| --- | --- |
| [Multi-step form with react-hook-form and Zod](/recipes/react-hook-form-zod) | One Zod schema per step, react-hook-form for the fields, a conditional step and a review screen |
| [Multi-step form in Next.js App Router](/recipes/nextjs-app-router) | Client component, Server Action on completion, saved progress without hydration errors |
| [Save and restore form progress](/recipes/persist-progress) | Keep a half-finished form across reloads with the persistence plugin |

All three use the same signup flow: an account step, a company step that only business accounts see, and a review step.
