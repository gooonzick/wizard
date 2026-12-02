import type { WizardData } from "@wizardkit/core";
import type {
	FieldSpec,
	GoToOptionName,
	RunnerController,
	RunnerSnapshot,
} from "@wizardkit/example-scenarios";
import { onDestroy } from "svelte";

// What `ScenarioRunner.svelte` (runes API) and `ScenarioRunnerStore.svelte`
// (store API) have in common: everything that does not depend on how the
// binding exposes the wizard state.

export interface RunnerState {
	/**
	 * What the runner shows besides the wizard: the banner, the action log,
	 * the scenario code that is still running, the last validateAll summary.
	 */
	readonly snapshot: RunnerSnapshot;
	/** The `GoToOptions` ticked for the step buttons. Bindable. */
	readonly gotoOptions: Record<GoToOptionName, boolean>;
}

/**
 * Makes the controller's snapshot reactive for the component that calls it,
 * and keeps the one piece of state that is the component's own. Call it
 * during component initialisation: it unsubscribes when the component is
 * destroyed.
 */
export function createRunnerState(controller: RunnerController): RunnerState {
	// `raw`: the controller replaces the snapshot, it never changes it.
	let snapshot = $state.raw(controller.getSnapshot());
	const gotoOptions = $state<Record<GoToOptionName, boolean>>({
		skipValidation: false,
		skipGuards: false,
		skipLifecycle: false,
	});

	onDestroy(
		controller.subscribe(() => {
			snapshot = controller.getSnapshot();
		}),
	);

	return {
		get snapshot() {
			return snapshot;
		},
		gotoOptions,
	};
}

/**
 * Validation errors that have no rendered field to sit next to: a form-level
 * key, or a field of another step. The runner lists them below the fields, so
 * every entry of `validationErrors` is rendered exactly once.
 */
export function unplacedErrors(
	errors: Record<string, string> | undefined,
	fields: FieldSpec<WizardData>[],
): Array<[key: string, message: string]> {
	const placed = new Set<string>(fields.map((field) => field.name));
	return Object.entries(errors ?? {}).filter(([key]) => !placed.has(key));
}
