# WizardKit Documentation

Welcome to the WizardKit framework documentation. This directory mirrors the published guides under `packages/docs` for easy repo browsing.

## Start Here

**New to WizardKit?** Start with the [Getting Started](./getting-started.md) guide for installation and your first wizard.

## Documentation Guide

### For Framework Users

| Guide | Purpose | Best For |
| ----- | ------- | -------- |
| [Getting Started](./getting-started.md) | Installation and quick start | First-time users |
| [Core Concepts](./core-concepts.md) | How WizardKit works | Learning fundamentals |
| [Defining Wizards](./defining-wizards.md) | Ways to build wizards | Building your first wizard |
| [Plugins](./plugins.md) | Global lifecycle interception | Logging, analytics, persistence, veto |
| [React Integration](./react-integration.md) | `useWizard()` in React | React developers |
| [Vue Integration](./vue-integration.md) | Composables in Vue 3 | Vue developers |
| [Svelte Integration](./svelte-integration.md) | Stores & runes in Svelte | Svelte developers |
| [Solid Integration](./solid-integration.md) | Signals in Solid | Solid developers |
| [API Reference](./api-reference.md) | Type signatures by package | Detailed lookups |
| [CI/CD](./ci-cd.md) | Release and pipeline notes | Maintainers |

### API by package

| Package | Doc |
| ------- | --- |
| Core | [api/core.md](./api/core.md) |
| React | [api/react.md](./api/react.md) |
| Vue | [api/vue.md](./api/vue.md) |
| Svelte | [api/svelte.md](./api/svelte.md) |
| Solid | [api/solid.md](./api/solid.md) |

### Quick Navigation

#### I want to...

- **Get started quickly** → [Getting Started](./getting-started.md)
- **Understand state machines & transitions** → [Core Concepts](./core-concepts.md)
- **Validate all steps at once** → [Core Concepts](./core-concepts.md) — *Validating All Steps*
- **Build a wizard** → [Defining Wizards](./defining-wizards.md)
- **Use WizardKit in React** → [React Integration](./react-integration.md)
- **Use WizardKit in Vue** → [Vue Integration](./vue-integration.md)
- **Use WizardKit in Svelte** → [Svelte Integration](./svelte-integration.md)
- **Use WizardKit in Solid** → [Solid Integration](./solid-integration.md)
- **Add plugins** → [Plugins](./plugins.md)
- **Look up a type or function** → [API Reference](./api-reference.md)

## Package Documentation

- **@wizardkit/core**: [packages/core/README.md](../packages/core/README.md)
- **@wizardkit/react**: [packages/react/README.md](../packages/react/README.md)
- **@wizardkit/vue**: [packages/vue/README.md](../packages/vue/README.md)
- **@wizardkit/svelte**: [packages/svelte/README.md](../packages/svelte/README.md)
- **@wizardkit/solid**: [packages/solid/README.md](../packages/solid/README.md)
- **@wizardkit/state**: [packages/state/README.md](../packages/state/README.md) — **internal** adapter (`WizardStateManager`); prefer `@wizardkit/react` / `@wizardkit/vue` / `@wizardkit/svelte` / `@wizardkit/solid`

## Examples

- [examples/react-examples](../examples/react-examples) — registration, **provider**, history, reset/cancel, manual persistence, plugins, analytics, **persistence plugin**, data change
- [examples/vue-examples](../examples/vue-examples) — useWizard, provider, field binding, history, reset/cancel, manual persistence, plugins, analytics, **persistence plugin**, data change
- [examples/svelte-examples](../examples/svelte-examples) — store API, runes API, field binding, context
- [examples/solid-examples](../examples/solid-examples) — createWizard, field binding, context

## Published docs site

The VitePress site is built from `packages/docs`:

```sh
pnpm docs:dev
pnpm docs:build
```

## License

All documentation is under the same license as the source code.
