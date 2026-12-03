# @wizardkit/vue

Vue 3 Composition API integration for the Wizard framework.

## Features

- **Vue 3 Composable** - `useWizard()` composable with reactive `ComputedRef` values
- **Organized API** - State grouped into logical slices (state, validation, navigation, loading, actions)
- **Navigation History** - `canGoBack` and `stepHistory` for history-based back navigation
- **Granular Composables** - Fine-grained subscriptions with `useWizardData()`, `useWizardNavigation()`, etc.
- **v-model Support** - `useWizardField()` for writable computed refs
- **Optional Provider** - `WizardProvider` for sharing state via provide/inject
- **Full Type Safety** - TypeScript generics for your data types

## Installation

```bash
npm install @wizardkit/vue @wizardkit/core
# or
pnpm add @wizardkit/vue @wizardkit/core
# or
yarn add @wizardkit/vue @wizardkit/core
```

## Quick Start

### Basic Usage with Composition API

```vue
<script setup lang="ts">
import { useWizard } from "@wizardkit/vue";
import { createLinearWizard } from "@wizardkit/core";

interface FormData {
  name: string;
  email: string;
  age: number;
}

const definition = createLinearWizard<FormData>({
  id: "my-wizard",
  steps: [
    { id: "personal", title: "Personal Info" },
    { id: "contact", title: "Contact" },
    { id: "review", title: "Review" },
  ],
});

const { state, navigation, loading, actions } = useWizard({
  definition,
  initialData: { name: "", email: "", age: 0 },
});
</script>

<template>
  <div>
    <h2>{{ state.currentStep.value?.title }}</h2>

    <div v-if="state.currentStepId.value === 'personal'">
      <input
        :value="state.data.value.name"
        @input="
          actions.updateField('name', ($event.target as HTMLInputElement).value)
        "
        placeholder="Name"
      />
    </div>

    <div v-else-if="state.currentStepId.value === 'contact'">
      <input
        :value="state.data.value.email"
        @input="
          actions.updateField(
            'email',
            ($event.target as HTMLInputElement).value,
          )
        "
        placeholder="Email"
      />
    </div>

    <div v-else-if="state.currentStepId.value === 'review'">
      <p>Name: {{ state.data.value.name }}</p>
      <p>Email: {{ state.data.value.email }}</p>
    </div>

    <button
      @click="navigation.goPrevious"
      :disabled="!navigation.canGoPrevious.value"
    >
      Previous
    </button>

    <!-- On the last step goNext() completes the wizard; canGoNext is false there. -->
    <button
      @click="navigation.goNext()"
      :disabled="loading.isNavigating.value"
    >
      {{ navigation.isLastStep.value ? "Finish" : "Next" }}
    </button>
  </div>
</template>
```

### Using WizardProvider for Shared State

```vue
<!-- App.vue -->
<script setup lang="ts">
import { WizardProvider } from "@wizardkit/vue";
import { createLinearWizard } from "@wizardkit/core";
import WizardSteps from "./WizardSteps.vue";
import WizardNavigation from "./WizardNavigation.vue";

const definition = createLinearWizard({
  id: "my-wizard",
  steps: [
    { id: "step1", title: "Step 1" },
    { id: "step2", title: "Step 2" },
  ],
});
</script>

<template>
  <WizardProvider :definition="definition" :initialData="{ name: '' }">
    <WizardSteps />
    <WizardNavigation />
  </WizardProvider>
</template>
```

```vue
<!-- WizardSteps.vue -->
<script setup lang="ts">
import { useWizardData, useWizardActions } from "@wizardkit/vue";

const { currentStepId, data } = useWizardData();
const { updateField } = useWizardActions();
</script>

<template>
  <div>
    <h2>Current: {{ currentStepId.value }}</h2>
    <input
      :value="data.value.name"
      @input="updateField('name', $event.target.value)"
    />
  </div>
</template>
```

