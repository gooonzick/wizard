import type { DataPatch } from "../machine/data-patch";
import type {
	StepId,
	SyncOrAsync,
	ValidationResult,
	WizardContext,
} from "./base";
import type { StepGuard, StepTransition } from "./transitions";

/**
 * Runtime lifecycle status of a wizard step
 */
export type StepStatus =
	| "pristine"
	| "active"
	| "visited"
	| "completed"
	| "error"
	| "skipped";

/**
 * Aggregated progress information derived from the wizard's runtime state.
 *
 * - `enabledStepIds` follows the insertion order of `definition.steps`,
 *   filtered by `stepStatuses[id] !== "skipped"`. Steps with a function-based
 *   `enabled` guard are reflected as soon as their status is recomputed.
 *   **Recomputation for function (and async) `enabled` guards happens at
 *   navigation time**: after the initial step is entered (construction and
 *   `reset()`, asynchronously), after every committed `goNext`/
 *   `goPrevious`/`goTo`, folded into that navigation's state-change
 *   notification, when the wizard completes, in the state change that
 *   announces the completion, and after `clearHistory()`. A guard that
 *   returns false marks its step "skipped" (never the current step); a
 *   "skipped" step whose guard returns true again goes back to "pristine". It
 *   does NOT happen on `updateData`/`setData` — a data change that would flip
 *   such a guard's result does not update `stepStatuses`/`skipped` (and
 *   therefore `enabledStepIds`/`percentage`) until the next navigation. Only
 *   static `boolean` `enabled` guards are recalculated synchronously on data
 *   changes.
 * - `currentStepIndex` is `-1` when the current step is currently skipped.
 * - `percentage` is `completedSteps / enabledSteps * 100`, rounded to the
 *   nearest integer in `[0, 100]` (`0` when no step is enabled), **and `100`
 *   on a completed wizard, whatever the counts say**. A wizard can be
 *   completed without every enabled step being "completed": it ended early
 *   on a step with no next step, a `goTo()` jumped over steps, or a step was
 *   left with Back or a jump and is "visited". `isCompleted` is what makes
 *   the percentage 100 then. The converse does not hold: `100` does not mean
 *   completed (every enabled step can be "completed" while the user is back
 *   on one of them). Read `isCompleted` to know that the wizard is finished.
 * - `isLastStep` is `true` only when the current step's forward path is
 *   *definitively* terminal via synchronous resolution. When the next step is
 *   resolved asynchronously (async transition/guard), a resolver throws, or a
 *   cycle is detected, it is reported conservatively as `false`. For the
 *   authoritative last-step answer on async graphs, `await getNextStepId()` and
 *   check for `null`. A guard built with `andGuards` / `orGuards` / `notGuard`
 *   from synchronous guards is synchronous itself.
 *
 * **On a completed wizard** every field keeps its meaning but `percentage`:
 *
 * - `totalSteps`: every step of the definition, as always;
 * - `enabledStepIds`, `enabledSteps`: the steps that are not "skipped".
 *   Completing asks the function guards about the final data, so a step the
 *   last answers close is not among them;
 * - `completedSteps`: the enabled steps whose status is "completed", that
 *   is, the steps that were left with `goNext()` and the step the wizard
 *   completed on. It is not raised to `enabledSteps`;
 * - `currentStepIndex`: the index of the step the wizard is on (the step it
 *   completed on) among the enabled steps;
 * - `percentage`: `100`;
 * - `isFirstStep`, `isLastStep`: computed for the step the wizard is on, as
 *   before completion.
 *
 * **What computing it costs.** `isLastStep` makes the wizard call the `next`
 * transition of the current step, and the `enabled` guard of the step it
 * leads to, on its own, when the snapshot is read: once for a step and the
 * data object it holds, not again for a state change that touched neither
 * (a validation verdict, a status). Keep both free of side effects. A
 * callback that fails there, by throwing or by returning a promise that
 * rejects, is reported through `onError` (phase `"transition"`) once for
 * that step and data, a moment after the read, and never as an unhandled
 * rejection; a rejection that arrives when the wizard has left that state
 * (another step, other data, a reset, a destroy) is dropped. The navigation
 * that needs the answer asks again and reports its own failure.
 */
