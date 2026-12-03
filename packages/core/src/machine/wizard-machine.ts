import {
	WizardAbortError,
	WizardConfigurationError,
	WizardDestroyedError,
	WizardNavigationError,
	WizardRestoreError,
	WizardStepLoadError,
	WizardValidationError,
} from "../errors";
import { PluginHost } from "../plugins/plugin-host";
import type {
	DeepReadonly,
	ErrorContext,
	WizardMachineReadonly,
	WizardPlugin,
} from "../plugins/types";
import type {
	StepId,
	StepValidationSummary,
	ValidationResult,
	ValidationSummary,
	WizardContext,
	WizardData,
} from "../types/base";
import type { WizardDefinition } from "../types/definition";
import type {
	StepStatus,
	WizardProgress,
	WizardStepDefinition,
} from "../types/step";
import {
	getComposedHookParts,
	type LifecycleFn,
	type LifecycleKey,
	loadStepDefinition,
} from "./lazy-steps";
import { resolveStepInDirection } from "./step-resolver";
import { evaluateGuard } from "./transitions";
import { alwaysValid } from "./validators";

/**
 * Current state of the wizard
 */
export interface WizardState<T> {
	currentStepId: StepId;
	data: T;
	isValid: boolean;
	isCompleted: boolean;
	canGoBack: boolean;
	validationErrors?: Record<string, string>;
	stepStatuses: Record<StepId, StepStatus>;
	progress: WizardProgress;
	/**
	 * WIZ-013: true while the implementation of the current step (or of the
	 * step being navigated to) is loading. Transient — never serialized.
	 */
	isLoadingStep: boolean;
}

/**
 * Versioned internal state: everything in the snapshot except the derived
 * `progress` and the transient `isLoadingStep` flag (WIZ-013), which are
 * merged in by the `snapshot` getter.
 */
type InternalState<T> = Omit<WizardState<T>, "progress" | "isLoadingStep">;

/**
 * JSON-safe serialized wizard runtime state
 */
export interface WizardSerializedState<T> {
	version: 1;
	currentStepId: StepId;
	data: T;
	isValid: boolean;
	isCompleted: boolean;
	validationErrors?: Record<string, string>;
	stepStatuses: Record<StepId, StepStatus>;
	visitedSteps: StepId[];
	history: StepId[];
}

/**
 * Events emitted by the wizard machine
 */
export interface WizardEvents<T> {
	onStateChange?: (state: WizardState<T>) => void;
	onStepEnter?: (stepId: StepId, data: T) => void;
	onStepLeave?: (stepId: StepId, data: T) => void;
	/**
	 * Fired with every validation verdict that is written into the state
	 * (`isValid` / `validationErrors`), right before that state change is
	 * announced: the verdict of `validate()` and of the validation inside
	 * `goNext()` / `goTo()` / `submit()`, including the failed verdict of a
	 * validator that threw. Not fired for an answer that is written nowhere: a
	 * validation that was superseded, overtaken by a newer one, or whose step
	 * was left, and the validation of an operation that was dropped because
	 * its data changed. Not fired by `validateAll()`.
	 */
	onValidation?: (result: ValidationResult) => void;
	onSubmit?: (stepId: StepId, data: T) => void;
	onComplete?: (data: T) => void;
	/** Fired by `cancel()` before the machine is reset. May be async. */
	onCancel?: (data: T) => void | Promise<void>;
	/** Fired after `reset()` (and after `cancel()`'s implicit reset). */
	onReset?: () => void;
	onError?: (error: Error) => void;
	/**
	 * Fired AFTER a data mutation (updateField / updateData / setData) that
	 * actually changes at least one top-level field. NOT fired on reset(),
	 * restore(), or navigation. `changedFields` are the top-level keys whose
	 * value changed (Object.is comparison). See WIZ-010.
	 */
	onDataChange?: (prevData: T, nextData: T, changedFields: (keyof T)[]) => void;
}

/**
 * Options for the goTo() navigation method
 */
export interface GoToOptions {
	/** Skip validation of the current step before leaving (default: false) */
	skipValidation?: boolean;
	/** Skip checking the enabled guard on the target step (default: false) */
	skipGuards?: boolean;
	/** Skip onLeave/onEnter lifecycle hooks (default: false) */
	skipLifecycle?: boolean;
}

/**
 * Runtime state machine for wizard execution
 */
const SERIALIZED_STATE_VERSION = 1;

const VALID_STEP_STATUSES = new Set<StepStatus>([
	"pristine",
	"active",
	"visited",
	"completed",
	"error",
	"skipped",
]);

/**
 * Result of a best-effort synchronous next-step resolution.
 * - `resolved`: a next step was determined synchronously.
 * - `terminal`: definitively no next step (current path ends here).
 * - `unknown`: cannot be determined synchronously (async transition/guard, a
 *   user callback threw, a dangling reference, or a cycle).
 */
type SyncResolution =
	| { kind: "resolved"; stepId: StepId }
	| { kind: "terminal" }
	| { kind: "unknown" };

/**
 * WIZ-013: outcome of preparing (loading) the lazy steps an operation needs.
 * - `ready`: everything required is loaded; the operation may continue.
 * - `stale`: the operation was superseded during the load; return silently.
 * - `failed`: a required load failed (already reported, phase "load").
 */
type PrepareResult =
	| { status: "ready" }
	| { status: "stale" }
	| { status: "failed"; error: WizardStepLoadError };

/**
 * What the wizard found out, without waiting, about the way forward from one
 * step with one data object (`resolveNextStepSync`). Kept until the wizard
 * is on another step or holds other data: a guard and a transition are
 * functions of the data, so the answer cannot have changed.
 */
interface ForwardPeek<T> {
	/** The step the peek started from. */
	readonly stepId: StepId;
	/** The data object the guards and the transition were handed. */
	readonly data: T;
	readonly resolution: SyncResolution;
}

/** The answers of one asking of every `enabled` guard (`askGuards`). */
interface GuardAnswers {
	/** The steps that have an `enabled` guard, in definition order. */
	readonly stepIds: readonly StepId[];
	/** What each guard answered, or how it failed. Same order. */
	readonly results: readonly PromiseSettledResult<boolean>[];
}

/** What a guard refresh did (`refreshGuardStatuses`). */
interface GuardRefresh {
	/** At least one status changed (written without a notification). */
	readonly written: boolean;
	/** The first guard that threw or rejected, for the caller to report. */
	readonly failure?: { readonly error: unknown };
}

/** Shared synchronous `ready` result: the no-load fast path allocates nothing. */
const PREPARE_READY: PrepareResult = Object.freeze({ status: "ready" });

function isPromiseLike<V>(value: V | Promise<V>): value is Promise<V> {
	return value instanceof Promise;
}

/**
 * One run of a method that owns the wizard while it works: a navigation
 * (`goNext` / `goPrevious` / `goBack` / `goTo`), a `submit()` or a `cancel()`.
 *
 * The machine has two pieces of bookkeeping for it, and they are separate on
 * purpose:
 *
 * - the **session** is `WizardMachine.generation`. `reset()`, `cancel()`,
 *   `restore()` and `destroy()` end the session by bumping it. An operation
 *   remembers the session it started in; once that is over the operation is
 *   *superseded* (`isSuperseded(op)`): after every `await` it checks and
 *   stops, writing nothing, firing nothing, reporting nothing;
 * - the **lock** is `WizardMachine.activeOperation`, a reference to the one
 *   operation that owns the wizard (`isBusy`). Whoever ends the session also
 *   drops the lock, so the new session is free at once, and an operation
 *   releases the lock only while it still holds it (`endOperation`), so the
 *   late end of superseded work can neither release nor keep the lock of an
 *   operation that started after it.
 *
 * An operation that validates (`goNext`, `goTo` without `skipValidation`,
 * `submit`) carries a third thing, `validation`: the **data revision** its
 * validator was given (`WizardMachine.dataRevision`). Until the operation has
 * left the step or completed the wizard, a change of the data makes it
 * *outdated* (`droppedAs(op)`): it stops at its next step like a superseded
 * one, so no user code runs on data this operation did not validate.
 */
interface Operation {
	readonly kind: "navigation" | "submit" | "cancel";
	/** The session (`generation`) the operation started in. */
	readonly generation: number;
	/** What the operation's own validation left for it (`runValidation`). */
	validation?: OperationValidation;
}

/** The record one operation keeps of its validation. */
interface OperationValidation {
	/** `WizardMachine.dataRevision` when the validator was called. */
	readonly dataRevision: number;
	/**
	 * The failure was reported where it arose (the validator threw, or the
	 * step failed to load): the operation must not report it a second time.
	 * It belongs to this call and to no other validation in flight.
	 */
	reported: boolean;
}

/** A pending `cancel()`, with the promise a second `cancel()` joins. */
interface CancelOperation extends Operation {
	readonly kind: "cancel";
	readonly promise: Promise<void>;
}

/**
 * How a navigation or a submit ended when it did not throw. Internal: the
 * public methods resolve `void` for all three.
 * - `done`: it ran to its end (the wizard moved or completed, or was already
 *   on the step it was sent to);
 * - `vetoed`: a plugin's `beforeTransition` returned `false`;
 * - `superseded`: the session ended (`reset()` / `cancel()` / `restore()`) or
 *   the machine was destroyed while the operation was waiting, and it was
 *   dropped at its next step;
 * - `outdated`: the data changed after the operation's validator was called
 *   and before the operation had left the step or completed the wizard, and
 *   it was dropped at its next step. The session goes on: the same call made
 *   again validates the data as it is then.
 */
type OperationOutcome = "done" | "vetoed" | "superseded" | "outdated";

/** What `validate()` resolves when no verdict can be given. */
function validationUnavailable(): ValidationResult {
	return { valid: false, errors: { general: "Validation error occurred" } };
}

export class WizardMachine<T extends WizardData> {
	private definition: WizardDefinition<T>;
	private context: WizardContext;
	private _state!: InternalState<T>;
	private events: WizardEvents<T>;
	private visitedSteps: Set<StepId> = new Set();
	private stepHistory: StepId[] = [];
	/**
	 * The lock: the navigation, submit or cancel that owns the wizard, if any
	 * (see `Operation`). `isBusy` is "there is one".
	 */
	private activeOperation: Operation | undefined;
	/**
	 * The session counter. Bumped by reset() / cancel() / restore() and by
	 * destroy() (`supersedeOperations`): whatever was started in an earlier
	 * session is superseded and stops at its next step.
	 */
	private generation = 0;
	/** Bumped on every state mutation; used to invalidate the cached progress. */
	private stateVersion = 0;
	private cachedProgress: WizardProgress | null = null;
	private cachedProgressVersion = -1;
	/**
	 * The latest peek at the way forward (`peekNextStep`), for
	 * `progress.isLastStep`. One per step and data: reading the snapshot again
	 * after a write that changed neither (a validation verdict, a status)
	 * calls no guard and no resolver a second time, and a failure found by
	 * the peek is reported once.
	 */
	private forwardPeek: ForwardPeek<T> | undefined;
	/**
	 * The `"error"` marks `validateAll({ updateStatuses: true })` put on
	 * steps, each with the status it replaced. A mark is in here only while it
	 * is that call's own: any other write of the step's status takes it out
	 * (the `state` setter for a status that is no longer `"error"`,
	 * `setStepStatusInternal` for a mark somebody else renews), and so do
	 * `reset()`, `restore()` and `clearHistory()`. The next
	 * `validateAll({ updateStatuses: true })` takes off the marks that are
	 * still here and no longer hold.
	 */
	private errorMarks = new Map<StepId, StepStatus>();
	/**
	 * Counts the changes of the wizard data: bumped by every `updateField` /
	 * `updateData` / `setData` that changes at least one top-level field (what
	 * `onDataChange` reports), before anybody is told. An operation that
	 * validates remembers the revision its validator was given (see
	 * `Operation`).
	 */
	private dataRevision = 0;
	/**
	 * The owner of the validation state (`isValid`, `validationErrors`): the
	 * number of the latest `runValidation()`. Bumped by every validation that
	 * starts and by every move that is committed (which resets that state for
	 * the step it arrives on), so the answer of a validation that was
	 * overtaken by a newer one, or whose step was left, is written nowhere.
	 */
	private validationRun = 0;
	/** Deep-cloned snapshot of the data used to seed `reset()`. */
	private initialData: T;
	// WIZ-007: plugin host and the read-only facade passed to plugin hooks.
	private pluginHost!: PluginHost<T>;
	private readonlyFacade!: WizardMachineReadonly<T>;
	/** WIZ-010: field-level subscribers keyed by field name. */
	private fieldWatchers = new Map<
		keyof T,
		Set<(newValue: T[keyof T], oldValue: T[keyof T]) => void>
	>();
	/**
	 * True when at least one step has a function (sync or async) `enabled`
	 * guard. Wizards without one never pay for the async guard refresh (no
	 * extra microtask in initializeFirstStep / navigateToStep).
	 */
	private hasFunctionGuards: boolean;
	/**
	 * Bumped by every `refreshGuardStatuses()` call, and by a completion that
	 * applies the answers it asked for itself; only the latest refresh may
	 * write, so a slow earlier refresh (e.g. the constructor's) can never
	 * overwrite the result of a later navigation's refresh.
	 */
	private guardRefreshSeq = 0;
	/** WIZ-013: true when at least one step has a `load` (fast path otherwise). */
	private hasLazySteps: boolean;
	/** WIZ-013: in-flight lazy loads; concurrent requests share one promise. */
	private stepLoads = new Map<StepId, Promise<WizardStepDefinition<T>>>();
	/** WIZ-013: merged definitions of successfully loaded lazy steps. */
	private loadedSteps = new Map<StepId, WizardStepDefinition<T>>();
	/** WIZ-013: pending foreground loads of generation `foregroundLoadsGen`. */
	private foregroundLoads = 0;
	private foregroundLoadsGen = -1;
	/** WIZ-013: step ids of those foreground loads (reference-counted). */
	private foregroundLoadIds = new Map<StepId, number>();
	/** WIZ-013: load errors already reported (each failed attempt reports once). */
	private reportedLoadErrors = new WeakSet<Error>();
	/**
	 * WIZ-013: `snapshot.isLoadingStep`. Kept outside `_state` so its flips do
	 * not bump `stateVersion` (and so never invalidate the cached progress).
	 */
	private loadingStep = false;
	/**
	 * WIZ-013: generation whose initial-step entry was skipped because the
	 * initial step's load failed — while set (for the current generation and
	 * the wizard is still on the initial step) the step has NOT been entered.
	 * Lifecycle hooks of a step run only if the step was entered, so:
	 * - validating the step uses it: the entry is replayed (once) by the
	 *   validation's `prepareSteps` (opt-in; see `runValidation`);
	 * - leaving it without validation (goPrevious, goTo with skipValidation)
	 *   skips its load and its `onLeave` / `onStepLeave` (see `navigateToStep`).
	 * A new generation (reset/cancel/restore) or leaving the step discards it.
	 */
	private pendingInitialEntryGen: number | undefined;
	/**
	 * WIZ-013: generation whose lazy initial step's FIRST load (started by
	 * `initializeFirstStep`) is still in flight — the step has not been entered
	 * yet either. Cleared when that load settles (success or failure). Only
	 * `navigateToStep` reads it (leaving the step skips its load and leave
	 * hooks); it never drives a replay, so a concurrent `validate()` cannot
	 * cause a double entry — `initializeFirstStep` enters the step itself, or
	 * skips the entry when the wizard left it during the load.
	 */
	private initialLoadInFlightGen: number | undefined;
	/**
	 * WIZ-013: the initial step's entry replay (see `replayInitialEntry`) while
	 * it is in flight, with the generation that started it. Operations of that
	 * generation that use the initial step (validation's / navigation's
	 * `prepareSteps`, and `navigateToStep` right before `onLeave`) await this
	 * same promise instead of proceeding while `onEnter` runs — and never start
	 * a second replay. Cleared when the replay settles; a new generation never
	 * awaits an older replay.
	 */
	private initialEntryReplay:
		| { readonly gen: number; promise: Promise<void> }
		| undefined;
	/**
	 * @param plugins Optional plugins to register at construction time.
	 *   Each plugin's `onInit` is dispatched fire-and-forget and may run
	 *   concurrently with the initial step's `onEnter` — plugins must not
	 *   assume `onInit` has completed before their first hook fires.
	 */
	constructor(
		definition: WizardDefinition<T>,
		context: WizardContext,
		initialData: T,
		events?: WizardEvents<T>,
		plugins?: WizardPlugin<T>[],
	) {
		this.definition = definition;
		this.context = context;
		this.events = events || {};
		this.hasFunctionGuards = Object.values(definition.steps).some(
			(step) => typeof step.enabled === "function",
		);
		this.hasLazySteps = Object.values(definition.steps).some(
			(step) => step.load !== undefined,
		);

		if (!definition.steps[definition.initialStepId]) {
			throw new WizardConfigurationError(
				`Initial step "${definition.initialStepId}" not found`,
			);
		}

		this.initialData = this.cloneData(initialData);
		this.state = {
			currentStepId: definition.initialStepId,
			data: this.cloneData(initialData),
			isValid: true,
			isCompleted: false,
			canGoBack: false,
			stepStatuses: this.initializeStepStatuses(),
		};
		this.visitedSteps.add(definition.initialStepId);
		this.stepHistory.push(definition.initialStepId);

		// WIZ-007: plugin host + readonly facade. The host's error reporter routes
		// isolated hook throws through handleError; phase is passed through so
		// lifecycle hooks (onComplete, onReset, destroy) report as "lifecycle".
		this.pluginHost = new PluginHost<T>((err, phase) =>
			this.handleError(err, phase),
		);
		// Object literal getters cannot use the outer `this`, so capture it in
		// `machineRef`.
		const machineRef = this;
		this.readonlyFacade = {
			get snapshot() {
				// `snapshot` returns a frozen `WizardState<T>` which is structurally
				// compatible with `DeepReadonly<WizardState<T>>` at runtime, but the
				// compiler cannot verify that the freeze satisfies every nested readonly
				// constraint, so we use a double cast rather than `as never`.
				return machineRef.snapshot as unknown as DeepReadonly<WizardState<T>>;
			},
			get currentStep() {
				// Same structural-readonly mismatch as `snapshot` above.
				return machineRef.currentStep as unknown as DeepReadonly<
					WizardStepDefinition<T>
				>;
			},
			get isBusy() {
				return machineRef.isBusy;
			},
			getStepStatus: (stepId) => this.getStepStatus(stepId),
			// WIZ-006: expose the EXISTING persistence methods to plugins. No new machine API.
			serialize: () => this.serialize(),
			restore: (state) => this.restore(state),
		};
		// Register constructor plugins in array order.
		if (plugins) {
			for (const plugin of plugins) {
				this.pluginHost.add(plugin);
			}
		}

		// Fire onStepEnter for initial step (async, non-blocking)
		this.initializeFirstStep();

		// WIZ-007: fire onInit for constructor plugins (fire-and-forget) right
		// after initial state seeding.
		this.pluginHost.dispatchInit(this.readonlyFacade);
	}

