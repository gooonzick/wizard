import type {
	GoToOptions,
	StepId,
	ValidationSummary,
	WizardData,
} from "@wizardkit/core";
import { isBannerError, type PrimaryAction } from "./runner-contract";
import type {
	AnyScenario,
	ScenarioCreateOptions,
	ScenarioFixture,
	ScenarioInstance,
} from "./types";
import { trackWork } from "./work";

// The part of a `ScenarioRunner` that has nothing to do with a framework: the
// banner, the log of the actions its buttons started and the list of scenario
// code that is still running. All five runners and the reference runner use
// it, so a button behaves the same everywhere, and none of them can turn a
// broken promise of the binding into an ordinary refusal.

/** What a contract button starts. */
export type RunnerActionKind =
	| "next"
	| "submit"
	| "previous"
	| "goTo"
	| "reset"
	| "cancel"
	| "validate"
	| "validateAll"
	| "preload";

/**
 * How an action stands. `"error"` is not an answer of the wizard: the binding
 * broke its own contract (see `RunnerButtons`), and the DOM driver fails the
 * walkthrough with the message.
 */
export type RunnerActionState = "pending" | "ok" | "refused" | "error";

export interface RunnerActionRecord {
	/** 1, 2, 3, … in the order the actions were started. */
	readonly id: number;
	readonly kind: RunnerActionKind;
	readonly state: RunnerActionState;
	/** Set with `state: "error"`: what the binding did. */
	readonly error?: string;
}

/** What a runner renders besides the wizard state. Replaced on every change. */
export interface RunnerSnapshot {
	/** Message of the last error that was not a validation failure. */
	readonly banner: string | null;
	/** Every action a contract button started since the mount, oldest first. */
	readonly actions: readonly RunnerActionRecord[];
	/** Labels of the scenario code that is still running, sorted. */
	readonly work: readonly string[];
	/** The result of the last `validateAll`, `null` before the first one. */
	readonly summary: ValidationSummary | null;
}

/** The methods of a binding a runner calls besides `updateField`. */
export interface RunnerBinding {
	goNext: () => unknown;
	goPrevious: () => unknown;
	goTo: (stepId: StepId, options: GoToOptions) => unknown;
	submit: () => unknown;
	reset: (data?: WizardData) => unknown;
	cancel: () => unknown;
	validate: () => unknown;
	validateAll: (options: { updateStatuses: boolean }) => unknown;
	preloadStep: (stepId: StepId) => unknown;
	/** Writes the dependent fields of the scenario (`ScenarioInstance.derive`). */
	updateData: (updater: (data: WizardData) => WizardData) => void;
}

/**
 * The click handlers of the contract buttons. Each of them clears the
 * banner, adds a `"pending"` record to the action log, calls the binding and
 * settles the record when the binding answers:
 *
 * | button                | calls                       | `"ok"`            | `"refused"`        | `"error"`                              |
 * | --------------------- | --------------------------- | ----------------- | ------------------ | -------------------------------------- |
 * | `primary`             | `submit()` or `goNext()`    | resolves `true`   | resolves `false`   | rejects, or resolves a non-boolean     |
 * | `previous`, `step`    | `goPrevious()`, `goTo()`    | resolves `true`   | resolves `false`   | rejects, or resolves a non-boolean     |
 * | `reset`, `reset-to`   | `reset()`, `reset(data)`    | returns nothing   | never              | throws, or returns a value             |
 * | `cancel`              | `cancel()`                  | resolves          | rejects            | throws synchronously                   |
 * | `validate`            | `validate()`                | resolves          | rejects            | throws synchronously                   |
 * | `validate-all`        | `validateAll(options)`      | resolves a summary | rejects           | resolves anything else, or throws synchronously |
 * | `preload`             | `preloadStep(step)`         | resolves          | never              | rejects                                |
 */
export interface RunnerButtons {
	/** `action` is what the button shows: `primaryAction(state.progress)`. */
	primary: (action: PrimaryAction) => void;
	previous: () => void;
	step: (stepId: StepId, options: GoToOptions) => void;
	reset: () => void;
	/** `name` is a key of `ScenarioInstance.resets`. */
	resetTo: (name: string) => void;
	cancel: () => void;
	validate: () => void;
	validateAll: (updateStatuses: boolean) => void;
	preload: (stepId: StepId) => void;
}

