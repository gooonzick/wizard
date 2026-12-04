import {
	type NavigationOutcome,
	type ValidationSummary,
	type WizardData,
	WizardMachine,
} from "@wizardkit/core";
import {
	fieldOptions,
	fromControlValue,
	isBannerError,
	toControlValue,
	visibleFields,
} from "../runner-contract";
import type {
	ActionOutcome,
	DriverAction,
	FieldSpec,
	FieldValue,
	ObservedState,
	WizardDriver,
} from "../types";
import { trackWork } from "../work";
import { assertFieldValue } from "./field-values";

/** The actions whose machine call resolves a `NavigationOutcome`. */
function isNavigation(action: DriverAction["do"]): boolean {
	return (
		action === "next" ||
		action === "previous" ||
		action === "back" ||
		action === "goTo"
	);
}

import type { DriverInit } from "./run-walkthrough";

export interface MachineDriverOptions {
	/**
	 * How long an awaited action may take to settle, and how long `dispose()`
	 * may wait for the machine to be destroyed, in ms. Default 2000.
	 */
	timeoutMs?: number;
}

/**
 * Headless driver: runs a walkthrough on a real `WizardMachine` built from
 * `scenario.create()`.
 *
 * It behaves like a runner without a screen:
 * - `next` calls `submit()` when `snapshot.progress.isLastStep`, else `goNext()`;
 * - a navigation that rejects is a refusal, as the bindings resolve `false`;
 * - `preloadStep()` never fails the action, as in the bindings;
 * - the banner is the last `onError` error that is not a validation failure;
 * - `fill` only accepts fields the renderer would show on the current step.
 *
 * State is read from `machine.snapshot` and the machine's events; `history`
 * and `visited` come from the public getters of the same name.
 *
 * It does not wait for the initial step to be entered. The interpreter does,
 * the same way for both environments: it reads `work`, `unsettled` and
 * `flags` until the wizard is idle.
 */