	/**
	 * Internal state accessor. Writing bumps the state version so the cached
	 * progress (FIX 10) is invalidated on every state mutation.
	 */
	private get state(): InternalState<T> {
		return this._state;
	}

	private set state(next: InternalState<T>) {
		// A mark of validateAll() that something else has replaced is no longer
		// its own (see `errorMarks`).
		if (this.errorMarks.size > 0) {
			for (const stepId of this.errorMarks.keys()) {
				if (next.stepStatuses[stepId] !== "error") {
					this.errorMarks.delete(stepId);
				}
			}
		}
		this._state = next;
		this.stateVersion++;
	}

	/**
	 * Deep-clones data for snapshotting. Uses `structuredClone` when available,
	 * falls back to JSON round-trip otherwise.
	 */
	private cloneData(data: T): T {
		return typeof structuredClone === "function"
			? structuredClone(data)
			: JSON.parse(JSON.stringify(data));
	}

	/**
	 * Initializes the first step by calling lifecycle hooks
	 */
	private async initializeFirstStep(): Promise<void> {
		// FIX 2: capture the generation so a stale re-enter from a superseded
		// reset()/cancel() does not fire onStepEnter/onStateChange.
		const gen = this.generation;
		const initialStepId = this.definition.initialStepId;

		// WIZ-013: load a lazy initial step first. On failure the error is
		// reported (phase "load") and onEnter/onStepEnter are skipped, but the
		// guard refresh + state notify below still run. The skipped entry is
		// remembered for this generation (pendingInitialEntryGen) and replayed
		// once when the step is next validated (validate()/canSubmit() or the
		// validation of goNext()/goTo()/submit()) while the wizard is still on
		// it. Leaving it without validation never enters it (see
		// navigateToStep). If the user navigated away during the load, the
		// initial step is neither entered nor reported as failed.
		const left = () =>
			this.generation !== gen ||
			this.isDestroyed ||
			this.state.currentStepId !== initialStepId;
		// Captured synchronously: the post-onEnter drift check below applies only
		// to lazy initial steps, so non-lazy wizards keep their exact behaviour.
		const wasLazy = this.needsLoad(initialStepId);
		let entered = true;
		if (wasLazy) {
			this.initialLoadInFlightGen = gen;
		}
		const prep = this.prepareSteps([initialStepId], [], left, false);
		if (isPromiseLike(prep)) {
			const prepared = await prep;
			if (this.initialLoadInFlightGen === gen) {
				this.initialLoadInFlightGen = undefined;
			}
			if (prepared.status === "stale") {
				return;
			}
			if (prepared.status === "failed") {
				entered = false;
				this.pendingInitialEntryGen = gen;
			}
		}

		try {
			if (entered) {
				const initialStep = this.resolvedStep(initialStepId);
				if (initialStep.onEnter) {
					await this.runLifecycleHook(
						initialStep,
						"onEnter",
						() =>
							this.generation !== gen ||
							(wasLazy && this.state.currentStepId !== initialStepId),
					);
				}
				if (
					this.generation !== gen ||
					(wasLazy && this.state.currentStepId !== initialStepId)
				) {
					return;
				}
				this.events.onStepEnter?.(initialStepId, this.state.data);
				this.debug(`Entered initial step: ${initialStepId}`);
			}
			// Recompute "skipped" for function `enabled` guards against the initial
			// data (constructor and reset re-entry). Folded into the notify below.
			let guardRefresh: GuardRefresh | undefined;
			if (this.hasFunctionGuards) {
				guardRefresh = await this.refreshGuardStatuses(
					() => this.generation !== gen,
				);
				if (this.generation !== gen) {
					return;
				}
			}
			// FIX 7: emit a state change after the awaited onEnter so async onEnter
			// side effects reach subscribers (harmless when there are none yet).
			this.notifyStateChange();
			if (guardRefresh?.failure) {
				this.handleError(guardRefresh.failure.error, "transition");
			}
		} catch (error) {
			// The entry of a session that is over (reset / cancel / restore /
			// destroy while onEnter was pending) fails without a report: the
			// error belongs to no state anybody can see.
			if (this.generation !== gen) {
				return;
			}
			this.handleError(error, "lifecycle");
		}
	}

	/**
	 * Builds the initial stepStatuses map.
	 * All steps start as "pristine", except the active step ("active")
	 * and steps with a static `enabled: false` ("skipped"). Function `enabled`
	 * guards are applied asynchronously right after, by `initializeFirstStep()`
	 * → `refreshGuardStatuses()`.
	 * @param activeStepId The step to mark as "active" (defaults to initialStepId)
	 */
	private initializeStepStatuses(
		activeStepId?: StepId,
	): Record<StepId, StepStatus> {
		const active = activeStepId ?? this.definition.initialStepId;
		const statuses: Record<StepId, StepStatus> = {};
		for (const [stepId, step] of Object.entries(this.definition.steps)) {
			if (step.enabled === false) {
				statuses[stepId] = "skipped";
			} else if (stepId === active) {
				statuses[stepId] = "active";
			} else {
				statuses[stepId] = "pristine";
			}
		}
		return statuses;
	}

	/**
	 * Gets the current step definition. For a lazy step this is the skeleton
	 * until its implementation has loaded, then the merged definition (WIZ-013).
	 */
	get currentStep(): WizardStepDefinition<T> {
		return this.resolvedStep(this.state.currentStepId);
	}

	/**
	 * Gets the current state snapshot.
	 *
	 * Reading it computes `progress`, and for `progress.isLastStep` the wizard
	 * calls the `next` transition of the current step and the `enabled` guard
	 * of the step it leads to, once for a step and the data object it holds
	 * (see `WizardProgress`). Never throws for what they do: a callback that
	 * throws, or returns a promise that rejects, is reported through `onError`
	 * a moment later, once.
	 */
	get snapshot(): WizardState<T> {
		const snapshot = {
			...this.state,
			isLoadingStep: this.loadingStep,
			progress: this.computeProgress(),
		};
		// FIX 8: shallow-freeze the snapshot and its stepStatuses to prevent
		// callers from mutating internal state. `data` is intentionally NOT
		// frozen (user data may legitimately be mutated / re-set via updateData).
		Object.freeze(snapshot.stepStatuses);
		return Object.freeze(snapshot);
	}

	/**
	 * Registers a plugin (chainable). Throws WizardConfigurationError on a
	 * duplicate name. The plugin's `onInit` fires immediately (fire-and-forget)
	 * and may run concurrently with any in-progress step lifecycle — plugins must
	 * not assume `onInit` has completed before their first hook fires.
	 */
	use(plugin: WizardPlugin<T>): this {
		this.pluginHost.add(plugin);
		this.pluginHost.dispatchInitOne(plugin, this.readonlyFacade);
		return this;
	}

	/**
	 * Removes a plugin by name, invoking its destroy() first. No-op if absent.
	 */
	async removePlugin(name: string): Promise<void> {
		await this.pluginHost.remove(name);
	}

	/**
	 * Destroys the machine. Terminal, and effective from the call on (before
	 * the returned promise settles): the session ends, so whatever was in
	 * flight stops at its next step, and every plugin's destroy() runs in
	 * REVERSE registration order. Safe to call multiple times.
	 *
	 * After `destroy()`:
	 *
	 * - **operations in flight** (a navigation, a `submit()`, a `validate()`,
	 *   a `cancel()`, the entry of the first step) stop where they are waiting:
	 *   no further hook, no `onComplete`, no event, no `onError`, no state
	 *   change. Their promises resolve. A request a hook has already sent is
	 *   not taken back: the wizard stops itself, not the network;
	 * - **`goNext` / `goPrevious` / `goBack` / `goTo` / `goToStep` / `submit` /
	 *   `cancel`**, the commands, reject with `WizardDestroyedError`: the
	 *   caller is told that what it asked for was not done. No validator, hook,
	 *   guard or handler runs and `onError` is not called;
	 * - **`validate` / `validateAll` / `canSubmit`**, the questions, are
	 *   answered "no" without running a validator: `validate()` resolves
	 *   `{ valid: false, errors: { general: "Validation error occurred" } }`
	 *   (the result of a superseded validation), `validateAll()` resolves
	 *   `{ valid: false, steps: [], firstInvalidStepId: null,
	 *   invalidStepIds: [] }`, `canSubmit()` resolves `false`.
	 *   **`preloadStep()`** resolves without loading;
	 * - **`updateData` / `updateField` / `setData` / `reset` / `restore` /
	 *   `setStepStatus` / `clearHistory`** do nothing and do not throw (an
	 *   `updateData` updater is not called). `watchField` still returns an
	 *   unsubscribe function; the watcher is never called;
	 * - **reads** keep answering with the state the wizard was destroyed in:
	 *   `snapshot`, `currentStep`, `serialize()`, `getStepStatus()`, `visited`,
	 *   `history`, `getNextStepId()`, `getPreviousStepId()`,
	 *   `getAvailableSteps()`, `canNavigateToStep()`. `isBusy` is `false`. (A
	 *   read may evaluate a guard or a transition resolver of the definition,
	 *   as it does on a live machine: those are pure by contract);
	 * - `use()` throws `WizardConfigurationError`, as before.
	 */
	async destroy(): Promise<void> {
		if (!this.isDestroyed) {
			// End the session before the plugins are torn down: a plugin's
			// destroy() that calls back finds a machine that is already inert.
			this.supersedeOperations();
		}
		await this.pluginHost.destroyAll();
	}

	/**
	 * Gets the list of visited steps
	 */
	get visited(): StepId[] {
		return Array.from(this.visitedSteps);
	}

	/**
	 * Gets the navigation history (ordered list of steps visited)
	 */
	get history(): StepId[] {
		return [...this.stepHistory];
	}

	/**
	 * True while a navigation, a `submit()` or a `cancel()` owns the wizard:
	 * another navigation or submit is refused with reason `"busy"` until it has
	 * ended. `reset()`, `cancel()`, `restore()` and `destroy()` free the wizard
	 * at once (the operation they supersede no longer counts), and `cancel()`
	 * then holds it itself until its handlers have answered.
	 */
	get isBusy(): boolean {
		return this.activeOperation !== undefined;
	}

	/**
	 * Whether the machine has been destroyed. Terminal: see `destroy()` for
	 * what a destroyed machine still does (it answers reads) and what it
	 * refuses (everything else).
	 */
	get isDestroyed(): boolean {
		return this.pluginHost.isDestroyed;
	}

	/**
	 * Serializes the current wizard runtime state into a plain object.
	 */
	serialize(): WizardSerializedState<T> {
		const snapshot = this.snapshot;
		return {
			version: SERIALIZED_STATE_VERSION,
			currentStepId: snapshot.currentStepId,
			data: this.cloneData(snapshot.data),
			isValid: snapshot.isValid,
			isCompleted: snapshot.isCompleted,
			validationErrors: snapshot.validationErrors
				? { ...snapshot.validationErrors }
				: undefined,
			stepStatuses: { ...snapshot.stepStatuses },
			visitedSteps: this.visited,
			history: this.history,
		};
	}

	/**
	 * Restores a previously serialized wizard runtime state.
	 *
	 * Like `reset()`, a successful restore SUPERSEDES any in-flight async work:
	 * it bumps the abort generation, so a pending transition (e.g. `goNext()`
	 * awaiting `onLeave`), a pending `validate()`, and the constructor's /
	 * `reset()`'s pending initial-step `onEnter` resume as silent no-ops instead
	 * of committing over (or emitting against) the restored state. An invalid
	 * payload throws `WizardRestoreError` BEFORE the bump, leaving in-flight work
	 * untouched.
	 *
	 * The wizard is free at once (`isBusy` is `false`): the lock of the
	 * superseded operation is dropped with it, and so is a pending `cancel()`,
	 * which then neither runs its remaining handler nor resets. A late error
	 * of superseded work is not reported.
	 *
	 * Does nothing on a destroyed machine (an invalid payload does not throw
	 * there either).
	 */
	restore(serializedState: WizardSerializedState<T>): void {
		if (this.isDestroyed) {
			return;
		}
		this.assertRestorableState(serializedState);

		// Supersede in-flight transitions / initial-step entry (mirrors reset())
		// and drop their lock.
		this.supersedeOperations();

		// WIZ-013: loads of the superseded generation no longer drive the flag.
		this.loadingStep = false;
		// The statuses of the restored state are its own: an "error" among them
		// is no mark of a validateAll() of this session.
		this.errorMarks.clear();
		this.stepHistory = [...serializedState.history];
		this.visitedSteps = new Set([
			...serializedState.visitedSteps,
			serializedState.currentStepId,
		]);

		this.state = {
			currentStepId: serializedState.currentStepId,
			data: this.cloneData(serializedState.data),
			isValid: serializedState.isValid,
			isCompleted: serializedState.isCompleted,
			// FIX 6: a restored state sitting on the initial step is not canGoBack,
			// matching the first-step definition used elsewhere in the machine.
			canGoBack:
				serializedState.currentStepId !== this.definition.initialStepId &&
				this.stepHistory.length > 1,
			validationErrors: serializedState.validationErrors
				? { ...serializedState.validationErrors }
				: undefined,
			stepStatuses: this.normalizeRestoredStepStatuses(serializedState),
		};

		this.notifyStateChange();

		// FIX 11: re-validate the restored current step so a stale isValid:true on
		// actually-invalid data is corrected (fire-and-forget; emits onStateChange).
		// FIX M-b: validate() calls checkAborted() outside its try, so an aborted
		// signal makes it return a rejected promise; without a `.catch` this
		// fire-and-forget call would surface as an unhandled rejection.
		void this.validate().catch(() => {});
	}

	/**
	 * Updates wizard data.
	 *
	 * The updater may return a new object or mutate `data` in place and return
	 * the same reference. In the latter case the machine commits a SHALLOW COPY,
	 * so the committed `state.data` always has a new reference whenever the
	 * updater ran — reference-based subscribers (e.g. `newState.data !==
	 * oldState.data`) always observe the change.
	 */
	updateData(updater: (data: T) => T): void {
		if (this.isDestroyed) {
			return;
		}
		// WIZ-010: shallow-copy the current top-level keys BEFORE running the
		// updater. This survives an in-place-mutating updater (which would leave
		// prevRef === newData) so the shallow diff is still correct.
		const prevRef = this.state.data;
		const prevSnapshot = { ...prevRef };
		const returned = updater(prevRef);
		// In-place updater: commit a fresh reference so identity-based change
		// detection downstream still fires.
		const newData = returned === prevRef ? { ...returned } : returned;
		const newStatuses = this.recalculateSkippedStatuses();
		const changedFields = this.diffChangedFields(prevSnapshot, newData);
		this.markDataChanged(changedFields);
		this.state = {
			...this.state,
			data: newData,
			stepStatuses: newStatuses,
		};
		this.notifyStateChange();
		this.emitDataChange(prevSnapshot, newData, changedFields);
	}

