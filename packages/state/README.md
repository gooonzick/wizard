# @wizardkit/state

**Internal adapter package** — used by `@wizardkit/react` and `@wizardkit/vue`. Most applications should depend on the React/Vue packages only; import `WizardStateManager` from those packages when needed for advanced integrations.

A state management layer for multi-step wizards. Provides fine-grained subscription channels for efficient React component rendering when using `useSyncExternalStore`.

## Overview

`WizardStateManager` wraps a `WizardMachine` instance and adds a subscription-based state notification system. This enables React hooks to subscribe to specific state channels (state, navigation, validation, loading) for selective re-renders, avoiding unnecessary updates.

## Installation

```bash
pnpm add @wizardkit/state @wizardkit/core
```

## Basic Usage

```typescript
import { WizardMachine } from "@wizardkit/core";
import { WizardStateManager } from "@wizardkit/state";

// Create a wizard machine
const machine = new WizardMachine(wizardDefinition, context, initialData);

// Wrap it with the state manager
const manager = new WizardStateManager(machine, "step-1");

// Subscribe to state changes
const unsubscribe = manager.subscribe(() => {
	console.log("State changed");
});

// Subscribe to specific channel
const navUnsubscribe = manager.subscribe(
	() => {
		console.log("Navigation state changed");
	},
	"navigation"
);

// Handle machine state changes
manager.handleStateChange(newState, oldState);

// Clean up
unsubscribe();
navUnsubscribe();
```

## API

### Constructor

```typescript
new WizardStateManager<T extends WizardData>(
	machine: WizardMachine<T>,
	initialStepId: StepId
)
```

Creates a state manager wrapping the provided machine.

### Subscription Methods

#### `subscribe(listener, channel?)`

Subscribes to state changes on a specific channel or all channels.

```typescript
// Subscribe to all channels (default)
const unsub = manager.subscribe(() => console.log("Any change"));

// Subscribe to specific channel
const navUnsub = manager.subscribe(
	() => console.log("Navigation changed"),
	"navigation"
);
```

**Channels:**

- `"state"` - Data or current step changes
- `"navigation"` - Navigation capabilities (canGoNext, canGoPrevious)
- `"validation"` - Validation state or errors
- `"loading"` - Loading flags (isValidating, isSubmitting, isNavigating, isLoadingStep, isEntering)
- `"all"` - All channels (default)

### Snapshot Methods

#### `getStateSnapshot()`

Returns cached state snapshot for the current step and data.

```typescript
const snapshot = manager.getStateSnapshot();
console.log(snapshot.currentStepId, snapshot.data);
```

#### `getNavigationSnapshot()`

Returns cached navigation state (async-computed).

```typescript
const navSnap = manager.getNavigationSnapshot();
console.log(navSnap.canGoNext, navSnap.canGoPrevious);
```

#### `getValidationSnapshot()`

Returns cached validation state.

```typescript
const validSnap = manager.getValidationSnapshot();
console.log(validSnap.isValid, validSnap.validationErrors);
```

#### `getLoadingSnapshot()`

Returns cached loading state.

```typescript
const loadingSnap = manager.getLoadingSnapshot();
console.log(loadingSnap.isValidating, loadingSnap.isSubmitting);
```

### State Management

#### `handleStateChange(newState, oldState)`

Called when the machine state changes. Automatically determines which channels to notify based on what actually changed.

```typescript
machine.subscribe((newState, oldState) => {
	manager.handleStateChange(newState, oldState);
});
```

#### `setLoadingState(update)`

Updates loading state and notifies loading channel subscribers.

```typescript
manager.setLoadingState({ isValidating: true });
```

`isLoadingStep` (WIZ-013) and `isEntering` are different from the other flags: they mirror `machine.snapshot.isLoadingStep` and `machine.snapshot.isEntering` and are seeded from the snapshot, so `trackLoading()` only accepts `TrackedLoadingFlag` (`"isValidating" | "isSubmitting" | "isNavigating"`) — `trackLoading("isLoadingStep")` and `trackLoading("isEntering")` are type errors. `setLoadingState()` likewise only accepts the tracked flags. `isEntering` is `true` while the step a session starts on is being entered (after the machine was built, a `reset()` or a `cancel()`, until that step's `onEnter` or lazy load has settled); a `restore()` during the entry turns it off, and so does a navigation that leaves the step. `runRestore()` retires the loading references of the session it ends from the restore's own state change; a payload the machine refuses (`WizardRestoreError`) changes nothing, the loading flags included. `destroy()` turns every loading flag off, all five, and tells the subscribers of `"loading"` and `"all"` once (when a flag was on) before it drops them; the operations that were in flight turn nothing back on when they end, and `getLoadingSnapshot()` stays all-idle. When the machine replaces the current step's definition without any other state change (a background `preloadStep()` / `validateAll()` of the current step), the manager refreshes the `"state"` slice's `currentStep`. The navigation actions and `submit` built by `createWizardActions` resolve a boolean (`true` when the wizard moved or submitted) and never reject. `createWizardActions` also adds `preloadStep(stepId)`, which prefetches a lazy step without touching any loading flag and **never rejects** (failures are reported by the navigation that needs the step; `machine.preloadStep()` itself still rejects).

### Notification

#### `notifySubscribers(channels)`

Manually notify subscribers of specific channels.

```typescript
manager.notifySubscribers(["state", "navigation"]);
```

### Machine Access

#### `getMachine()`

Get direct access to the underlying machine.

```typescript
const machine = manager.getMachine();
```

#### `getCurrentStep()`

Get the current step definition.

```typescript
const step = manager.getCurrentStep();
```

#### `getVisitedSteps()`

Get list of visited step IDs.

```typescript
const visited = manager.getVisitedSteps();
```

#### `getStepHistory()`

Get ordered history of step navigation.

```typescript
const history = manager.getStepHistory();
```

### `toError(value)`

Makes an `Error` of a thrown or rejected value: an `Error` as it is, anything else as `new Error(String(value))`, and a value that cannot be turned into a string (`Object.create(null)`) or looked at (a revoked `Proxy`) as an `Error` with the message `"A value that is not an Error was thrown"` and the value as `cause`. It never throws. The bindings use it for the errors they report themselves, as the machine does for `onError`.

## Design Philosophy

- **Cached Snapshots** - All snapshot getters return the same reference until the underlying data actually changes, enabling `useSyncExternalStore` stability
- **Channel-Based Subscriptions** - Listeners only receive notifications for the specific channels they care about, reducing unnecessary React renders
- **Async Navigation** - Navigation capabilities are computed asynchronously in the background to avoid blocking renders. `canGoNext` / `isLastStep` are seeded synchronously from the machine's `progress.isLastStep` (on creation and on every step change), so the first render is already correct for synchronous graphs

## See Also

- [@wizardkit/core](https://www.npmjs.com/package/@wizardkit/core) - Core state machine
- [@wizardkit/react](https://www.npmjs.com/package/@wizardkit/react) - React hooks using WizardStateManager