export interface RunnerController {
	/** The scenario the runner was mounted with. */
	readonly scenario: AnyScenario;
	/**
	 * What to build the wizard from: pass `definition`, `initialData`,
	 * `context` and `plugins` to the binding. The definition is the scenario's
	 * own with every function watched (see `trackWork`).
	 */
	readonly instance: ScenarioInstance<WizardData>;
	/** Every step of the definition, in definition order. */
	readonly steps: ReadonlyArray<{ id: StepId; title: string }>;
	/** The names of `instance.resets`, in declaration order. */
	readonly resets: readonly string[];
	/** The current snapshot: the same object until something changes. */
	getSnapshot: () => RunnerSnapshot;
	/**
	 * Calls `listener` after the snapshot changed, in a microtask, so that a
	 * change made while a framework renders is never delivered inside the
	 * render. Returns the function that unsubscribes.
	 */
	subscribe: (listener: () => void) => () => void;
	/** Pass it to the binding as `onError`. */
	onError: (error: Error) => void;
	/**
	 * Pass it to the binding as `onDataChange`. It writes the dependent fields
	 * of the scenario (`ScenarioInstance.derive`) through the binding that was
	 * last given to `buttons()`.
	 */
	onDataChange: (
		previous: WizardData,
		next: WizardData,
		changedFields: PropertyKey[],
	) => void;
	/**
	 * The click handlers of the contract buttons for this binding. Call it
	 * with the binding of the wizard that is rendered: the controller keeps it
	 * for `onDataChange`.
	 */
	buttons: (binding: RunnerBinding) => RunnerButtons;
}

function describe(value: unknown): string {
	if (value instanceof Error) {
		return `${value.name}: ${value.message}`;
	}
	if (value === undefined) {
		return "undefined";
	}
	try {
		return JSON.stringify(value) ?? String(value);
	} catch {
		return String(value);
	}
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
	return typeof (value as { then?: unknown } | null)?.then === "function";
}

function isSummary(value: unknown): value is ValidationSummary {
	const summary = value as Partial<ValidationSummary> | null;
	return (
		typeof summary === "object" &&
		summary !== null &&
		typeof summary.valid === "boolean" &&
		Array.isArray(summary.steps) &&
		Array.isArray(summary.invalidStepIds)
	);
}

/**
 * Builds the wizard of one runner mount: calls `scenario.create()` once and
 * keeps the runner's own state. Create one per mount and never again: a
 * runner reads its props once.
 */