	/**
	 * Updates a single top-level field. If the new value is Object.is-equal to the
	 * current value this is a NO-OP: no state write, no onStateChange, no
	 * onDataChange/watchers/plugin hook. Otherwise commits the change and fires
	 * onDataChange (and watchers / plugin onDataChange) with changedFields = [field].
	 * WIZ-010.
	 */
	updateField<K extends keyof T>(field: K, value: T[K]): void {
		if (this.isDestroyed) {
			return;
		}
		const prev = this.state.data;
		if (Object.is(prev[field], value)) {
			return; // no-op: identical value
		}
		const prevSnapshot = { ...prev };
		const nextData = { ...prev, [field]: value };
		const newStatuses = this.recalculateSkippedStatuses();
		this.markDataChanged([field]);
		this.state = {
			...this.state,
			data: nextData,
			stepStatuses: newStatuses,
		};
		this.notifyStateChange();
		this.emitDataChange(prevSnapshot, nextData, [field]);
	}

	/**
	 * Sets wizard data directly
	 */
	setData(data: T): void {
		if (this.isDestroyed) {
			return;
		}
		const prevSnapshot = { ...this.state.data };
		const newStatuses = this.recalculateSkippedStatuses();
		// FIX M-d: clone the caller's input (matching the constructor/reset/
		// serialize contract) so a later external mutation of `data` cannot
		// silently mutate `state.data` while bypassing notifyStateChange.
		// `updateData`'s updater-return is a separate in/out contract: it is NOT
		// deep-cloned, but an in-place updater that returns the same reference is
		// committed as a shallow copy so the committed data always gets a new
		// reference (see updateData).
		const cloned = this.cloneData(data);
		const changedFields = this.diffChangedFields(prevSnapshot, cloned);
		this.markDataChanged(changedFields);
		this.state = {
			...this.state,
			data: cloned,
			stepStatuses: newStatuses,
		};
		this.notifyStateChange();
		this.emitDataChange(prevSnapshot, cloned, changedFields);
	}

	/**
	 * Subscribes to changes of a single top-level field. The callback fires only
	 * when that field's value changes (Object.is) via updateField / updateData /
	 * setData — NOT on reset(), restore(), or navigation. Returns an unsubscribe
	 * function. A throwing callback is isolated: it is routed to onError (phase
	 * "data") and does not prevent other watchers/plugins or corrupt the update.
	 */
	watchField<K extends keyof T>(
		field: K,
		callback: (newValue: T[K], oldValue: T[K]) => void,
	): () => void {
		let set = this.fieldWatchers.get(field);
		if (!set) {
			set = new Set();
			this.fieldWatchers.set(field, set);
		}
		const cb = callback as (n: T[keyof T], o: T[keyof T]) => void;
		set.add(cb);
		return () => {
			const s = this.fieldWatchers.get(field);
			if (!s) return;
			s.delete(cb);
			if (s.size === 0) this.fieldWatchers.delete(field);
		};
	}

	/**
	 * Records a write for the operations in flight (see `dataRevision`).
	 * Called before the write is announced, so whatever a listener starts in
	 * response already works on the new revision. A write that changes no
	 * top-level field is not a change: it reaches no `onDataChange` either.
	 */
	private markDataChanged(changedFields: readonly unknown[]): void {
		if (changedFields.length > 0) {
			this.dataRevision++;
		}
	}

	/** Shallow diff of top-level keys (Object.is). Returns changed keys. */
	private diffChangedFields(prev: T, next: T): (keyof T)[] {
		const keys = new Set<keyof T>([
			...(Object.keys(prev) as (keyof T)[]),
			...(Object.keys(next) as (keyof T)[]),
		]);
		const changed: (keyof T)[] = [];
		for (const key of keys) {
			if (!Object.is(prev[key], next[key])) changed.push(key);
		}
		return changed;
	}

	/**
	 * WIZ-010: notifies data-change subscribers AFTER the state has been committed
	 * and onStateChange has fired. No-op when nothing changed. All three subscriber
	 * kinds are ISOLATED: a throw is routed to onError (phase "data") and never
	 * prevents the others or corrupts the update.
	 * Order: (1) events.onDataChange, (2) field watchers, (3) plugin onDataChange.
	 */
	private emitDataChange(prev: T, next: T, changedFields: (keyof T)[]): void {
		if (changedFields.length === 0) return;

		// (1) machine-level config callback — isolated for the new event.
		if (this.events.onDataChange) {
			try {
				this.events.onDataChange(prev, next, changedFields);
			} catch (err) {
				this.handleError(err, "data");
			}
		}

		// (2) field watchers — isolated per callback; snapshot the set so a
		// callback that unsubscribes mid-iteration does not disturb the loop.
		for (const field of changedFields) {
			const set = this.fieldWatchers.get(field);
			if (!set) continue;
			for (const cb of [...set]) {
				try {
					cb(next[field], prev[field]);
				} catch (err) {
					this.handleError(err, "data");
				}
			}
		}

		// (3) plugin hook — isolated inside the host, fire-and-forget (like
		// dispatchComplete/dispatchReset).
		void this.pluginHost.dispatchDataChange(
			prev as never,
			next as never,
			changedFields as never,
		);
	}

	/**
	 * Validates the current step and writes the verdict into the state
	 * (`isValid`, `validationErrors`; a passing validation also clears an
	 * `"error"` status of the step: it becomes `"active"`, or, when the mark
	 * was put by `validateAll({ updateStatuses: true })`, the status that mark
	 * replaced). Resolves the verdict; it does not reject for an invalid step.
	 *
	 * **A validator that throws** is a failed validation: the exception goes
	 * to `onError` (phase `"validation"`), and the call resolves, and writes,
	 * `{ valid: false, errors: { general: "Validation error occurred" } }`.
	 *
	 * **Which answer is written.** The validation state belongs to the latest
	 * validation of the step the wizard is on. `validate()` takes no lock, so
	 * its validator may answer when that is no longer this call:
	 *
	 * - a newer validation of the step was started meanwhile (another
	 *   `validate()`, or the validation of a navigation or a `submit()`), or
	 *   the wizard moved to another step: the call resolves what its validator
	 *   answered, and nothing is written and no `onValidation` fires. An
	 *   exception is still reported;
	 * - `reset()`, `cancel()`, `restore()` or `destroy()` superseded it: the
	 *   call resolves `{ valid: false, errors: { general: "Validation error
	 *   occurred" } }`, whatever its validator answers (a caller that goes on
	 *   after `(await validate()).valid` must not go on with a wizard that was
	 *   reset), nothing is written and nothing is reported.
	 *
	 * The verdict follows the validation, not the data: an answer about a
	 * value that was changed while the validator worked is written like any
	 * other, and stays until something validates again.
	 *
	 * A lazy current step (WIZ-013) is loaded first; a failed load is reported
	 * (phase `"load"`) and resolves, and writes,
	 * `{ valid: false, errors: { general: "Failed to load step" } }`. If the
	 * user moves to another step while that load is pending, the step they
	 * left is not validated: the result is the validation of the NEW current
	 * step.
	 *
	 * Like every public method, the abort signal is checked only on entry: an
	 * abort while this call is in flight (e.g. during the load) does not
	 * reject it.
	 *
	 * On a destroyed machine the validator does not run and nothing is written:
	 * the call resolves the same result as a validation that was superseded.
	 */
	validate(): Promise<ValidationResult> {
		if (this.isDestroyed) {
			return Promise.resolve(validationUnavailable());
		}
		// Not `async`: an aborted signal still surfaces as a rejected promise,
		// without adding a microtask to the non-aborted path.
		try {
			this.checkAborted();
		} catch (error) {
			return Promise.reject(error);
		}
		return this.runValidation();
	}

	/**
	 * Body of `validate()` without the abort check, so a re-target after a
	 * drift during the load and the internal callers (goNext/goTo/submit,
	 * which check the signal on their own entry) never re-check it mid-flight.
	 *
	 * Each call is one **run** with a number of its own (`validationRun`), and
	 * everything it has to remember is local to it or, for the validation of
	 * an operation, kept on that operation (`op.validation`): no state is
	 * shared between two validations in flight.
	 *
	 * What a run does with its answer:
	 *
	 * - superseded (reset / cancel / restore / destroy): nothing is written or
	 *   reported, and the documented result is returned;
	 * - a standalone `validate()` writes only while it is still the latest run
	 *   (no newer validation started, no move committed);
	 * - the validation of an operation (`op`) writes only while the data is
	 *   what its validator was given. The operation holds the lock, so the
	 *   step cannot have changed, and the verdict it is about to act on (move
	 *   or refuse) is what the state must show, also when a `validate()`
	 *   started after it. When the data changed, the caller drops the
	 *   operation (`droppedAs`) and the state keeps what it had.
	 *
	 * A validator that throws is reported here, once, in both cases (unless
	 * superseded), and yields the failed verdict.
	 */
	private async runValidation(op?: Operation): Promise<ValidationResult> {
		const run = ++this.validationRun;
		// FIX F6: capture the generation so a reset()/cancel() during the awaited
		// validator supersedes this validation (mirrors isSuperseded).
		const gen = this.generation;
		// WIZ-013: load a lazy current step before validating it. A failure is
		// reported once (phase "load") and yields an invalid result.
		// Superseded (reset/cancel/restore or destroy during the load) → the
		// generic superseded result, no write or report. If the user moved to
		// another step during the load, the step they left is neither validated
		// nor reported; the NEW current step is validated instead.
		const currentStepId = this.state.currentStepId;
		const superseded = () => this.generation !== gen || this.isDestroyed;
		// Validating the step counts as using it: a pending initial-step entry
		// is replayed before the validator runs.
		const prep = this.prepareSteps(
			[currentStepId],
			[],
			() => superseded() || this.state.currentStepId !== currentStepId,
			true,
		);
		let result: ValidationResult | undefined;
		if (isPromiseLike(prep)) {
			const prepared = await prep;
			if (prepared.status === "stale") {
				if (!superseded()) {
					return this.runValidation(op);
				}
				return validationUnavailable();
			}
			if (prepared.status === "failed") {
				// Reported by prepareSteps.
				result = { valid: false, errors: { general: "Failed to load step" } };
			}
		}

		// From here on the answer is about this data. A dependent field that an
		// `onDataChange` listener wrote in response to an earlier write is part
		// of it: listeners run synchronously inside the write.
		const dataRevision = this.dataRevision;
		if (op) {
			op.validation = { dataRevision, reported: result !== undefined };
		}
		if (!result) {
			try {
				const validator = this.currentStep.validate || alwaysValid;
				result = await validator(this.state.data, this.context);
			} catch (error) {
				// FIX F6: if superseded, do not report or write against stale state.
				if (superseded()) {
					return validationUnavailable();
				}
				// A validator that THREW is a genuine validation failure: report it
				// once here (phase "validation") and say so to the operation, so
				// that its refusal does not report the same failure again.
				this.handleError(error, "validation");
				if (op?.validation) {
					op.validation.reported = true;
				}
				result = validationUnavailable();
			}
		}

		// FIX F6 / FINDING-25: a reset()/cancel()/restore()/destroy() during the
		// awaited validator supersedes this validation. Whatever the validator
		// answered, the caller is told that there is no verdict.
		if (superseded()) {
			return validationUnavailable();
		}
		const isCurrent = op
			? this.dataRevision === dataRevision
			: this.validationRun === run;
		if (!isCurrent) {
			return result;
		}

		// A passing validation clears a stale "error" status on the current
		// step: one set by a failed goNext/goTo/submit becomes "active", a mark
		// of validateAll({ updateStatuses: true }) gives way to the status it
		// replaced (a step the user is back on may have been "completed").
		// Folded into the SAME state write so validate() still emits exactly
		// one onStateChange.
		const currentId = this.state.currentStepId;
		const clearError =
			result.valid && this.state.stepStatuses[currentId] === "error";
		this.state = {
			...this.state,
			isValid: result.valid,
			validationErrors: result.errors,
			stepStatuses: clearError
				? {
						...this.state.stepStatuses,
						[currentId]: this.errorMarks.get(currentId) ?? "active",
					}
				: this.state.stepStatuses,
		};

		try {
			this.events.onValidation?.(result);
		} catch (error) {
			// A listener that throws must not turn a verdict into a failure, nor
			// keep the state change from being announced.
			this.handleError(error, "validation");
		}
		this.notifyStateChange();

		return result;
	}

	/**
	 * What an operation does with the verdict of its own validation, right
	 * after `await this.runValidation(op)`:
	 *
	 * - an outcome: the operation is over (superseded, or outdated because the
	 *   data changed while the validator worked) and returns it;
	 * - `undefined`: the step is valid, go on;
	 * - throws `WizardValidationError`: the step is invalid. It is marked
	 *   `"error"`, the mark is announced, and the refusal is reported once
	 *   (not again when the validator's own exception was reported).
	 */
	private settleValidation(
		op: Operation,
		result: ValidationResult,
	): OperationOutcome | undefined {
		// A reset()/cancel()/restore() during the awaited validator supersedes
		// the operation: currentStep is no longer the step that was validated.
		const dropped = this.droppedAs(op);
		if (dropped) {
			return dropped;
		}
		if (result.valid) {
			return undefined;
		}
		this.setStepStatusInternal(this.state.currentStepId, "error");
		// FIX F1: broadcast the errored step. setStepStatusInternal does not
		// emit, and this branch runs on the validation gate BEFORE any
		// navigateToStep, so without this emit subscribers never observe the
		// "error" status. This write is non-navigational (pre-navigation) and
		// therefore outside the veto invariant.
		this.notifyStateChange();
		const err = new WizardValidationError(result.errors || {});
		// Report the validation failure exactly once, with phase "validation"
		// (unless the validator threw and that was reported). runOperation
		// skips WizardValidationError so it is not reported again.
		if (!op.validation?.reported) {
			this.handleError(err, "validation");
		}
		throw err;
	}

