---
layout: home
markdownStyles: false
title: Headless multi-step forms and wizards for TypeScript
description: One type-safe wizard engine for React, Vue, Svelte and Solid. Declarative steps, conditional branching, validation and navigation history.
---

<HomePage />

<div class="wk-home-md vp-doc">

## Quick Start

Install the core package:

```bash
npm install @wizardkit/core
```

For React, Vue, Svelte or Solid integration:

```bash
npm install @wizardkit/react
# or
npm install @wizardkit/vue
# or
npm install @wizardkit/svelte
# or
npm install @wizardkit/solid
```

## Define Your First Wizard

```typescript
import { createWizard } from "@wizardkit/core";

type FormData = { name: string; email: string };

const wizard = createWizard<FormData>("signup")
  .initialStep("personal-info")
  .addStep({
    id: "personal-info",
    next: { type: "static", to: "contact-info" },
    validate: (data) => ({
      valid: Boolean(data.name),
      errors: data.name ? undefined : { name: "Name is required" },
    }),
  })
  .addStep({
    id: "contact-info",
    previous: { type: "static", to: "personal-info" },
    validate: (data) => ({
      valid: Boolean(data.email),
      errors: data.email ? undefined : { email: "Email is required" },
    }),
  })
  .build();
```

## Next Steps

- [Getting Started Guide](/guide/getting-started) - Learn the basics
- [React](/guide/react-integration) · [Vue](/guide/vue-integration) · [Svelte](/guide/svelte-integration) · [Solid](/guide/solid-integration) integration
- [API Reference](/guide/api/core) - Detailed API documentation

</div>

<HomeOutro />
