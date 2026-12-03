---
"@wizardkit/core": major
"@wizardkit/state": major
"@wizardkit/react": major
"@wizardkit/vue": major
"@wizardkit/svelte": major
"@wizardkit/solid": major
---

A plugin object serves one wizard at a time, a wizard that replaces another one starts from the draft it had not saved yet, and listeners, field watchers and plugins hear data changes in the order they were made.

**The life of a plugin on a wizard is `onInit` … `destroy`, and two of them never overlap.** `machine.destroy()` awaited each plugin's `destroy()` before it called the next one, so a caller that could not wait (the cleanup of an effect) had destroyed only the plugin registered last when the next wizard was built from the same plugin objects in the same task. Every other plugin saw `onInit`, `onInit`, `destroy`: under React StrictMode, and on any remount with a `plugins` array defined outside the component, the persistence plugin silently stopped saving and the analytics plugin reported a drop-off for the wizard on screen. Now:

- `machine.destroy()` and `removePlugin()` have called every `destroy()` when they return, in reverse registration order; the promise waits only for what those calls returned;
- a wizard that is built from a plugin object another wizard still holds **takes it over**: the first wizard calls the plugin's `destroy()` and goes on without it. That is the order of a keyed remount in React, where the new wizard is built while it renders and the old one is destroyed afterwards;
- the built-in plugins keep what they know about a wizard per life: an asynchronous teardown that is still writing when the plugin has been initialised for the next wizard writes the draft of the wizard it belongs to, and touches nothing of the new one.

Two wizards that are on screen together need a plugin object each (they shared one, wrongly, in 1.x). A plugin with an `async destroy()` must use, after its first `await`, only what it captured before it.

**Notification hooks are called synchronously, and fail quietly once their session is over.** `onReset`, `onDataChange` and `onError` are now called for every plugin in the same task, in registration order, like `onInit` and `onComplete`; only `beforeTransition` and `afterTransition` are awaited between plugins. A notification hook that fails is reported through `onError` with the step and the data it was called on, once the notification has reached every plugin, and not at all after the session it was called in has ended (`reset()`, `cancel()`, `restore()`) or the wizard was destroyed: it used to be reported against the step and the data of a later session, and to reach `onError` of a destroyed wizard. `onInit` is reported across a reset and leaves the plugin registered. A `destroy()` that throws during `machine.destroy()` now reaches the `onError` of the plugins that have not been torn down yet, as it did for `removePlugin()`.

**Data changes are announced in the order they were made.** A write from inside `onDataChange` (the documented way to keep a dependent field) was announced from inside the write, so field watchers and plugins heard of the dependent field before the change that caused it, the last time with data that was out of date. Every write is still made at once; the changes are now announced one at a time, each to `onDataChange`, the field watchers and the plugins with the data before and after that change, and a write made from inside an announcement is announced after the one it was made in has reached everyone. Everything has been announced when the outermost write returns. A listener that marked its own writes with a flag around the call has to remember what it wrote instead: its own change is announced after the call has returned. Listeners that answer every change with another one are cut off after 1000 changes and reported (phase `"data"`).

**A write from inside an `updateData` updater is announced as what it is.** The updater's result is the new data, whole, as before; when the updater wrote to the wizard itself, its result is announced against the data with that write, so `changedFields` names the fields it takes back. They used to change without a notification.

**A wizard that replaces another one finds its draft.** The persistence plugin wrote a pending save a microtask after `destroy()`, and the plugin of the next wizard loaded at once: inside the debounce window a remounted wizard started without what was typed last and overwrote it. Now `destroy()`, `flush()` and `clear()` call the adapter before they return (a synchronous storage is written, an asynchronous one has the request), and a plugin that loads a record starts from the snapshot another plugin of the same record still holds back, or waits for a write of it that is in flight. A held-back write is dropped once another wizard schedules a newer one for the record. `WizardPersistenceAdapter` has a new optional `key` that says which record an adapter names; `localStorageAdapter` and `sessionStorageAdapter` set it for the same storage object and key. A custom adapter that is created per mount needs a `key` (or one shared object) to take part.

See "Plugins and data notifications" in the migration guide.