	/**
	 * Validates every ENABLED step's validator without navigating (dry-run).
	 * Steps without a `validate` are considered valid. Steps whose `enabled`
	 * guard resolves to false are skipped entirely (not included in the summary).
	 *
	 * By default this does NOT mutate stepStatuses, isValid, or validationErrors,
	 * does NOT fire onValidation/onStateChange, and is FULLY ISOLATED from plugins
	 * (no plugin hook — including onError — is dispatched).
	 *
	 * With `updateStatuses: true` the `"error"` marks follow the run, in a
	 * single state write that emits exactly one onStateChange (no write and no
	 * emit when there is nothing to mark and nothing to take off):
	 *
	 * - every invalid step is marked `"error"`;
	 * - a mark that an earlier `validateAll({ updateStatuses: true })` put on a
	 *   step is **taken off** when this run finds the step valid, or does not
	 *   validate it because its `enabled` guard now says no. The step gets
	 *   back the status the mark replaced: `"completed"` for a step that had
	 *   been completed (the progress returns with it), `"visited"`,
	 *   `"pristine"` for a step nobody has been on, `"active"` for the current
	 *   step. Where this run knows better it says so, as a navigation would: a
	 *   step that is disabled now becomes `"skipped"` (never the current
	 *   step), and a step that was `"skipped"` under the mark and is enabled
	 *   now becomes `"pristine"`;
	 * - only its own marks: an `"error"` that a refused `goNext()` / `goTo()` /
	 *   `submit()` or `setStepStatus()` put (or renewed) on a step stays, and
	 *   so does one that came with a `restore()`d state. A mark stops being its
	 *   own as soon as anything else writes the status of the step (entering
	 *   or leaving it, a guard refresh, `validate()`, `setStepStatus()`), and
	 *   on `reset()`, `restore()` and `clearHistory()`.
	 *
	 * `isValid` and `validationErrors` are never written, with or without the
	 * option.
	 *
	 * Lazy steps (WIZ-013) are loaded in the background (no `isLoadingStep`,
	 * no `onError`); a failed load marks that step invalid with `errors._error`.
	 * Without a status write it emits one onStateChange only when it loaded the
	 * current step (so bindings pick up the new `currentStep` definition); with
	 * a status write, that write's single emission covers it.
	 *
	 * On a destroyed machine no validator runs and the call resolves a summary
	 * that says so: `{ valid: false, steps: [], firstInvalidStepId: null,
	 * invalidStepIds: [] }`.
	 */
	async validateAll(options?: {
		updateStatuses?: boolean;
	}): Promise<ValidationSummary> {
		if (this.isDestroyed) {
			return {
				valid: false,
				steps: [],
				firstInvalidStepId: null,
				invalidStepIds: [],
			};
		}
		this.checkAborted();
		const { updateStatuses = false } = options ?? {};
		// A reset()/cancel()/restore() or destroy() during any await below
		// supersedes the optional status write (the summary is still returned).
		const gen = this.generation;

		const steps: StepValidationSummary[] = [];
		const invalidStepIds: StepId[] = [];
		// The steps this run validated, and so found enabled.
		const validatedIds = new Set<StepId>();
		const toErrorResult = (error: unknown): ValidationResult => ({
			valid: false,
			errors: {
				_error: error instanceof Error ? error.message : String(error),
			},
		});

		const entries = Object.entries(this.definition.steps);
		// WIZ-013: with unloaded lazy steps, evaluate all guards first, load the
		// enabled lazy steps in parallel, then validate in insertion order.
		// Without them the original per-step guard → validator order is kept.
		const hasUnloaded = entries.some(
			([stepId, step]) => this.needsLoad(stepId) && step.enabled !== false,
		);
		const loadErrors = new Map<StepId, ValidationResult>();
		let loadedCurrentStepId: StepId | undefined;
		let enabledIds: Set<StepId> | undefined;
		if (hasUnloaded) {
			enabledIds = new Set();
			for (const [stepId, step] of entries) {
				if (await evaluateGuard(step.enabled, this.state.data, this.context)) {
					enabledIds.add(stepId);
				}
			}
			const toLoad = [...enabledIds].filter((id) => this.needsLoad(id));
			if (toLoad.length > 0) {
				// Background loads: no isLoadingStep flip, no onError (validateAll is
				// fully isolated from plugins).
				const settled = await Promise.allSettled(
					toLoad.map((id) => this.loadStep(id)),
				);
				for (const [index, result] of settled.entries()) {
					if (result.status === "rejected") {
						loadErrors.set(toLoad[index], toErrorResult(result.reason));
					} else if (toLoad[index] === this.state.currentStepId) {
						loadedCurrentStepId = toLoad[index];
					}
				}
			}
		}

		// Insertion order == canonical order (matches computeProgress / Progress API).
		for (const [stepId, step] of entries) {
			// Skip disabled steps (boolean false OR guard resolving to false).
			const enabled = enabledIds
				? enabledIds.has(stepId)
				: await evaluateGuard(step.enabled, this.state.data, this.context);
			if (!enabled) {
				continue;
			}

			let result = loadErrors.get(stepId);
			if (!result) {
				const validator = this.resolvedStep(stepId).validate || alwaysValid;
				try {
					result = await validator(this.state.data, this.context);
				} catch (error) {
					// A thrown validator is caught here and marked invalid with the
					// sentinel `_error` field. Do NOT call handleError / dispatch to
					// plugins — validateAll is fully isolated from the plugin system.
					result = toErrorResult(error);
				}
			}

			steps.push({ stepId, valid: result.valid, errors: result.errors });
			validatedIds.add(stepId);
			if (!result.valid) {
				invalidStepIds.push(stepId);
			}
		}

		// Optionally bring the "error" marks in line with this run, in a SINGLE
		// state write: every invalid step is marked, and a mark an earlier run
		// put on a step that this run found valid, or did not validate because
		// its guard says no, is taken off again.
		const superseded = this.generation !== gen || this.isDestroyed;
		const cleared =
			updateStatuses && !superseded
				? this.clearedErrorMarks(validatedIds, invalidStepIds)
				: undefined;
		if (
			updateStatuses &&
			!superseded &&
			(invalidStepIds.length > 0 || cleared !== undefined)
		) {
			const nextStatuses = { ...this.state.stepStatuses, ...cleared };
			for (const id of invalidStepIds) {
				if (nextStatuses[id] !== "error") {
					// Remembered with the mark, to be given back by the run that
					// takes it off.
					this.errorMarks.set(id, nextStatuses[id]);
					nextStatuses[id] = "error";
				}
			}
			this.state = { ...this.state, stepStatuses: nextStatuses };
			this.notifyStateChange(); // exactly one emit
		} else if (
			loadedCurrentStepId !== undefined &&
			this.generation === gen &&
			this.shouldNotifyBackgroundLoad(loadedCurrentStepId)
		) {
			// WIZ-013: the current step's definition was replaced by the load.
			this.notifyStateChange();
		}

		return {
			valid: invalidStepIds.length === 0,
			steps,
			firstInvalidStepId: invalidStepIds[0] ?? null,
			invalidStepIds,
		};
	}

	/**
	 * The marks of earlier `validateAll({ updateStatuses: true })` runs that
	 * the run described by `validatedIds` / `invalidStepIds` takes off, each
	 * with the status the step gets back; `undefined` when there is none.
	 *
	 * A mark is taken off when the step was found valid, or was not validated
	 * because its `enabled` guard says no. The step gets the status it would
	 * have had without the mark:
	 *
	 * - the status the mark replaced (`"completed"`, `"visited"`,
	 *   `"pristine"`, `"active"` for the current step, ...);
	 * - except that this run knows what the guard of the step says now, and
	 *   applies it the way a navigation would: a step that is disabled is
	 *   `"skipped"` (never the current step), and a step whose mark replaced
	 *   `"skipped"` and that is enabled is `"pristine"`.
	 *
	 * Only marks that are still this method's own are in `errorMarks`.
	 */
	private clearedErrorMarks(
		validatedIds: ReadonlySet<StepId>,
		invalidStepIds: readonly StepId[],
	): Record<StepId, StepStatus> | undefined {
		let cleared: Record<StepId, StepStatus> | undefined;
		for (const [stepId, underneath] of this.errorMarks) {
			if (invalidStepIds.includes(stepId)) {
				continue;
			}
			let status = underneath;
			if (stepId !== this.state.currentStepId) {
				if (!validatedIds.has(stepId)) {
					status = "skipped";
				} else if (underneath === "skipped") {
					status = "pristine";
				}
			}
			cleared ??= {};
			cleared[stepId] = status;
		}
		return cleared;
	}

	/**
	 * Checks if the wizard can be submitted (validates and checks if last step).
	 *
	 * A lazy current step (WIZ-013) is loaded in the background first — like
	 * `preloadStep()`: no `isLoadingStep` flip and no `onError`. A failed load
	 * resolves to `false` (unreported); the next call retries. Validating the
	 * step counts as using it, so a pending initial-step entry is replayed.
	 *
	 * Resolves `false` on a destroyed machine, without validating.
	 */
	async canSubmit(): Promise<boolean> {
		if (this.isDestroyed || this.state.isCompleted) {
			return false;
		}
		const currentStepId = this.state.currentStepId;
		if (this.needsLoad(currentStepId)) {
			try {
				await this.loadStep(currentStepId);
			} catch {
				return false;
			}
			if (this.isDestroyed) {
				return false;
			}
		}
		const validation = await this.validate();
		const nextStep = await this.resolveNextStep();
		return validation.valid && !nextStep;
	}

	/**
	 * Gets the resolved next step ID (public accessor): the step `goNext()`
	 * would go to, or `null` when the way forward ends on the current step.
	 *
	 * Asks the `next` transition and the guards on the way anew on every call
	 * and waits for them, so the answer is as fresh as a navigation's. (What
	 * `snapshot.progress.isLastStep` finds out without waiting is kept per
	 * step and data; this is not.) Rejects with what a transition or a guard
	 * threw; nothing is reported through `onError`.
	 */
	async getNextStepId(): Promise<StepId | null> {
		return this.resolveNextStep();
	}

	/**
	 * Gets the step `goPrevious()` would navigate to (public accessor).
	 *
	 * History-first, exactly like `goPrevious()`: when the navigation history
	 * holds more than one entry, returns the nearest earlier history entry whose
	 * `enabled` guard currently evaluates to true, or `null` when none of them is
	 * enabled. Only when the history holds just the current step does it fall
	 * back to resolving the step's `previous` transition.
	 */
	async getPreviousStepId(): Promise<StepId | null> {
		if (this.stepHistory.length > 1) {
			const target = await this.resolveHistoryPreviousTarget();
			return target ? target.stepId : null;
		}
		return this.resolvePreviousStep();
	}

	/**
	 * Submits current step.
	 *
	 * Reject-when-busy contract (FIX F5): `submit()` acquires the same busy lock
	 * as the navigation methods. A `submit()`, a navigation or a `cancel()`
	 * already in flight causes a concurrent `submit()` to reject with a
	 * `WizardNavigationError` (reason `"busy"`) — this prevents a double-click or
	 * a `submit()`/`goNext()` race from invoking `onSubmit` twice. `isBusy` is
	 * `true` for the duration.
	 *
	 * A `reset()` / `cancel()` / `restore()` while it waits supersedes it: it
	 * stops at its next step and resolves, and an error its request raises
	 * later is not reported. On a destroyed machine it rejects with
	 * `WizardDestroyedError`.
	 *
	 * **Data that changes while it works.** The submit is decided on the data
	 * its validator was given. A change of the data (`updateField` /
	 * `updateData` / `setData` that changes a field) after the validator was
	 * called and before the wizard is completed drops the submit at its next
	 * step, see {@link WizardMachine.goNext}: `onSubmit` and `onComplete` are
	 * never handed data that was not validated, and a change during
	 * `onComplete` leaves the wizard not completed. The promise resolves.
	 *
	 * Errors other than a validation failure and a reported load failure are
	 * reported with phase `"submit"`.
	 */
	async submit(): Promise<void> {
		await this.runOperation("submit", async (op) => {
			if (this.state.isCompleted) {
				throw new WizardNavigationError("Wizard is already completed");
			}

			// WIZ-013: a load failure is not a validation failure — load first.
			// prepareSteps is synchronous when nothing needs loading (no await).
			const prep = this.prepareSteps(
				[this.state.currentStepId],
				[],
				() => this.isSuperseded(op),
				false,
			);
			if (isPromiseLike(prep)) {
				const prepared = await prep;
				if (prepared.status === "stale") {
					return "superseded";
				}
				if (prepared.status === "failed") {
					throw prepared.error;
				}
			}

			// Validate before submit. A reset()/cancel()/restore() during the
			// awaited validator supersedes this submit, a data change makes it
			// outdated: either way nothing more runs. An invalid step is marked
			// and refused (settleValidation).
			const stopped = this.settleValidation(op, await this.runValidation(op));
			if (stopped) {
				return stopped;
			}

			// WIZ-013: re-read after the load so a lazy step's loaded onSubmit runs.
			const step = this.currentStep;
			// Execute step's submit handler
			if (step.onSubmit) {
				await this.runLifecycleHook(step, "onSubmit", () => this.isDropped(op));
				// FIX F5: a reset()/cancel() during onSubmit supersedes this submit;
				// a data change during it leaves nothing validated to go on with.
				const dropped = this.droppedAs(op);
				if (dropped) {
					return dropped;
				}
				this.events.onSubmit?.(step.id, this.state.data);
			}

			// Check if this is the last step
			const nextStepId = await this.resolveNextStep();
			// FIX F5: the same after resolveNextStep, which may have awaited.
			const dropped = this.droppedAs(op);
			if (dropped) {
				return dropped;
			}
			if (!nextStepId) {
				return this.complete(op);
			}
			return "done";
		});
	}

	/**
	 * Goes to the next step: validates the current step, runs its `onSubmit`,
	 * resolves the next step, asks the plugins (`beforeTransition`), runs
	 * `onLeave`, commits the move and enters the target. Without a next step
	 * it completes the wizard (`onComplete`). Rejects with
	 * `WizardValidationError` when the step is invalid; the step is then marked
	 * `"error"` and `isValid` / `validationErrors` hold the verdict, also when
	 * the validator threw (`{ general: "Validation error occurred" }`).
	 *
	 * **Data that changes while it works.** The move is decided on the data
	 * the validator was given. When the data changes (an `updateField` /
	 * `updateData` / `setData` that changes at least one top-level field, the
	 * changes `onDataChange` reports) after the validator was called and
	 * before the step has been left or the wizard completed, the move is
	 * **dropped** at its next step:
	 *
	 * - nothing further runs: no `onSubmit`, no further `beforeTransition`, no
	 *   `onLeave`, no `onComplete`, and none of their events. No user code is
	 *   handed data that this call did not validate;
	 * - the wizard stays on its step, with the status and the validation state
	 *   it had; a verdict about data that is gone is not written, and an
	 *   invalid one does not mark the step. An exception of the validator is
	 *   still reported;
	 * - the promise **resolves**, as for a move that a `reset()` superseded,
	 *   and `onError` hears nothing. The wizard is free at once;
	 * - what had run by then has run (the validator, `onSubmit`, a plugin that
	 *   said yes, `onLeave`), and runs again when the call is made again. The
	 *   machine does not retry on its own.
	 *
	 * A write of the data from inside one of those hooks counts like any
	 * other. A write made by an `onDataChange` listener in response to an
	 * earlier write (a dependent field) happens inside that write, so it is
	 * over before a validator that is called afterwards sees the data. Once
	 * the step has been left (during the `onEnter` of the target) a change is
	 * one of the new step and drops nothing. An application that does not want
	 * a keystroke to cost the user the click disables its inputs while the
	 * navigation is pending.
	 */
	async goNext(): Promise<void> {
		await this.runOperation("navigation", async (op) => {
			if (this.state.isCompleted) {
				throw new WizardNavigationError("Wizard is already completed");
			}

			// WIZ-013: a load failure is not a validation failure — load first.
			// prepareSteps is synchronous when nothing needs loading (no await).
			const prep = this.prepareSteps(
				[this.state.currentStepId],
				[],
				() => this.isSuperseded(op),
				false,
			);
			if (isPromiseLike(prep)) {
				const prepared = await prep;
				if (prepared.status === "stale") {
					return "superseded";
				}
				if (prepared.status === "failed") {
					throw prepared.error;
				}
			}

			// Validate current step: superseded or outdated → stop; invalid →
			// marked and refused (settleValidation).
			const stopped = this.settleValidation(op, await this.runValidation(op));
			if (stopped) {
				return stopped;
			}

			// Submit current step
			// DOCUMENT (M-e): an `onSubmit` throw here is not locally caught, so it
			// bubbles to `runOperation`'s catch and is reported with the phase of a
			// navigation, `"transition"` — whereas the same throw inside `submit()`
			// is reported with phase `"submit"`. This phase-label inconsistency
			// between the two `onSubmit` call sites is a known, accepted-for-release
			// finding.
			const currentStep = this.currentStep;
			if (currentStep.onSubmit) {
				await this.runLifecycleHook(currentStep, "onSubmit", () =>
					this.isDropped(op),
				);
				// FIX 2: a reset()/cancel() during onSubmit supersedes this
				// transition; a data change during it leaves nothing validated to
				// go on with.
				const dropped = this.droppedAs(op);
				if (dropped) {
					return dropped;
				}
				this.events.onSubmit?.(currentStep.id, this.state.data);
			}

			// Resolve next step
			const nextStepId = await this.resolveNextStep();
			// FIX 2: the same after resolveNextStep, which may have awaited: the
			// resolver decided on data the wizard no longer holds.
			const dropped = this.droppedAs(op);
			if (dropped) {
				return dropped;
			}
			if (!nextStepId) {
				// No next step - we're at the end
				return this.complete(op);
			}

			// Navigate to next step
			const outcome = await this.navigateToStep(op, nextStepId, "next");
			this.debug(`Navigated to next step: ${nextStepId}`);
			return outcome;
		});
	}

	/**
	 * Goes to previous step.
	 * Uses the navigation history stack when it holds more than the current
	 * step: the target is the nearest earlier history entry whose `enabled`
	 * guard currently evaluates to true (disabled entries in between are popped
	 * too). Throws `WizardNavigationError` (reason `"disabled"`) when none of the
	 * earlier entries is enabled. Falls back to the `previous` transition
	 * resolver only when the history holds just the current step.
	 */
	async goPrevious(): Promise<void> {
		await this.runOperation("navigation", async (op) => {
			// History-first: if we have history entries beyond the current step, pop back
			if (this.stepHistory.length > 1) {
				// Compute the target without mutating the stack. navigateToStep pops
				// only after beforeTransition passes.
				const target = await this.resolveHistoryPreviousTarget();
				// A reset()/cancel()/restore() during guard evaluation supersedes this.
				if (this.isSuperseded(op)) {
					return "superseded";
				}
				if (!target) {
					throw new WizardNavigationError(
						"No previous step available",
						undefined,
						"disabled",
					);
				}

				const outcome = await this.navigateToStep(
					op,
					target.stepId,
					"previous",
					{
						pushToHistory: false,
						popHistory: target.pop,
					},
				);
				this.debug(
					`Navigated to previous step (from history): ${target.stepId}`,
				);
				return outcome;
			}

			// Fallback: use transition resolver when history is empty
			// DOCUMENT (M-f): navigateToStep is called here with the default
			// `pushToHistory: true`, so a resolver-based "previous" step is treated
			// as a forward commit onto the history stack (it grows) rather than a
			// pop — reachable only when history was cleared/restored to a single
			// entry while the step defines an explicit `previous` transition. This
			// still runs entirely inside navigateToStep after the beforeTransition
			// veto (see the veto-safety invariant), so no invariant is violated.
			// The alternative — popping — has no correct target when history has
			// only one entry, so the push-based behavior is intentionally kept.
			const previousStepId = await this.resolvePreviousStep();
			// A reset()/cancel()/restore() during the resolver supersedes this.
			if (this.isSuperseded(op)) {
				return "superseded";
			}
			if (!previousStepId) {
				throw new WizardNavigationError("No previous step available");
			}

			const outcome = await this.navigateToStep(op, previousStepId, "previous");
			this.debug(
				`Navigated to previous step (from resolver): ${previousStepId}`,
			);
			return outcome;
		});
	}