export function createRunnerController(
	scenario: AnyScenario,
	createOptions?: ScenarioCreateOptions,
	fixture?: ScenarioFixture,
): RunnerController {
	const listeners = new Set<() => void>();
	let snapshot: RunnerSnapshot = {
		banner: null,
		actions: [],
		work: [],
		summary: null,
	};
	// What the listeners were last told. A burst of changes that ends where it
	// started (a guard that answers within the same tick) tells them nothing.
	let delivered = snapshot;
	let scheduled = false;

	const update = (change: Partial<RunnerSnapshot>): void => {
		snapshot = { ...snapshot, ...change };
		if (scheduled) {
			return;
		}
		scheduled = true;
		queueMicrotask(() => {
			scheduled = false;
			if (snapshot === delivered) {
				return;
			}
			delivered = snapshot;
			for (const listener of [...listeners]) {
				listener();
			}
		});
	};

	const tracked = trackWork(scenario.create(createOptions, fixture), () => {
		const work = tracked.running();
		if (work.join("\n") !== snapshot.work.join("\n")) {
			update({ work });
		}
	});
	const instance = tracked.instance;

	let lastId = 0;
	// The binding of the wizard on screen, for the dependent fields.
	let current: RunnerBinding | undefined;

	const settle = (
		id: number,
		state: RunnerActionState,
		extra: Partial<RunnerSnapshot> & { error?: string } = {},
	): void => {
		const { error, ...change } = extra;
		update({
			...change,
			actions: snapshot.actions.map((record) =>
				record.id === id && record.state === "pending"
					? { ...record, state, ...(error === undefined ? {} : { error }) }
					: record,
			),
		});
	};

	/**
	 * Starts one action: clears the banner, logs it as pending, calls the
	 * binding and hands what it returned to `judge`, which settles the record.
	 */
	const run = (
		kind: RunnerActionKind,
		call: string,
		perform: () => unknown,
		judge: (returned: unknown, id: number) => void,
	): void => {
		lastId += 1;
		const id = lastId;
		update({
			banner: null,
			actions: [...snapshot.actions, { id, kind, state: "pending" }],
		});
		let returned: unknown;
		try {
			returned = perform();
		} catch (error) {
			settle(id, "error", { error: `${call} threw ${describe(error)}` });
			return;
		}
		judge(returned, id);
	};

	/** Navigation and `submit()`: a boolean, and never a rejection. */
	const moved =
		(call: string) =>
		(returned: unknown, id: number): void => {
			Promise.resolve(returned).then(
				(value) => {
					if (typeof value === "boolean") {
						settle(id, value ? "ok" : "refused");
					} else {
						settle(id, "error", {
							error: `${call} resolved ${describe(value)}: a binding resolves true when the wizard moved and false when it did not`,
						});
					}
				},
				(error: unknown) => {
					settle(id, "error", {
						error: `${call} rejected with ${describe(error)}: a binding's navigation and submit() never reject, they resolve false`,
					});
				},
			);
		};

	/** `reset()`: synchronous, returns nothing, cannot be refused. */
	const restarted =
		(call: string) =>
		(returned: unknown, id: number): void => {
			if (returned === undefined) {
				settle(id, "ok");
			} else {
				settle(id, "error", {
					error: `${call} returned ${isThenable(returned) ? "a promise" : describe(returned)}: a binding's reset() returns nothing`,
				});
			}
		};

	const resetData = (name: string): WizardData => {
		const data = instance.resets?.[name];
		if (data === undefined) {
			throw new Error(
				`scenario "${scenario.id}" has no reset data named "${name}"`,
			);
		}
		// A copy: the wizard must not share an object with the next reset.
		return structuredClone(data);
	};

	return {
		scenario,
		instance,
		steps: Object.entries(instance.definition.steps).map(([id, step]) => ({
			id,
			title: step.meta?.title ?? id,
		})),
		resets: Object.keys(instance.resets ?? {}),
		getSnapshot: () => snapshot,
		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		onError(error) {
			// Validation failures are shown from `validationErrors` instead.
			if (isBannerError(error)) {
				update({ banner: error.message });
			}
		},
		onDataChange(previous, next, changedFields) {
			const patch = instance.derive?.(
				next,
				changedFields.filter((field) => typeof field === "string"),
				previous,
			);
			if (!patch) {
				return;
			}
			// Only what the data does not hold yet: the write is a data change
			// too, and this is what ends the chain.
			const changes = Object.entries(patch).filter(
				([field, value]) => !Object.is(next[field], value),
			);
			if (changes.length > 0) {
				current?.updateData((data) => ({
					...data,
					...Object.fromEntries(changes),
				}));
			}
		},
		buttons: (binding) => {
			current = binding;
			return buttonsFor(binding);
		},
	};

	function buttonsFor(binding: RunnerBinding): RunnerButtons {
		return {
			primary: (action) =>
				action === "submit"
					? run("submit", "submit()", () => binding.submit(), moved("submit()"))
					: run("next", "goNext()", () => binding.goNext(), moved("goNext()")),
			previous: () =>
				run(
					"previous",
					"goPrevious()",
					() => binding.goPrevious(),
					moved("goPrevious()"),
				),
			step: (stepId, options) =>
				run(
					"goTo",
					"goTo()",
					() => binding.goTo(stepId, { ...options }),
					moved("goTo()"),
				),
			reset: () =>
				run("reset", "reset()", () => binding.reset(), restarted("reset()")),
			resetTo: (name) =>
				run(
					"reset",
					"reset(data)",
					() => binding.reset(resetData(name)),
					restarted("reset(data)"),
				),
			cancel: () =>
				run(
					"cancel",
					"cancel()",
					() => binding.cancel(),
					(returned, id) => {
						// `cancel()` rejects when a cancel handler threw. By then the
						// wizard has been reset and the error has gone through
						// `onError`, so the banner shows it already.
						Promise.resolve(returned).then(
							() => settle(id, "ok"),
							() => settle(id, "refused"),
						);
					},
				),
			validate: () =>
				run(
					"validate",
					"validate()",
					() => binding.validate(),
					(returned, id) => {
						// What it found is in `validationErrors`. It rejects only when
						// the wizard was aborted.
						Promise.resolve(returned).then(
							() => settle(id, "ok"),
							() => settle(id, "refused"),
						);
					},
				),
			validateAll: (updateStatuses) =>
				run(
					"validateAll",
					"validateAll()",
					() => binding.validateAll({ updateStatuses }),
					(returned, id) => {
						Promise.resolve(returned).then(
							(value) => {
								if (isSummary(value)) {
									settle(id, "ok", { summary: value });
								} else {
									settle(id, "error", {
										error: `validateAll() resolved ${describe(value)}: it resolves a ValidationSummary`,
									});
								}
							},
							// Like `validate()`: it rejects only when the wizard was
							// aborted (`WizardAbortError`). No summary is kept.
							() => settle(id, "refused"),
						);
					},
				),
			preload: (stepId) =>
				run(
					"preload",
					"preloadStep()",
					() => binding.preloadStep(stepId),
					(returned, id) => {
						Promise.resolve(returned).then(
							() => settle(id, "ok"),
							(error: unknown) => {
								settle(id, "error", {
									error: `preloadStep() rejected with ${describe(error)}: a binding's preloadStep() never rejects`,
								});
							},
						);
					},
				),
		};
	}
}
