---
"@wizardkit/react": minor
---

Support React 18: the peer range is now `^18.0.0 || ^19.0.0` (was `^19.2.7`). The binding only uses APIs available since React 18 (`useSyncExternalStore`, context, the automatic JSX runtime). One development-only difference: under React 18 `<StrictMode>` the wizard machine created by the discarded first mount render is never destroyed, so each plugin's `onInit` runs one extra time without a matching `destroy()`. Production builds and React 19 are not affected; the built-in plugins are idempotent on `onInit`.