	/**
	 * Goes back a specified number of steps in history.
	 * @param steps Number of steps to go back (default: 1)
	 * @deprecated Use `goPrevious()` instead, which now uses the navigation history stack.
	 * `goBack(1)` is equivalent to `goPrevious()`. For multiple steps, call `goPrevious()` repeatedly.
	 */
	async goBack(steps = 1): Promise<void> {
		await this.runOperation("navigation", async (op) => {
			if (this.stepHistory.length - 1 < steps) {
				throw new WizardNavigationError(
					`Cannot go back ${steps} steps, only ${this.stepHistory.length - 1} steps in history`,
				);
			}

			// Compute the target without mutating the stack. navigateToStep pops
			// `steps` entries only after beforeTransition passes.
			const targetIndex = this.stepHistory.length - 1 - steps;
			const targetStepId = this.stepHistory[targetIndex];

			// Check if target step is still enabled
			const targetStep = this.definition.steps[targetStepId];
			if (!targetStep) {
				throw new WizardNavigationError(
					`Step "${targetStepId}" not found`,
					targetStepId,
					"not-found",
				);
			}

			const isEnabled = await evaluateGuard(
				targetStep.enabled,
				this.state.data,
				this.context,
			);
			// A reset()/cancel()/restore() during the awaited guard supersedes this.
			if (this.isSuperseded(op)) {
				return "superseded";
			}

			if (!isEnabled) {
				throw new WizardNavigationError(
					`Step "${targetStepId}" is no longer enabled`,
					targetStepId,
					"disabled",
				);
			}

			const outcome = await this.navigateToStep(op, targetStepId, "previous", {
				pushToHistory: false,
				popHistory: steps,
			});
			this.debug(`Went back ${steps} steps to: ${targetStepId}`);
			return outcome;
		});
	}

	/**
	 * Navigates to a specific step with options to control validation, guards, and lifecycle.
	 *
	 * Unless `skipValidation` is set, the move is decided on the data its
	 * validator was given and dropped when that data changes before the step
	 * has been left, exactly as {@link WizardMachine.goNext} describes. With
	 * `skipValidation` (and for `goPrevious()` / `goBack()`) nothing is
	 * validated, and a change of the data meanwhile drops nothing.
	 * @param stepId Target step ID
	 * @param options Navigation options
	 * @throws WizardNavigationError if step not found or disabled (when skipGuards is false)
	 * @throws WizardValidationError if current step is invalid (when skipValidation is false)
	 */
	async goTo(stepId: StepId, options?: GoToOptions): Promise<void> {
		const {
			skipValidation = false,
			skipGuards = false,
			skipLifecycle = false,
		} = options ?? {};

		await this.runOperation("navigation", async (op) => {
			if (this.state.isCompleted) {
				throw new WizardNavigationError("Wizard is already completed");
			}

			const targetStep = this.definition.steps[stepId];
			if (!targetStep) {
				throw new WizardNavigationError(
					`Step "${stepId}" not found`,
					stepId,
					"not-found",
				);
			}

			// No-op if already on the target step
			if (this.state.currentStepId === stepId) {
				return "done";
			}

			// Validate current step before leaving (unless skipped)
			if (!skipValidation) {
				// WIZ-013: a load failure is not a validation failure — load first.
				// prepareSteps is synchronous when nothing needs loading (no await).
				const prep = this.prepareSteps(
					[this.state.currentStepId],
					[],
					() => this.isSuperseded(op),
					false,
				);
				if (isPromiseLike(prep)) {
					const prepared = await prep;
					if (prepared.status === "stale") {
						return "superseded";
					}
					if (prepared.status === "failed") {
						throw prepared.error;
					}
				}
				// Superseded or outdated → stop; invalid → marked and refused.
				const stopped = this.settleValidation(op, await this.runValidation(op));
				if (stopped) {
					return stopped;
				}
			}

			// Check if target step is enabled (unless skipped)
			if (!skipGuards) {
				const isEnabled = await evaluateGuard(
					targetStep.enabled,
					this.state.data,
					this.context,
				);
				// A reset()/cancel()/restore() during the awaited guard supersedes
				// this; a data change makes a validated move outdated (and the
				// guard's answer with it).
				const dropped = this.droppedAs(op);
				if (dropped) {
					return dropped;
				}

				if (!isEnabled) {
					throw new WizardNavigationError(
						`Step "${stepId}" is not enabled`,
						stepId,
						"disabled",
					);
				}
			}

			const outcome = await this.navigateToStep(op, stepId, "goTo", {
				skipLifecycle,
			});
			this.debug(`Navigated to step: ${stepId}`);
			return outcome;
		});
	}

	/**
	 * Jumps directly to a specific step (if enabled)
	 * @deprecated Use `goTo(stepId)` instead. Will be removed in next major version.
	 * Note: goToStep skips validation (unlike goTo which validates by default).
	 */
	async goToStep(stepId: StepId): Promise<void> {
		return this.goTo(stepId, { skipValidation: true });
	}

	/**
	 * Checks if a specific step can be navigated to
	 */
	async canNavigateToStep(stepId: StepId): Promise<boolean> {
		const step = this.definition.steps[stepId];
		if (!step) {
			return false;
		}

		return evaluateGuard(step.enabled, this.state.data, this.context);
	}

	/**
	 * Gets all available steps
	 */
	async getAvailableSteps(): Promise<StepId[]> {
		const available: StepId[] = [];

		for (const [stepId, step] of Object.entries(this.definition.steps)) {
			const isEnabled = await evaluateGuard(
				step.enabled,
				this.state.data,
				this.context,
			);
			if (isEnabled) {
				available.push(stepId);
			}
		}

		return available;
	}

	/**
	 * WIZ-013: starts (or joins) loading a lazy step's implementation without
	 * navigating — e.g. on hover of the "Next" button. Never sets
	 * `isLoadingStep` and never reports through `onError`: a failure rejects
	 * the returned promise with `WizardStepLoadError` and the next attempt
	 * retries. Resolves immediately for steps without `load` or already loaded.
	 *
	 * When the loaded step is the CURRENT step, emits one `onStateChange` so
	 * bindings pick up the new `currentStep` definition (skipped when a
	 * foreground load of that step is in flight — its `isLoadingStep` flip
	 * emits instead — or after `destroy()`). On a destroyed machine it resolves
	 * without loading anything.
	 */
	async preloadStep(stepId: StepId): Promise<void> {
		if (this.isDestroyed) {
			return;
		}
		if (!this.isKnownStepId(stepId)) {
			throw new WizardNavigationError(
				`Step "${stepId}" not found`,
				stepId,
				"not-found",
			);
		}
		if (!this.needsLoad(stepId)) {
			return;
		}
		await this.loadStep(stepId);
		if (this.shouldNotifyBackgroundLoad(stepId)) {
			this.notifyStateChange();
		}
	}

	/**
	 * Resolves the next step ID (with infinite loop protection)
	 */
	private async resolveNextStep(): Promise<StepId | null> {
		return resolveStepInDirection(
			this.currentStep,
			this.definition.steps,
			this.state.data,
			this.context,
			{
				direction: "next",
				getTransition: (step) => step.next,
				getNextTransition: (step) => step.next,
			},
		);
	}

	/**
	 * Resolves the previous step ID (with infinite loop protection)
	 */
	private async resolvePreviousStep(): Promise<StepId | null> {
		return resolveStepInDirection(
			this.currentStep,
			this.definition.steps,
			this.state.data,
			this.context,
			{
				direction: "previous",
				getTransition: (step) => step.previous,
				getNextTransition: (step) => step.previous,
			},
		);
	}

	/**
	 * History-based "previous" target shared by `goPrevious()` and
	 * `getPreviousStepId()`. Walks the history from the entry just below the
	 * current step down to index 0 and returns the first entry whose `enabled`
	 * guard evaluates to true (with the current data/context), plus how many
	 * entries must be popped to land on it. Returns `null` when no earlier entry
	 * is enabled (or the history holds only the current step). Does NOT mutate
	 * the history.
	 */
	private async resolveHistoryPreviousTarget(): Promise<{
		stepId: StepId;
		pop: number;
	} | null> {
		// Snapshot so a concurrent history change cannot shift indices mid-walk.
		const history = [...this.stepHistory];
		const lastIndex = history.length - 1;
		for (let i = lastIndex - 1; i >= 0; i--) {
			const stepId = history[i];
			const step = this.definition.steps[stepId];
			if (!step) {
				continue;
			}
			const isEnabled = await evaluateGuard(
				step.enabled,
				this.state.data,
				this.context,
			);
			if (isEnabled) {
				return { stepId, pop: lastIndex - i };
			}
		}
		return null;
	}

	/**
	 * Navigates to a specific step
	 * @param stepId Target step ID
	 * @param options.pushToHistory Whether to push the target step onto the history stack (default: true).
	 *   Set to false when navigating backward (the target is already in the stack).
	 *
	 * FIX F4: if `onEnter` throws, the machine remains on the target step (the
	 * state was already committed before `onEnter`) and emits one `onStateChange`;
	 * `onStepEnter` and `afterTransition` do not fire; the error is reported once
	 * (phase `transition`).
	 */
	private async navigateToStep(
		op: Operation,
		stepId: StepId,
		type: "next" | "previous" | "goTo",
		options?: {
			pushToHistory?: boolean;
			skipLifecycle?: boolean;
			popHistory?: number;
		},
	): Promise<OperationOutcome> {
		const {
			pushToHistory = true,
			skipLifecycle = false,
			popHistory = 0,
		} = options ?? {};
		// Whatever the caller awaited last: a superseded or outdated operation
		// starts no load, asks no plugin and leaves no step. From here to the
		// commit below every `await` is followed by the same check; after the
		// commit the step has been left, and a data change is one of the new
		// step.
		const droppedOnEntry = this.droppedAs(op);
		if (droppedOnEntry) {
			return droppedOnEntry;
		}
		// WIZ-013: load the target (for onEnter) and the current step (for its
		// optional onLeave) BEFORE beforeTransition / onLeave / any state write.
		// Only a TARGET failure blocks (the machine stays exactly where it was);
		// a current-step failure is reported and the skeleton's onLeave is used,
		// so a broken chunk never traps the user on its step.
		// Lifecycle hooks of a step run only if the step was entered: an initial
		// step whose entry is still pending (its load failed) or whose first
		// load is still in flight is not loaded here, a pending entry is not
		// replayed (opt-out) and its onLeave / onStepLeave are skipped below;
		// the commit drops the pending marker.
		if (!skipLifecycle) {
			const prep = this.prepareSteps(
				[stepId],
				this.isLeavingUnenteredInitialStep() ? [] : [this.state.currentStepId],
				() => this.isSuperseded(op),
				false,
			);
			if (isPromiseLike(prep)) {
				const prepared = await prep;
				if (prepared.status === "stale") {
					return "superseded";
				}
				if (prepared.status === "failed") {
					throw prepared.error;
				}
				// The data may have changed while the chunk was on its way.
				const dropped = this.droppedAs(op);
				if (dropped) {
					return dropped;
				}
			}
		}
		const targetStep = this.resolvedStep(stepId);

		// WIZ-007: beforeTransition (sequential, veto/throw aware) at the very top,
		// before onLeave / state write, where both from and to are known.
		const fromStepId = this.currentStep.id;
		const event = {
			type,
			fromStepId,
			toStepId: stepId,
			data: this.state.data as never,
			timestamp: Date.now(),
		};
		// A beforeTransition throw aborts the transition. Do NOT report it here:
		// it is not a WizardValidationError, so runOperation's catch is the
		// single reporter for it (no state write has happened yet). Just rethrow
		// so runOperation handles + reports it once.
		// A plugin that is asked after the operation was dropped would be asked
		// about a move that is not going to be made, with data that is gone.
		const proceed = await this.pluginHost.dispatchBeforeTransition(event, () =>
			this.isDropped(op),
		);
		// A plugin may have awaited while reset()/cancel() interrupted.
		if (this.isSuperseded(op)) {
			return "superseded";
		}
		if (!proceed) {
			// Veto: silent cancel. No leave/enter, no state write, no afterTransition.
			return "vetoed";
		}
		// ... or while the data changed: `event.data` is what the plugins were
		// asked about, and the wizard no longer holds it.
		const droppedAfterPlugins = this.droppedAs(op);
		if (droppedAfterPlugins) {
			return droppedAfterPlugins;
		}

		if (!skipLifecycle) {
			// WIZ-013: a concurrent validate() may have started replaying the
			// initial step's entry during the awaits above: the step is left only
			// once its onEnter has finished.
			const replay = this.inFlightInitialEntryReplay([
				this.state.currentStepId,
			]);
			if (replay) {
				await replay;
				const dropped = this.droppedAs(op);
				if (dropped) {
					return dropped;
				}
			}
			// Call onLeave for current step (re-checked here: a concurrent
			// validate() may have replayed a pending initial entry meanwhile).
			if (!this.isLeavingUnenteredInitialStep()) {
				// WIZ-013: read the departing step's definition only now — a
				// concurrent load (e.g. validate() + replay during beforeTransition)
				// may have replaced the skeleton with the merged definition. The
				// current step cannot have changed (that would be stale above).
				const departingStep = this.currentStep;
				if (departingStep.onLeave) {
					await this.runLifecycleHook(departingStep, "onLeave", () =>
						this.isDropped(op),
					);
				}
				// FIX 2: a reset()/cancel() during onLeave supersedes this
				// transition. A data change during it drops a validated move as
				// well: the step is not left with data nobody validated. `onLeave`
				// has run by then and runs again when the move is made again.
				const dropped = this.droppedAs(op);
				if (dropped) {
					return dropped;
				}
				this.events.onStepLeave?.(fromStepId, this.state.data);
			}
		}

		// The commit: from here on the step has been left. The validation state
		// is reset for the step the wizard arrives on, so a validation of the
		// step it leaves that is still in flight is overtaken (`validationRun`).
		this.validationRun++;

		// Update history stack (commit AFTER the veto/stale checks above).
		if (popHistory > 0) {
			for (let i = 0; i < popHistory; i++) {
				this.stepHistory.pop();
			}
		} else if (pushToHistory) {
			this.stepHistory.push(stepId);
		}

		// Mark the departing step's status. Deferred to here (after the
		// beforeTransition veto / stale checks above) so a vetoed transition
		// never leaves stepStatuses mutated. Per direction:
		//   next     -> the step we are leaving is "completed"
		//   goTo     -> the step we are leaving is "visited", unless it is
		//               already "completed" (kept, so progress never regresses)
		//   previous -> same as goTo
		// Keeping "completed" on departure is symmetric with FIX 3 below, which
		// preserves "completed" on the target step.
		if (type === "next") {
			this.setStepStatusInternal(fromStepId, "completed");
		} else if (this.state.stepStatuses[fromStepId] !== "completed") {
			// "goTo" and "previous"
			this.setStepStatusInternal(fromStepId, "visited");
		}

		// Update state.
		// FIX 3: preserve a "completed" status on the target step (e.g. when going
		// back to an already-completed step); only mark it "active" otherwise.
		const targetStatus =
			this.state.stepStatuses[stepId] === "completed" ? "completed" : "active";
		this.state = {
			...this.state,
			currentStepId: stepId,
			isValid: true,
			validationErrors: undefined,
			canGoBack: this.stepHistory.length > 1,
			stepStatuses: {
				...this.state.stepStatuses,
				[stepId]: targetStatus,
			},
		};
		// WIZ-013: leaving the initial step discards its pending (skipped) entry.
		this.pendingInitialEntryGen = undefined;

		this.visitedSteps.add(stepId);

		// Call onEnter for new step
		if (!skipLifecycle) {
			if (targetStep.onEnter) {
				try {
					await this.runLifecycleHook(targetStep, "onEnter", () =>
						this.isSuperseded(op),
					);
				} catch (err) {
					// FIX F4: state is already committed to the target step (above,
					// after the beforeTransition veto). Guarantee subscribers observe
					// the committed target snapshot before the error propagates.
					// onStepEnter / afterTransition are intentionally skipped (they
					// signal a SUCCESSFUL entry). The error is reported once by
					// runOperation (phase "transition"), unless the operation was
					// superseded meanwhile: then it reaches nobody. No rollback.
					if (!this.isSuperseded(op)) {
						this.notifyStateChange();
					}
					throw err;
				}
			}
			// FIX 2: a reset()/cancel() during onEnter supersedes this transition.
			if (this.isSuperseded(op)) {
				return "superseded";
			}
			this.events.onStepEnter?.(stepId, this.state.data);
		}

		// Recompute "skipped" for function `enabled` guards against the data the
		// wizard navigated with. Runs regardless of skipLifecycle; its single
		// state write is covered by the notify below (one committed snapshot).
		let guardRefresh: GuardRefresh | undefined;
		if (this.hasFunctionGuards) {
			guardRefresh = await this.refreshGuardStatuses(() =>
				this.isSuperseded(op),
			);
			if (this.isSuperseded(op)) {
				return "superseded";
			}
		}

		this.notifyStateChange();

		// WIZ-007: afterTransition fires ONLY after the committed notifyStateChange
		// (not on any stale early-return above). Isolated per-plugin. A plugin
		// that is still awaited when the session ends is the last one told, and
		// its late failure is not reported.
		await this.pluginHost.dispatchAfterTransition(event, () =>
			this.isSuperseded(op),
		);

		// A throwing guard during the refresh never fails navigation; it is
		// reported once, AFTER afterTransition, so plugins that track the current
		// step (analytics resyncs on "transition" errors) are already in sync.
		// Not when the session ended during afterTransition: the report would be
		// made against the state of the session after it.
		if (guardRefresh?.failure && !this.isSuperseded(op)) {
			this.handleError(guardRefresh.failure.error, "transition");
		}
		// The move was committed and announced before afterTransition ran.
		return "done";
	}