export async function createMachineDriver(
	init: DriverInit,
	options: MachineDriverOptions = {},
): Promise<WizardDriver> {
	const { scenario } = init;
	const timeoutMs = options.timeoutMs ?? 2000;
	const { instance, running } = trackWork(
		scenario.create(init.createOptions, init.fixture),
		() => {},
	);

	const context = instance.context ?? {};
	let events: string[] = [];
	let banner: string | null = null;
	let summary: ValidationSummary | null = null;

	/** What a select or a radio group offers right now. */
	const offered = (field: FieldSpec<WizardData>, data: WizardData): string[] =>
		fieldOptions(field, data, context).map((option) => option.value);

	const machine: WizardMachine<WizardData> = new WizardMachine<WizardData>(
		instance.definition,
		context,
		instance.initialData,
		{
			// The dependent fields of the scenario, as a runner writes them.
			onDataChange: (previous, next, changedFields) => {
				const patch = instance.derive?.(
					next,
					changedFields.filter((field) => typeof field === "string"),
					previous,
				);
				const changes = Object.entries(patch ?? {}).filter(
					([field, value]) => !Object.is(next[field], value),
				);
				if (changes.length > 0) {
					machine.updateData((data) => ({
						...data,
						...Object.fromEntries(changes),
					}));
				}
			},
			onStepEnter: (stepId) => events.push(`enter:${stepId}`),
			onStepLeave: (stepId) => events.push(`leave:${stepId}`),
			onSubmit: (stepId) => events.push(`submit:${stepId}`),
			onComplete: () => events.push("complete"),
			onCancel: () => {
				events.push("cancel");
			},
			onReset: () => events.push("reset"),
			onError: (error) => {
				events.push(`error:${error.name}`);
				if (isBannerError(error)) {
					banner = error.message;
				}
			},
		},
		instance.plugins,
	);

	// Started actions by handle. A handle leaves `unsettled` when its action
	// has ended, whether or not anybody waits for it.
	const started = new Map<number, Promise<ActionOutcome>>();
	const unsettled = new Set<number>();
	let lastHandle = 0;

	const fill = (data: Partial<WizardData>): void => {
		for (const [name, value] of Object.entries(data)) {
			const { currentStepId, data: current } = machine.snapshot;
			const field = visibleFields(scenario, currentStepId, current).find(
				(candidate) => candidate.name === name,
			);
			if (!field) {
				throw new Error(
					`field "${name}" is not rendered on step "${currentStepId}": it must be listed in the scenario's fields for that step and pass its visibleWhen`,
				);
			}
			assertFieldValue(field, value, offered(field, current));
			machine.updateField(name, value);
		}
	};

	/** What the button of the action calls. Throws when there is no such button. */
	const press = (
		action: Exclude<DriverAction, { do: "fill" }>,
	): (() => unknown) => {
		switch (action.do) {
			case "next":
				return machine.snapshot.progress.isLastStep
					? () => machine.submit()
					: () => machine.goNext();
			case "previous":
				return () => machine.goPrevious();
			case "back":
				return () => machine.goBack(action.steps);
			case "goTo":
				return () => machine.goTo(action.step, { ...action.options });
			case "reset": {
				if (action.to === undefined) {
					return () => machine.reset();
				}
				const data = instance.resets?.[action.to];
				if (data === undefined) {
					throw new Error(
						`scenario "${scenario.id}" has no reset data named "${action.to}": declare it in ScenarioInstance.resets`,
					);
				}
				return () => machine.reset(structuredClone(data));
			}
			case "cancel":
				return () => machine.cancel();
			case "validate":
				return () => machine.validate();
			case "validateAll":
				return async () => {
					summary = await machine.validateAll({
						updateStatuses: action.updateStatuses ?? false,
					});
				};
			case "preload": {
				if (!(action.step in instance.definition.steps)) {
					throw new Error(
						`scenario "${scenario.id}" has no step "${action.step}" to preload`,
					);
				}
				// A binding's preloadStep() never rejects: the navigation that
				// needs the step reports the failure.
				return () => machine.preloadStep(action.step).catch(() => {});
			}
		}
	};

	return {
		environment: "machine",
		runner: "machine",

		async start(action): Promise<number> {
			if (action.do === "fill") {
				events = [];
				fill(action.data);
				return 0;
			}
			const call = press(action);
			events = [];
			banner = null;
			lastHandle += 1;
			const handle = lastHandle;
			unsettled.add(handle);
			started.set(
				handle,
				// The call is made now, synchronously, as a click would make it.
				new Promise<unknown>((resolve) => resolve(call()))
					.then(
						(resolved): ActionOutcome =>
							isNavigation(action.do)
								? { ok: true, outcome: resolved as NavigationOutcome }
								: { ok: true },
						(error: unknown): ActionOutcome => ({
							ok: false,
							reason: error instanceof Error ? error.message : String(error),
						}),
					)
					.finally(() => unsettled.delete(handle)),
			);
			return handle;
		},

		async settle(handle): Promise<ActionOutcome> {
			const action = started.get(handle);
			if (!action) {
				// `fill` is done by the time `start` returns.
				return { ok: true };
			}
			let timer: ReturnType<typeof setTimeout> | undefined;
			const late = new Promise<never>((_resolve, reject) => {
				timer = setTimeout(
					() =>
						reject(
							new Error(
								`the action did not settle within ${timeoutMs} ms: start it with "pending" when the walkthrough means to go on while it runs (still running: ${JSON.stringify(running())})`,
							),
						),
					timeoutMs,
				);
			});
			try {
				return await Promise.race([action, late]);
			} finally {
				clearTimeout(timer);
			}
		},

		async read(): Promise<ObservedState> {
			// At the start of a task, never in the middle of one: what the
			// machine does in microtasks after a promise settled (commit a state,
			// report an error) has happened by then.
			await new Promise((resolve) => setTimeout(resolve, 0));
			const snapshot = machine.snapshot;
			const fields: Record<string, FieldValue> = {};
			const options: Record<string, string[]> = {};
			for (const field of visibleFields(
				scenario,
				snapshot.currentStepId,
				snapshot.data,
			)) {
				// What the control would show for the stored value.
				fields[field.name] = fromControlValue(
					field,
					toControlValue(field, snapshot.data, context),
				);
				if (field.kind === "select" || field.kind === "radio") {
					options[field.name] = offered(field, snapshot.data);
				}
			}
			const flags: string[] = [];
			if (machine.isBusy) {
				flags.push("isBusy");
			}
			if (snapshot.isLoadingStep) {
				flags.push("isLoadingStep");
			}
			if (snapshot.isEntering) {
				flags.push("isEntering");
			}
			return {
				step: snapshot.currentStepId,
				completed: snapshot.isCompleted,
				isLastStep: snapshot.progress.isLastStep,
				isValid: snapshot.isValid,
				errors: { ...snapshot.validationErrors },
				banner,
				progress: snapshot.progress.percentage,
				statuses: { ...snapshot.stepStatuses },
				data: { ...snapshot.data },
				fields,
				options,
				isLoadingStep: snapshot.isLoadingStep,
				isEntering: snapshot.isEntering,
				summary,
				work: running(),
				unsettled: [...unsettled],
				flags,
				headless: {
					history: machine.history,
					visited: machine.visited,
					events: [...events],
					isBusy: machine.isBusy,
				},
			};
		},

		idle: () => new Promise((resolve) => setTimeout(resolve, 0)),

		// `destroy()` waits for the plugins, and a plugin may wait for a
		// service: the persistence plugin for a write that is queued behind one
		// in flight. A runner does not wait for any of it when it unmounts, so
		// this must not wait for ever either.
		async dispose(): Promise<void> {
			let timer: ReturnType<typeof setTimeout> | undefined;
			const late = new Promise<never>((_resolve, reject) => {
				timer = setTimeout(
					() =>
						reject(
							new Error(
								`the wizard was not destroyed within ${timeoutMs} ms: a plugin's destroy() is waiting for something that does not answer, for example a write queued behind a held gate (still running: ${JSON.stringify(running())}). Release the gate before the remount or the end of the walkthrough`,
							),
						),
					timeoutMs,
				);
			});
			try {
				await Promise.race([machine.destroy(), late]);
			} finally {
				clearTimeout(timer);
			}
		},
	};
}
