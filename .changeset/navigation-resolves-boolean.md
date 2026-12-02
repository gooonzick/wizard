---
"@wizardkit/state": major
"@wizardkit/react": major
"@wizardkit/vue": major
"@wizardkit/svelte": major
"@wizardkit/solid": major
---

Binding navigation no longer rejects.

In the framework bindings, `goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep` and `submit` now return `Promise<boolean>` and never reject. They resolve `true` when the wizard moved, submitted or completed, and `false` when it did not: validation failed, the move was refused (another navigation in flight, no step to go to, a disabled target), or something threw.

In 1.x these methods returned `Promise<void>` and rejected, so `onClick={() => navigation.goNext()}` produced an unhandled promise rejection every time a step was invalid.

**Migration**

- Remove `try`/`catch` and `.catch(() => {})` around these calls. Use the result instead: `if (await navigation.goNext()) { ... }`.
- To show a failure message, use the `onError` option. It receives every error, including `WizardValidationError` for invalid steps, which you will usually ignore there because `validationErrors` already holds the messages.
- When no `onError` is registered, errors other than refusals are now logged with `console.error`. This includes errors thrown inside your own callbacks, which were silent before.

`WizardMachine` in `@wizardkit/core` is unchanged and still throws.

See [Migrating to 2.0](https://wizardkit.dev/guide/migrating-to-v2).