	/**
	 * Asks every step's `enabled` guard (function guards, sync or async, via
	 * `evaluateGuard`; static booleans as they are) about the current data and
	 * context. Writes nothing and never throws: a guard that throws or rejects
	 * is one of the answers.
	 */
	private async askGuards(): Promise<GuardAnswers> {
		const data = this.state.data;
		const steps = this.definition.steps;
		const stepIds = Object.keys(steps).filter(
			(stepId) => steps[stepId].enabled !== undefined,
		);
		const results = await Promise.allSettled(
			stepIds.map((stepId) =>
				evaluateGuard(steps[stepId].enabled, data, this.context),
			),
		);
		return { stepIds, results };
	}

	/**
	 * What `statuses` become with the answers of the guards:
	 *
	 * - guard false → "skipped" (never for the current step);
	 * - guard true and currently "skipped" → "pristine";
	 * - otherwise the status is left untouched. Steps with no `enabled` guard
	 *   are never touched (a manual `setStepStatus(id, "skipped")` survives).
	 *
	 * A guard that threw or rejected leaves its step's status unchanged; the
	 * first such error is returned as `failure`. Returns `statuses` itself when
	 * nothing changes.
	 */
	private mergeGuardAnswers(
		answers: GuardAnswers,
		statuses: Record<StepId, StepStatus>,
	): {
		statuses: Record<StepId, StepStatus>;
		failure?: { error: unknown };
	} {
		const currentStepId = this.state.currentStepId;
		let failure: { error: unknown } | undefined;
		let updated: Record<StepId, StepStatus> | undefined;
		answers.stepIds.forEach((stepId, index) => {
			const result = answers.results[index];
			if (result.status === "rejected") {
				failure ??= { error: result.reason };
				return;
			}
			if (stepId === currentStepId) {
				return;
			}
			const status = (updated ?? statuses)[stepId];
			if (!result.value && status !== "skipped") {
				updated ??= { ...statuses };
				updated[stepId] = "skipped";
			} else if (result.value && status === "skipped") {
				updated ??= { ...statuses };
				updated[stepId] = "pristine";
			}
		});
		return { statuses: updated ?? statuses, failure };
	}

	/**
	 * Re-evaluates every step's `enabled` guard against the current
	 * data/context (`askGuards`) and applies the result (`mergeGuardAnswers`)
	 * in ONE state write, without notifying (the caller's
	 * `notifyStateChange()` covers it). The merge is made against the statuses
	 * and the current step AT WRITE TIME.
	 *
	 * The first guard that throws/rejects is RETURNED as `failure` (never
	 * thrown) so the caller can report it once at a safe point. Returns
	 * `undefined`, having written nothing, when `isStale()` turns true during
	 * the await or a later refresh has started (or a completion has applied
	 * newer answers) meanwhile.
	 */
	private async refreshGuardStatuses(
		isStale: () => boolean,
	): Promise<GuardRefresh | undefined> {
		const seq = ++this.guardRefreshSeq;
		const answers = await this.askGuards();
		if (isStale() || seq !== this.guardRefreshSeq) {
			return undefined;
		}

		const current = this.state.stepStatuses;
		const merged = this.mergeGuardAnswers(answers, current);
		const written = merged.statuses !== current;
		if (written) {
			this.state = { ...this.state, stepStatuses: merged.statuses };
		}
		return { written, failure: merged.failure };
	}

	/**
	 * Clears the navigation history stack, keeping only the current step, and
	 * resets all step statuses to their initial values: the current step is
	 * `"active"`, a step that is disabled is `"skipped"`, every other step is
	 * `"pristine"`. Useful for reset/cancel scenarios. The data, the validation
	 * state and `isCompleted` are not touched.
	 *
	 * "Disabled" is what it is on a new machine and after `reset()`: a static
	 * `enabled: false`, or a function `enabled` guard that says no. The call is
	 * synchronous and emits one `onStateChange`, in which a step with a
	 * function guard that was `"skipped"` still is; the function guards are
	 * then asked again with the current data, as after `reset()`
	 * (asynchronously), and a second `onStateChange` follows only when an
	 * answer differs from that. A guard that throws there is reported once
	 * (phase `"transition"`) and leaves its step as it is.
	 *
	 * Also forgets which `"error"` marks belonged to
	 * `validateAll({ updateStatuses: true })`: they are gone with the reset.
	 *
	 * Does nothing on a destroyed machine.
	 */
	clearHistory(): void {
		if (this.isDestroyed) {
			return;
		}
		const currentStepId = this.state.currentStepId;
		const previous = this.state.stepStatuses;
		const statuses = this.initializeStepStatuses(currentStepId);
		if (this.hasFunctionGuards) {
			// What the function guards said last still holds until they are asked
			// again below: a step they closed does not count as open meanwhile.
			for (const [stepId, step] of Object.entries(this.definition.steps)) {
				if (
					typeof step.enabled === "function" &&
					stepId !== currentStepId &&
					previous[stepId] === "skipped"
				) {
					statuses[stepId] = "skipped";
				}
			}
		}
		this.errorMarks.clear();
		this.stepHistory = [currentStepId];
		this.state = {
			...this.state,
			canGoBack: false,
			stepStatuses: statuses,
		};
		this.notifyStateChange();
		if (this.hasFunctionGuards) {
			void this.refreshGuardsInPlace();
		}
	}

	/**
	 * Asks the function guards again outside a navigation (after
	 * `clearHistory()`), announces what changed and reports a guard that
	 * failed. Does nothing once the session is over or a navigation's own
	 * refresh has overtaken it.
	 */
	private async refreshGuardsInPlace(): Promise<void> {
		const gen = this.generation;
		const refresh = await this.refreshGuardStatuses(
			() => this.generation !== gen,
		);
		if (!refresh || this.generation !== gen) {
			return;
		}
		if (refresh.written) {
			this.notifyStateChange();
		}
		if (refresh.failure) {
			this.handleError(refresh.failure.error, "transition");
		}
	}

	/**
	 * Resets the wizard to its initial state.
	 *
	 * - Restores `currentStepId` to `definition.initialStepId`.
	 * - Restores `data` to a fresh deep clone of the initial snapshot.
	 * - Clears navigation history and visited steps.
	 * - Resets all step statuses (pristine / active / skipped).
	 * - Clears validation errors and `isCompleted`.
	 * - Emits `onStateChange`, then `onReset`, then re-fires `onEnter` /
	 *   `onStepEnter` for the initial step (async, non-blocking — mirrors
	 *   constructor behavior).
	 *
	 * Does NOT call `onComplete` and does NOT fire `onLeave` for the
	 * outgoing step — `reset()` is a destructive restart, not navigation.
	 *
	 * A navigation, a `submit()` or a `validate()` that is waiting for user
	 * code is superseded: it stops at its next step, its promise resolves, and
	 * an error its request raises later is not reported. The wizard is free at
	 * once (`isBusy` is `false`), whether or not the abandoned call ever
	 * returns. A pending `cancel()` is superseded the same way: it neither runs
	 * its remaining handler nor resets a second time, so what is entered after
	 * this `reset()` stays.
	 *
	 * Does nothing on a destroyed machine.
	 *
	 * @param data Optional override that replaces the stored initial-data
	 *   snapshot. Subsequent `reset()` calls will use this new value.
	 */
	reset(data?: T): void {
		if (this.isDestroyed) {
			return;
		}
		// FIX 2: supersede any in-flight operation so its resuming awaits become
		// no-ops and cannot corrupt the freshly-reset state, and drop its lock.
		this.supersedeOperations();

		if (data !== undefined) {
			this.initialData = this.cloneData(data);
		}

		const initialStepId = this.definition.initialStepId;
		// WIZ-013: loads of the superseded generation no longer drive the flag.
		this.loadingStep = false;
		this.errorMarks.clear();
		this.stepHistory = [initialStepId];
		this.visitedSteps = new Set([initialStepId]);
		this.state = {
			currentStepId: initialStepId,
			data: this.cloneData(this.initialData),
			isValid: true,
			isCompleted: false,
			canGoBack: false,
			validationErrors: undefined,
			stepStatuses: this.initializeStepStatuses(),
		};

		this.notifyStateChange();
		this.events.onReset?.();
		// WIZ-007: dispatch plugin onReset (isolated). Fires for reset() and, via
		// cancel()'s implicit reset(), for cancel() too. Do NOT dispatch in cancel().
		void this.pluginHost.dispatchReset();
		this.debug(`Wizard reset to initial step: ${initialStepId}`);

		// Re-fire onEnter for the initial step (fire-and-forget, mirrors constructor).
		void this.initializeFirstStep();
	}

	/**
	 * Cancels the wizard. Awaits any registered cancel handlers
	 * (`definition.onCancel`, then `events.onCancel`) and then calls `reset()`.
	 * The wizard is reset even when a handler throws; the error is then
	 * reported (phase "lifecycle") and the promise rejects with it.
	 *
	 * If neither handler is registered, behaves identically to `reset()`.
	 *
	 * `cancel()` owns the wizard while its handlers run:
	 *
	 * - whatever was in flight is superseded at once, like by `reset()`;
	 * - `isBusy` is `true` until the cancel has ended, and every navigation and
	 *   `submit()` meanwhile is refused with reason `"busy"`: a wizard that is
	 *   being abandoned neither moves nor completes. Data can still be written
	 *   and `validate()` still runs; both are discarded by the reset;
	 * - a second `cancel()` while one is pending **joins** it: it returns the
	 *   same promise and no handler runs twice;
	 * - a `reset()` or a `restore()` while it is pending **supersedes** it: the
	 *   remaining handler is not called, the cancel does not reset again (what
	 *   is entered after the reset stays), a handler that fails later is not
	 *   reported, and the promise resolves. `destroy()` cuts it off the same
	 *   way.
	 *
	 * Rejects with `WizardDestroyedError` on a destroyed machine, without
	 * calling a handler.
	 */
	cancel(): Promise<void> {
		// Not `async`: a second call must get the very promise of the first.
		if (this.isDestroyed) {
			return Promise.reject(new WizardDestroyedError());
		}
		const pending = this.activeOperation;
		if (pending?.kind === "cancel") {
			return (pending as CancelOperation).promise;
		}

		// FIX 2: supersede any in-flight operation immediately, before awaiting
		// the cancel handlers, so a resuming transition cannot corrupt state.
		// The lock it held is dropped with it and taken by this cancel.
		this.supersedeOperations();
		let settle!: {
			resolve: () => void;
			reject: (reason: unknown) => void;
		};
		const op: CancelOperation = {
			kind: "cancel",
			generation: this.generation,
			// Created before the handlers start, so a cancel() from inside a
			// handler joins as well.
			promise: new Promise<void>((resolve, reject) => {
				settle = { resolve, reject };
			}),
		};
		this.activeOperation = op;
		this.runCancel(op).then(settle.resolve, settle.reject);
		return op.promise;
	}

	private async runCancel(op: CancelOperation): Promise<void> {
		let failure: { error: unknown } | undefined;
		try {
			if (this.definition.onCancel) {
				await this.definition.onCancel(this.state.data, this.context);
			}
			const eventCancel = this.events.onCancel;
			if (eventCancel && !this.isSuperseded(op)) {
				await eventCancel(this.state.data);
			}
		} catch (error) {
			failure = { error };
		}

		// A reset() / restore() took the wizard over, or destroy() ended it,
		// while a handler was pending: this cancel has nothing left to do. Its
		// own reset would wipe the session that replaced it, and a failure of
		// its handler belongs to a session that is gone.
		if (this.isSuperseded(op)) {
			return;
		}

		// FIX 1: the wizard is ALWAYS returned to its initial state, even when
		// a cancel handler throws. reset() ends this cancel's session and so
		// releases its lock.
		this.reset();
		this.debug("Wizard cancelled");

		// FIX 1: surface any handler error after the reset has run.
		if (failure) {
			this.handleError(failure.error, "lifecycle");
			throw failure.error;
		}
	}

	/**
	 * Completes the wizard (called internally when reaching end).
	 *
	 * The function `enabled` guards are asked first (`askGuards`), about the
	 * data this operation validated: the answers that end a wizard usually
	 * close the steps after it, and a finished wizard must not list them as
	 * open. Asked before `definition.onComplete`, so that nothing awaits
	 * between that handler and the commit, and a change of the data while the
	 * guards answer drops the operation before the handler has run.
	 *
	 * `definition.onComplete` runs next (it observes `isCompleted === false`);
	 * `isCompleted` is committed only after it resolves. A throw propagates with
	 * `isCompleted` still false and the statuses untouched (the caller reports
	 * it), so the user can retry `submit()` / `goNext()`. A
	 * reset()/cancel()/restore() or a destroy() during an awaited guard or the
	 * awaited hook supersedes the completion, and a change of the data during
	 * either makes the operation outdated (`droppedAs`): either way no state
	 * write, no `onComplete` event and no plugin `onComplete`, so neither is
	 * handed data that this operation did not validate.
	 *
	 * Once committed, the order is:
	 * 1. ONE state write: `isCompleted: true`, the current (final) step marked
	 *    "completed", and the answers of the guards (a step whose guard says no
	 *    is "skipped", a "skipped" step whose guard says yes is "pristine");
	 * 2. `notifyStateChange()`. `progress.percentage` is 100 from here on,
	 *    whatever the statuses say (see `computeProgress`);
	 * 3. every plugin's `onComplete`, invoked synchronously in registration
	 *    order (async plugin work is not awaited);
	 * 4. `events.onComplete`;
	 * 5. a guard that threw or rejected is reported (phase "transition"). It
	 *    never fails the completion and leaves its step's status as it was.
	 * Plugins therefore learn about completion before user code can tear the
	 * wizard down (e.g. an app that unmounts / `destroy()`s inside
	 * `events.onComplete`), so analytics never reports a completed wizard as a
	 * drop-off.
	 */
	private async complete(op: Operation): Promise<OperationOutcome> {
		if (this.state.isCompleted) {
			return "done";
		}

		let guardAnswers: GuardAnswers | undefined;
		if (this.hasFunctionGuards) {
			guardAnswers = await this.askGuards();
			const dropped = this.droppedAs(op);
			if (dropped) {
				return dropped;
			}
		}

		if (this.definition.onComplete) {
			await this.definition.onComplete(this.state.data, this.context);
		}
		// Superseded, or the data changed while the handler worked: the
		// completion is not committed, and no plugin and no `onComplete` event
		// is handed data that this operation did not validate.
		const dropped = this.droppedAs(op);
		if (dropped) {
			return dropped;
		}

		let stepStatuses = this.state.stepStatuses;
		let guardFailure: { error: unknown } | undefined;
		if (guardAnswers) {
			// These answers are the latest: a refresh that is still waiting for
			// its guards (the entry of the first step) asked about older data.
			this.guardRefreshSeq++;
			const merged = this.mergeGuardAnswers(guardAnswers, stepStatuses);
			stepStatuses = merged.statuses;
			guardFailure = merged.failure;
		}
		this.state = {
			...this.state,
			isCompleted: true,
			stepStatuses: {
				...stepStatuses,
				[this.state.currentStepId]: "completed",
			},
		};
		this.debug("Wizard completed");
		this.notifyStateChange();

		// WIZ-007: plugin onComplete (isolated) is invoked synchronously for every
		// plugin BEFORE events.onComplete, so a teardown inside events.onComplete
		// (destroy() → destroyAll) cannot pre-empt it.
		void this.pluginHost.dispatchComplete(this.state.data as never);
		this.events.onComplete?.(this.state.data);
		// Not after a teardown or a reset inside `onComplete`: the report would
		// be made against a session that is over.
		if (guardFailure && !this.isSuperseded(op)) {
			this.handleError(guardFailure.error, "transition");
		}
		return "done";
	}

