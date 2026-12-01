---
"@wizardkit/core": patch
---

`createLinearWizard()` now accepts synchronous `validate`, `onSubmit` and `onComplete` handlers, like `createWizard()` and `createStep()` already do. Previously its types required each of them to return a promise, so a plain `validate: (data) => ({ valid: true })` was a type error. Async handlers keep working unchanged.
