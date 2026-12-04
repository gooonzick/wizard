---
title: Solid Integration
description: How to use createWizard, field() and WizardProvider to integrate wizards into your Solid application
---

# Solid Integration Guide

`@wizardkit/solid` binds a `WizardMachine` to Solid signals. `createWizard()` returns an object whose properties are **reactive getters**: read them in JSX, `createEffect` or `createMemo` and Solid tracks exactly the channel you touched.

> Supports **Solid 1.x** (`solid-js` ≥ 1.8). Solid 2.0 is not supported yet.

## Installation

```bash
npm install @wizardkit/core @wizardkit/solid
# or
pnpm add @wizardkit/core @wizardkit/solid
```

## Quick Start

```tsx
import { createLinearWizard } from "@wizardkit/core";
import { createWizard } from "@wizardkit/solid";
import { Match, Show, Switch } from "solid-js";

type Signup = { name: string; email: string; plan: string };

const definition = createLinearWizard<Signup>({
	id: "signup",
	steps: [
		{
			id: "personal",
			title: "Personal info",
			validate: async (d) =>
				d.name ? { valid: true } : { valid: false, errors: { name: "Name is required" } },
		},
		{ id: "plan", title: "Plan" },
		{ id: "summary", title: "Summary" },
	],
});

export function SignupWizard() {
	const wizard = createWizard({
		definition,
		initialData: { name: "", email: "", plan: "basic" },
		onComplete: (data) => console.log("submitted", data),
	});
	const name = wizard.field("name");

	return (
		<section>
			<h2>{wizard.currentStep.meta?.title}</h2>
			<progress value={wizard.progress.percentage} max="100" />

			<Switch>
				<Match when={wizard.currentStepId === "personal"}>
					<input value={name.value} onInput={(e) => (name.value = e.currentTarget.value)} />
					<Show when={wizard.validationErrors?.name}>{(msg) => <p>{msg()}</p>}</Show>
				</Match>
				<Match when={wizard.currentStepId === "plan"}>
					<p>Plan: {wizard.data.plan}</p>
				</Match>
				<Match when={wizard.currentStepId === "summary"}>
					<p>Ready to submit {wizard.data.name}</p>
				</Match>
			</Switch>

			<button onClick={() => wizard.goPrevious()} disabled={!wizard.canGoPrevious}>
				Back
			</button>
			{/* One primary button. On the last step goNext() completes the wizard;
			    canGoNext is false there, so don't disable on it. isLastStep is
			    also right when the end is only found asynchronously (an async
			    resolver or guard), where progress.isLastStep stays false. */}
			<button onClick={() => wizard.goNext()} disabled={wizard.isNavigating}>
				{wizard.isLastStep ? "Submit" : "Next"}
			</button>
		</section>
	);
}
```

## The `wizard` object

| Group | Members |
| ----- | ------- |
| Flat getters | `currentStepId`, `currentStep`, `data`, `isCompleted`, `stepStatuses`, `progress`, `isValid`, `validationErrors`, `canGoNext`, `canGoPrevious`, `canGoBack`, `isFirstStep`, `isLastStep`, `visitedSteps`, `availableSteps`, `stepHistory`, `isValidating`, `isSubmitting`, `isNavigating`, `isLoadingStep`, `isEntering` |
| Slices | `state`, `navigation`, `validation`, `loading` — the manager's frozen snapshots |
| Navigation | `goNext()`, `goPrevious()`, `goTo(stepId, options?)` |
| Actions | `wizard.actions.updateField`, `updateData`, `setData`, `validate`, `validateAll`, `canSubmit`, `submit`, `reset`, `cancel`, `serialize`, `restore`, `preloadStep` |
| Binding | `field(key)` |
| Escape hatches | `getMachine()`, `getManager()`, `destroy()`, `isDestroyed` |

The shape matches the Svelte runes API (`@wizardkit/svelte/runes`), so code and docs translate one-to-one.

## Reactivity