	/**
	 * Ensures no navigation, submit or cancel owns the wizard
	 */
	private ensureNotBusy(): void {
		if (this.activeOperation) {
			throw new WizardNavigationError(
				this.activeOperation.kind === "cancel"
					? "The wizard is being cancelled"
					: "Navigation already in progress",
				undefined,
				"busy",
			);
		}
	}

	/**
	 * Refuses a command on a destroyed machine (see `destroy()`).
	 */
	private ensureNotDestroyed(): void {
		if (this.isDestroyed) {
			throw new WizardDestroyedError();
		}
	}

	/**
	 * Ends the current session: every operation started before this call is
	 * superseded (`isSuperseded`) and the lock is dropped. Called by reset(),
	 * cancel(), restore() and destroy().
	 */
	private supersedeOperations(): void {
		this.generation++;
		this.activeOperation = undefined;
	}

	/**
	 * True when the session `op` started in is over: a reset() / cancel() /
	 * restore() began a new one, or destroy() ended the machine. A superseded
	 * operation checks this after every `await` and stops: it writes nothing,
	 * fires nothing and reports nothing from then on.
	 */
	private isSuperseded(op: Operation): boolean {
		return op.generation !== this.generation;
	}

	/**
	 * Why `op` must stop at this point, or `undefined` when it may go on:
	 *
	 * - `"superseded"`: its session is over (`isSuperseded`);
	 * - `"outdated"`: it validated, and the data has changed since its
	 *   validator was called. What it would do next (`onSubmit`, a plugin's
	 *   `beforeTransition`, `onLeave`, leaving the step, `onComplete`,
	 *   completing the wizard) would be done with data nobody validated.
	 *
	 * An operation asks this after every `await` up to the point where it has
	 * left the step or completed the wizard, and returns the answer as its
	 * outcome. An operation that validates nothing (`goPrevious`, `goBack`,
	 * `goTo` with `skipValidation`) is never outdated.
	 */
	private droppedAs(op: Operation): "superseded" | "outdated" | undefined {
		if (this.isSuperseded(op)) {
			return "superseded";
		}
		if (
			op.validation !== undefined &&
			op.validation.dataRevision !== this.dataRevision
		) {
			return "outdated";
		}
		return undefined;
	}

	/** `droppedAs(op)` as a yes or no, for the code that only has to stop. */
	private isDropped(op: Operation): boolean {
		return this.droppedAs(op) !== undefined;
	}

	/**
	 * Checks if operation was aborted via context signal
	 */
	private checkAborted(): void {
		if (this.context.signal?.aborted) {
			throw new WizardAbortError();
		}
	}

	/** WIZ-013: merged definition when loaded, the skeleton otherwise. */
	private resolvedStep(stepId: StepId): WizardStepDefinition<T> {
		return this.loadedSteps.get(stepId) ?? this.definition.steps[stepId];
	}

	/** WIZ-013: true when the step has a `load` that has not succeeded yet. */
	private needsLoad(stepId: StepId): boolean {
		return (
			this.definition.steps[stepId]?.load !== undefined &&
			!this.loadedSteps.has(stepId)
		);
	}

	/**
	 * WIZ-013: starts or joins the load of one step. A success is cached for
	 * the machine's lifetime (it survives reset/cancel/restore); a failure is
	 * evicted so the next request retries. Never touches state.
	 */
	private loadStep(stepId: StepId): Promise<WizardStepDefinition<T>> {
		const loaded = this.loadedSteps.get(stepId);
		if (loaded) {
			return Promise.resolve(loaded);
		}
		const inFlight = this.stepLoads.get(stepId);
		if (inFlight) {
			return inFlight;
		}
		const pending = loadStepDefinition(
			stepId,
			this.definition.steps[stepId],
		).then((merged) => {
			this.loadedSteps.set(stepId, merged);
			return merged;
		});
		this.stepLoads.set(stepId, pending);
		const settle = () => {
			if (this.stepLoads.get(stepId) === pending) {
				this.stepLoads.delete(stepId);
			}
		};
		pending.then(settle, settle);
		return pending;
	}

	/**
	 * WIZ-013: reference-counts foreground loads of the current generation.
	 * 0 → 1 sets `isLoadingStep: true`, 1 → 0 sets it back to false (one
	 * `onStateChange` each). Loads that started before a reset()/cancel()/
	 * restore() (which reset `isLoadingStep` to false) or that
	 * settle after destroy() never touch the flag, and a load started after
	 * destroy() never sets it.
	 */
	private async trackForegroundLoad<R>(
		work: Promise<R>,
		stepIds: StepId[],
	): Promise<R> {
		if (this.isDestroyed) {
			return work;
		}
		const gen = this.generation;
		if (this.foregroundLoadsGen !== gen) {
			this.foregroundLoadsGen = gen;
			this.foregroundLoads = 0;
			this.foregroundLoadIds.clear();
		}
		this.foregroundLoads += 1;
		for (const id of stepIds) {
			this.foregroundLoadIds.set(id, (this.foregroundLoadIds.get(id) ?? 0) + 1);
		}
		if (this.foregroundLoads === 1) {
			this.setLoadingStep(true);
		}
		try {
			return await work;
		} finally {
			if (
				this.foregroundLoadsGen === gen &&
				this.generation === gen &&
				!this.isDestroyed
			) {
				for (const id of stepIds) {
					const count = (this.foregroundLoadIds.get(id) ?? 1) - 1;
					if (count === 0) {
						this.foregroundLoadIds.delete(id);
					} else {
						this.foregroundLoadIds.set(id, count);
					}
				}
				this.foregroundLoads -= 1;
				if (this.foregroundLoads === 0) {
					this.setLoadingStep(false);
				}
			}
		}
	}

	/**
	 * WIZ-013: after a BACKGROUND load (preloadStep / validateAll) of `stepId`
	 * succeeded: true when it replaced the definition of the active step and
	 * no other emission is guaranteed to follow — the machine is live, the
	 * step is still current, and no foreground load of it is in flight in this
	 * generation (that load's `isLoadingStep: false` flip emits instead).
	 */
	private shouldNotifyBackgroundLoad(stepId: StepId): boolean {
		return (
			!this.isDestroyed &&
			stepId === this.state.currentStepId &&
			!(
				this.foregroundLoadsGen === this.generation &&
				this.foregroundLoadIds.has(stepId)
			)
		);
	}

	private setLoadingStep(value: boolean): void {
		if (this.loadingStep === value) {
			return;
		}
		// Not a state write: the flag lives outside `_state`, so flipping it
		// does not bump `stateVersion` and the cached progress stays valid.
		this.loadingStep = value;
		this.notifyStateChange();
	}

	/**
	 * WIZ-013: reports a load failure with phase "load", at most once per
	 * error instance (all callers awaiting one failed attempt share it).
	 */
	private reportLoadError(error: WizardStepLoadError): void {
		if (this.reportedLoadErrors.has(error)) {
			return;
		}
		this.reportedLoadErrors.add(error);
		this.handleError(error, "load", error.stepId);
	}

	private isReportedLoadError(error: unknown): boolean {
		return error instanceof Error && this.reportedLoadErrors.has(error);
	}

	/**
	 * WIZ-013: prepares the lazy steps an operation needs. Returns the shared
	 * synchronous `PREPARE_READY` when nothing needs loading, so callers that
	 * only `await` a returned promise add no microtask for non-lazy wizards.
	 *
	 * Otherwise every unloaded id is loaded as ONE foreground load (one
	 * `isLoadingStep` flip), then:
	 * - `isStale()` → `stale` (nothing is reported);
	 * - each failed load is reported once (phase "load"); a failed `required`
	 *   id → `failed` with its error, failed `optional` ids are ignored (the
	 *   skeleton's hooks are used);
	 * - with `replayPendingEntry` (opt-in: only validation, which "uses" the
	 *   step, passes true), when the initial step's entry is still pending (its
	 *   load failed in `initializeFirstStep`), the wizard is still on it in the
	 *   same generation, it is among the prepared ids and it is now loaded (by
	 *   this call or an earlier background load), its entry is replayed once —
	 *   see `replayInitialEntry` — before `ready` is returned.
	 */
	private prepareSteps(
		required: StepId[],
		optional: StepId[],
		isStale: () => boolean,
		replayPendingEntry: boolean,
	): PrepareResult | Promise<PrepareResult> {
		if (!this.hasLazySteps) {
			return PREPARE_READY;
		}
		const ids =
			optional.length === 0
				? required
				: [...new Set([...required, ...optional])];
		const toLoad = ids.filter((id) => this.needsLoad(id));
		if (
			toLoad.length === 0 &&
			!this.inFlightInitialEntryReplay(ids) &&
			!(replayPendingEntry && this.isInitialEntryPending(ids))
		) {
			return PREPARE_READY;
		}
		return this.loadPreparedSteps(
			ids,
			toLoad,
			new Set(required),
			isStale,
			replayPendingEntry,
		);
	}

	private async loadPreparedSteps(
		ids: StepId[],
		toLoad: StepId[],
		required: Set<StepId>,
		isStale: () => boolean,
		replayPendingEntry: boolean,
	): Promise<PrepareResult> {
		if (toLoad.length > 0) {
			const settled = await this.trackForegroundLoad(
				Promise.allSettled(toLoad.map((id) => this.loadStep(id))),
				toLoad,
			);
			if (isStale()) {
				return { status: "stale" };
			}
			let failure: WizardStepLoadError | undefined;
			for (const [index, result] of settled.entries()) {
				if (result.status === "fulfilled") {
					continue;
				}
				const stepId = toLoad[index];
				const error =
					result.reason instanceof WizardStepLoadError
						? result.reason
						: new WizardStepLoadError(stepId, { cause: result.reason });
				this.reportLoadError(error);
				if (required.has(stepId)) {
					failure ??= error;
				}
			}
			if (failure) {
				return { status: "failed", error: failure };
			}
		}
		// Start the pending initial-step entry replay (opt-in), or wait for one
		// already in flight (started by another operation) before using the step.
		const replay =
			replayPendingEntry && this.isInitialEntryPending(ids)
				? this.replayInitialEntry()
				: this.inFlightInitialEntryReplay(ids);
		if (replay) {
			await replay;
			if (isStale()) {
				return { status: "stale" };
			}
		}
		return PREPARE_READY;
	}

	/**
	 * WIZ-013: true when the wizard is on the initial step and that step has
	 * not been entered: its entry was skipped by a failed load in this
	 * generation and not replayed yet (whether or not it is loaded by now).
	 * Synchronous.
	 */
	private isInitialStepUnentered(): boolean {
		return (
			this.pendingInitialEntryGen === this.generation &&
			this.state.currentStepId === this.definition.initialStepId
		);
	}

	/**
	 * WIZ-013: navigation's "not entered" check for the step being left: the
	 * initial step is unentered (pending entry, see `isInitialStepUnentered`)
	 * or its first load is still in flight in this generation. Never used for
	 * replay. Synchronous.
	 */
	private isLeavingUnenteredInitialStep(): boolean {
		return (
			this.isInitialStepUnentered() ||
			(this.initialLoadInFlightGen === this.generation &&
				this.state.currentStepId === this.definition.initialStepId)
		);
	}

	/**
	 * WIZ-013: true when the initial step's entry is ready to be replayed: the
	 * step is unentered (see `isInitialStepUnentered`), `ids` includes it, and
	 * it is loaded now. Synchronous.
	 */
	private isInitialEntryPending(ids: StepId[]): boolean {
		if (!this.isInitialStepUnentered()) {
			return false;
		}
		const initialStepId = this.definition.initialStepId;
		return ids.includes(initialStepId) && !this.needsLoad(initialStepId);
	}

	/**
	 * WIZ-013: the in-flight initial-entry replay of the current generation, or
	 * `undefined` (also when `ids` is given and does not include the initial
	 * step). Synchronous.
	 */
	private inFlightInitialEntryReplay(
		ids?: StepId[],
	): Promise<void> | undefined {
		const replay = this.initialEntryReplay;
		if (
			replay === undefined ||
			replay.gen !== this.generation ||
			(ids !== undefined && !ids.includes(this.definition.initialStepId))
		) {
			return undefined;
		}
		return replay.promise;
	}

	/**
	 * WIZ-013: runs the initial step's skipped entry (loaded `onEnter`, then
	 * `events.onStepEnter`) at most once. A throwing `onEnter` is reported
	 * (phase "lifecycle") and skips `onStepEnter`; the caller's operation
	 * continues either way. Nothing more runs when superseded (new generation
	 * or destroyed) or when the wizard left the initial step during `onEnter`.
	 * The replay is published as `initialEntryReplay` (synchronously, before
	 * `onEnter` runs) so concurrent operations wait for it.
	 */
	private replayInitialEntry(): Promise<void> {
		this.pendingInitialEntryGen = undefined;
		const replay = { gen: this.generation, promise: Promise.resolve() };
		this.initialEntryReplay = replay;
		replay.promise = this.runInitialEntryReplay(replay);
		return replay.promise;
	}

	private async runInitialEntryReplay(replay: {
		readonly gen: number;
	}): Promise<void> {
		const isStale = () => this.generation !== replay.gen || this.isDestroyed;
		const initialStepId = this.definition.initialStepId;
		const step = this.resolvedStep(initialStepId);
		try {
			try {
				if (step.onEnter) {
					await this.runLifecycleHook(
						step,
						"onEnter",
						() => isStale() || this.state.currentStepId !== initialStepId,
					);
				}
			} catch (error) {
				if (!isStale()) {
					this.handleError(error, "lifecycle");
				}
				return;
			}
			if (isStale() || this.state.currentStepId !== initialStepId) {
				return;
			}
			this.events.onStepEnter?.(initialStepId, this.state.data);
			this.debug(`Entered initial step: ${initialStepId}`);
		} finally {
			if (this.initialEntryReplay === replay) {
				this.initialEntryReplay = undefined;
			}
		}
	}

	/**
	 * WIZ-013: runs a step's lifecycle hook with the current data and context.
	 * A plain hook is called exactly as before (as a method of `step`, its
	 * result returned as-is — no added microtask for non-lazy wizards). A hook
	 * composed by `mergeLazyImplementation` (skeleton + loaded) is run part by
	 * part: when `isStale()` is true after a part, the remaining part does not
	 * run (the caller's own staleness check then stops the operation). A throw
	 * from any part propagates unchanged.
	 */
	private runLifecycleHook(
		step: WizardStepDefinition<T>,
		key: LifecycleKey,
		isStale: () => boolean,
	): ReturnType<LifecycleFn<T>> {
		const hook = step[key] as LifecycleFn<T>;
		const parts = getComposedHookParts(hook);
		if (!parts) {
			return hook.call(step, this.state.data, this.context);
		}
		return this.runComposedHookParts(parts, isStale);
	}

	private async runComposedHookParts(
		parts: readonly LifecycleFn<T>[],
		isStale: () => boolean,
	): Promise<void> {
		const data = this.state.data;
		for (const [index, part] of parts.entries()) {
			if (index > 0 && isStale()) {
				return;
			}
			await part(data, this.context);
		}
	}

	/**
	 * Notifies about state change
	 */
	private notifyStateChange(): void {
		// A destroyed machine announces nothing (every writer is refused or
		// superseded by then; this is the backstop).
		if (this.isDestroyed) {
			return;
		}
		// Isolate subscriber throws (mirrors emitDataChange): a throwing
		// onStateChange must not reject the in-flight operation. handleError only
		// calls events.onError and the plugin host, so it cannot recurse here.
		try {
			this.events.onStateChange?.(this.snapshot);
		} catch (err) {
			this.handleError(err, "state");
		}
	}

