import {
	describeValue,
	isInstanceOf,
	messageOf,
	toError,
	WizardAbortError,
	WizardConfigurationError,
	WizardDestroyedError,
	WizardError,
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
	asDataPatch,
	getComposedHookParts,
	type LifecycleFn,
	type LifecycleKey,
	loadStepDefinition,
	mergeDataPatches,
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
	/**
	 * Whether `goPrevious()` can go back through the history: the history
	 * holds an earlier step. `false` on a completed wizard, which refuses Back.
	 */
	canGoBack: boolean;
	validationErrors?: Record<string, string>;
	stepStatuses: Record<StepId, StepStatus>;
	progress: WizardProgress;
	/**
	 * WIZ-013: true while the implementation of the current step (or of the
	 * step being navigated to) is loading. Transient — never serialized.
	 */
	isLoadingStep: boolean;
	/**
	 * True while the wizard is entering the step a session starts on: from
	 * the construction of the machine, a `reset()` (and the reset that ends a
	 * `cancel()`) until that step's `onEnter` has settled, after the load of
	 * a lazy initial step and the refresh of function `enabled` guards, and
	 * `onStepEnter` has been fired. The state change that ends the entry says
	 * `false`, also when the entry failed (the error goes to `onError` as
	 * before) or was skipped because the load failed. An entry with nothing
	 * to wait for (no `onEnter`, no lazy load, no function guard) ends within
	 * the call that starts it, and the flag is never on for it.
	 *
	 * A flag, not a lock: nothing is refused while it is on, so code that
	 * navigates right after construction works as before (`isBusy` stays
	 * `false`). It is `false` while the wizard is on another step (a move
	 * made during the entry), after a `restore()` (which drops a pending
	 * entry, see `restore()`) and on a destroyed machine. Transient — never
	 * serialized.
	 */
	isEntering: boolean;
}

/**
 * Versioned internal state: everything in the snapshot except the derived
 * `progress` and the transient `isLoadingStep` (WIZ-013) and `isEntering`
 * flags, which are merged in by the `snapshot` getter.
 */
type InternalState<T> = Omit<
	WizardState<T>,
	"progress" | "isLoadingStep" | "isEntering"
>;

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
 * Events emitted by the wizard machine.
 *
 * **Every listener is an observer.** A listener that throws (or an
 * `onCancel` that rejects) is reported through `onError`, and through the
 * plugins' `onError`, with the phase of what the wizard was doing
 * (`onStepEnter` / `onStepLeave`: `"transition"`, `"lifecycle"` for the entry
 * of the first step; `onSubmit` / `onComplete`: `"submit"` inside `submit()`,
 * `"transition"` inside `goNext()`; `onReset` / `onCancel`: `"lifecycle"`;
 * `onValidation`: `"validation"`; `onDataChange`: `"data"`;
 * `onStateChange`: `"state"`), and changes nothing else: the operation goes on
 * to its documented end (the state change that announces it, the plugins'
 * `afterTransition`, the entry of the first step, the flags it turns off)
 * and resolves the outcome it reached. A throwing `onEnter` of a target still
 * takes the move back: that is a hook, not a listener. A listener that ends
 * the session (`reset()`, `restore()`, `cancel()`, `destroy()`) is obeyed
 * first, and its throw is then not reported. A throwing `onError` cannot be
 * reported through itself: it is logged with `console.error`, and the
 * plugins still hear of the error.
 */