- **Read inside a tracking scope.** `wizard.canGoNext` in JSX re-renders when navigation changes. `const { canGoNext } = wizard` reads once and never updates — the same rule as Solid props.
- **Per-channel tracking.** The wizard holds four signals: `state`, `navigation`, `validation`, `loading`. Reading `wizard.data.name` subscribes to the whole `state` channel, so any data change re-runs that expression (DOM writes still only happen when the value differs).
- **Atomic updates.** All four signals are refreshed inside one `batch()`, so an effect never sees a new `currentStepId` together with a stale `canGoNext`.
- **Navigation flags.** `canGoNext` and `isLastStep` are seeded synchronously from `wizard.progress.isLastStep` when the wizard is created and whenever the current step changes, so they are correct on first render for synchronous graphs. The seed is conservative: a step whose `next` is an async resolver starts as "not last" until the async computation settles one microtask later. `canGoPrevious` and `availableSteps` come only from that async computation: right after creation `canGoPrevious` is `false` and `availableSteps` is empty. Every change starts a new computation and the latest wins: an answer that belongs to a step the wizard has left, or to a session a `reset()` ended, is dropped. A slow `next` resolver holds up only `canGoNext` and `isLastStep`; `canGoPrevious` and `availableSteps` land a task after they are answered. On a completed wizard `canGoNext` and `canGoPrevious` are `false`: every move is refused there. Label the primary button from `wizard.isLastStep`, as the Quick Start does, and never disable it on `canGoNext`: `wizard.progress.isLastStep` stays `false` on a step whose end is only found asynchronously (an async `next` resolver that returns `null`, or a next step closed by an async guard), where `canGoNext` is `false` and `isLastStep` is `true` once the computation has settled, and `goNext()` completes the wizard.
- **Reference-counted loading flags.** `isNavigating`, `isValidating` and `isSubmitting` stay `true` while any operation that set them is still in flight, so a double-clicked Next refused as busy, or an overlapping `validate()`, no longer clears another operation's flag. `isLoadingStep` (a lazy step's implementation is loading, see [Lazy Steps](./defining-wizards.md#lazy-steps)) is the exception: it mirrors the machine and is not set by `actions.preloadStep`, which never rejects (safe to fire and forget; failures are reported by the navigation that needs the step).
- **`canGoNext` is not validity.** It means "a next step exists"; validation runs inside `goNext()`, which resolves `false` (and reports to `onError`) when the current step is invalid.
- **Non-reactive options.** `definition`, `initialData`, `context` and `plugins` are read once. Recreate the wizard (e.g. inside a keyed `<Show>`) to reconfigure.

## Binding inputs with `field()`

```tsx
const email = wizard.field("email");

<input value={email.value} onInput={(e) => (email.value = e.currentTarget.value)} />;
```

`field(key)` returns a stable `{ get value, set value }` object per key. Reads are reactive; writes call `machine.updateField`, which skips no-op writes (`Object.is`) and reports `changedFields = [key]` to `onDataChange`. Never mutate `wizard.data` directly — snapshots are frozen.

## Sharing a wizard with context

```tsx
import { createWizard, useWizardContext, WizardProvider } from "@wizardkit/solid";

function Parent() {
	const wizard = createWizard({ definition, initialData });
	return (
		<WizardProvider wizard={wizard}>
			<Step />
		</WizardProvider>
	);
}

function Step() {
	const wizard = useWizardContext<Signup>();
	return <p>{wizard.currentStepId}</p>;
}
```

- `WizardProvider` takes an **existing** wizard. Creation and ownership stay with the parent; the provider never destroys it. The `wizard` prop is read once.
- `useWizardContext<T>()` throws if no provider is above it. `hasWizardContext()` is a non-throwing probe.

## Lifecycle

- Created inside a component or `createRoot`, the wizard registers `onCleanup` and is destroyed with its owner (`autoDestroy: true`, the default). Plugins' `destroy()` hooks run in reverse order.
- Created without an owner (module scope, a shared store), nothing is registered — call `await wizard.destroy()` yourself. Pass `autoDestroy: false` to keep a component-created wizard alive past unmount.
- After `destroy()` the getters keep their last values and stop updating, and the wizard does nothing more: a `submit()` that was waiting for a validator does not go on to `onSubmit` and `onComplete`; `goNext` / `goPrevious` / `goTo` and `actions.submit` resolve `false`; the data actions, `reset`, `restore` and `field(...).value = …` do nothing; `actions.validate` and `validateAll` run no validator (`validateAll` resolves a summary with `valid: false` and no steps); `actions.cancel` rejects with `WizardDestroyedError`, because the cancel handlers did not run.
- Use the `createRoot((dispose) => …)` form. Solid treats a `createRoot` callback that takes **no** parameter as an unowned root whose cleanups never run, so `autoDestroy` cannot fire there — call `destroy()` yourself in that case.
- Don't create a wizard inside `createEffect` / `createMemo`: the computation becomes its owner, so every re-run destroys the previous wizard and creates a new one. Create it in the component body.

## Plugins

```ts
import { createLoggingPlugin } from "@wizardkit/core";

const wizard = createWizard({ definition, initialData, plugins: [createLoggingPlugin()] });
```

Plugins are registered once at creation. See the [plugin contract](/guide/plugins) and the [persistence plugin](/guide/plugins#built-in-plugin-createpersistenceplugin).

## Error handling

- Machine errors (validation, lifecycle hooks, plugins, `onDataChange` subscribers) go to `onError`.
- `goNext`, `goPrevious`, `goTo` and `actions.submit` return `Promise<boolean>` and never reject. They resolve `true` when the wizard moved (or submitted, or completed) and `false` when it did not: validation failed, the move was refused (another navigation or a `cancel()` is in flight, the wizard is completed, there is no step to go to, or the target is disabled), a plugin vetoed it, it was dropped (a `reset()`, `cancel()` or `restore()` superseded it, or the data changed while it was being decided), or something threw (when the `onEnter` of the target threw, the wizard is back on the step it left and the same call tries again). Loading flags are always reset.
- A thrown error (from the definition's `onComplete`, a hook, a resolver or a lazy step load) goes to `onError`. A callback that throws (`onStepEnter`, `onComplete`, …) is reported there too, and the move or the completion stands. Without an `onError` it is logged with `console.error`.
- `actions.cancel` still returns a promise that rejects if the definition's `onCancel` throws (the wizard is reset all the same); an `onCancel` callback that throws is reported to `onError`, and the cancel resolves. It owns the wizard while its handlers run: `isNavigating` is `true` and navigation and `submit` resolve `false` without validating anything. A second `cancel()` during that time joins the first, so the handlers run once; a `reset()` during it takes the wizard over, and the cancel does not reset a second time.
- `reset()` does not wait for a navigation or a submit that is in flight: that call is dropped at its next step, the wizard can be used at once, and an error its request raises later is not reported.
- `validate` **resolves** even on an invalid step — the result is reported through `isValid` / `validationErrors`, not through rejection. It rejects only if the operation was already aborted (via an `AbortSignal` passed in context) before the call; a `reset()`/`cancel()` while it is in flight does not reject it — that call is superseded and still resolves, without writing its result into state.
- `isValid` / `validationErrors` show the verdict of the **latest** validation of the step the wizard is on: an answer that arrives after a newer validation was started, or after the wizard moved to another step, is not written. A validator that **throws** is a failed validation: next to the error `onError` receives, `isValid` is `false` and `validationErrors` is `{ general: "Validation error occurred" }`.
- **While Next or Finish is working**, the move is decided on the data its validator was given. If the data changes before the step has been left or the completion handler has been called (the user keeps typing during a slow check), the wizard drops the move: nothing further runs (`onSubmit`, `onLeave` and `onComplete` are never handed data that was not validated), nothing is reported, and the wizard stays on its step until the button is pressed again. Disable the inputs of a step while `isNavigating` or `isSubmitting` is on. A hook, or an effect that runs while the navigation is deciding (one that reads `isValid` or `isNavigating`, for example), must not write wizard data for the same reason; an `onSubmit` that has something to store (the id of what it created) returns it as a patch, which the wizard applies itself. See [Validation and data that changes while the wizard is working](./defining-wizards.md#validation-and-data-that-changes-while-the-wizard-is-working).
- `validateAll` also **resolves** with a `ValidationSummary` even when steps are invalid (a throwing step validator counts as invalid, not a rejection). A step whose `enabled` guard throws or rejects counts as invalid the same way, with the guard's message under `errors._error`. It rejects only if the wizard was already aborted. A `reset()` / `cancel()` / `restore()` / `destroy()` fired while it's running does not cancel it, but with `updateStatuses: true` its step statuses are no longer written into the (now post-reset) state.
- `reset(data)` rewinds to the initial step with `data` and makes it the new reset baseline: a later bare `reset()` (or `cancel()`) returns to that data, not the original `initialData`.
- `reset()` and `restore()` are fire-and-forget; a malformed snapshot (`WizardRestoreError`) is reported to `onError` (or logged with `console.error` when no `onError` is given), never as an unhandled rejection.
- **Throwing effects.** Solid 1.x runs effects synchronously when the wizard updates its signals — inside the machine's transition, and also on loading-flag changes and the async navigation recompute. If a `createEffect` throws and no `<ErrorBoundary>` catches it, the wizard reports the error to `onError` (or logs it with `console.error` when no `onError` is given) and keeps working. Solid itself may leave other effects from that same update stale, so wrap effect-heavy UI in `<ErrorBoundary>` or use `catchError`.
- **Writes from effects.** Because effects run inside the transition, an effect that calls `wizard.actions.updateField(...)` when a step is entered re-enters the machine mid-transition. This works, but prefer step `onEnter` hooks for data initialisation.
- `onError` must not throw — a throw propagates to the caller, as in every other binding.

## SSR and SolidStart

- **Never create a wizard at module scope.** On the server, module scope is shared across every request — a module-scoped wizard would leak one user's data into another's response. Create it inside a component instead.
- Solid signals are not reactive on the server, so SSR renders the initial state only; interactivity takes over once the client hydrates.
- This binding has no SSR-specific tests yet — treat SolidStart support as unverified beyond the two points above.

## Limitations

- Solid 1.x only (`solid-js` ≥ 1.8).
- No SSR guarantees: Solid signals are not reactive on the server.
- `definition`, `initialData`, `context` and `plugins` are not reactive.
- Swapping the `wizard` passed to `WizardProvider` at runtime is not supported.

## Troubleshooting

### My button/text doesn't update

You destructured the wizard (`const { canGoNext } = wizard`) or read a getter outside a tracking scope — outside JSX, `createEffect` or `createMemo`. Read `wizard.<getter>` directly inside the tracked expression instead; see [Reactivity](#reactivity).

### `canGoNext` is true but Next does nothing

`canGoNext` means "a next step exists", not "the current step is valid". Validation runs inside `goNext()`, which resolves `false` when the current step is invalid. Render `wizard.validationErrors` so the user sees why, as in the [Quick Start](#quick-start).

### The wizard is never destroyed

Either it was created without an owner (module scope, a shared store) or inside a `createRoot` callback that takes **no** parameter — Solid treats that as an unowned root whose cleanups never run. Call `await wizard.destroy()` yourself in both cases; see [Lifecycle](#lifecycle).

### After `restore()` my test sees the step, but not its loaded implementation

`restore()` writes the restored state synchronously, with one state change of its own, and runs no validator: the getters show the restored step, data and validation state right after the call. Only a lazy step that is restored before it was loaded needs a wait: its implementation is loaded afterwards (`isLoadingStep` is `true` until then).

```ts
wizard.actions.restore(snapshot);
expect(wizard.currentStepId).toBe("summary");
```

## Related Documentation

- [Solid API reference](/guide/api/solid)
- [Core Concepts](/guide/core-concepts)
- [Plugins](/guide/plugins)
- [Example app](https://github.com/gooonzick/wizardkit/tree/main/examples/solid-examples)