	private assertRestorableState(
		serializedState: WizardSerializedState<T>,
	): void {
		if (!serializedState || typeof serializedState !== "object") {
			throw new WizardRestoreError("Serialized state must be an object");
		}

		if (serializedState.version !== SERIALIZED_STATE_VERSION) {
			throw new WizardRestoreError(
				`Unsupported serialized wizard state version: ${serializedState.version}`,
			);
		}

		if (!this.isKnownStepId(serializedState.currentStepId)) {
			throw new WizardRestoreError(
				`Serialized current step "${serializedState.currentStepId}" does not exist`,
			);
		}

		// FIX 5: data must be present, otherwise cloneData(undefined) yields an
		// undefined state.data and a downstream crash.
		if (serializedState.data === undefined) {
			throw new WizardRestoreError(
				"Serialized state is missing required `data`",
			);
		}

		if (!Array.isArray(serializedState.history)) {
			throw new WizardRestoreError("Serialized history must be an array");
		}

		if (serializedState.history.length === 0) {
			throw new WizardRestoreError("Serialized history must not be empty");
		}

		if (
			serializedState.history[serializedState.history.length - 1] !==
			serializedState.currentStepId
		) {
			throw new WizardRestoreError(
				"Serialized history must end with the current step",
			);
		}

		if (!Array.isArray(serializedState.visitedSteps)) {
			throw new WizardRestoreError("Serialized visitedSteps must be an array");
		}

		if (
			!serializedState.stepStatuses ||
			typeof serializedState.stepStatuses !== "object" ||
			Array.isArray(serializedState.stepStatuses)
		) {
			throw new WizardRestoreError("Serialized stepStatuses must be an object");
		}

		for (const stepId of [
			...serializedState.history,
			...serializedState.visitedSteps,
		]) {
			if (!this.isKnownStepId(stepId)) {
				throw new WizardRestoreError(
					`Serialized step "${stepId}" does not exist`,
				);
			}
		}

		for (const [stepId, status] of Object.entries(
			serializedState.stepStatuses,
		)) {
			if (!this.isKnownStepId(stepId)) {
				throw new WizardRestoreError(
					`Serialized step status references unknown step "${stepId}"`,
				);
			}
			if (!VALID_STEP_STATUSES.has(status as StepStatus)) {
				throw new WizardRestoreError(
					`Serialized step "${stepId}" has invalid status "${status}"`,
				);
			}
		}
	}

	private normalizeRestoredStepStatuses(
		serializedState: WizardSerializedState<T>,
	): Record<StepId, StepStatus> {
		const statuses = this.initializeStepStatuses(serializedState.currentStepId);
		for (const [stepId, status] of Object.entries(
			serializedState.stepStatuses,
		)) {
			statuses[stepId as StepId] = status as StepStatus;
		}
		if (!serializedState.isCompleted) {
			// FIX 4: preserve a meaningful serialized status for the current step;
			// only default to "active" when there is no meaningful serialized status.
			const serializedCurrent =
				serializedState.stepStatuses[serializedState.currentStepId];
			const isMeaningful =
				serializedCurrent === "completed" ||
				serializedCurrent === "error" ||
				serializedCurrent === "visited";
			if (!isMeaningful) {
				statuses[serializedState.currentStepId] = "active";
			}
		}
		return statuses;
	}

	private isKnownStepId(stepId: StepId): boolean {
		return Object.hasOwn(this.definition.steps, stepId);
	}

	/**
	 * Updates a step's status in the internal state without emitting a change.
	 * Used by navigation methods that will emit their own state change afterward.
	 */
	private setStepStatusInternal(stepId: StepId, status: StepStatus): void {
		// Whoever writes a status here owns it from now on: a validation gate
		// that renews an "error", or `setStepStatus()` (see `errorMarks`).
		this.errorMarks.delete(stepId);
		this.state = {
			...this.state,
			stepStatuses: {
				...this.state.stepStatuses,
				[stepId]: status,
			},
		};
	}

	/**
	 * Recalculates skipped statuses based on static boolean `enabled` guards.
	 * Function guards are deferred to navigation time to keep data updates synchronous.
	 *
	 * DOCUMENT (M-c): this method only inspects `typeof step.enabled ===
	 * "boolean"`. It is intentionally inert for *function* (and async) `enabled`
	 * guards — evaluating those here would require running arbitrary, possibly
	 * async, user code synchronously inside `updateData`/`setData`. Function
	 * guards are instead recomputed by `refreshGuardStatuses()`, which runs after
	 * the initial step is entered (construction and `reset()`) and after every
	 * committed navigation (`goNext`/`goPrevious`/`goTo`), before that
	 * navigation's state-change notification. Practical effect: a data change
	 * that would flip the result of a function guard does NOT update
	 * `stepStatuses`/`skipped` (and therefore does not affect
	 * `WizardProgress.enabledStepIds`/`percentage`) until the next navigation
	 * re-evaluates the guard. Do not attempt synchronous evaluation of function
	 * guards here.
	 */
	private recalculateSkippedStatuses(): Record<StepId, StepStatus> {
		const current = this.state.stepStatuses;
		let changed = false;
		const updated: Record<StepId, StepStatus> = { ...current };

		for (const [stepId, step] of Object.entries(this.definition.steps)) {
			if (typeof step.enabled !== "boolean") {
				continue;
			}
			const shouldBeSkipped = !step.enabled;
			if (shouldBeSkipped && current[stepId] !== "skipped") {
				updated[stepId] = "skipped";
				changed = true;
			} else if (!shouldBeSkipped && current[stepId] === "skipped") {
				updated[stepId] = "pristine";
				changed = true;
			}
		}

		return changed ? updated : current;
	}

	/**
	 * Computes the derived progress snapshot from the current state.
	 * Insertion order of `definition.steps` is used as the canonical step order.
	 * Steps whose status is "skipped" are excluded from `enabledStepIds`.
	 *
	 * On a completed wizard `percentage` is 100 by definition: the wizard is
	 * finished, whichever way it was walked. The counts stay what the statuses
	 * say (`completedSteps` may be less than `enabledSteps` after an early
	 * exit, a jump, or a step that was left without `goNext()`).
	 */
	private computeProgress(): WizardProgress {
		// FIX 10: return the cached progress until the state version changes so
		// the returned reference is stable across snapshot reads.
		if (
			this.cachedProgress !== null &&
			this.cachedProgressVersion === this.stateVersion
		) {
			return this.cachedProgress;
		}

		const allStepIds = Object.keys(this.definition.steps);
		const statuses = this.state.stepStatuses;
		const enabledStepIds = allStepIds.filter(
			(id) => statuses[id] !== "skipped",
		);

		let completedSteps = 0;
		for (const id of enabledStepIds) {
			if (statuses[id] === "completed") {
				completedSteps++;
			}
		}

		const enabledSteps = enabledStepIds.length;
		const currentStepIndex = enabledStepIds.indexOf(this.state.currentStepId);
		let percentage = 100;
		if (!this.state.isCompleted) {
			percentage =
				enabledSteps === 0
					? 0
					: Math.round((completedSteps / enabledSteps) * 100);
		}

		// FIX 9: align isFirstStep/isLastStep with the navigation-graph
		// definition used by the state manager.
		const isFirstStep =
			this.state.currentStepId === this.definition.initialStepId;
		// FIX F2/F3: isLastStep is TRUE only for a genuinely terminal current path.
		// "unknown" (async transition/guard, a resolver that threw, or a cycle) is
		// reported conservatively as NOT last, so an async `next` never shows
		// "Finish". For an authoritative async answer, await getNextStepId().
		const isLastStep = this.peekNextStep().kind === "terminal";

		const progress: WizardProgress = {
			totalSteps: allStepIds.length,
			enabledSteps,
			completedSteps,
			currentStepIndex,
			enabledStepIds,
			percentage,
			isFirstStep,
			isLastStep,
		};

		// FIX M-a: freeze progress (and its enabledStepIds array) before caching
		// so `snapshot.progress.enabledStepIds.push(...)` (or reassigning a field)
		// can't corrupt the shared reference returned across reads for this
		// stateVersion. Freezing an already-frozen object is a safe no-op.
		Object.freeze(progress.enabledStepIds);
		Object.freeze(progress);
		this.cachedProgress = progress;
		this.cachedProgressVersion = this.stateVersion;

		return progress;
	}

	/**
	 * The way forward as far as it can be told without waiting, for
	 * `progress.isLastStep`. This is the one place where the wizard calls a
	 * transition and a guard **on its own**, to describe the state it is in,
	 * and not because somebody navigates. Three rules follow from that:
	 *
	 * - **once per step and data.** The answer is kept (`forwardPeek`) while
	 *   the wizard is on the same step with the same data object, so a read of
	 *   the snapshot after a write that changed neither (a validation verdict,
	 *   a status, the completion) calls no user code again;
	 * - **nothing is left unhandled.** A transition or a guard that returns a
	 *   promise cannot be waited for here: the answer is "unknown", and the
	 *   promise is kept an eye on, so that its rejection is never an unhandled
	 *   one;
	 * - **a failure is reported once, for the state it was found in.** A
	 *   callback that throws and a promise that rejects are the same failure:
	 *   it goes to `onError` (phase `"transition"`), outside the call stack of
	 *   the snapshot read, at most once per peek, and only while the wizard is
	 *   still on that step with that data and has not been destroyed. A
	 *   rejection that arrives after the wizard has moved on, was reset or was
	 *   destroyed is dropped: it says nothing about the state anybody sees.
	 *
	 * The navigation that needs the answer asks again and reports its own
	 * failure (`goNext()` rejects).
	 */
	private peekNextStep(): SyncResolution {
		const stepId = this.state.currentStepId;
		const data = this.state.data;
		const known = this.forwardPeek;
		if (known && known.stepId === stepId && known.data === data) {
			return known.resolution;
		}

		let reported = false;
		const report = (error: unknown): void => {
			if (
				reported ||
				this.isDestroyed ||
				this.state.currentStepId !== stepId ||
				this.state.data !== data
			) {
				return;
			}
			reported = true;
			this.handleError(error, "transition");
		};
		// A transition and a guard are part of a step's skeleton: the load of a
		// lazy implementation (WIZ-013) cannot change either.
		// Deferred: a user `onError` that reads the snapshot must not re-enter
		// the computation it is called from. A rejection is reported the same
		// way, from a task of its own: the promise this method derives with
		// `then()` always fulfils, whatever `onError` does.
		const later = (error: unknown): void => queueMicrotask(() => report(error));
		const resolution = this.resolveNextStepSync(this.currentStep, data, {
			threw: later,
			pending: (promise) => {
				try {
					promise.then(undefined, later);
				} catch (error) {
					// A thenable whose `then` throws.
					later(error);
				}
			},
		});
		this.forwardPeek = { stepId, data, resolution };
		return resolution;
	}

	/**
	 * Best-effort synchronous resolution of the next step, mirroring the async
	 * `resolveNextStep()` for the synchronously-resolvable cases (static
	 * transitions, boolean / synchronous guards, synchronous conditional/resolver
	 * branches). Returns a tri-state (FIX F2/F3):
	 * - `resolved` when a next step is determined synchronously,
	 * - `terminal` when there is definitively no next step,
	 * - `unknown` when it cannot be determined synchronously (async transition or
	 *   guard, a user callback threw, a dangling reference, or a cycle).
	 * Never throws: every user call is wrapped and downgraded to `unknown`. A
	 * callback that threw is handed to `found.threw`, and a promise that a
	 * callback returned, which this resolution cannot wait for, to
	 * `found.pending`; the resolution stops at the first of either, so it
	 * hands over at most one.
	 */
	private resolveNextStepSync(
		currentStep: WizardStepDefinition<T>,
		data: T,
		found: {
			threw: (error: unknown) => void;
			pending: (promise: PromiseLike<unknown>) => void;
		},
	): SyncResolution {
		const ctx = this.context;
		const isPromise = (v: unknown): v is PromiseLike<unknown> =>
			typeof (v as { then?: unknown })?.then === "function";

		const resolveTransitionSync = (
			transition: WizardStepDefinition<T>["next"],
		): SyncResolution => {
			if (!transition) {
				return { kind: "terminal" };
			}
			switch (transition.type) {
				case "static":
					return { kind: "resolved", stepId: transition.to };
				case "conditional": {
					for (const branch of transition.branches) {
						let canProceed: unknown;
						try {
							canProceed = branch.when(data, ctx);
						} catch (err) {
							found.threw(err);
							return { kind: "unknown" };
						}
						if (isPromise(canProceed)) {
							found.pending(canProceed);
							return { kind: "unknown" };
						}
						if (canProceed) {
							return { kind: "resolved", stepId: branch.to };
						}
					}
					// All branches evaluated false ⇒ definitively terminal.
					return { kind: "terminal" };
				}
				case "resolver": {
					let resolved: unknown;
					try {
						resolved = transition.resolve(data, ctx);
					} catch (err) {
						found.threw(err);
						return { kind: "unknown" };
					}
					if (isPromise(resolved)) {
						found.pending(resolved);
						return { kind: "unknown" };
					}
					return resolved
						? { kind: "resolved", stepId: resolved as StepId }
						: { kind: "terminal" };
				}
				default:
					return { kind: "terminal" };
			}
		};

		const evaluateGuardSync = (
			guard: WizardStepDefinition<T>["enabled"],
		): boolean | "unknown" => {
			if (guard === undefined) {
				return true;
			}
			if (typeof guard === "boolean") {
				return guard;
			}
			let result: unknown;
			try {
				result = guard(data, ctx);
			} catch (err) {
				found.threw(err);
				return "unknown";
			}
			if (isPromise(result)) {
				found.pending(result);
				return "unknown";
			}
			return result as boolean;
		};

		const visited = new Set<StepId>();
		let res = resolveTransitionSync(currentStep.next);

		while (res.kind === "resolved") {
			const stepId = res.stepId;
			if (visited.has(stepId)) {
				// Cycle: cannot determine the terminal state synchronously.
				return { kind: "unknown" };
			}
			visited.add(stepId);

			const step = this.definition.steps[stepId];
			if (!step) {
				// Dangling reference: unknown, not terminal.
				return { kind: "unknown" };
			}

			const isEnabled = evaluateGuardSync(step.enabled);
			if (isEnabled === "unknown" || isEnabled) {
				// Unknown (async) guard is optimistically treated as enabled so a
				// step with an async guard does not spuriously flag isLastStep.
				return { kind: "resolved", stepId };
			}

			res = resolveTransitionSync(step.next);
		}

		return res; // "terminal" or "unknown"
	}

	/**
	 * Gets the status of a specific step
	 */
	getStepStatus(stepId: StepId): StepStatus {
		return this.state.stepStatuses[stepId];
	}

	/**
	 * Manually overrides the status of a specific step.
	 * Emits an onStateChange event. A status set here is the application's:
	 * `validateAll({ updateStatuses: true })` never takes an `"error"` off that
	 * was set (or set again) with this method.
	 */
	setStepStatus(stepId: StepId, status: StepStatus): void {
		if (this.isDestroyed) {
			return;
		}
		if (!this.definition.steps[stepId]) {
			throw new WizardNavigationError(
				`Step "${stepId}" not found`,
				stepId,
				"not-found",
			);
		}
		this.setStepStatusInternal(stepId, status);
		this.notifyStateChange();
	}

	/**
	 * Logs debug message if debug mode is enabled
	 */
	private debug(message: string): void {
		if (this.context.debug) {
			console.log(`[WizardMachine] ${message}`);
		}
	}

	/**
	 * Handles errors: wraps non-Errors, fires events.onError (unchanged signature),
	 * then dispatches to plugin onError hooks with an ErrorContext (WIZ-007).
	 */
	private handleError(
		error: unknown,
		phase: ErrorContext<T>["phase"] = "transition",
		stepId?: StepId,
	): void {
		const err = error instanceof Error ? error : new Error(String(error));
		this.events.onError?.(err);
		// WIZ-007: build the ErrorContext and dispatch to plugins (isolated; a
		// throw inside a plugin's onError is swallowed by the host — no recursion).
		const ctx: ErrorContext<T> = {
			stepId: stepId ?? this.state.currentStepId,
			phase,
			data: this.state.data as never,
		};
		void this.pluginHost.dispatchError(err, ctx);
	}

	/**
	 * Runs a navigation or a submit as the operation that owns the wizard.
	 *
	 * Refused at the door, before any user code and without a report: on a
	 * destroyed machine (`WizardDestroyedError`), with an aborted signal
	 * (`WizardAbortError`) and while another operation holds the lock
	 * (`WizardNavigationError`, reason `"busy"`).
	 *
	 * `body` gets the operation and must check `droppedAs(op)` after every
	 * `await` up to its commit (`isSuperseded(op)` after it), and return what
	 * that says. An error it throws is reported once (phase `"submit"` for a
	 * submit, `"transition"` otherwise) and rethrown, with two exceptions that
	 * were reported where they arose: a `WizardValidationError` and a reported
	 * `WizardStepLoadError`. An error of an operation that was superseded
	 * meanwhile is not reported at all and the operation resolves as
	 * `"superseded"`: the request that failed belongs to a session that is
	 * over, and `onError` would deliver it against the state of the new one.
	 *
	 * The lock is released only if this operation still holds it.
	 */
	private async runOperation(
		kind: "navigation" | "submit",
		body: (op: Operation) => Promise<OperationOutcome>,
	): Promise<OperationOutcome> {
		this.ensureNotDestroyed();
		this.checkAborted();
		this.ensureNotBusy();

		const op: Operation = { kind, generation: this.generation };
		this.activeOperation = op;
		try {
			return await body(op);
		} catch (error) {
			if (this.isSuperseded(op)) {
				return "superseded";
			}
			if (
				!(error instanceof WizardValidationError) &&
				!this.isReportedLoadError(error)
			) {
				this.handleError(error, kind === "submit" ? "submit" : "transition");
			}
			throw error;
		} finally {
			if (this.activeOperation === op) {
				this.activeOperation = undefined;
			}
		}
	}
}