export interface WizardEvents<T> {
	onStateChange?: (state: WizardState<T>) => void;
	/**
	 * Fired when a step has been entered: its `onEnter` has succeeded. A throw
	 * does not take the entry back; it is reported after the plugins'
	 * `afterTransition`.
	 */
	onStepEnter?: (stepId: StepId, data: T) => void;
	/** Fired right before a step is left. A throw does not keep the wizard there. */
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
	/**
	 * Fired after the `onSubmit` of a step has answered, with the data as it is
	 * then: when `onSubmit` returned a patch, the data with the patch.
	 */
	onSubmit?: (stepId: StepId, data: T) => void;
	/**
	 * Fired when the wizard has completed, after the state change that says so
	 * and after every plugin's `onComplete`. `data` is the payload that was
	 * validated and handed to `definition.onComplete` (a copy captured before
	 * that handler was called), not whatever the wizard's data holds by then.
	 * The last recipient of a completion: the place to reset or tear down.
	 */
	onComplete?: (data: T) => void;
	/**
	 * Fired by `cancel()` before the machine is reset. May be async: the
	 * cancel waits for it. A throw or a rejection is reported (phase
	 * `"lifecycle"`) after the reset, and the cancel resolves.
	 */
	onCancel?: (data: T) => void | Promise<void>;
	/**
	 * Fired after `reset()` (and after `cancel()`'s implicit reset). A throw
	 * is reported (phase `"lifecycle"`); the reset goes on (the plugins hear
	 * of it, and the first step is entered) and `reset()` does not throw.
	 */
	onReset?: () => void;
	onError?: (error: Error) => void;
	/**
	 * Fired AFTER a data mutation (updateField / updateData / setData) that
	 * actually changes at least one top-level field. NOT fired on reset(),
	 * restore(), or navigation. `changedFields` are the top-level keys whose
	 * value changed (Object.is comparison). See WIZ-010.
	 *
	 * Called once per change, in the order the changes were made, before the
	 * field watchers and the plugins hear of the same change. `prevData` and
	 * `nextData` are the data before and after that change.
	 *
	 * **Writing from here** is how a dependent field is kept: the write is
	 * made at once (`snapshot.data` and `onStateChange` have it when the call
	 * returns) and is announced as a change of its own after this one has
	 * reached every watcher and plugin. The same holds for a write from a
	 * field watcher, from a plugin's `onDataChange` and from the
	 * `onStateChange` of a write. Listeners that answer every change with
	 * another one are stopped: a write that is the 101st link of a chain of
	 * writes, each made in response to the one before, is not made, and
	 * `onError` is told (phase "data"). Any number of writes made side by
	 * side in response to one change is fine.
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

/**
 * How long a chain of writes may be, each made in response to the one before
 * (from `onDataChange`, a field watcher, a plugin or the `onStateChange` of
 * the write), before the wizard takes the listeners for a loop and refuses
 * the next write (see `writeData`). It is a depth, not a count: a listener
 * may make any number of writes side by side in response to one change. A
 * real cascade of dependent fields is a handful of links.
 */
const MAX_DATA_CHANGE_DEPTH = 100;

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

/** What the commit of a move changed, for `rollBackMove`. */
interface MoveRecord<T> {
	readonly state: InternalState<T>;
	readonly history: StepId[];
	readonly targetWasVisited: boolean;
	readonly pendingInitialEntryGen: number | undefined;
	readonly errorMarks: Map<StepId, StepStatus>;
	/** The entry of the first step that was pending (`initialEntry`). */
	readonly initialEntry: object | undefined;
	/** `enteringGen` (`snapshot.isEntering`) of before the commit. */
	readonly enteringGen: number | undefined;
}

/**
 * A move that has been committed and whose target's `onEnter` is pending:
 * it can still be taken back, and `serialize()` reports `before` meanwhile.
 */
interface ProvisionalMove<T> {
	readonly stepId: StepId;
	readonly before: MoveRecord<T>;
	/**
	 * The entry of the first step that this move took away waits here, at
	 * its gate (`entryTurn()`), for the move to be decided: called once the
	 * move is kept or taken back, and when the session ends.
	 */
	readonly waiters: Array<() => void>;
}

/**
 * What the entry of the first step yields to its driver (`driveEntry()`): a
 * wait, as the call that starts it (the user code: a load, a part of
 * `onEnter`, the guards), which the driver makes and awaits; or nothing, to
 * pass the gate after user code that ran in the entry itself (a listener).
 */
type EntryStep = (() => unknown) | undefined;

/** The body of an entry of the first step (`driveEntry()`). */
type EntryBody = Generator<EntryStep, void, unknown>;

/**
 * What `Function.prototype.toString` gives for the intrinsic `Object` of a
 * realm, and for no function written in JavaScript (`restore()`'s check of
 * plain data from another realm).
 */
const INTRINSIC_OBJECT_SOURCE =
	/^function Object\(\) \{\s*\[native code\]\s*\}$/;

/**
 * Whether `value` is a record (`restore()`'s envelope, `validationErrors`,
 * `stepStatuses`). Never throws: a value that cannot be looked at (a revoked
 * proxy, on which `Array.isArray` throws) is no record.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
	try {
		return (
			typeof value === "object" &&
			value !== null &&
			!Array.isArray(value) &&
			// Realm-safe: a payload parsed in another realm (an iframe) has
			// another `Object.prototype`.
			Object.prototype.toString.call(value) === "[object Object]"
		);
	} catch {
		return false;
	}
}

/**
 * Whether `value` is plain data for `restore()`. The data is installed as a
 * copy of its own fields: it must be a plain object, or its prototype (a
 * class's methods, getters, inherited fields) would be silently dropped
 * (FINDING-72). Plain: no prototype, or the `Object.prototype` of any realm.
 * Told by the prototype alone, not by `Object.prototype.toString`, which a
 * `Symbol.toStringTag` of the data's own changes (FINDING-80). Another
 * realm's `Object.prototype` ends its chain, and its own `constructor` is
 * that realm's intrinsic `Object`, whose own `prototype` is it; a prototype
 * that only names `Object` as its constructor is not it (FINDING-79). A
 * built-in object under such a prototype passes here and is refused by the
 * same check of its copy (FINDING-85, FINDING-86). Never throws: a value
 * that cannot be looked at is not plain.
 */
function isPlainObject(value: unknown): value is Record<string, unknown> {
	try {
		if (typeof value !== "object" || value === null || Array.isArray(value)) {
			return false;
		}
		const proto: unknown = Object.getPrototypeOf(value);
		if (proto === null || proto === Object.prototype) {
			return true;
		}
		if (
			typeof proto !== "object" ||
			proto === null ||
			Object.getPrototypeOf(proto) !== null
		) {
			return false;
		}
		const ctor: unknown = Object.getOwnPropertyDescriptor(
			proto,
			"constructor",
		)?.value;
		return (
			typeof ctor === "function" &&
			Object.getOwnPropertyDescriptor(ctor, "prototype")?.value === proto &&
			INTRINSIC_OBJECT_SOURCE.test(Function.prototype.toString.call(ctor))
		);
	} catch {
		return false;
	}
}

function isStepIdList(value: unknown[]): value is StepId[] {
	return value.every((stepId) => typeof stepId === "string");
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
 * validator was given (`WizardMachine.dataRevision`). Until the operation is
 * **committed**, a change of the data makes it *outdated* (`droppedAs(op)`):
 * it stops at its next step like a superseded one, so no user code runs on
 * data this operation did not validate.
 *
 * **Committed** (`committed`) is the fourth thing, and it is not the same as
 * owning the session. It is the point of no return of what the operation
 * does: the step has been left (`"move"`, set by `navigateToStep` together
 * with the history, the statuses and the current step), or the validated
 * payload is being handed to `definition.onComplete` (`"completion"`, set by
 * `complete`). The two notions answer different questions:
 *
 * - *before* the commit both an ended session and a changed data revision
 *   drop the operation, and a request of it that fails then is dropped with
 *   it, quietly (`runOperation`);
 * - *after* the commit a later edit of the data changes nothing: the move
 *   was made, the completion handler was called. A failure from here on is
 *   a genuine one and is reported whatever was typed meanwhile. Only the end
 *   of the session still stops the operation: no further event, no plugin,
 *   no report.
 *
 * **Where an operation checks.** Not only after an `await`: after *every
 * call into user code*. A listener, a watcher, an updater or the synchronous
 * part of a hook can reset, restore, cancel or destroy the wizard, or write
 * its data, before it returns, and the machine then resumes on the very next
 * line. So each call of an event, a hook, a plugin or a guard is followed by
 * `droppedAs(op)` (before the commit) or `isSuperseded(op)` (after it) before
 * anything is written, announced to the next recipient or asked.
 */
interface Operation {
	readonly kind: "navigation" | "submit" | "cancel";
	/** The session (`generation`) the operation started in. */
	readonly generation: number;
	/** What the operation's own validation left for it (`runValidation`). */
	validation?: OperationValidation;
	/**
	 * The point of no return, once the operation has passed it (see above):
	 * `"move"` when the step has been left, `"completion"` when the payload
	 * was handed to `definition.onComplete`.
	 */
	committed?: "move" | "completion";
	/**
	 * The state change that announces the move or the completion has been
	 * delivered (`notifyStateChange`). From then on the operation is `"done"`
	 * whatever ends the session afterwards: the wizard moved or completed, and
	 * everyone who follows its state was told.
	 */
	announced?: boolean;
	/**
	 * The `WizardValidationError` this operation raised for its own invalid
	 * step (`settleValidation`). It was reported where it arose and is the
	 * operation's own decision: `runOperation` rethrows it as it is.
	 */
	refusal?: WizardValidationError;
}

/** The record one operation keeps of its validation. */
interface OperationValidation {
	/**
	 * The data revision the operation was decided on: `dataRevision` when
	 * the validator was called, moved on by a write the operation makes
	 * itself (the patch its `onSubmit` returned, `applyOperationPatch`).
	 */
	dataRevision: number;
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
	/**
	 * True exactly while one of its handlers is being *called* (the
	 * synchronous part of the call, up to the handler's first `await`): a
	 * `cancel()` made then comes from the handler itself and must not be
	 * handed the promise that waits for that handler.
	 */
	inHandler: boolean;
}

/**
 * How a navigation (`goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep`) or
 * a `submit()` ended when it did not reject. What their promises resolve:
 *
 * - `"done"`: it ran to its end in the session it started in. The wizard
 *   moved, or completed, or (`submit()` on a step that has a next step) the
 *   step was submitted, or (`goTo()`) it was already on the step it was sent
 *   to;
 * - `"vetoed"`: a plugin's `beforeTransition` returned `false`. Nothing
 *   moved, nothing is reported;
 * - `"superseded"`: the session ended (`reset()` / `cancel()` / `restore()`)
 *   or the machine was destroyed before the move or the completion had been
 *   announced (`onStateChange`), whether the operation was waiting for user
 *   code or being called back by it. Nothing more of it is committed,
 *   announced or reported. A session that ends after the announcement (a
 *   listener of the state change, of `onComplete` or a plugin's
 *   `afterTransition` resets or destroys the wizard) does not undo the
 *   outcome: the operation is `"done"`, and only the deliveries after that
 *   point are skipped;
 * - `"outdated"`: the data changed after the operation's validator was
 *   called and before the operation was committed, and it was dropped at its
 *   next step. The session goes on: the same call made again validates the
 *   data as it is then.
 *
 * Only `"done"` is a move that was made. A refusal (invalid data, no step to
 * go to, a disabled target, a busy or completed wizard) and a failure of user
 * code are rejections, not outcomes.
 *
 * **One precedence**, wherever more than one applies: `"superseded"` first
 * (nothing of a session that is over counts), then `"outdated"` (the plugins
 * were asked about data the wizard no longer holds, so what they said is
 * void), then `"vetoed"`, then `"done"`. A plugin that says no after it
 * changed the data did not veto: the move was outdated before it answered.
 *
 * A caller that only awaits the promise can go on ignoring the value; the
 * bindings of `@wizardkit/state` resolve `true` for `"done"` and `false` for
 * the other three.
 */
export type NavigationOutcome = "done" | "vetoed" | "superseded" | "outdated";

/** The internal name of {@link NavigationOutcome}. */
type OperationOutcome = NavigationOutcome;

/** What `validate()` resolves when no verdict can be given. */
function validationUnavailable(): ValidationResult {
	return { valid: false, errors: { general: "Validation error occurred" } };
}

/** What `validateAll()` resolves when no summary can be given. */
function validationSummaryUnavailable(): ValidationSummary {
	return {
		valid: false,
		steps: [],
		firstInvalidStepId: null,
		invalidStepIds: [],
	};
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
	 * The data changes that were made and not announced yet, in the order of
	 * the writes (`writeData`), each with the session it was made in. A write
	 * that is made while a change is being announced (a listener that keeps a
	 * dependent field) waits here until that announcement has reached
	 * everyone: see `deliverDataChanges`.
	 */
	private dataNotifications: {
		prev: T;
		next: T;
		changedFields: (keyof T)[];
		gen: number;
		/** How many writes caused this one, itself included (`writeData`). */
		depth: number;
	}[] = [];
	/** True while `deliverDataChanges` is working the queue off. */
	private deliveringDataChanges = false;
	/**
	 * The depth of the write whose state change or data change is being
	 * announced right now (0 when none is): a write made meanwhile is caused
	 * by it and is one deeper (`MAX_DATA_CHANGE_DEPTH`).
	 */
	private dataChangeDepth = 0;
	/** A refused write is being reported: a refusal inside that report is not. */
	private reportingRefusedWrite = false;
	/**
	 * "Stop" for the questions that are asked outside an operation
	 * (`getNextStepId()` and its kin): they are about one data object and
	 * finish across a reset, and ask nothing further once the machine is
	 * destroyed.
	 */
	private readonly destroyed = (): boolean => this.isDestroyed;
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
	 * The generation whose entry of the initial step is pending
	 * (`snapshot.isEntering`, FINDING-4): set when a session begins with that
	 * entry (the constructor, `reset()`), cleared by the entry itself right
	 * before the state change that ends it. Like `loadingStep` it is kept
	 * outside `_state`. A session that ends (reset / cancel / restore /
	 * destroy) makes it stale: the flag is read against the generation.
	 */
	private enteringGen: number | undefined;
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
	 * The move whose target is being entered, while it can still be taken
	 * back (see `serialize()`). Dropped by the end of the entry, and by a
	 * `reset()` or a `restore()`, which replace the state.
	 */
	private provisionalMove: ProvisionalMove<T> | undefined;
	/**
	 * The entry of the first step that `initializeFirstStep()` is running, by
	 * identity. A committed move takes it away (the user left the step: the
	 * entry announces nothing more, FINDING-63), and a move that is taken back
	 * (its target failed to enter) gives it back.
	 */
	private initialEntry: object | undefined;
	/**
	 * @param plugins Optional plugins to register at construction time.
	 *   Each plugin's `onInit` is dispatched fire-and-forget and may run
	 *   concurrently with the initial step's `onEnter` — plugins must not
	 *   assume `onInit` has completed before their first hook fires. A plugin
	 *   object that is still attached to another wizard is taken over from it
	 *   (see `use()`).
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
		// A hook nobody awaits reports a failure with the step and the data it
		// was called on (`origin`), however late the failure arrives.
		this.pluginHost = new PluginHost<T>(
			(err, phase, origin) =>
				this.handleError(err, phase, origin?.stepId, origin?.data as T),
			() => ({
				stepId: this.state.currentStepId,
				data: this.state.data as DeepReadonly<T>,
			}),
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
		// Register constructor plugins in array order. A plugin object that is
		// still attached to another wizard is taken over (see `use()`).
		if (plugins) {
			this.pluginHost.addAll(plugins);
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
	 * The entry of the first step (the constructor, `reset()`): a lazy load,
	 * the step's `onEnter`, `onStepEnter`, the refresh of function guards and
	 * the state change that ends it (`snapshot.isEntering`, FINDING-4).
	 *
	 * The entry is a generator (`firstStepEntry()`) run by `driveEntry()`
	 * through its gate (`entryTurn()`), which lets the entry go on only while
	 * it is the entry of the wizard's state: the session it began in (FIX 2:
	 * a superseded reset / cancel does not fire `onStepEnter` or
	 * `onStateChange`), the wizard alive, and its identity (`initialEntry`)
	 * still in place.
	 *
	 * A committed move takes the identity away: the user left the step, and
	 * the entry is over, eager or lazy, also when the user comes back before
	 * it has settled (the return is an entry of its own, FINDING-63). Its
	 * pending wait runs to its end, but nothing comes of it: no further part
	 * of a composed `onEnter`, no `onStepEnter`, no report, no state change
	 * (FINDING-71). While the move that took it is still provisional (its
	 * target being entered), the gate waits for the move to be decided
	 * (`ProvisionalMove.waiters`): a move that is taken back gives the
	 * identity back and the entry goes on from where it was, as if it had
	 * settled in place (FINDING-70); a move that is kept, or a session that
	 * ends meanwhile, ends the entry. One gate for every wait, so that no
	 * continuation can resume on a state it does not belong to (FINDING-76,
	 * FINDING-77), also after user code that failed at once (FINDING-82).
	 */
	private initializeFirstStep(): void {
		const gen = this.generation;
		// `snapshot.isEntering` is on until this entry ends, when it has
		// something to wait for. A reset() has set it already, before its own
		// state change.
		if (this.entryWillWait()) {
			this.enteringGen = gen;
		}
		const entry = {};
		this.initialEntry = entry;
		void this.driveEntry(this.firstStepEntry(gen, entry), () =>
			this.entryTurn(gen, entry),
		);
	}

	/**
	 * Runs an entry of the first step (`initializeFirstStep()`, and the
	 * replay of an entry a failed load skipped: `replayInitialEntry()`), and
	 * is its only continuation. Every piece of user code the entry waits for
	 * is called here, under one `try`, and whatever it does, settles,
	 * rejects or throws at once, the outcome reaches the entry only through
	 * the gate `turn`: `true` while the entry may go on, `false` once it is
	 * over (the generator is returned: its `finally` runs), or a promise to
	 * wait for before asking again. The gate is passed in the same
	 * synchronous run in which the entry goes on to call user code or
	 * announce anything. An entry that yields nothing passes the gate after
	 * user code it called itself (a listener).
	 */
	private async driveEntry(
		body: EntryBody,
		turn: () => boolean | Promise<void>,
	): Promise<void> {
		let next = body.next();
		while (!next.done) {
			const wait = next.value;
			let outcome: { value: unknown } | { error: unknown } = {
				value: undefined,
			};
			if (wait) {
				try {
					outcome = { value: await wait() };
				} catch (error) {
					outcome = { error };
				}
			}
			for (let pass = turn(); pass !== true; pass = turn()) {
				if (pass === false) {
					body.return();
					return;
				}
				await pass;
			}
			next =
				"error" in outcome
					? body.throw(outcome.error)
					: body.next(outcome.value);
		}
	}

	/**
	 * The gate of the entry `entry` of session `gen` (`initializeFirstStep()`):
	 * `true` while it may go on, `false` once it is over, and a promise when a
	 * move that took it away can still be taken back (released when that move
	 * is decided, or the session ends: `releaseEntryWaiters()`).
	 */
	private entryTurn(gen: number, entry: object): boolean | Promise<void> {
		if (this.ownsEntry(gen, entry)) {
			return true;
		}
		const provisional = this.provisionalMove;
		if (
			this.generation !== gen ||
			this.isDestroyed ||
			provisional?.before.initialEntry !== entry
		) {
			return false;
		}
		return new Promise<void>((resolve) => {
			provisional.waiters.push(resolve);
		});
	}

	/** Whether the entry `entry` of session `gen` is the wizard's entry now. */
	private ownsEntry(gen: number, entry: object): boolean {
		return (
			this.generation === gen &&
			!this.isDestroyed &&
			this.initialEntry === entry
		);
	}

	/**
	 * The steps of the entry of the first step, for `driveEntry()`: every
	 * `yield` hands the driver the user code to wait for (or nothing, to pass
	 * the gate after a listener), and the code after it runs only once the
	 * gate has let the entry go on (the outcome of the wait comes back as the
	 * value of the `yield`, or is thrown there). However the entry ends, its
	 * `isEntering` ends with it (`finally`).
	 */
	private *firstStepEntry(gen: number, entry: object): EntryBody {
		try {
			yield* this.firstStepEntrySteps(gen, entry);
		} finally {
			this.endEntering(gen);
		}
	}

	private *firstStepEntrySteps(gen: number, entry: object): EntryBody {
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
			!this.ownsEntry(gen, entry) || this.state.currentStepId !== initialStepId;
		let entered = true;
		while (this.needsLoad(initialStepId)) {
			this.initialLoadInFlightGen = gen;
			let prepared: PrepareResult;
			try {
				prepared = (yield () =>
					this.prepareSteps([initialStepId], [], left, false)) as PrepareResult;
			} finally {
				if (this.initialLoadInFlightGen === gen) {
					this.initialLoadInFlightGen = undefined;
				}
			}
			if (prepared.status === "stale") {
				// The wizard left the step while it loaded, and the move has been
				// taken back since (the gate let the entry go on): the step is
				// prepared again. A load that succeeded is there at once, one
				// that failed is tried again.
				continue;
			}
			if (prepared.status === "failed") {
				entered = false;
				this.pendingInitialEntryGen = gen;
			}
			break;
		}

		if (entered) {
			try {
				yield* this.enterHookWaits(this.resolvedStep(initialStepId));
			} catch (error) {
				// The entry has ended, failed: the flag goes off with a state
				// change of its own, before the error is reported.
				this.endEntering(gen);
				this.notifyStateChange();
				yield;
				this.handleError(error, "lifecycle");
				return;
			}
			yield* this.announceEntry(initialStepId);
		}
		// Recompute "skipped" for function `enabled` guards against the initial
		// data (constructor and reset re-entry). Folded into the notify below.
		// A refresh during which the entry was taken away has thrown its
		// answers away (FINDING-71); when the entry is given back, the guards
		// are asked again.
		let guardRefresh: GuardRefresh | undefined;
		if (this.hasFunctionGuards) {
			for (;;) {
				let lost = false;
				const refresh = (yield () =>
					this.refreshGuardStatuses(
						() => (lost ||= !this.ownsEntry(gen, entry)),
					)) as GuardRefresh | undefined;
				if (!lost) {
					guardRefresh = refresh;
					break;
				}
			}
		}
		// FIX 7: emit a state change after the awaited onEnter so async onEnter
		// side effects reach subscribers (harmless when there are none yet).
		// It is the state change that ends the entry: `isEntering` is off.
		this.endEntering(gen);
		this.notifyStateChange();
		if (guardRefresh?.failure) {
			yield;
			this.handleError(guardRefresh.failure.error, "transition");
		}
	}

	/**
	 * The waits of a step's `onEnter` in an entry of the first step: one per
	 * part of a composed hook (skeleton + loaded, FINDING-77), so that the
	 * next part runs only once the gate lets the entry go on. Both parts are
	 * handed the same data.
	 */
	private *enterHookWaits(step: WizardStepDefinition<T>): EntryBody {
		const hook = step.onEnter;
		if (!hook) {
			return;
		}
		const data = this.state.data;
		const parts = getComposedHookParts(hook);
		if (parts) {
			for (const part of parts) {
				yield () => part(data, this.context);
			}
		} else {
			yield () => hook.call(step, data, this.context);
		}
	}

	/**
	 * `onStepEnter` of the first step in an entry. An observer: a throw is
	 * reported and the entry goes on to its end. The listener, and the report,
	 * may have ended the entry: each is followed by the gate, so that nothing
	 * more of it is asked or announced then.
	 */
	private *announceEntry(stepId: StepId): EntryBody {
		const enterFailure = this.callObserver(() =>
			this.events.onStepEnter?.(stepId, this.state.data),
		);
		yield;
		if (enterFailure) {
			this.handleError(enterFailure.error, "lifecycle");
			yield;
		}
		this.debug(`Entered initial step: ${stepId}`);
	}

	/**
	 * Whether the entry of the initial step has something to wait for: a
	 * lazy load, an `onEnter`, or the refresh of function guards. An entry
	 * without any of them ends inside the call that starts it, and
	 * `isEntering` is never turned on for it.
	 */
	private entryWillWait(): boolean {
		const initialStepId = this.definition.initialStepId;
		return (
			this.hasFunctionGuards ||
			this.needsLoad(initialStepId) ||
			this.resolvedStep(initialStepId).onEnter !== undefined
		);
	}

	/** Ends the entry of `gen` (`snapshot.isEntering`), if it is still pending. */
	private endEntering(gen: number): void {
		if (this.enteringGen === gen) {
			this.enteringGen = undefined;
		}
	}

	/**
	 * `snapshot.isEntering`: the entry of the initial step that began this
	 * session is pending, the wizard is still on that step, and alive.
	 */
	private isEnteringInitialStep(): boolean {
		return (
			this.enteringGen === this.generation &&
			!this.isDestroyed &&
			this.state.currentStepId === this.definition.initialStepId
		);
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
			isEntering: this.isEnteringInitialStep(),
			progress: this.computeProgress(),
		};
		// FIX 8: shallow-freeze the snapshot and its stepStatuses to prevent
		// callers from mutating internal state. `data` is intentionally NOT
		// frozen (user data may legitimately be mutated / re-set via updateData).
		Object.freeze(snapshot.stepStatuses);
		return Object.freeze(snapshot);
	}

	/**
	 * Registers one or more plugins (chainable). Throws
	 * WizardConfigurationError, registering none of them, on a duplicate
	 * name. The plugins are registered first and then initialised, in order,
	 * as the plugins passed to the constructor are: each `onInit` fires
	 * immediately (fire-and-forget) and may run concurrently with any
	 * in-progress step lifecycle — plugins must not assume `onInit` has
	 * completed before their first hook fires.
	 *
	 * A plugin object serves one wizard at a time. One that is still attached
	 * to another wizard is **taken over**: that wizard calls the plugin's
	 * `destroy()` and goes on without it, and then the plugin is initialised
	 * here. Several plugins that are taken from one wizard are torn down
	 * there in the reverse of that wizard's registration order. A plugin
	 * that is registered on yet another wizard from inside such a
	 * `destroy()` stays there and is not registered here (the registration
	 * made last wins); a wizard that is destroyed meanwhile registers
	 * nothing. The same holds for the plugins passed to the constructor (see
	 * `WizardPlugin`).
	 */
	use(plugin: WizardPlugin<T>, ...more: WizardPlugin<T>[]): this {
		const registered = this.pluginHost.addAll([plugin, ...more]);
		this.pluginHost.dispatchInit(this.readonlyFacade, registered);
		return this;
	}

	/**
	 * Removes a plugin by name, invoking its destroy() first. No-op if absent.
	 * `destroy()` has been called when this returns; the promise settles when
	 * what it returned has. A `destroy()` that fails is reported through
	 * `onError` (phase "lifecycle"), to the remaining plugins as well.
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
	 * **Every plugin's `destroy()` has been called when `destroy()` returns.**
	 * The promise only waits for what those calls returned (a flush to a
	 * server). A caller that cannot await it, like the cleanup of an effect,
	 * still leaves every plugin torn down, so a wizard that is built from the
	 * same plugin objects in the same task starts them afresh. A `destroy()`
	 * that throws is reported through `onError` (phase "lifecycle"), also to
	 * the plugins registered before it, which are torn down after it; one that
	 * rejects later reaches `events.onError` only.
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
	 *   `updateData` updater is not called, and a write whose updater
	 *   destroyed the machine is not made). The field watchers are dropped:
	 *   `watchField` registers nothing and returns an unsubscribe function
	 *   that does nothing;
	 * - **the frozen state** keeps answering, with the state the wizard was
	 *   destroyed in and without calling any code of the application:
	 *   `snapshot`, `currentStep`, `serialize()`, `getStepStatus()`,
	 *   `visited`, `history`. `isBusy` and `snapshot.isEntering` are
	 *   `false`. A lazy step whose load
	 *   answers later is not installed: `currentStep` stays the object it
	 *   was. `snapshot.progress.isLastStep` is what the wizard last found out
	 *   for that step and data, and `false` when it was never asked (nobody
	 *   had read the snapshot since the last change): a destroyed machine
	 *   does not call the transition and the guard to find out;
	 * - **the questions that are answered by calling the application's
	 *   guards and transition resolvers** are answered "none" without calling
	 *   them: `getNextStepId()` and `getPreviousStepId()` resolve `null`,
	 *   `getAvailableSteps()` resolves `[]`, `canNavigateToStep()` resolves
	 *   `false`. One of them that is in flight when the machine is destroyed
	 *   asks no further guard and resolves the same;
	 * - `use()` throws `WizardConfigurationError`, as before.
	 */
	async destroy(): Promise<void> {
		if (!this.isDestroyed) {
			// End the session before the plugins are torn down: a plugin's
			// destroy() that calls back finds a machine that is already inert.
			this.supersedeOperations();
			// A machine that is kept (in a closure, a ref) does not keep the
			// listeners of the application alive.
			this.fieldWatchers.clear();
			this.dataNotifications.length = 0;
		}
		// Every plugin's destroy() has been called when this line returns; only
		// what they returned is awaited.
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
	 * Serializes the current wizard runtime state into a plain object: a
	 * state to resume from.
	 *
	 * **A move whose target is still being entered is not in it**
	 * (FINDING-51). While the `onEnter` of a navigation's target is pending,
	 * the move can still be taken back (a failing `onEnter` rolls it back),
	 * so `serialize()` reports the state that a rollback would leave: the
	 * step the move started from, with its statuses, history, visited list
	 * and validation state of before the move, and the data as it is now.
	 * `snapshot` shows the target meanwhile. Once the entry has succeeded the
	 * move is serialized like any other; a wizard destroyed (or a `cancel()`
	 * begun) during the entry keeps serializing the step the move started
	 * from, because the target was never entered. A draft saved by the
	 * persistence plugin therefore never holds a step whose entry failed,
	 * and a reload enters the target again.
	 */
	serialize(): WizardSerializedState<T> {
		const provisional = this.provisionalMove;
		const state = provisional ? provisional.before.state : this.state;
		const visited =
			provisional?.before.targetWasVisited === false
				? this.visited.filter((stepId) => stepId !== provisional.stepId)
				: this.visited;
		return {
			version: SERIALIZED_STATE_VERSION,
			currentStepId: state.currentStepId,
			data: this.cloneData(this.state.data),
			isValid: state.isValid,
			isCompleted: state.isCompleted,
			validationErrors: state.validationErrors
				? { ...state.validationErrors }
				: undefined,
			stepStatuses: { ...state.stepStatuses },
			visitedSteps: visited,
			history: provisional ? [...provisional.before.history] : this.history,
		};
	}

	/**
	 * Restores a previously serialized wizard runtime state.
	 *
	 * The state comes back as it was serialized, its validation state
	 * (`isValid`, `validationErrors`) and every step status included (also an
	 * explicit status of the current step, such as `"skipped"`): no validator
	 * runs, and the restore emits one `onStateChange` of its own. When the
	 * restored step is a lazy step that has not been loaded yet, it is loaded
	 * then, and the load is announced like any other: `isLoadingStep` on,
	 * then off (two more state changes). `serialize()` right after returns
	 * what was restored (a round trip; the current step is added to
	 * `visitedSteps` when a payload lacks it, and gets `"active"` when the
	 * payload has no status for it). Call `validate()` afterwards to have the
	 * restored step checked against its data; a navigation and `submit()`
	 * validate the step themselves, whatever `isValid` says. No step hook
	 * (`onEnter`, `onLeave`) is replayed. Every plugin whose `onInit` has been
	 * called is told with `onRestore` after the state change.
	 *
	 * **A payload is checked whole before anything changes.** The envelope
	 * and the type of every field (`version`, a known `currentStepId`, `data`
	 * a plain object that can be cloned, whose prototype is `null` or the
	 * `Object.prototype` of any realm, told by the prototype alone: an
	 * instance of a class is refused, a `Symbol.toStringTag` does not matter,
	 * and the copy that is installed must be a plain object too: a `Map` or a
	 * `Date` under a plain prototype is refused; `isValid` and `isCompleted`
	 * booleans, `validationErrors` absent, `null` or a record of strings,
	 * `history` and `visitedSteps` arrays of known step ids, `history` ending
	 * with the current step, `stepStatuses` a record of known statuses of
	 * known steps). Every field, and every entry of its lists and records, is
	 * read once: what is checked is what is installed. A payload that fails
	 * throws `WizardRestoreError` (for data
	 * that cannot be cloned, with the original error as `cause`) and changes
	 * nothing at all: the work in flight is not superseded and goes on, no
	 * field of the state is replaced, nothing is announced.
	 *
	 * Like `reset()`, a successful restore SUPERSEDES any in-flight async work:
	 * it bumps the abort generation, so a pending transition (e.g. `goNext()`
	 * awaiting `onLeave`), a pending `validate()`, and the constructor's /
	 * `reset()`'s pending initial-step `onEnter` resume as silent no-ops instead
	 * of committing over (or emitting against) the restored state.
	 *
	 * **A restore while the first step is being entered** (`snapshot.isEntering`:
	 * right after construction or a `reset()`, while the initial step's
	 * `onEnter` or lazy load is pending; the persistence plugin restores in
	 * `onInit`, exactly then) drops that entry. The `onEnter` that was called
	 * runs to its end, but nothing comes of it: `onStepEnter` is not fired
	 * for it, a failure it ends with is not reported, and the restored step
	 * is not entered (no step hook is replayed, as for any restore). The
	 * restore's one `onStateChange` already says `isEntering: false`: an
	 * indicator built on the flag ends there, where one built on
	 * `onStepEnter` would wait for ever.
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
		// Everything the restore puts in place is prepared and checked first: a
		// payload that is refused (`WizardRestoreError`) changes nothing at
		// all, and the work in flight goes on (FINDING-61).
		const prepared = this.prepareRestore(serializedState);

		// Supersede in-flight transitions / initial-step entry (mirrors reset())
		// and drop their lock.
		this.supersedeOperations();
		// The session this restore begins. Each announcement below is user code.
		const gen = this.generation;
		const over = () => this.generation !== gen;

		// WIZ-013: loads of the superseded generation no longer drive the flag.
		this.loadingStep = false;
		// The statuses of the restored state are its own: an "error" among them
		// is no mark of a validateAll() of this session.
		this.errorMarks.clear();
		this.provisionalMove = undefined;
		this.stepHistory = prepared.history;
		this.visitedSteps = prepared.visited;
		this.state = prepared.state;

		// The validation state comes back as it was serialized: no validator
		// runs here, and this is the one state change of the restore
		// (FINDING-27, which reverses "FIX 11"). A stale `isValid: true` on
		// data that is not valid lets nothing through: every navigation,
		// `submit()` and `canSubmit()` validates the step itself before it acts,
		// whatever `isValid` says. An application that wants the verdict for
		// the restored data on screen calls `validate()` after the restore.
		this.notifyStateChange();
		// A listener that reset, restored again or destroyed from that state
		// change took the wizard over: nothing more of this restore is
		// announced.
		if (over()) {
			return;
		}
		// Tell the plugins (FINDING-28): a restore begins a session, as a reset
		// does, and a plugin that follows the wizard (the analytics plugin)
		// has to know where it stands now.
		void this.pluginHost.dispatchRestore(
			this.serialize() as unknown as DeepReadonly<WizardSerializedState<T>>,
			over,
		);
		if (over()) {
			return;
		}
		// A lazy step restored before its implementation was loaded is loaded
		// now, in the foreground (`isLoadingStep`, a failure reported once with
		// phase "load"), as the initial step is after a reset. The validation
		// this restore no longer runs used to start that load; nothing else
		// would until the user leaves the step. The step is not entered.
		const restoredStepId = this.state.currentStepId;
		if (this.needsLoad(restoredStepId)) {
			void this.prepareSteps(
				[restoredStepId],
				[],
				() =>
					over() ||
					this.isDestroyed ||
					this.state.currentStepId !== restoredStepId,
				false,
			);
		}
	}

	/**
	 * Updates wizard data.
	 *
	 * The updater may return a new object or mutate `data` in place and return
	 * the same reference. In the latter case the machine commits a SHALLOW COPY,
	 * so the committed `state.data` always has a new reference whenever the
	 * updater ran — reference-based subscribers (e.g. `newState.data !==
	 * oldState.data`) always observe the change.
	 *
	 * An updater that ends the session before it returns (it calls `reset()`,
	 * `restore()`, `cancel()` or `destroy()`) writes nothing: what it returns
	 * was computed from the data of a session that is over.
	 *
	 * **The write is made when the updater returns**, and what the updater
	 * returns is the new data, whole. An updater should compute and nothing
	 * else. One that writes to the wizard itself (`updateField()`, `setData()`
	 * or another `updateData()` from inside it) makes a write of its own, which
	 * is committed and announced first; what the updater then returns was
	 * computed from the data it was handed, so it replaces that write, and the
	 * change is announced as what it is: `prevData` is the data the listeners
	 * were last told about, and `changedFields` names every field that differs
	 * from it, the ones the updater takes back included. To keep both, write
	 * the other field after `updateData()` has returned, or return it from the
	 * updater.
	 */
	updateData(updater: (data: T) => T): void {
		if (this.isDestroyed) {
			return;
		}
		const gen = this.generation;
		// WIZ-010: shallow-copy the current top-level keys BEFORE running the
		// updater. This survives an in-place-mutating updater (which would leave
		// prevRef === newData) so the shallow diff is still correct.
		const prevRef = this.state.data;
		const prevSnapshot = { ...prevRef };
		const returned = updater(prevRef);
		// The updater is user code: it may have ended the session.
		if (this.generation !== gen) {
			return;
		}
		// It may also have written: the write of this call is then made on the
		// data as it is now, which is what every listener was last told.
		const current = this.state.data;
		const before = current === prevRef ? prevSnapshot : { ...current };
		// In-place updater: commit a fresh reference so identity-based change
		// detection downstream still fires.
		const newData =
			returned === prevRef || returned === current ? { ...returned } : returned;
		this.writeData(before, newData, this.diffChangedFields(before, newData));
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
		this.writeData({ ...prev }, { ...prev, [field]: value }, [field]);
	}

	/**
	 * Sets wizard data directly
	 */
	setData(data: T): void {
		if (this.isDestroyed) {
			return;
		}
		const prevSnapshot = { ...this.state.data };
		// FIX M-d: clone the caller's input (matching the constructor/reset/
		// serialize contract) so a later external mutation of `data` cannot
		// silently mutate `state.data` while bypassing notifyStateChange.
		// `updateData`'s updater-return is a separate in/out contract: it is NOT
		// deep-cloned, but an in-place updater that returns the same reference is
		// committed as a shallow copy so the committed data always gets a new
		// reference (see updateData).
		const cloned = this.cloneData(data);
		this.writeData(
			prevSnapshot,
			cloned,
			this.diffChangedFields(prevSnapshot, cloned),
		);
	}

	/**
	 * The one place where the wizard data is written (`updateField`,
	 * `updateData`, `setData`, and the patch an `onSubmit` returned): records
	 * the change for the operations in flight, commits `next`, announces the
	 * state and then tells the data subscribers.
	 *
	 * The state listener is user code, and so is every data subscriber: one
	 * of them that ends the session (reset / restore / cancel / destroy) is
	 * the last one that hears of this write. A change of the data of a
	 * session that is over is not delivered into the one that follows.
	 *
	 * **Order.** The write itself is immediate: the data, the data revision
	 * and `onStateChange` are those of this write when a listener is told of
	 * it. The *data change* (`onDataChange`, the field watchers, the plugins)
	 * is queued before anything is announced and delivered in the order of
	 * the writes (`deliverDataChanges`), so a write that a listener makes
	 * from inside an announcement, the state change of this very write
	 * included, is announced after the one it was made in. Whatever the
	 * listeners write that way has been committed and announced when the
	 * outermost write returns, which is why such a dependent field counts as
	 * part of the write that caused it (`applyOperationPatch`).
	 *
	 * **Loops.** Listeners that answer every change with another write never
	 * settle. Each write is one deeper than the write it was made in response
	 * to (`dataChangeDepth`); one that would be deeper than
	 * `MAX_DATA_CHANGE_DEPTH` is refused before anything is written, and
	 * reported (phase "data"). Every write that is made is therefore
	 * announced, and an `onStateChange` that writes on every call (which is
	 * called before the queue is) cannot exhaust the stack.
	 */
	private writeData(prev: T, next: T, changedFields: (keyof T)[]): void {
		const depth = this.dataChangeDepth + 1;
		if (depth > MAX_DATA_CHANGE_DEPTH) {
			this.refuseWrite();
			return;
		}
		this.markDataChanged(changedFields);
		this.state = {
			...this.state,
			data: next,
			stepStatuses: this.recalculateSkippedStatuses(),
		};
		if (changedFields.length > 0) {
			this.dataNotifications.push({
				prev,
				next,
				changedFields,
				gen: this.generation,
				depth,
			});
		}
		const outer = this.dataChangeDepth;
		this.dataChangeDepth = depth;
		try {
			this.notifyStateChange();
		} finally {
			this.dataChangeDepth = outer;
		}
		this.deliverDataChanges();
	}

	/** Reports a write that `writeData` refused for its depth (once per report). */
	private refuseWrite(): void {
		if (this.reportingRefusedWrite) {
			return;
		}
		this.reportingRefusedWrite = true;
		try {
			this.handleError(
				new WizardError(
					`More than ${MAX_DATA_CHANGE_DEPTH} data changes were made in response to one another: an onDataChange listener, a field watcher, a plugin or an onStateChange listener keeps writing in response to its own writes. The last write was not made`,
				),
				"data",
			);
		} finally {
			this.reportingRefusedWrite = false;
		}
	}

	/**
	 * Announces the queued data changes, oldest first. Does nothing when an
	 * announcement is already under way further up the stack: that call
	 * delivers what was queued meanwhile once the change it is announcing has
	 * reached everyone. A change of a session that is over is dropped.
	 *
	 * A write a recipient makes is caused by the change it is told of, and is
	 * one deeper (`writeData` refuses a loop before it writes).
	 */
	private deliverDataChanges(): void {
		if (this.deliveringDataChanges) {
			return;
		}
		this.deliveringDataChanges = true;
		const outer = this.dataChangeDepth;
		try {
			for (
				let change = this.dataNotifications.shift();
				change !== undefined;
				change = this.dataNotifications.shift()
			) {
				if (change.gen !== this.generation) {
					continue;
				}
				this.dataChangeDepth = change.depth;
				this.emitDataChange(
					change.prev,
					change.next,
					change.changedFields,
					change.gen,
				);
			}
		} finally {
			this.dataChangeDepth = outer;
			this.deliveringDataChanges = false;
		}
	}

	/**
	 * Subscribes to changes of a single top-level field. The callback fires only
	 * when that field's value changes (Object.is) via updateField / updateData /
	 * setData — NOT on reset(), restore(), or navigation. Returns an unsubscribe
	 * function. A throwing callback is isolated: it is routed to onError (phase
	 * "data") and does not prevent other watchers/plugins or corrupt the update.
	 *
	 * A watcher is called once per change of its field, in the order the
	 * changes were made, with the value before and after that change: after
	 * `events.onDataChange` and before the plugins hear of it. A write a
	 * listener made in response is a later change (see
	 * `WizardEvents.onDataChange`), so the last call always carries the value
	 * the data holds.
	 *
	 * `destroy()` drops every watcher. On a destroyed machine nothing is
	 * registered (the callback is not kept) and the returned function does
	 * nothing.
	 */
	watchField<K extends keyof T>(
		field: K,
		callback: (newValue: T[K], oldValue: T[K]) => void,
	): () => void {
		if (this.isDestroyed) {
			return () => {};
		}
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
	 * WIZ-010: tells the data-change subscribers of ONE change, after the state
	 * has been committed and onStateChange has fired. All three subscriber
	 * kinds are ISOLATED: a throw is routed to onError (phase "data") and never
	 * prevents the others or corrupts the update.
	 * Order: (1) events.onDataChange, (2) field watchers, (3) plugin
	 * onDataChange, every plugin called synchronously. `prev` and `next` are
	 * the data before and after this change, also when the wizard has been
	 * written again since (see `deliverDataChanges`).
	 *
	 * `gen` is the session the write was made in. Every recipient is user
	 * code and may end it: the recipients after that one are not told.
	 */
	private emitDataChange(
		prev: T,
		next: T,
		changedFields: (keyof T)[],
		gen: number,
	): void {
		const over = () => this.generation !== gen;

		// (1) machine-level config callback — isolated for the new event.
		if (this.events.onDataChange) {
			try {
				this.events.onDataChange(prev, next, changedFields);
			} catch (err) {
				if (over()) return;
				this.handleError(err, "data");
			}
			if (over()) return;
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
					if (over()) return;
					this.handleError(err, "data");
				}
				if (over()) return;
			}
		}

		// (3) plugin hook — isolated inside the host, every plugin called here
		// and now; what a hook returns is not awaited (like dispatchComplete /
		// dispatchReset).
		void this.pluginHost.dispatchDataChange(
			prev as never,
			next as never,
			changedFields as never,
			over,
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
	 *   reset), nothing is written and nothing is reported. The same when a
	 *   listener ends the session while the verdict is being announced (from
	 *   `onValidation`, or from the `onStateChange` that carries it): the
	 *   verdict was written, the wizard it was written to is gone, and the
	 *   call resolves that result.
	 *
	 * **The one exception: the validation of a navigation or a `submit()`.**
	 * "Latest" decides between the standalone `validate()` calls. The
	 * validation that `goNext()` / `goTo()` / `submit()` runs for itself
	 * writes its verdict whenever the data is still what it validated, also
	 * when a `validate()` that was started after it has answered first: the
	 * operation is about to act on that verdict, and a move that is refused
	 * with nothing in `validationErrors` to say why would be worse than a
	 * verdict that is one request older. So an older "invalid" of a `goNext()`
	 * replaces a newer "valid" of a `validate()` about the same data (the
	 * step is marked `"error"`, the call rejects). A `validate()` that is
	 * still pending then, and was started last, writes when it answers. When
	 * the data changed, the operation is dropped and writes nothing.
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
	 *   started after it and answered first: the refusing operation owns the
	 *   verdict that explains its refusal (the documented exception to "the
	 *   latest validation writes", see `validate()`). When the data changed,
	 *   the caller drops the operation (`droppedAs`) and the state keeps what
	 *   it had.
	 *
	 * A validator that throws is reported here, once, in both cases (unless
	 * superseded), and yields the failed verdict.
	 *
	 * Every call into user code on the way is a place where the session can
	 * end: after the load, after the validator, after `onValidation`, after
	 * the report of a listener that threw and after the state change, the run
	 * looks again, and a superseded run returns the documented result.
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
			// The helper checked before it returned; this run resumes a tick
			// later. No validator is started for a session that is over.
			if (superseded()) {
				return validationUnavailable();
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
			// keep the state change from being announced. (Not reported when
			// the listener ended the session before it threw.)
			if (superseded()) {
				return validationUnavailable();
			}
			this.handleError(error, "validation");
		}
		// The listener, or the error listener that heard of its failure, may
		// have reset, restored or destroyed the wizard: the verdict belongs to
		// a session that is over. It is not announced into the one that
		// follows, and the caller is told that there is none.
		if (superseded()) {
			return validationUnavailable();
		}
		this.notifyStateChange();
		if (superseded()) {
			return validationUnavailable();
		}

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
		// The listener that was shown the mark may have ended the session: the
		// refusal is then reported to nobody.
		if (this.isSuperseded(op)) {
			return "superseded";
		}
		const err = new WizardValidationError(result.errors || {});
		// The operation's own decision: whatever the report below leads to
		// (a listener that writes the data), it is rethrown as it is.
		op.refusal = err;
		// Report the validation failure exactly once, with phase "validation"
		// (unless the validator threw and that was reported). runOperation
		// does not report an operation's own refusal a second time.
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
	 * A step whose validator throws, or whose `enabled` guard throws or
	 * rejects, counts as **invalid** with the error's message under
	 * `errors._error`; its validator is then not called (for a failing
	 * guard) and nothing is reported through `onError` or to a plugin. The
	 * call resolves its summary either way: it rejects only when the
	 * context's `signal` was already aborted (`WizardAbortError`).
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
	 * **No summary.** On a destroyed machine no validator runs and the call
	 * resolves a summary that says so: `{ valid: false, steps: [],
	 * firstInvalidStepId: null, invalidStepIds: [] }`. A run that is in flight
	 * when the session ends (`reset()`, `cancel()`, `restore()` or
	 * `destroy()`, also from the listener that is shown the marks) resolves
	 * the same and **stops**: it asks no further guard, starts no further
	 * load, calls no further validator and writes no status. A caller that
	 * goes on after `(await validateAll()).valid` must not go on with a
	 * wizard that was reset, exactly as with `validate()`.
	 */
	async validateAll(options?: {
		updateStatuses?: boolean;
	}): Promise<ValidationSummary> {
		if (this.isDestroyed) {
			return validationSummaryUnavailable();
		}
		this.checkAborted();
		const { updateStatuses = false } = options ?? {};
		// A reset()/cancel()/restore() or destroy() ends the run: it is asked
		// after every call of user code below, before the next one.
		const gen = this.generation;
		const over = () => this.generation !== gen;

		const steps: StepValidationSummary[] = [];
		const invalidStepIds: StepId[] = [];
		// The steps this run validated, and so found enabled.
		const validatedIds = new Set<StepId>();
		const toErrorResult = (error: unknown): ValidationResult => ({
			valid: false,
			errors: {
				_error: messageOf(error),
			},
		});

		// A guard that fails (throws or rejects) makes its step invalid, with the
		// guard's message under `_error`, as a validator that throws does
		// (FINDING-38): the run goes on and resolves its summary, and nothing is
		// reported (validateAll is fully isolated from the plugin system).
		const guardErrors = new Map<StepId, ValidationResult>();
		const askGuard = async (
			stepId: StepId,
			step: WizardStepDefinition<T>,
		): Promise<boolean> => {
			try {
				return await evaluateGuard(step.enabled, this.state.data, this.context);
			} catch (error) {
				guardErrors.set(stepId, toErrorResult(error));
				return true;
			}
		};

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
				const enabled = await askGuard(stepId, step);
				if (over()) {
					return validationSummaryUnavailable();
				}
				if (enabled) {
					enabledIds.add(stepId);
				}
			}
			// A step whose guard failed is not loaded: it is invalid already.
			const toLoad = [...enabledIds].filter(
				(id) => this.needsLoad(id) && !guardErrors.has(id),
			);
			if (toLoad.length > 0) {
				// Background loads: no isLoadingStep flip, no onError (validateAll is
				// fully isolated from plugins).
				const settled = await Promise.allSettled(
					toLoad.map((id) => this.loadStep(id)),
				);
				if (over()) {
					return validationSummaryUnavailable();
				}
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
				: await askGuard(stepId, step);
			if (over()) {
				return validationSummaryUnavailable();
			}
			if (!enabled) {
				continue;
			}

			let result = guardErrors.get(stepId) ?? loadErrors.get(stepId);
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
				if (over()) {
					return validationSummaryUnavailable();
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
		const cleared = updateStatuses
			? this.clearedErrorMarks(validatedIds, invalidStepIds)
			: undefined;
		if (
			updateStatuses &&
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
			this.shouldNotifyBackgroundLoad(loadedCurrentStepId)
		) {
			// WIZ-013: the current step's definition was replaced by the load.
			this.notifyStateChange();
		}
		// The listener that was shown the marks may have ended the session.
		if (over()) {
			return validationSummaryUnavailable();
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
	 * Resolves `false` on a destroyed machine, without validating, and when
	 * the session ends while it works (`reset()`, `cancel()`, `restore()`,
	 * `destroy()`): the transition is then not asked.
	 */
	async canSubmit(): Promise<boolean> {
		if (this.isDestroyed || this.state.isCompleted) {
			return false;
		}
		const gen = this.generation;
		const over = () => this.generation !== gen;
		const currentStepId = this.state.currentStepId;
		if (this.needsLoad(currentStepId)) {
			try {
				await this.loadStep(currentStepId);
			} catch {
				return false;
			}
			if (over()) {
				return false;
			}
		}
		const validation = await this.validate();
		if (over()) {
			return false;
		}
		const nextStep = await this.resolveNextStep(over);
		if (over()) {
			return false;
		}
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
	 *
	 * The question is about one data object, the one the wizard holds when it
	 * is asked: a `reset()` or a `restore()` meanwhile lets it finish (ask
	 * again for the new session). On a destroyed machine it resolves `null`
	 * without calling a transition or a guard, and a call that is in flight
	 * when the machine is destroyed asks nothing further and resolves `null`.
	 */
	async getNextStepId(): Promise<StepId | null> {
		if (this.isDestroyed) {
			return null;
		}
		return this.resolveNextStep(this.destroyed);
	}

	/**
	 * Gets the step `goPrevious()` would navigate to (public accessor).
	 *
	 * History-first, exactly like `goPrevious()`: when the navigation history
	 * holds more than one entry, returns the nearest earlier history entry whose
	 * `enabled` guard currently evaluates to true, or `null` when none of them is
	 * enabled. Only when the history holds just the current step does it fall
	 * back to resolving the step's `previous` transition.
	 *
	 * Resolves `null` on a destroyed machine, without calling a guard or a
	 * transition (see {@link WizardMachine.getNextStepId}).
	 *
	 * It describes the history and the graph, also on a completed wizard,
	 * where `goPrevious()` itself is refused (as `goNext()` is, whatever
	 * `getNextStepId()` answers): a binding's `canGoPrevious` and `canGoNext`
	 * are `false` there.
	 */
	async getPreviousStepId(): Promise<StepId | null> {
		if (this.isDestroyed) {
			return null;
		}
		if (this.stepHistory.length > 1) {
			const target = await this.resolveHistoryPreviousTarget(this.destroyed);
			return target ? target.stepId : null;
		}
		return this.resolvePreviousStep(this.destroyed);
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
	 * Resolves the {@link NavigationOutcome}: `"done"` when the step was
	 * submitted (and, on the last step, the wizard completed).
	 *
	 * A `reset()` / `cancel()` / `restore()` while it waits supersedes it: it
	 * stops at its next step and resolves `"superseded"`, and an error its
	 * request raises later is not reported. A plugin's veto does not apply:
	 * a submit asks no plugin. On a destroyed machine it rejects with
	 * `WizardDestroyedError`.
	 *
	 * **Data that changes while it works.** The submit is decided on the data
	 * its validator was given. A change of the data (`updateField` /
	 * `updateData` / `setData` that changes a field) after the validator was
	 * called and before `definition.onComplete` is called drops the submit at
	 * its next step, see {@link WizardMachine.goNext}: `onSubmit` and
	 * `onComplete` are never handed data that was not validated. The promise
	 * resolves `"outdated"`. What `onSubmit` returns as a patch is the operation's own
	 * write and drops nothing (see `SubmitHandler`).
	 *
	 * **The completion boundary.** Calling `definition.onComplete` is the point
	 * of no return. The payload it is handed is captured before the call (the
	 * validated data, with the patch of `onSubmit`); every plugin's
	 * `onComplete` and the `onComplete` event are handed that same payload.
	 * Once the handler has answered, the wizard **is completed**, whatever
	 * was written to the data while it worked: a completion is not taken back
	 * for a keystroke, because the handler would then run a second time for
	 * the next submit. Such a write stays in `snapshot.data` (the data is the
	 * application's; the payload is the record of what was completed). A
	 * handler that throws leaves the wizard open and is reported, also when
	 * the data changed meanwhile. `reset()` / `restore()` / `cancel()` /
	 * `destroy()` during the handler still supersede the completion.
	 *
	 * Errors other than a validation failure and a reported load failure are
	 * reported with phase `"submit"`.
	 */
	async submit(): Promise<NavigationOutcome> {
		return this.runOperation("submit", async (op) => {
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
				const returned = await this.runLifecycleHook(step, "onSubmit", () =>
					this.isDropped(op),
				);
				// FIX F5: a reset()/cancel() during onSubmit supersedes this submit;
				// a data change during it leaves nothing validated to go on with.
				// Otherwise the patch it returned is applied and announced.
				const stopped = this.settleSubmit(op, step.id, returned);
				if (stopped) {
					return stopped;
				}
			}

			// Check if this is the last step
			const nextStepId = await this.resolveNextStep(() => this.isDropped(op));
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
	 * Resolves the {@link NavigationOutcome}: `"done"` when the wizard moved
	 * (or completed), `"vetoed"` when a plugin's `beforeTransition` said no,
	 * `"superseded"` when a `reset()` / `cancel()` / `restore()` / `destroy()`
	 * ended the session first, `"outdated"` when the data changed (below).
	 *
	 * **The target's `onEnter` fails.** The move is taken back: the wizard is
	 * on the step it left, with the statuses, the history, the visited list and
	 * the validation state it had before the attempt, and one `onStateChange`
	 * announces that. The promise rejects with the hook's error, which is
	 * reported once (phase `"transition"`); `onStepEnter` and the plugins'
	 * `afterTransition` are not called. The same call is a real retry. What
	 * the source side ran before the target was entered has run and is not
	 * taken back: the validator, `onSubmit`, the plugins' `beforeTransition`,
	 * `onLeave` and the `onStepLeave` event. They run again on the retry, so
	 * they must be safe to run twice. A reset (or another end of the session)
	 * during the `onEnter` supersedes the move instead: nothing is taken back
	 * then, because the new session owns the state.
	 *
	 * **Data that changes while it works.** The move is decided on the data
	 * the validator was given. When the data changes (an `updateField` /
	 * `updateData` / `setData` that changes at least one top-level field, the
	 * changes `onDataChange` reports) after the validator was called and
	 * before the step has been left (or, on the last step, before
	 * `definition.onComplete` has been called), the move is **dropped** at its
	 * next step, that is, when the code it is waiting for returns (a change
	 * does not interrupt a hook, and the wizard is busy until then):
	 *
	 * - nothing further runs: no `onSubmit`, no further `beforeTransition`, no
	 *   `onLeave`, no `onComplete`, and none of their events. No user code is
	 *   handed data that this call did not validate;
	 * - the wizard stays on its step, with the status and the validation state
	 *   it had; a verdict about data that is gone is not written, and an
	 *   invalid one does not mark the step. An exception of the validator is
	 *   still reported;
	 * - the promise **resolves** `"outdated"` (where a move that a `reset()`
	 *   superseded resolves `"superseded"`), and `onError` hears nothing;
	 * - what had run by then has run (the validator, `onSubmit`, a plugin that
	 *   said yes, `onLeave`), and runs again when the call is made again. The
	 *   machine does not retry on its own.
	 *
	 * **Who may write.** The machine cannot tell a hook's write from the
	 * user's typing, so before the step has been left a write counts whoever
	 * made it: from the validator, a guard, a transition resolver, a
	 * `beforeTransition` plugin, `onLeave`, or a listener of `onValidation`,
	 * `onSubmit`, `onStepLeave` or `onStateChange`. Keep those free of
	 * writes. The one hook that may change the data of the move it belongs to
	 * is `onSubmit`, **by returning a patch** (see `SubmitHandler`): the
	 * machine applies it as the operation's own write, after it has made sure
	 * that the data is still what was validated, and resolves the transition
	 * against the result. A field that an `onDataChange` listener or a field
	 * watcher derives synchronously, from that patch or from any earlier
	 * write, happens inside the write it responds to and drops nothing either.
	 *
	 * Once the step has been left (during the `onEnter` of the target) a
	 * change is one of the new step and drops nothing: an `onEnter` that fails
	 * then is taken back (above) and reported whatever was typed meanwhile,
	 * and what was typed stays in the data.
	 * An application that does not want a keystroke to cost the user the
	 * click disables its inputs while the navigation is pending.
	 *
	 * **A request that fails after the data changed** (a rejected `onSubmit`
	 * or `onLeave`, a plugin or a resolver that throws, a lazy target that
	 * fails to load) belongs to a move that is dropped anyway: the promise
	 * resolves and `onError` hears nothing, as for an invalid verdict about
	 * data that is gone.
	 *
	 * **A listener that ends the session** (`reset()`, `restore()`, `cancel()`
	 * or `destroy()` from inside an event, a watcher or the synchronous part of
	 * a hook) is obeyed at once: the move stops on the line after that call.
	 * Nothing of it is committed, and no further event of it is delivered.
	 */
	async goNext(): Promise<NavigationOutcome> {
		return this.runOperation("navigation", async (op) => {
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
				const returned = await this.runLifecycleHook(
					currentStep,
					"onSubmit",
					() => this.isDropped(op),
				);
				// FIX 2: a reset()/cancel() during onSubmit supersedes this
				// transition; a data change during it leaves nothing validated to
				// go on with. Otherwise the patch it returned is applied and
				// announced.
				const stopped = this.settleSubmit(op, currentStep.id, returned);
				if (stopped) {
					return stopped;
				}
			}

			// Resolve next step
			const nextStepId = await this.resolveNextStep(() => this.isDropped(op));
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
	 *
	 * On a completed wizard it is refused like `goNext()`, `goTo()` and
	 * `submit()`: it rejects with `WizardNavigationError` ("Wizard is already
	 * completed") before any guard or hook runs, and the wizard stays on the
	 * step it completed on. `reset()` starts it again.
	 *
	 * Resolves the {@link NavigationOutcome}: `"done"` when it moved,
	 * `"vetoed"` or `"superseded"` when it did not.
	 */
	async goPrevious(): Promise<NavigationOutcome> {
		return this.runOperation("navigation", async (op) => {
			// A completed wizard is refused like goNext() / goTo() / submit():
			// nothing could take it forward to its end again.
			if (this.state.isCompleted) {
				throw new WizardNavigationError("Wizard is already completed");
			}
			// History-first: if we have history entries beyond the current step, pop back
			if (this.stepHistory.length > 1) {
				// Compute the target without mutating the stack. navigateToStep pops
				// only after beforeTransition passes.
				const target = await this.resolveHistoryPreviousTarget(() =>
					this.isSuperseded(op),
				);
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
			const previousStepId = await this.resolvePreviousStep(() =>
				this.isSuperseded(op),
			);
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
	 * Refused on a completed wizard, like `goPrevious()`. Resolves the
	 * {@link NavigationOutcome}.
	 */
	async goBack(steps = 1): Promise<NavigationOutcome> {
		return this.runOperation("navigation", async (op) => {
			if (this.state.isCompleted) {
				throw new WizardNavigationError("Wizard is already completed");
			}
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
	 *
	 * Resolves the {@link NavigationOutcome} (`"done"` also when the wizard is
	 * already on `stepId`). A target whose `onEnter` fails is taken back as
	 * {@link WizardMachine.goNext} describes; with `skipLifecycle` no `onEnter`
	 * runs. Refused on a completed wizard.
	 * @param stepId Target step ID
	 * @param options Navigation options
	 * @throws WizardNavigationError if step not found or disabled (when skipGuards is false)
	 * @throws WizardValidationError if current step is invalid (when skipValidation is false)
	 */
	async goTo(
		stepId: StepId,
		options?: GoToOptions,
	): Promise<NavigationOutcome> {
		const {
			skipValidation = false,
			skipGuards = false,
			skipLifecycle = false,
		} = options ?? {};

		return this.runOperation("navigation", async (op) => {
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
	async goToStep(stepId: StepId): Promise<NavigationOutcome> {
		return this.goTo(stepId, { skipValidation: true });
	}

	/**
	 * Checks if a specific step can be navigated to: asks its `enabled` guard
	 * about the current data. Resolves `false` for an unknown step, and on a
	 * destroyed machine without asking the guard.
	 */
	async canNavigateToStep(stepId: StepId): Promise<boolean> {
		if (this.isDestroyed) {
			return false;
		}
		const step = this.definition.steps[stepId];
		if (!step) {
			return false;
		}

		return evaluateGuard(step.enabled, this.state.data, this.context);
	}

	/**
	 * Gets all available steps: the steps whose `enabled` guard says yes,
	 * every guard asked about the one data object the wizard holds when the
	 * call is made (a write or a `reset()` meanwhile does not mix two data
	 * objects into one answer; ask again for the new data).
	 *
	 * Resolves `[]` on a destroyed machine without asking a guard, and a call
	 * that is in flight when the machine is destroyed asks no further guard
	 * and resolves `[]`.
	 */
	async getAvailableSteps(): Promise<StepId[]> {
		if (this.isDestroyed) {
			return [];
		}
		const available: StepId[] = [];
		const data = this.state.data;

		for (const [stepId, step] of Object.entries(this.definition.steps)) {
			const isEnabled = await evaluateGuard(step.enabled, data, this.context);
			if (this.isDestroyed) {
				return [];
			}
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
	 * Resolves the next step ID (with infinite loop protection), about the
	 * data the wizard holds when the call is made.
	 *
	 * `shouldStop` is asked after every transition and guard on the way: once
	 * it says yes, no further user code is called and the result is `null`.
	 * The caller checks the same thing before it uses the result.
	 */
	private async resolveNextStep(
		shouldStop?: () => boolean,
	): Promise<StepId | null> {
		return resolveStepInDirection(
			this.currentStep,
			this.definition.steps,
			this.state.data,
			this.context,
			{
				direction: "next",
				getTransition: (step) => step.next,
				getNextTransition: (step) => step.next,
				shouldStop,
			},
		);
	}

	/**
	 * Resolves the previous step ID (with infinite loop protection). See
	 * `resolveNextStep` for `shouldStop`.
	 */
	private async resolvePreviousStep(
		shouldStop?: () => boolean,
	): Promise<StepId | null> {
		return resolveStepInDirection(
			this.currentStep,
			this.definition.steps,
			this.state.data,
			this.context,
			{
				direction: "previous",
				getTransition: (step) => step.previous,
				getNextTransition: (step) => step.previous,
				shouldStop,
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
	 *
	 * Every guard is asked about the one data object the wizard holds when
	 * the walk starts. `shouldStop` is asked after every guard: once it says
	 * yes no earlier entry is asked and the result is `null` (the caller
	 * checks the same thing before it uses the result).
	 */
	private async resolveHistoryPreviousTarget(
		shouldStop?: () => boolean,
	): Promise<{
		stepId: StepId;
		pop: number;
	} | null> {
		// Snapshot so a concurrent history change cannot shift indices mid-walk.
		const history = [...this.stepHistory];
		const data = this.state.data;
		const lastIndex = history.length - 1;
		for (let i = lastIndex - 1; i >= 0; i--) {
			const stepId = history[i];
			const step = this.definition.steps[stepId];
			if (!step) {
				continue;
			}
			const isEnabled = await evaluateGuard(step.enabled, data, this.context);
			if (shouldStop?.()) {
				return null;
			}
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
	 * If the target's `onEnter` throws, the move is **taken back**
	 * (`rollBackMove`): the wizard is on the step it left, with the history,
	 * the statuses, the visited list and the validation state of before the
	 * commit, one `onStateChange` announces that, `onStepEnter` and
	 * `afterTransition` do not fire, and the error is reported once (phase
	 * `transition`) by `runOperation` and rethrown. The data is not taken
	 * back: a write made during `onEnter` is the application's. (Until 2.0 the
	 * wizard stayed on the target, "FIX F4".)
	 *
	 * The method has two halves, divided by **the commit** (`op.committed =
	 * "move"`, in one synchronous block with the history, the statuses of the
	 * two steps, the current step and the visited list; no user code runs
	 * inside it):
	 *
	 * - before it, every call into user code (a load, the plugins, `onLeave`,
	 *   the `onStepLeave` event) is followed by `droppedAs(op)`: a session
	 *   that ended or data that changed means that nothing is committed;
	 * - after it, the move was made. Data that changes is the new step's and
	 *   stops nothing; only the end of the session does (`isSuperseded(op)`,
	 *   after `onEnter`, the `onStepEnter` event, the guards, the state change
	 *   and each plugin's `afterTransition`).
	 *
	 * Undoing the move (a failed `onEnter`) goes by the same line: the
	 * committed state is taken back only while the operation still owns it,
	 * that is, while `!isSuperseded(op)`. The lock keeps every other
	 * navigation out meanwhile, so the only one who can have committed
	 * anything since is a new session, and that one keeps what it made.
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
			// "Stale" here is "dropped": a load that fails after the data
			// changed is not reported, it belongs to a move that is not made.
			const prep = this.prepareSteps(
				[stepId],
				this.isLeavingUnenteredInitialStep() ? [] : [this.state.currentStepId],
				() => this.isDropped(op),
				false,
			);
			if (isPromiseLike(prep)) {
				const prepared = await prep;
				if (prepared.status === "stale") {
					return this.droppedAs(op) ?? "superseded";
				}
				if (prepared.status === "failed") {
					throw prepared.error;
				}
				// The report of an optional load that failed is user code.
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
		// A plugin may have awaited while reset()/cancel() interrupted, or
		// while the data changed: `event.data` is what the plugins were asked
		// about, and the wizard no longer holds it. Checked BEFORE the veto
		// (see `OperationOutcome`): what a plugin said about data that is gone,
		// or to a session that is over, does not count, also when it said no.
		const droppedAfterPlugins = this.droppedAs(op);
		if (droppedAfterPlugins) {
			return droppedAfterPlugins;
		}
		if (!proceed) {
			// Veto: silent cancel. No leave/enter, no state write, no afterTransition.
			return "vetoed";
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
				// An observer: a throw is reported, and the step is left all
				// the same.
				const leaveFailure = this.callObserver(() =>
					this.events.onStepLeave?.(fromStepId, this.state.data),
				);
				// The last call into user code before the commit, and a listener:
				// it can reset, restore, cancel or destroy the wizard, or write
				// its data, and returns straight into the lines below.
				const droppedByListener = this.droppedAs(op);
				if (droppedByListener) {
					return droppedByListener;
				}
				if (leaveFailure) {
					this.handleError(leaveFailure.error, "transition");
					const droppedByReport = this.droppedAs(op);
					if (droppedByReport) {
						return droppedByReport;
					}
				}
			}
		}

		// What the commit changes, for a target whose onEnter fails.
		const beforeMove: MoveRecord<T> = {
			state: this.state,
			history: [...this.stepHistory],
			targetWasVisited: this.visitedSteps.has(stepId),
			pendingInitialEntryGen: this.pendingInitialEntryGen,
			errorMarks: new Map(this.errorMarks),
			initialEntry: this.initialEntry,
			enteringGen: this.enteringGen,
		};

		// The commit: from here on the step has been left. The validation state
		// is reset for the step the wizard arrives on, so a validation of the
		// step it leaves that is still in flight is overtaken (`validationRun`).
		// No user code runs between here and the state write below.
		op.committed = "move";
		this.validationRun++;
		// The step is left: an entry of the first step that is still pending
		// is over, and `isEntering` goes off with this move (FINDING-63).
		this.initialEntry = undefined;
		this.enteringGen = undefined;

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
		let enterFailure: { error: unknown } | undefined;
		if (!skipLifecycle) {
			if (targetStep.onEnter) {
				// Until the target has been entered the move can be taken back:
				// `serialize()` reports the state of before it meanwhile.
				const provisional: ProvisionalMove<T> = {
					stepId,
					before: beforeMove,
					waiters: [],
				};
				this.provisionalMove = provisional;
				try {
					await this.runLifecycleHook(targetStep, "onEnter", () =>
						this.isSuperseded(op),
					);
				} catch (err) {
					// The target was not entered: the move is taken back while this
					// operation still owns the session, and subscribers see the
					// wizard on the step it left before the error propagates.
					// onStepEnter / afterTransition are skipped (they signal a
					// SUCCESSFUL entry). The error is reported once by runOperation
					// (phase "transition"): `op.committed` stays, so data typed
					// during the onEnter does not turn the failure into a drop. A
					// superseded operation takes nothing back (the new session owns
					// the state) and its error reaches nobody.
					if (!this.isSuperseded(op)) {
						this.endProvisionalMove(provisional);
						this.rollBackMove(stepId, beforeMove);
						this.notifyStateChange();
					}
					throw err;
				}
				// Entered. (A superseded move stays provisional: a reset or a
				// restore replaced the state and dropped the record already; a
				// destroyed wizard, or one being cancelled, is still on a
				// target that was never entered.)
				if (!this.isSuperseded(op)) {
					this.endProvisionalMove(provisional);
				}
			}
			// FIX 2: a reset()/cancel() during onEnter supersedes this transition.
			if (this.isSuperseded(op)) {
				return "superseded";
			}
			// An observer: a throw does not take the entry back. It is
			// reported once the move has been announced and the plugins'
			// afterTransition has run (like a failing guard below), so that a
			// plugin that follows the current step is on the target by then.
			enterFailure = this.callObserver(() =>
				this.events.onStepEnter?.(stepId, this.state.data),
			);
			// ... and so does one from the listener of that event.
			if (this.isSuperseded(op)) {
				return "superseded";
			}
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
		// The move has been made and announced: whatever ends the session from
		// here on (a listener of that state change, a plugin's afterTransition)
		// does not take it back, and the operation resolves "done".
		op.announced = true;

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
		if (enterFailure && !this.isSuperseded(op)) {
			this.handleError(enterFailure.error, "transition");
		}
		if (guardRefresh?.failure && !this.isSuperseded(op)) {
			this.handleError(guardRefresh.failure.error, "transition");
		}
		// The move was committed and announced before afterTransition ran: it
		// is "done", whatever ends the session afterwards (`runOperation`).
		return "done";
	}

	/** Ends the provisional state of a move (`serialize()`), if it is still that one. */
	private endProvisionalMove(provisional: ProvisionalMove<T>): void {
		if (this.provisionalMove === provisional) {
			this.provisionalMove = undefined;
		}
		this.releaseEntryWaiters(provisional);
	}

	/** Lets an entry that waits for the move pass its gate (`entryTurn()`). */
	private releaseEntryWaiters(
		provisional: ProvisionalMove<T> | undefined,
	): void {
		if (provisional === undefined) {
			return;
		}
		for (const release of provisional.waiters.splice(0)) {
			release();
		}
	}

	/**
	 * Takes back the commit of a move whose target failed to enter (see
	 * `navigateToStep`): the state of before the commit with the data as it
	 * is now, the history, the visited list, the pending entry of the initial
	 * step and the `"error"` marks of `validateAll()`. A validation of the
	 * target that is still in flight is overtaken (`validationRun`), so it
	 * cannot write its verdict onto the step the wizard is back on.
	 */
	private rollBackMove(stepId: StepId, before: MoveRecord<T>): void {
		this.validationRun++;
		this.stepHistory = before.history;
		if (!before.targetWasVisited) {
			this.visitedSteps.delete(stepId);
		}
		this.pendingInitialEntryGen = before.pendingInitialEntryGen;
		this.initialEntry = before.initialEntry;
		this.enteringGen = before.enteringGen;
		this.state = { ...before.state, data: this.state.data };
		this.errorMarks = before.errorMarks;
	}

	/**
	 * Asks every step's `enabled` guard (function guards, sync or async, via
	 * `evaluateGuard`; static booleans as they are) about the current data and
	 * context. Writes nothing and never throws: a guard that throws or rejects
	 * is one of the answers.
	 *
	 * The guards are called one after the other before any of them is waited
	 * for. `isStale` is asked before each call: a guard that ends the session
	 * is the last one called (the others are entered as "yes" in answers the
	 * caller, who checks the same thing, throws away).
	 */
	private async askGuards(isStale?: () => boolean): Promise<GuardAnswers> {
		const data = this.state.data;
		const steps = this.definition.steps;
		const stepIds = Object.keys(steps).filter(
			(stepId) => steps[stepId].enabled !== undefined,
		);
		const results = await Promise.allSettled(
			stepIds.map((stepId) =>
				isStale?.()
					? true
					: evaluateGuard(steps[stepId].enabled, data, this.context),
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
	 * The answers are written only while the data is what the guards were
	 * handed: a write made while one of them was deciding throws them away,
	 * and the guards are asked again about the data as it is then.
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
		let answers: GuardAnswers;
		for (;;) {
			// Answers are about the data they were asked about: when the data
			// changed while a guard was deciding, they are thrown away and the
			// guards are asked again about the data as it is (FINDING-41).
			const revision = this.dataRevision;
			answers = await this.askGuards(isStale);
			if (isStale() || seq !== this.guardRefreshSeq) {
				return undefined;
			}
			if (this.dataRevision === revision) {
				break;
			}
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
	 * answer differs from that. An answer about data that has been written
	 * since the guard was asked is not used: the guards are asked again. A guard that throws there is reported once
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
		const gen = this.generation;
		this.notifyStateChange();
		// Not for a session the listener of that state change has ended.
		if (this.hasFunctionGuards && this.generation === gen) {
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
		if (refresh.failure && this.generation === gen) {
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
	 *   constructor behavior). The state change already says
	 *   `isEntering: true`; the state change that follows the entry says
	 *   `false`.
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
	 * A listener of this reset that ends the session it began (`reset()`,
	 * `restore()` or `destroy()` from its `onStateChange`, from `onReset` or
	 * from a plugin's `onReset`) takes over: nothing more of this reset is
	 * announced, and the first step is entered by the session that replaced
	 * it, once. A listener that only starts a navigation does not end it.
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
		// The session this reset begins. Each announcement below is user code.
		const gen = this.generation;
		const over = () => this.generation !== gen;

		if (data !== undefined) {
			this.initialData = this.cloneData(data);
		}

		const initialStepId = this.definition.initialStepId;
		// WIZ-013: loads of the superseded generation no longer drive the flag.
		this.loadingStep = false;
		// The state change of this reset already says that the first step is
		// being entered (`isEntering`); `initializeFirstStep()` ends it.
		if (this.entryWillWait()) {
			this.enteringGen = gen;
		}
		this.errorMarks.clear();
		this.provisionalMove = undefined;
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
		if (over()) {
			return;
		}
		// An observer: a throw is reported, and the reset goes on (the
		// plugins hear of it, the first step is entered and `isEntering` goes
		// off again).
		const resetFailure = this.callObserver(() => this.events.onReset?.());
		if (over()) {
			return;
		}
		if (resetFailure) {
			this.handleError(resetFailure.error, "lifecycle");
			if (over()) {
				return;
			}
		}
		// WIZ-007: dispatch plugin onReset (isolated). Fires for reset() and, via
		// cancel()'s implicit reset(), for cancel() too. Do NOT dispatch in cancel().
		void this.pluginHost.dispatchReset(over);
		if (over()) {
			return;
		}
		this.debug(`Wizard reset to initial step: ${initialStepId}`);

		// Re-fire onEnter for the initial step (fire-and-forget, mirrors constructor).
		this.initializeFirstStep();
	}

	/**
	 * Cancels the wizard. Awaits any registered cancel handlers
	 * (`definition.onCancel`, then `events.onCancel`) and then calls `reset()`.
	 * The wizard is reset even when a handler throws; the error is then
	 * reported (phase "lifecycle"). A failing `definition.onCancel` makes the
	 * promise reject with its error (and `events.onCancel` is not called); a
	 * failing `events.onCancel` is an observer's failure, and the promise
	 * resolves (see `WizardEvents`).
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
	 * - a `cancel()` that a cancel handler makes **while it is being called**
	 *   (before its first `await`) is acknowledged and does nothing: it
	 *   resolves at once. It cannot join, because the promise it would be
	 *   handed is the one that waits for this very handler, so `onCancel: ()
	 *   => machine.cancel()` would never end. The machine can recognise that
	 *   only while the handler is on the stack: a handler that awaits
	 *   something first and then awaits `machine.cancel()` joins its own
	 *   cancel and waits for itself. Do not call `cancel()` from a cancel
	 *   handler after an `await`;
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
			const cancelling = pending as CancelOperation;
			// Its own handler is calling: there is nothing to join but itself.
			return cancelling.inHandler ? Promise.resolve() : cancelling.promise;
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
			inHandler: false,
		};
		this.activeOperation = op;
		this.runCancel(op).then(settle.resolve, settle.reject);
		return op.promise;
	}

	private async runCancel(op: CancelOperation): Promise<void> {
		let failure: { error: unknown } | undefined;
		// `inHandler` is on for the call itself, not for what it returns: see
		// `cancel()`.
		const call = (handler: () => void | Promise<void>) => {
			op.inHandler = true;
			try {
				return handler();
			} finally {
				op.inHandler = false;
			}
		};
		// `events.onCancel` is an observer: a throw or a rejection is
		// reported like the failure of the handler, and the cancel resolves.
		let observerFailure: { error: unknown } | undefined;
		try {
			const definitionCancel = this.definition.onCancel;
			if (definitionCancel) {
				await call(() => definitionCancel(this.state.data, this.context));
			}
		} catch (error) {
			failure = { error };
		}
		const eventCancel = this.events.onCancel;
		if (!failure && eventCancel && !this.isSuperseded(op)) {
			try {
				await call(() => eventCancel(this.state.data));
			} catch (error) {
				observerFailure = { error };
			}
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
		// The session the cancel's own reset begins (`reset()` moves the
		// generation on by one): its failure is reported there, and not into a
		// session that a listener of the reset began after it (FINDING-67).
		const resetGen = this.generation + 1;
		this.reset();
		this.debug("Wizard cancelled");

		// FIX 1: surface any handler error after the reset has run. Not when a
		// listener of that reset destroyed the machine: a destroyed machine
		// reports nothing, and what was in flight resolves.
		if (failure) {
			if (this.isDestroyed) {
				return;
			}
			if (this.generation === resetGen) {
				this.handleError(failure.error, "lifecycle");
			}
			throw failure.error;
		}
		if (observerFailure && !this.isDestroyed && this.generation === resetGen) {
			this.handleError(observerFailure.error, "lifecycle");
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
	 * **The boundary.** Then the operation is committed (`op.committed =
	 * "completion"`): the data it validated (with the patch of its `onSubmit`)
	 * is captured as the **payload**, a shallow copy, so that an updater that
	 * changes the data in place cannot reach it, and `definition.onComplete`
	 * is called with it (it observes `isCompleted === false`). Up to here a
	 * change of the data drops the operation like any other; from here on it
	 * does not: the handler is where an application places the order, and a
	 * completion that a keystroke could take back would leave the wizard open
	 * with the order placed, to be placed again by the next submit.
	 *
	 * - the handler throws: the error propagates with `isCompleted` still
	 *   false and the statuses untouched, and the caller reports it, whatever
	 *   was typed meanwhile (`runOperation`). The user can retry;
	 * - a reset()/cancel()/restore() or a destroy() while the handler works
	 *   supersedes the completion: no state write, no `onComplete` event, no
	 *   plugin `onComplete`;
	 * - otherwise **the wizard is completed**. A write that was made to the
	 *   data while the handler worked stays in `state.data`: the data is the
	 *   application's, it can be written on a completed wizard as well, and
	 *   the machine does not take a write back (that would be a write of its
	 *   own, with its own `onDataChange`). What was completed is the payload.
	 *
	 * Once the handler has answered, the order is:
	 * 1. ONE state write: `isCompleted: true`, the current (final) step marked
	 *    "completed", and the answers of the guards (a step whose guard says no
	 *    is "skipped", a "skipped" step whose guard says yes is "pristine");
	 * 2. `notifyStateChange()`. `progress.percentage` is 100 from here on,
	 *    whatever the statuses say (see `computeProgress`);
	 * 3. every plugin's `onComplete`, with the payload, invoked synchronously
	 *    in registration order (async plugin work is not awaited);
	 * 4. `events.onComplete`, with the payload;
	 * 5. a guard that threw or rejected is reported (phase "transition"). It
	 *    never fails the completion and leaves its step's status as it was.
	 * Plugins therefore learn about completion before user code can tear the
	 * wizard down from `events.onComplete` (e.g. an app that unmounts /
	 * `destroy()`s there), so analytics never reports a completed wizard as a
	 * drop-off. Each of 2 to 4 is a call into user code, and the session is
	 * checked after each: a listener that resets or destroys in the state
	 * change that announces the completion is the last one told of it, and
	 * the events of a completion are never delivered into the session that
	 * follows. End the session from `events.onComplete`, the last recipient.
	 */
	private async complete(op: Operation): Promise<OperationOutcome> {
		if (this.state.isCompleted) {
			return "done";
		}

		let guardAnswers: GuardAnswers | undefined;
		if (this.hasFunctionGuards) {
			guardAnswers = await this.askGuards(() => this.isDropped(op));
			const dropped = this.droppedAs(op);
			if (dropped) {
				return dropped;
			}
		}

		// The boundary: what this operation validated is what is completed.
		const payload = { ...this.state.data };
		op.committed = "completion";
		if (this.definition.onComplete) {
			await this.definition.onComplete(payload, this.context);
		}
		// Only the end of the session takes the completion back now.
		if (this.isSuperseded(op)) {
			return "superseded";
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
			// Back is refused on a completed wizard (goPrevious / goBack).
			canGoBack: false,
			stepStatuses: {
				...stepStatuses,
				[this.state.currentStepId]: "completed",
			},
		};
		this.debug("Wizard completed");
		this.notifyStateChange();
		// Completed and announced: the operation resolves "done", also when a
		// listener ends the session from here on (see `runOperation`).
		op.announced = true;
		if (this.isSuperseded(op)) {
			return "done";
		}

		// WIZ-007: plugin onComplete (isolated) is invoked synchronously for every
		// plugin BEFORE events.onComplete, so a teardown inside events.onComplete
		// (destroy() → destroyAll) cannot pre-empt it.
		void this.pluginHost.dispatchComplete(payload as never, () =>
			this.isSuperseded(op),
		);
		if (this.isSuperseded(op)) {
			return "done";
		}
		// An observer: a throw does not take the completion back. It is
		// reported (with the phase of the operation), unless the listener
		// ended the session first.
		const completeFailure = this.callObserver(() =>
			this.events.onComplete?.(payload),
		);
		if (completeFailure && !this.isSuperseded(op)) {
			this.handleError(
				completeFailure.error,
				op.kind === "submit" ? "submit" : "transition",
			);
		}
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
		// An entry of the first step that waits for a move to be decided is
		// over with its session; a cancel that is still pending does not keep
		// it waiting (FINDING-78). The provisional record itself stays until
		// the state is replaced: `serialize()` reports it.
		this.releaseEntryWaiters(this.provisionalMove);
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
	 *   calling the completion handler) would be done with data nobody
	 *   validated.
	 *
	 * An operation asks this after every `await` **and after every other
	 * call into user code** (an event, a plugin), and returns the answer as
	 * its outcome. The order of the two checks is the precedence of the
	 * outcomes: superseded first.
	 *
	 * `"outdated"` exists only up to the commit (`op.committed`): once the
	 * step has been left, or the payload was handed to the completion
	 * handler, a change of the data is no reason to stop, and this is
	 * `isSuperseded(op)`. An operation that validates nothing (`goPrevious`,
	 * `goBack`, `goTo` with `skipValidation`) is never outdated.
	 */
	private droppedAs(op: Operation): "superseded" | "outdated" | undefined {
		if (this.isSuperseded(op)) {
			return "superseded";
		}
		if (
			op.committed === undefined &&
			op.validation !== undefined &&
			op.validation.dataRevision !== this.dataRevision
		) {
			return "outdated";
		}
		return undefined;
	}

	/**
	 * What an operation does when the `onSubmit` of its step has answered
	 * (`returned` is what the hook resolved):
	 *
	 * 1. superseded, or the data changed while the hook worked: the operation
	 *    is over, and a patch the hook returned is **not** applied;
	 * 2. a patch (`asDataPatch`) is applied as the operation's own write
	 *    (`applyOperationPatch`);
	 * 3. the `onSubmit` event is fired, with the data as it is then;
	 * 4. each of the two is user code: the operation looks again after it.
	 *
	 * Returns the outcome when the operation is over, `undefined` to go on.
	 */
	private settleSubmit(
		op: Operation,
		stepId: StepId,
		returned: unknown,
	): OperationOutcome | undefined {
		const dropped = this.droppedAs(op);
		if (dropped) {
			return dropped;
		}
		const patch = asDataPatch<T>(returned);
		if (patch) {
			this.applyOperationPatch(op, patch);
			const droppedByPatch = this.droppedAs(op);
			if (droppedByPatch) {
				return droppedByPatch;
			}
		}
		// An observer: a throw is reported, and the operation goes on.
		const submitFailure = this.callObserver(() =>
			this.events.onSubmit?.(stepId, this.state.data),
		);
		const droppedByListener = this.droppedAs(op);
		if (droppedByListener) {
			return droppedByListener;
		}
		if (submitFailure) {
			this.handleError(
				submitFailure.error,
				op.kind === "submit" ? "submit" : "transition",
			);
		}
		return this.droppedAs(op);
	}

	/**
	 * Writes the patch an `onSubmit` returned, as a write **of the
	 * operation**: announced like any other (`writeData`: `onStateChange`,
	 * `onDataChange`, the field watchers, the plugins), and then the data
	 * revision the operation is decided on is moved to the result, so that
	 * this write does not make it outdated. What the listeners of the
	 * announcement wrote synchronously in response (a dependent field) is
	 * inside that window and belongs to it; a write that comes later does
	 * not.
	 *
	 * The patched data is not validated again. The validator of the step
	 * judged what the user entered, before the request was sent; the patch is
	 * what the request produced, and a verdict against it could only refuse a
	 * move whose side effect has already happened (and repeat that side
	 * effect on the retry). The steps that follow validate what they use.
	 *
	 * A patch that changes no field is no write.
	 */
	private applyOperationPatch(op: Operation, patch: Partial<T>): void {
		const prev = this.state.data;
		const next = { ...prev, ...patch };
		const changedFields = (Object.keys(patch) as (keyof T)[]).filter(
			(key) => !Object.is(prev[key], next[key]),
		);
		if (changedFields.length === 0) {
			return;
		}
		this.writeData({ ...prev }, next, changedFields);
		if (op.validation && !this.isSuperseded(op)) {
			op.validation.dataRevision = this.dataRevision;
		}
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
	 * the machine's lifetime (it survives reset/cancel/restore; one that
	 * arrives after destroy() is not installed); a failure is evicted so the
	 * next request retries. Never touches state.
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
			// A destroyed machine keeps the state it was destroyed in: the
			// implementation is not installed, so `currentStep` stays the
			// object it was. (Across a reset it is kept: the chunk is there.)
			if (!this.isDestroyed) {
				this.loadedSteps.set(stepId, merged);
			}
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
		return isInstanceOf(error, Error) && this.reportedLoadErrors.has(error);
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
				const error = isInstanceOf(result.reason, WizardStepLoadError)
					? result.reason
					: new WizardStepLoadError(stepId, { cause: result.reason });
				this.reportLoadError(error);
				// The report is user code: a session it ended hears of no
				// further failure.
				if (isStale()) {
					return { status: "stale" };
				}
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
	 * `events.onStepEnter`) at most once, through the same driver and waits
	 * as the entry it replays (`driveEntry()`). A throwing `onEnter` is
	 * reported (phase "lifecycle") and skips `onStepEnter`; the caller's
	 * operation continues either way. Its gate lets it go on only in the
	 * session that started it, on a live wizard still on the initial step:
	 * otherwise nothing more runs.
	 *
	 * The replay is published as `initialEntryReplay` before `onEnter` is
	 * called, so that an operation started meanwhile waits for it. Not one
	 * that the hook itself starts in the call that enters it: while that call
	 * is on the stack the published promise is a settled placeholder, and the
	 * real one, which settles when the replay ends, takes its place when the
	 * call has returned. A hook may therefore await a `validate()` it starts
	 * at once; with the real promise that validation would wait for the hook
	 * that waits for it, for ever (FINDING-87, which reverses FINDING-83).
	 */
	private replayInitialEntry(): Promise<void> {
		this.pendingInitialEntryGen = undefined;
		const gen = this.generation;
		const initialStepId = this.definition.initialStepId;
		let settle!: () => void;
		const ended = new Promise<void>((resolve) => {
			settle = resolve;
		});
		const replay = { gen, promise: Promise.resolve() };
		this.initialEntryReplay = replay;
		void this.driveEntry(
			this.replayedEntry(initialStepId, () => {
				if (this.initialEntryReplay === replay) {
					this.initialEntryReplay = undefined;
				}
				settle();
			}),
			() =>
				this.generation === gen &&
				!this.isDestroyed &&
				this.state.currentStepId === initialStepId,
		);
		replay.promise = ended;
		return ended;
	}

	/** The steps of a replayed entry (`replayInitialEntry()`). */
	private *replayedEntry(stepId: StepId, ended: () => void): EntryBody {
		try {
			try {
				yield* this.enterHookWaits(this.resolvedStep(stepId));
			} catch (error) {
				this.handleError(error, "lifecycle");
				return;
			}
			yield* this.announceEntry(stepId);
		} finally {
			ended();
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
	 *
	 * Returns what the hook returned. Only the caller of `onSubmit` looks at
	 * it (`settleSubmit`): the patches the parts of a composed `onSubmit`
	 * returned come back as one, the fields of the loaded part last.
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
	): Promise<Partial<T> | undefined> {
		const data = this.state.data;
		let patch: Partial<T> | undefined;
		for (const [index, part] of parts.entries()) {
			if (index > 0 && isStale()) {
				return undefined;
			}
			patch = mergeDataPatches(
				patch,
				asDataPatch<T>(await part(data, this.context)),
			);
		}
		return patch;
	}

	/**
	 * Calls an `events.*` listener. **A listener is an observer**: what it
	 * throws is returned to the caller, which reports it through `onError`
	 * (with the phase of what it was doing, and only while its session lasts)
	 * and goes on to the documented end of its operation. A listener never
	 * changes the outcome of the operation that called it, except by what it
	 * does through the machine's API (a `reset()`, a write), which the caller
	 * looks at right after the call.
	 */
	private callObserver(call: () => void): { error: unknown } | undefined {
		try {
			call();
		} catch (error) {
			return { error };
		}
		return undefined;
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
		// A listener that ended the session (reset, restore, cancel, destroy)
		// and then threw is obeyed, and its throw is not reported: it would
		// reach the session that replaced the one it was told about
		// (FINDING-67), as for every other observer.
		const gen = this.generation;
		try {
			this.events.onStateChange?.(this.snapshot);
		} catch (err) {
			if (this.generation !== gen) {
				return;
			}
			this.handleError(err, "state");
		}
	}

	/**
	 * Checks a payload of `restore()` and builds what the restore puts in
	 * place, without changing anything: the restore assigns the result only
	 * once nothing can refuse it any more (FINDING-61). Throws
	 * `WizardRestoreError` for a payload that is not a serialized state of
	 * this wizard (FINDING-62), also for data that cannot be cloned (the
	 * original error is its `cause`).
	 */
	private prepareRestore(serializedState: WizardSerializedState<T>): {
		state: InternalState<T>;
		history: StepId[];
		visited: Set<StepId>;
	} {
		const payload = this.readRestorePayload(serializedState);
		let data: T;
		try {
			data = this.cloneData(payload.data as T);
		} catch (error) {
			throw new WizardRestoreError("Serialized data cannot be cloned", {
				cause: error,
			});
		}
		// What is installed is the copy, and a structured clone keeps what a
		// built-in object is under the prototype of a plain one (a Map, a
		// Date): the copy itself must be a plain object (FINDING-85). Of any
		// realm: where the code runs in a vm context with the
		// `structuredClone` of the process (the vm pools of a test runner),
		// every copy has the `Object.prototype` of the other realm
		// (FINDING-86).
		if (!isPlainObject(data)) {
			throw new WizardRestoreError("Serialized `data` must be a plain object");
		}
		const { currentStepId, history, isCompleted, validationErrors } = payload;
		return {
			history,
			visited: new Set([...payload.visitedSteps, currentStepId]),
			state: {
				currentStepId,
				data,
				isValid: payload.isValid,
				isCompleted,
				// FIX 6: a restored state sitting on the initial step is not
				// canGoBack, matching the first-step definition used elsewhere in
				// the machine. Neither is a completed one: Back is refused there.
				canGoBack:
					!isCompleted &&
					currentStepId !== this.definition.initialStepId &&
					history.length > 1,
				validationErrors,
				stepStatuses: this.normalizeRestoredStepStatuses(
					currentStepId,
					payload.stepStatuses,
				),
			},
		};
	}

	/**
	 * The checks of `prepareRestore()`: the envelope and the type of every
	 * field (FINDING-62), so that a payload that arrives as JSON (a stored
	 * draft, a server) cannot put a value of the wrong type into the state.
	 * Untrusted values are described with `describeValue()`, which cannot
	 * throw.
	 *
	 * Every field of the payload, and every entry of its lists and records,
	 * is read once, and what is checked is what comes back: copies of the
	 * lists and records, the data as it was read (FINDING-84). A getter or a
	 * proxy that answers differently the next time cannot slip in a value
	 * that was not checked.
	 */
	private readRestorePayload(serializedState: WizardSerializedState<T>): {
		currentStepId: StepId;
		data: Record<string, unknown>;
		isValid: boolean;
		isCompleted: boolean;
		validationErrors: Record<string, string> | undefined;
		history: StepId[];
		visitedSteps: StepId[];
		stepStatuses: Array<[StepId, StepStatus]>;
	} {
		if (!isRecord(serializedState)) {
			throw new WizardRestoreError("Serialized state must be an object");
		}
		const {
			version,
			currentStepId,
			data,
			isValid,
			isCompleted,
			validationErrors,
			history,
			visitedSteps,
			stepStatuses,
		} = serializedState as Record<keyof WizardSerializedState<T>, unknown>;

		if (version !== SERIALIZED_STATE_VERSION) {
			throw new WizardRestoreError(
				`Unsupported serialized wizard state version: ${describeValue(version)}`,
			);
		}

		if (
			typeof currentStepId !== "string" ||
			!this.isKnownStepId(currentStepId)
		) {
			throw new WizardRestoreError(
				`Serialized current step "${describeValue(currentStepId)}" does not exist`,
			);
		}

		// FIX 5: data must be present, otherwise cloneData(undefined) yields an
		// undefined state.data and a downstream crash. And it must be an object
		// (FINDING-62): every write spreads it.
		if (data === undefined) {
			throw new WizardRestoreError(
				"Serialized state is missing required `data`",
			);
		}
		if (!isPlainObject(data)) {
			throw new WizardRestoreError("Serialized `data` must be a plain object");
		}

		if (typeof isValid !== "boolean") {
			throw new WizardRestoreError("Serialized `isValid` must be a boolean");
		}
		if (typeof isCompleted !== "boolean") {
			throw new WizardRestoreError(
				"Serialized `isCompleted` must be a boolean",
			);
		}

		// `null` is taken for "no errors", like a missing field.
		let errors: Record<string, string> | undefined;
		if (validationErrors !== undefined && validationErrors !== null) {
			const entries = isRecord(validationErrors)
				? Object.entries(validationErrors)
				: undefined;
			if (
				entries === undefined ||
				!entries.every(([, message]) => typeof message === "string")
			) {
				throw new WizardRestoreError(
					"Serialized `validationErrors` must map fields to messages",
				);
			}
			errors = Object.fromEntries(entries) as Record<string, string>;
		}

		if (!Array.isArray(history)) {
			throw new WizardRestoreError("Serialized history must be an array");
		}
		const historyList: unknown[] = Array.from(history);
		if (!isStepIdList(historyList)) {
			throw new WizardRestoreError(
				"Serialized history must list step ids (strings)",
			);
		}

		if (historyList.length === 0) {
			throw new WizardRestoreError("Serialized history must not be empty");
		}

		if (historyList[historyList.length - 1] !== currentStepId) {
			throw new WizardRestoreError(
				"Serialized history must end with the current step",
			);
		}

		if (!Array.isArray(visitedSteps)) {
			throw new WizardRestoreError("Serialized visitedSteps must be an array");
		}
		const visitedList: unknown[] = Array.from(visitedSteps);
		if (!isStepIdList(visitedList)) {
			throw new WizardRestoreError(
				"Serialized visitedSteps must list step ids (strings)",
			);
		}

		if (!isRecord(stepStatuses)) {
			throw new WizardRestoreError("Serialized stepStatuses must be an object");
		}
		const statuses = Object.entries(stepStatuses);

		for (const stepId of [...historyList, ...visitedList]) {
			if (!this.isKnownStepId(stepId)) {
				throw new WizardRestoreError(
					`Serialized step "${stepId}" does not exist`,
				);
			}
		}

		for (const [stepId, status] of statuses) {
			if (!this.isKnownStepId(stepId)) {
				throw new WizardRestoreError(
					`Serialized step status references unknown step "${stepId}"`,
				);
			}
			if (
				typeof status !== "string" ||
				!VALID_STEP_STATUSES.has(status as StepStatus)
			) {
				throw new WizardRestoreError(
					`Serialized step "${stepId}" has invalid status "${describeValue(status)}"`,
				);
			}
		}

		return {
			currentStepId,
			data,
			isValid,
			isCompleted,
			validationErrors: errors,
			history: historyList,
			visitedSteps: visitedList,
			stepStatuses: statuses as Array<[StepId, StepStatus]>,
		};
	}

	/**
	 * The statuses of a restored state: those it was serialized with, every
	 * one of them, the current step's included (FINDING-64: an explicit
	 * `"skipped"` or `"pristine"` of the current step comes back as it was,
	 * so serialize → restore → serialize is a round trip). A step the payload
	 * has no status for gets the one a fresh wizard on that step would give
	 * it (`"active"` for the current step).
	 */
	private normalizeRestoredStepStatuses(
		currentStepId: StepId,
		serialized: Array<[StepId, StepStatus]>,
	): Record<StepId, StepStatus> {
		const statuses = this.initializeStepStatuses(currentStepId);
		for (const [stepId, status] of serialized) {
			statuses[stepId] = status;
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
		// A destroyed machine calls no code of the application. What it found
		// out before stays (above); what it never asked it does not know.
		if (this.isDestroyed) {
			const resolution: SyncResolution = { kind: "unknown" };
			this.forwardPeek = { stepId, data, resolution };
			return resolution;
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
		const gen = this.generation;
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
		// A transition or a guard that ended the session while it was asked
		// (it must not, but it is user code) answered for a state that is gone.
		if (this.generation === gen) {
			this.forwardPeek = { stepId, data, resolution };
		}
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
	 * hands over at most one. It also stops, with `unknown`, when a callback
	 * ended the session: no further callback is asked about a state that is
	 * gone.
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
		const gen = this.generation;
		const over = () => this.generation !== gen;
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
						if (over()) {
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
			if (over()) {
				return { kind: "unknown" };
			}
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
			if (over()) {
				return { kind: "unknown" };
			}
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
		data?: T,
	): void {
		// `toError` never throws: a value that cannot be printed becomes an
		// Error with a fixed message and the value as its `cause` (FINDING-68).
		const err = toError(error);
		// The context is that of the report: captured before the listener is
		// called, which may reset, restore or destroy the wizard. The plugins
		// of a session that ended there are not told of the error at all.
		// `stepId` and `data` are given by a caller that knows better where
		// the failure belongs: a hook nobody awaited reports the step and the
		// data it was called on, not those the wizard has reached since.
		const gen = this.generation;
		const ctx: ErrorContext<T> = {
			stepId: stepId ?? this.state.currentStepId,
			phase,
			data: (data ?? this.state.data) as never,
		};
		// The last observer: a throw cannot be reported through itself. It is
		// logged, and the plugins still hear of the error.
		try {
			this.events.onError?.(err);
		} catch (innerError) {
			console.error("[WizardMachine] events.onError threw", innerError);
		}
		if (this.generation !== gen) {
			return;
		}
		// WIZ-007: dispatch to plugins (isolated; a throw inside a plugin's
		// onError is swallowed by the host — no recursion).
		void this.pluginHost.dispatchError(err, ctx, () => this.generation !== gen);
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
	 * `await` and after every other call into user code, and return what that
	 * says (`droppedAs` is `isSuperseded` once the operation is committed).
	 * An operation whose move or completion has been announced
	 * (`op.announced`) is `"done"`; otherwise, whatever it returns, an
	 * operation whose session has ended by the time it returns is
	 * `"superseded"`.
	 *
	 * An error it throws is reported once (phase `"submit"` for a submit,
	 * `"transition"` otherwise) and rethrown, with these exceptions:
	 *
	 * - the operation was **superseded** meanwhile: not reported, and it
	 *   resolves as `"superseded"`. The request that failed belongs to a
	 *   session that is over, and `onError` would deliver it against the
	 *   state of the new one;
	 * - the operation is **outdated** (its data changed, and it is not
	 *   committed): not reported, and it resolves as `"outdated"`. The request
	 *   that failed was made for a move that is dropped anyway, exactly like
	 *   an invalid verdict about data that is gone. After the commit there is
	 *   no "outdated": a target whose `onEnter` fails, or a completion handler
	 *   that fails, is a genuine failure whatever was typed meanwhile;
	 * - the operation's **own refusal** (`op.refusal`, the
	 *   `WizardValidationError` of its invalid step) and a reported
	 *   `WizardStepLoadError` were reported where they arose and are only
	 *   rethrown.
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
			const outcome = await body(op);
			if (op.announced) {
				return "done";
			}
			return this.isSuperseded(op) ? "superseded" : outcome;
		} catch (error) {
			// A move or a completion that has been announced is done, whatever
			// failed afterwards (the observers are isolated; this is the
			// backstop): reported while its session lasts, never rethrown.
			if (op.announced) {
				if (!this.isSuperseded(op)) {
					this.handleError(error, kind === "submit" ? "submit" : "transition");
				}
				return "done";
			}
			if (this.isSuperseded(op)) {
				return "superseded";
			}
			if (error === op.refusal) {
				throw error;
			}
			const dropped = this.droppedAs(op);
			if (dropped) {
				return dropped;
			}
			if (
				!isInstanceOf(error, WizardValidationError) &&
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