export interface WizardProgress {
	totalSteps: number;
	enabledSteps: number;
	completedSteps: number;
	currentStepIndex: number;
	enabledStepIds: StepId[];
	percentage: number;
	isFirstStep: boolean;
	isLastStep: boolean;
}

/**
 * Validator function for step data
 */
export type Validator<T> = (
	data: T,
	ctx: WizardContext,
) => SyncOrAsync<ValidationResult>;

/**
 * Submit handler of a step: runs after the step's validation and before the
 * wizard moves on (or completes).
 *
 * **It may return a patch**, made with `patchData()`: the fields of the
 * wizard data it wants to set, typically what its request produced (the id
 * of the record it created, a token, a value the server normalised):
 *
 * ```ts
 * .onSubmit(async (data) => {
 *   const order = await api.createOrder(data);
 *   return patchData({ orderId: order.id });
 * })
 * ```
 *
 * This is the supported way for a hook to write wizard data while a move is
 * being made:
 *
 * - the machine applies the patch only if the data is still what this
 *   operation validated. If the user typed while the handler was working,
 *   the move is dropped as always and the patch is **not** applied;
 * - the patch is one write of the operation itself: it reaches
 *   `onDataChange`, the field watchers and the plugins like any write, a
 *   field that an `onDataChange` listener or a watcher derives from it
 *   synchronously belongs to it, and it does not count as "the data changed
 *   while the move was deciding". The `onSubmit` event, the `next`
 *   transition, the guards, `beforeTransition`, `onLeave` and `onComplete`
 *   are handed the data with the patch;
 * - the step is **not validated again** for the patch: its validator has
 *   run, on what the user entered, and the request has been sent. Return
 *   only fields the handler is the authority for;
 * - a handler that throws or rejects applies nothing.
 *
 * Only a value made by `patchData()` is a patch. Anything else the handler
 * returns is ignored, a plain object as well: a handler that hands back the
 * response of its request (`(data) => api.save(data)`) writes nothing. A
 * write with `updateField()` / `updateData()` / `setData()` from inside the
 * handler is a change of the data like the user's and drops the move.
 */
export type SubmitHandler<T> = (
	data: T,
	ctx: WizardContext,
	// biome-ignore lint/suspicious/noConfusingVoidType: a handler that returns nothing is the common case.
) => SyncOrAsync<void | DataPatch<T>>;

/**
 * Lifecycle hook
 */
export type LifecycleHook<T> = (
	data: T,
	ctx: WizardContext,
) => SyncOrAsync<void>;

/**
 * UI metadata for step presentation
 */
export interface StepMeta {
	title?: string;
	description?: string;
	icon?: string;
	[key: string]: unknown;
}

/**
 * Complete declarative definition of a wizard step
 */
export interface WizardStepDefinition<T> {
	id: StepId;

	// Navigation transitions
	previous?: StepTransition<T>;
	next?: StepTransition<T>;

	// Step availability
	enabled?: boolean | StepGuard<T>;

	// Validation strategy
	validate?: Validator<T>;

	// Lifecycle hooks
	onEnter?: LifecycleHook<T>;
	onLeave?: LifecycleHook<T>;

	// Action on step submit
	onSubmit?: SubmitHandler<T>;

	// Lazily loaded implementation (WIZ-013): validate / onEnter / onLeave /
	// onSubmit. Transitions, `enabled` and `meta` always stay on the skeleton.
	load?: StepLoader<T>;

	// UI metadata
	meta?: StepMeta;
}

/**
 * The part of a step that may be loaded lazily (WIZ-013). Everything the
 * machine needs synchronously — transitions, `enabled`, `meta` — stays on the
 * eager step skeleton, so progress, `isLastStep` and disabled-step skipping
 * never wait for a load.
 */
export type LazyStepImplementation<T> = Pick<
	WizardStepDefinition<T>,
	"validate" | "onEnter" | "onLeave" | "onSubmit"
>;

/**
 * Loads a step implementation (WIZ-013), typically `() => import("./step")`.
 * A module namespace with a `default` export is accepted as well. Hooks from
 * the loaded implementation compose with same-named hooks on the skeleton:
 * validators are combined (both must pass, errors merged) and lifecycle
 * hooks run skeleton first, then loaded.
 */
export type StepLoader<T> = () => Promise<
	LazyStepImplementation<T> | { default: LazyStepImplementation<T> }
>;