```vue
<!-- WizardNavigation.vue -->
<script setup lang="ts">
import { useWizardLoading, useWizardNavigation } from "@wizardkit/vue";

const { canGoPrevious, isLastStep, goNext, goPrevious } = useWizardNavigation();
const { isNavigating } = useWizardLoading();
</script>

<template>
  <!-- Top-level refs are auto-unwrapped in the template: no .value here -->
  <div>
    <button @click="goPrevious()" :disabled="!canGoPrevious || isNavigating">
      Previous
    </button>
    <!-- On the last step goNext() completes the wizard; canGoNext is false there. -->
    <button @click="goNext()" :disabled="isNavigating">
      {{ isLastStep ? "Finish" : "Next" }}
    </button>
  </div>
</template>
```

## API Reference

### Composables

#### `useWizard(options)`

Main composable for wizard state management. Returns organized state slices.

**Parameters:**

- `definition: WizardDefinition<T>` - Wizard configuration
- `initialData: T` - Initial form data
- `context?: WizardContext` - Optional context for validators/hooks
- `onStateChange?: (state) => void` - State change callback
- `onStepEnter?: (stepId, data) => void` - Step enter callback
- `onStepLeave?: (stepId, data) => void` - Step leave callback
- `onComplete?: (data) => void` - Completion callback
- `onCancel?: (data) => void | Promise<void>` - Cancel callback
- `onReset?: () => void` - Reset callback
- `onError?: (error) => void` - Error callback
- `plugins?: WizardPlugin<T>[]` - Reference-stable plugins (read once at setup)

**Returns:**

- `state` - Current step, data, `stepStatuses`, `progress` (`ComputedRef`s)
- `validation` - Validation state and errors
- `navigation` - Navigation state and methods (`goPrevious`, `goTo`, …)
- `loading` - Async operation states (`isValidating`, `isSubmitting`, `isNavigating`, `isLoadingStep`, `isEntering`)
- `actions` - Data mutations, `validate` / `validateAll`, `submit`, `reset` / `cancel`, `serialize` / `restore`, `preloadStep`

The navigation methods and `actions.submit()` return `Promise<boolean>` and never reject: `true` when the wizard moved (or submitted, or completed), `false` when it did not. On a validation failure the messages are in `validation.validationErrors`. A thrown error goes to `onError`, or to `console.error` when no `onError` is set.

#### Granular Composables (require WizardProvider)

- `useWizardData<T>()` - State slice only
- `useWizardNavigation()` - Navigation slice only
- `useWizardValidation()` - Validation slice only
- `useWizardLoading()` - Loading slice only
- `useWizardActions<T>()` - Actions slice only (`validateAll`, `cancel`, …)
- `useWizardField(wizard, field)` or `useWizardField(field)` inside Provider - `v-model` binding
- `createTypedWizardProvider<T>()` - Pre-typed Provider + granular helpers

### Components

#### `WizardProvider`

Provider component for sharing wizard state via provide/inject.

**Props:** Same as `useWizard` options, plus `children`

## Things to know

A navigation or a submit is decided on the data its validator was given. If the data changes before the step has been left or the completion handler has been called (the user types during a slow check), the wizard drops the move: nothing further runs, nothing is reported, and it stays on its step. Lock a step's inputs while `loading.isNavigating.value` or `loading.isSubmitting.value` is on. A validator that throws shows as `isValid: false` with `validationErrors` set to `{ general: "Validation error occurred" }`, next to the error `onError` receives. See [Validation and data that changes while the wizard is working](https://wizardkit.dev/guide/defining-wizards#validation-and-data-that-changes-while-the-wizard-is-working).

## TypeScript Support

All composables and components are fully typed with TypeScript generics:

```typescript
interface MyFormData {
  name: string;
  email: string;
}

const { state, actions } = useWizard<MyFormData>({
  definition,
  initialData: { name: "", email: "" },
});

// TypeScript knows the shape of data
actions.updateField("name", "John"); // ✓ OK
actions.updateField("invalid", "value"); // ✗ Error
```

## License

MIT
