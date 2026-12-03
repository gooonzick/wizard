import type {
	StepId,
	WizardData,
	WizardMachine,
	WizardSerializedState,
	WizardState,
	WizardStepDefinition,
} from "@wizardkit/core";
import { toError } from "./errors";
import type {
	LoadingState,
	NavigationState,
	StateSnapshot,
	SubscriptionChannel,
	SubscriptionListener,
	TrackedLoadingFlag,
	ValidationState,
	WizardStateManagerOptions,
} from "./types";

/**
 * Manages shared wizard state and subscriptions for granular hooks
 * Supports channel-based subscriptions for fine-grained re-renders
 * Works standalone or can be used with provider
 *
 * IMPORTANT: All snapshot getters return cached values for useSyncExternalStore stability.
 * Caches are updated via handleStateChange() and setLoadingState().
 */
export class WizardStateManager<T extends WizardData> {
	private machine: WizardMachine<T>;
	private subscribers: Map<SubscriptionChannel, Set<SubscriptionListener>>;

	// Cached snapshots for useSyncExternalStore stability
	// These MUST return the same reference until state actually changes
	private stateCache: StateSnapshot<T>;
	private navigationCache: NavigationState;
	private validationCache: ValidationState;
	private loadingCache: LoadingState;
	// Per-flag reference counts for trackLoading(): a flag stays true while any
	// tracked operation holding it is in flight.
	private loadingCounts: Record<TrackedLoadingFlag, number> = {
		isValidating: 0,
		isSubmitting: 0,
		isNavigating: 0,
	};
	// The loading epoch of the pending cancel, until the machine session that
	// cancel runs in has ended (see handleStateChange): the references of that
	// session are retired there, once. While it equals `loadingEpoch` and the
	// machine is busy, the machine is still in that cancel, and another
	// runCancel() starts no cancel of its own.
	private cancelEpoch: number | undefined;
	// The loading epoch of a runRestore() whose restore has not announced its
	// state yet: the first state change routed while it is set is that of the
	// restore, which retires the references of the session it ended there
	// (see handleStateChange). A refused restore announces nothing, and
	// nothing is retired (FINDING-61).
	private restoreEpoch: number | undefined;
	// Bumped whenever the references are retired (reset/restore/cancel). A
	// tracked operation that started in an older epoch was superseded with its
	// session, so its later release is ignored instead of stealing the count of
	// an operation of the session that followed.
	//
	// Ownership: a reference belongs to the session it was acquired in. The
	// references of a session are retired ONCE, when that session ends and
	// before any listener of the reset / restore can start the work of the next
	// one, never again "to be safe" when the call that ended it returns: by
	// then the next session may hold references of its own.
	private loadingEpoch = 0;
	// Cached raw machine snapshot (FIX 12): same reference until state changes
	private snapshotCache: WizardState<T>;

	// The number of the latest navigation computation. Every request starts
	// one at once; an answer of an older one is dropped (latest wins), so a
	// slow resolver of a state the wizard has left holds nothing up.
	private navigationRun = 0;
	// Set by destroy(): short-circuits notify/compute so no async callback can
	// touch a torn-down manager.
	private destroyed = false;
	// The step the cached isLastStep/canGoNext belong to. Set on a sync seed
	// (constructor / step change) and when an async compute commits. A
	// same-step notify (data edit, validation, status change) keeps the cached
	// values instead of re-seeding them, so an async-proven value is not
	// knocked back to the conservative seed on every edit.
	private navigationSeedStepId: StepId;

	// Initial step ID for isFirstStep calculation
	private initialStepId: StepId;

	private options: WizardStateManagerOptions;

	// Last machine state seen, used as the `oldState` for
	// handleMachineStateChange(). Seeded from the machine in the constructor.
	private lastState: WizardState<T>;

	constructor(
		machine: WizardMachine<T>,
		initialStepId: StepId,
		options: WizardStateManagerOptions = {},
	) {
		this.machine = machine;
		this.initialStepId = initialStepId;
		this.options = options;

		// Initialize subscriber map for each channel
		this.subscribers = new Map([
			["state", new Set()],
			["navigation", new Set()],
			["validation", new Set()],
			["loading", new Set()],
			["all", new Set()],
		]);

		// Initialize state cache
		const snapshot = this.machine.snapshot;

		// Loading flags: the three UI flags start off; isLoadingStep and
		// isEntering mirror the machine, which may already be loading a lazy
		// initial step (WIZ-013) or waiting for the initial step's onEnter.
		this.loadingCache = {
			isValidating: false,
			isSubmitting: false,
			isNavigating: false,
			isLoadingStep: snapshot.isLoadingStep,
			isEntering: snapshot.isEntering,
		};

		this.snapshotCache = snapshot;
		this.lastState = snapshot;
		this.stateCache = {
			currentStepId: snapshot.currentStepId,
			currentStep: this.machine.currentStep,
			data: snapshot.data,
			isCompleted: snapshot.isCompleted,
			stepStatuses: snapshot.stepStatuses,
			progress: snapshot.progress,
		};

		// Initialize validation cache
		this.validationCache = {
			isValid: snapshot.isValid,
			validationErrors: snapshot.validationErrors,
		};

		// Seed the navigation cache synchronously until the async recompute
		// settles. isLastStep/canGoNext come from core's conservative
		// `progress.isLastStep` (true only for a definitively terminal forward
		// path; false when a next step exists or can't be resolved sync), so a
		// UI labelling its primary button from this slice never flashes
		// "Finish" on a non-last step. The async compute overrides with the
		// authoritative values.
		this.navigationCache = {
			canGoNext: !snapshot.isCompleted && !snapshot.progress.isLastStep,
			canGoPrevious: false,
			canGoBack: snapshot.canGoBack,
			availableSteps: [],
			isFirstStep: snapshot.currentStepId === this.initialStepId,
			isLastStep: snapshot.progress.isLastStep,
			visitedSteps: [...this.machine.visited],
			stepHistory: [...this.machine.history],
		};
		this.navigationSeedStepId = snapshot.currentStepId;

		// Trigger async navigation computation
		this.computeNavigationStateAsync();
	}

	/**
	 * Subscribe to state changes with optional channel filter
	 * @param listener Callback function to invoke on state change
	 * @param channel Optional channel to subscribe to (defaults to 'all')
	 * @returns Unsubscribe function
	 */
	subscribe(
		listener: SubscriptionListener,
		channel: SubscriptionChannel = "all",
	): () => void {
		const channelSubscribers = this.subscribers.get(channel);
		if (channelSubscribers) {
			channelSubscribers.add(listener);
		}

		return () => {
			const subs = this.subscribers.get(channel);
			if (subs) {
				subs.delete(listener);
			}
		};
	}

	/**
	 * Notify subscribers of specific channels and update caches
	 * @param channels Array of channels that have changed
	 */
	notifySubscribers(channels: SubscriptionChannel[]): void {
		if (this.destroyed) return;
		// FIX 12: capture the machine snapshot ONCE per notify and refresh the
		// cached reference so getSnapshot() and the per-channel caches all read
		// the same object.
		this.snapshotCache = this.machine.snapshot;

		// Update caches for affected channels
		for (const channel of channels) {
			if (channel === "state") {
				this.updateStateCache();
			}
			if (channel === "navigation") {
				this.updateNavigationCacheSync();
				this.computeNavigationStateAsync();
			}
			if (channel === "validation") {
				this.updateValidationCache();
			}
			// Loading cache is updated via setLoadingState
		}

		// Collect all unique listeners to notify
		const listenersToNotify = new Set<SubscriptionListener>();

		// Add listeners from affected channels
		for (const channel of channels) {
			const channelSubs = this.subscribers.get(channel);
			if (channelSubs) {
				for (const listener of channelSubs) {
					listenersToNotify.add(listener);
				}
			}
		}

		// Always notify 'all' subscribers
		const allSubs = this.subscribers.get("all");
		if (allSubs) {
			for (const listener of allSubs) {
				listenersToNotify.add(listener);
			}
		}

		// Notify all collected listeners
		for (const listener of listenersToNotify) {
			listener();
		}
	}

	/**
	 * Update state cache from machine
	 */
	private updateStateCache(): void {
		const snapshot = this.snapshotCache;
		this.stateCache = {
			currentStepId: snapshot.currentStepId,
			currentStep: this.machine.currentStep,
			data: snapshot.data,
			isCompleted: snapshot.isCompleted,
			stepStatuses: snapshot.stepStatuses,
			progress: snapshot.progress,
		};
	}

	/**
	 * Update validation cache from machine
	 */
	private updateValidationCache(): void {
		const snapshot = this.snapshotCache;
		this.validationCache = {
			isValid: snapshot.isValid,
			validationErrors: snapshot.validationErrors,
		};
	}

	/**
	 * Update navigation cache with synchronous values only.
	 *
	 * When the current step differs from the step the cached values belong to,
	 * isLastStep/canGoNext are re-seeded from core's synchronous, conservative
	 * `progress.isLastStep` so they track the NEW step in the same notify
	 * (instead of carrying the previous step's values until the async
	 * recompute resolves). On the same step (data edits, validation, status
	 * changes) the previous values are kept and the async compute corrects
	 * them if needed — re-seeding there would flicker an async-proven
	 * `isLastStep: true` back to the conservative `false` on every edit.
	 * canGoPrevious/availableSteps keep their last computed values.
	 *
	 * On a completed wizard `canGoNext` and `canGoPrevious` are `false` at
	 * once: every move is refused there.
	 */
	private updateNavigationCacheSync(): void {
		const snapshot = this.snapshotCache;
		const reseed = snapshot.currentStepId !== this.navigationSeedStepId;
		if (reseed) {
			this.navigationSeedStepId = snapshot.currentStepId;
		}
		const canGoNext = reseed
			? !snapshot.progress.isLastStep
			: this.navigationCache.canGoNext;
		this.navigationCache = {
			...this.navigationCache,
			canGoNext: canGoNext && !snapshot.isCompleted,
			canGoPrevious:
				this.navigationCache.canGoPrevious && !snapshot.isCompleted,
			isLastStep: reseed
				? snapshot.progress.isLastStep
				: this.navigationCache.isLastStep,
			canGoBack: snapshot.canGoBack,
			isFirstStep: snapshot.currentStepId === this.initialStepId,
			visitedSteps: [...this.machine.visited],
			stepHistory: [...this.machine.history],
		};
	}

	/**
	 * Get current machine snapshot
	 */
	getSnapshot(): WizardState<T> {
		// FIX 12: return the cached reference (refreshed in notifySubscribers) so
		// the same object is returned until state changes — required for
		// useSyncExternalStore stability.
		return this.snapshotCache;
	}

	/**
	 * Get state snapshot for useWizardData hook
	 * Returns cached value for useSyncExternalStore stability
	 */
	getStateSnapshot(): StateSnapshot<T> {
		return this.stateCache;
	}

	/**
	 * Get current step definition
	 */
	getCurrentStep(): WizardStepDefinition<T> {
		return this.machine.currentStep;
	}

	/**
	 * Get navigation snapshot for useSyncExternalStore
	 * Returns cached value - async computation updates cache in background
	 */
	getNavigationSnapshot(): NavigationState {
		return this.navigationCache;
	}

	/**
	 * Computes the navigation flags asynchronously and notifies the
	 * "navigation" channel when they change.
	 *
	 * **Latest wins.** Every request (every change of what the flags depend
	 * on) starts a computation at once and gives it a number; an answer of a
	 * computation that is not the latest is dropped. A computation that is
	 * still waiting for a slow resolver of a step the wizard has left, or of
	 * a session a `reset()` has ended, holds nothing up.
	 *
	 * **A slow question holds up only what it decides.** `getNextStepId()`
	 * (for `canGoNext` and `isLastStep`), `getPreviousStepId()` (for
	 * `canGoPrevious`) and `getAvailableSteps()` are committed together, in
	 * one notification, when all three have answered. When one of them is
	 * still waiting a task after another has answered, what has answered is
	 * committed without it, so a slow `next` resolver holds up only the two
	 * flags it decides.
	 *
	 * An answer for a step the wizard is no longer on (it was asked while a
	 * move was entering its target, say) is dropped, and the flags are asked
	 * again for the step it is on. The failure of a question is reported once
	 * per computation, and only while that computation is the latest; the
	 * answers of the other questions are still committed.
	 */
	private computeNavigationStateAsync(): void {
		// Never start work after teardown.
		if (this.destroyed) {
			return;
		}
		this.navigationRun += 1;
		const run = this.navigationRun;
		// The step this computation's answers belong to.
		const stepId = this.machine.snapshot.currentStepId;
		const answers: Partial<NavigationState> = {};
		let unanswered = 3;
		let reported = false;
		let partialCommit: ReturnType<typeof setTimeout> | undefined;
		const current = () => !this.destroyed && run === this.navigationRun;

		const commit = (): void => {
			if (partialCommit !== undefined) {
				clearTimeout(partialCommit);
				partialCommit = undefined;
			}
			if (current() && Object.keys(answers).length > 0) {
				this.commitNavigation(stepId, { ...answers });
			}
		};
		const settled = (): void => {
			unanswered -= 1;
			if (unanswered === 0) {
				commit();
			} else if (partialCommit === undefined) {
				partialCommit = setTimeout(() => {
					partialCommit = undefined;
					if (unanswered > 0) {
						commit();
					}
				}, 0);
			}
		};
		const land = <V>(
			question: Promise<V>,
			toFlags: (answer: V) => Partial<NavigationState>,
		): void => {
			question.then(
				(answer) => {
					if (!current()) {
						return;
					}
					if (this.machine.snapshot.currentStepId !== stepId) {
						// The values describe a step the wizard has left: ask again.
						this.computeNavigationStateAsync();
						return;
					}
					Object.assign(answers, toFlags(answer));
					settled();
				},
				(error: unknown) => {
					if (!current()) {
						return;
					}
					// A throwing user guard/resolver must not break the manager, but
					// it must not vanish either: report it, once per computation.
					if (!reported) {
						reported = true;
						this.reportError(error);
					}
					settled();
				},
			);
		};

		land(this.machine.getNextStepId(), (nextStep) => ({
			canGoNext: !!nextStep,
			isLastStep: !nextStep,
		}));
		land(this.machine.getPreviousStepId(), (prevStep) => ({
			canGoPrevious: !!prevStep,
		}));
		land(this.machine.getAvailableSteps(), (availableSteps) => ({
			availableSteps,
		}));
	}

	/**
	 * Writes answers of the latest navigation computation into the cache,
	 * with the synchronous fields read again from the machine, and notifies
	 * the "navigation" channel when anything changed.
	 */
	private commitNavigation(
		stepId: StepId,
		answers: Partial<NavigationState>,
	): void {
		const machineSnapshot = this.machine.snapshot;
		const next: NavigationState = {
			...this.navigationCache,
			...answers,
			canGoBack: machineSnapshot.canGoBack,
			isFirstStep: machineSnapshot.currentStepId === this.initialStepId,
			visitedSteps: [...this.machine.visited],
			stepHistory: [...this.machine.history],
		};
		if (machineSnapshot.isCompleted) {
			// Every move is refused on a completed wizard.
			next.canGoNext = false;
			next.canGoPrevious = false;
		}
		if ("isLastStep" in answers) {
			this.navigationSeedStepId = stepId;
		}
		// Only update and notify if values actually changed. Compare ALL
		// semantic fields (M1): a boolean-only gate silently dropped changes of
		// availableSteps / canGoBack.
		if (!this.navigationStateEqual(this.navigationCache, next)) {
			this.navigationCache = next;
			this.notifySubscribersForChannel("navigation");
		}
	}

	/**
	 * Route an error the manager caught itself to `options.onError`, falling
	 * back to console.error. Never throws: callers run inside a detached
	 * promise, where a throw would become an unhandled rejection.
	 */
	private reportError(error: unknown): void {
		const err = toError(error);
		const { onError } = this.options;
		if (!onError) {
			console.error("[WizardStateManager] navigation computation failed:", err);
			return;
		}
		try {
			onError(err);
		} catch (callbackError) {
			console.error(
				"[WizardStateManager] onError handler threw:",
				callbackError,
			);
			console.error("[WizardStateManager] navigation computation failed:", err);
		}
	}

	/**
	 * Content equality for two navigation states. Arrays are compared by
	 * length + element (StepId is a string) — NOT by reference — because
	 * visitedSteps/stepHistory are freshly spread every compute, so a reference
	 * compare would always report "changed" and break useSyncExternalStore
	 * referential stability.
	 */
	private navigationStateEqual(
		a: NavigationState,
		b: NavigationState,
	): boolean {
		return (
			a.canGoNext === b.canGoNext &&
			a.canGoPrevious === b.canGoPrevious &&
			a.canGoBack === b.canGoBack &&
			a.isFirstStep === b.isFirstStep &&
			a.isLastStep === b.isLastStep &&
			this.stepIdsEqual(a.availableSteps, b.availableSteps) &&
			this.stepIdsEqual(a.visitedSteps, b.visitedSteps) &&
			this.stepIdsEqual(a.stepHistory, b.stepHistory)
		);
	}

	/**
	 * Order-significant content equality for two StepId arrays.
	 */
	private stepIdsEqual(a: StepId[], b: StepId[]): boolean {
		if (a.length !== b.length) return false;
		for (let i = 0; i < a.length; i++) {
			if (a[i] !== b[i]) return false;
		}
		return true;
	}

	/**
	 * Notify only subscribers of a specific channel (without updating caches)
	 */
	private notifySubscribersForChannel(channel: SubscriptionChannel): void {
		if (this.destroyed) return;
		const channelSubs = this.subscribers.get(channel);
		if (channelSubs) {
			for (const listener of channelSubs) {
				listener();
			}
		}

		// Also notify 'all' subscribers
		const allSubs = this.subscribers.get("all");
		if (allSubs) {
			for (const listener of allSubs) {
				listener();
			}
		}
	}

	/**
	 * Get validation snapshot for useSyncExternalStore
	 * Returns cached value for stability
	 */
	getValidationSnapshot(): ValidationState {
		return this.validationCache;
	}

	/**
	 * Get loading snapshot for useSyncExternalStore
	 * Returns cached value for stability
	 */
	getLoadingSnapshot(): LoadingState {
		return this.loadingCache;
	}

	/**
	 * Update the manager-owned loading flags and notify the loading channel.
	 * `isLoadingStep` and `isEntering` are machine-owned (mirrored in
	 * handleStateChange) and are deliberately not accepted here.
	 */
	setLoadingState(
		update: Partial<Pick<LoadingState, TrackedLoadingFlag>>,
	): void {
		if (this.destroyed) return;
		this.loadingCache = { ...this.loadingCache, ...update };
		this.notifySubscribersForChannel("loading");
	}

	/**
	 * Run `fn` while holding a reference on the `flag` loading flag.
	 *
	 * Reference-counted: the flag turns on when the first tracked call starts and
	 * off only when the last one settles (resolved OR rejected), so overlapping
	 * operations — or one that is rejected immediately, e.g. a double-clicked
	 * Next rejected as busy — never clear another operation's flag early. The
	 * "loading" channel is notified only when the boolean actually changes.
	 *
	 * The flag is set synchronously, before `fn` is invoked. `fn`'s result is
	 * returned and its rejection propagates unchanged.
	 *
	 * runReset()/runRestore()/runCancel() retire the references of the session
	 * they end, once, and force its flags off; operations in flight at that
	 * moment release nothing when they later settle. A call tracked after that
	 * moment (also one that a listener of the reset starts before runReset()
	 * has returned) belongs to the new session and is counted normally.
	 * `isLoadingStep` is machine-owned and is not touched by these (the machine
	 * resets it itself).
	 */
	async trackLoading<R>(
		flag: TrackedLoadingFlag,
		fn: () => Promise<R>,
	): Promise<R> {
		const epoch = this.loadingEpoch;
		this.loadingCounts[flag] += 1;
		this.setLoadingFlag(flag, true);
		try {
			return await fn();
		} finally {
			if (epoch === this.loadingEpoch) {
				this.loadingCounts[flag] = Math.max(0, this.loadingCounts[flag] - 1);
				if (this.loadingCounts[flag] === 0) {
					this.setLoadingFlag(flag, false);
				}
			}
		}
	}

	/**
	 * Set a single loading flag, notifying "loading" only on an actual change.
	 */
	private setLoadingFlag(flag: TrackedLoadingFlag, value: boolean): void {
		if (this.loadingCache[flag] === value) return;
		this.setLoadingState({ [flag]: value });
	}

	/**
	 * Drop every outstanding trackLoading() reference (zero the counters and
	 * start a new epoch). Does not touch the flags themselves.
	 */
	private discardLoadingRefs(): void {
		this.loadingEpoch += 1;
		this.loadingCounts = {
			isValidating: 0,
			isSubmitting: 0,
			isNavigating: 0,
		};
	}

	/**
	 * Force every loading flag off (always notifies, as before) and discard all
	 * trackLoading() references so aborted in-flight operations cannot drive a
	 * counter negative or clear a newer operation's flag when they settle.
	 *
	 * `isLoadingStep` is machine-owned and is not touched here (the machine
	 * resets it itself).
	 */
	private forceLoadingOff(): void {
		this.discardLoadingRefs();
		this.setLoadingState({
			isValidating: false,
			isSubmitting: false,
			isNavigating: false,
		});
	}

	/**
	 * Get the underlying machine for direct access
	 */
	getMachine(): WizardMachine<T> {
		return this.machine;
	}

	/**
	 * Tears down the wizard: delegates to the machine's destroy(), which runs
	 * every plugin's destroy() hook in reverse registration order. The machine
	 * isolates plugin-destroy rejections internally (routed to onError /
	 * console.error), so callers may fire-and-forget the returned promise.
	 *
	 * **No loading flag outlives the wizard** (FINDING-74). Every loading
	 * reference is retired, and the loading slice is all-idle from here on
	 * (`isLoadingStep` and `isEntering` included: a destroyed machine loads
	 * and enters nothing any more). When a flag was on, the subscribers of the
	 * "loading" and "all" channels hear of it once, synchronously, before they
	 * are dropped; a fresh `getLoadingSnapshot()` returns the idle state too.
	 * The operations that were in flight turn nothing back on when they end,
	 * and a subscriber that acts on that last notification finds the machine
	 * destroyed already (its actions are inert).
	 */
	async destroy(): Promise<void> {
		if (this.destroyed) {
			await this.machine.destroy();
			return;
		}
		// Any navigation answer still in flight is dropped (`destroyed` is
		// checked when it lands), no computation starts any more, and no
		// loading flag can be set (`setLoadingState` checks it).
		this.destroyed = true;
		this.cancelEpoch = undefined;
		this.restoreEpoch = undefined;
		this.discardLoadingRefs();
		const busy = Object.values(this.loadingCache).some(Boolean);
		this.loadingCache = {
			isValidating: false,
			isSubmitting: false,
			isNavigating: false,
			isLoadingStep: false,
			isEntering: false,
		};
		// The last notification goes to the subscribers as they are now; they
		// are dropped before it, so no later notify can reach a listener.
		const listeners = busy
			? new Set([
					...(this.subscribers.get("loading") ?? []),
					...(this.subscribers.get("all") ?? []),
				])
			: new Set<SubscriptionListener>();
		for (const set of this.subscribers.values()) {
			set.clear();
		}
		// The machine is destroyed first (synchronously: its operations are
		// superseded and every plugin's destroy() has been called when the
		// call returns), so that what a listener does with the last
		// notification finds it inert.
		const machineDestroyed = this.machine.destroy();
		for (const listener of listeners) {
			try {
				listener();
			} catch (error) {
				this.reportError(error);
			}
		}
		await machineDestroyed;
	}

	/**
	 * Whether the underlying machine has been destroyed (plugins torn down).
	 * Terminal. Used by React entry points to detect a manager killed by the
	 * StrictMode mount->unmount->remount probe so it can be recreated.
	 */
	get isDestroyed(): boolean {
		return this.destroyed || this.machine.isDestroyed;
	}

	/**
	 * Reset the wizard to its initial state.
	 *
	 * Retires the loading references of the session that ends (every flag off,
	 * one "loading" notification) and then calls the machine's synchronous
	 * reset(). In that order, and only once: the machine announces the reset
	 * to its listeners before reset() returns, and a listener (`onReset`,
	 * `onStateChange`) may start the first move of the new session right
	 * there. That move's reference is the new session's and is still held when
	 * this method returns. (`isLoadingStep` is machine-owned and is not touched
	 * by this.)
	 *
	 * The state/navigation/validation channels are notified automatically via the
	 * machine's onStateChange auto-routing (handleStateChange), so this method
	 * must NOT notify them manually to avoid double-notify.
	 */
	async runReset(data?: T): Promise<void> {
		this.forceLoadingOff();
		this.machine.reset(data);
	}

	/**
	 * Cancel the wizard.
	 *
	 * `isNavigating` is on for as long as the machine's cancel() is pending:
	 * the cancel holds a counted reference on the flag, like a navigation does
	 * through trackLoading(), so a navigation that is refused meanwhile (the
	 * machine is busy while it cancels), or a validate() that settles, cannot
	 * turn the flag off under it. Rejections from the machine propagate to the
	 * caller. (`isLoadingStep` is machine-owned and is not touched by this.)
	 *
	 * Who owns what:
	 *
	 * - when the cancel starts, the machine supersedes whatever was in flight:
	 *   those references are retired and their flags (`isValidating`,
	 *   `isSubmitting`) go off at once;
	 * - the cancel ends with a reset. The references of the session it ran in
	 *   (its own, and those of a validate() that was started while it was
	 *   pending) are retired **at that reset**, before the listeners of the
	 *   reset are told (see handleStateChange). A move that `onReset` starts
	 *   therefore keeps its `isNavigating` when the cancel has settled;
	 * - when the cancel has settled and nothing retired its session (the
	 *   manager is not wired to the machine's `onStateChange`, or the machine
	 *   was destroyed), it releases **its own reference and nothing else**.
	 *
	 * A second runCancel() while one is pending joins it, as the machine's
	 * cancel() does: it resolves or rejects with the first and changes no flag.
	 * One that a cancel handler makes while it is being called is acknowledged
	 * by the machine and resolves at once; it changes no flag either (the
	 * handler must not call it after an `await`: see `WizardMachine.cancel`).
	 *
	 * A runReset() / runRestore() during a pending cancel supersedes it in the
	 * machine and retires its references; the superseded cancel then leaves the
	 * flags alone when its handler answers, so it cannot clear the flag of an
	 * operation the new session has started meanwhile.
	 *
	 * The state/navigation/validation channels are notified automatically via the
	 * machine's onStateChange auto-routing.
	 */
	async runCancel(): Promise<void> {
		// A cancel of this manager still owns the machine: this call joins it,
		// or it comes from one of that cancel's own handlers and the machine
		// acknowledges it. Either way no cancel starts here, and the flags and
		// the references stay the pending cancel's. (A pending cancel that was
		// superseded has been retired: its epoch is no longer the current one.)
		if (
			this.cancelEpoch !== undefined &&
			this.cancelEpoch === this.loadingEpoch &&
			this.machine.isBusy
		) {
			return this.machine.cancel();
		}
		// machine.cancel() supersedes any in-flight transition immediately, so
		// retire their references now: one settling while the cancel handlers
		// run must not clear the isNavigating flag cancel() is holding. Their
		// flags go off with them; isNavigating is the cancel's from here on.
		this.discardLoadingRefs();
		const epoch = this.loadingEpoch;
		this.loadingCounts.isNavigating += 1;
		this.setLoadingState({
			isValidating: false,
			isSubmitting: false,
			isNavigating: true,
		});
		// Set before the machine is called: a cancel without a handler resets
		// (and announces that) inside the call, and a handler may call back.
		this.cancelEpoch = epoch;
		try {
			await this.machine.cancel();
		} finally {
			if (this.cancelEpoch === epoch) {
				this.cancelEpoch = undefined;
			}
			// A newer epoch means that the session of this cancel was retired:
			// at its own reset, or by a reset, a restore or a later cancel that
			// superseded it. Whatever holds a reference now is not this cancel's.
			// Otherwise only the cancel's own reference is given back.
			if (epoch === this.loadingEpoch) {
				this.loadingCounts.isNavigating = Math.max(
					0,
					this.loadingCounts.isNavigating - 1,
				);
				if (this.loadingCounts.isNavigating === 0) {
					this.setLoadingFlag("isNavigating", false);
				}
			}
		}
	}

	/**
	 * Restore the wizard from a serialized state.
	 *
	 * Like runReset(): the loading references of the session that ends are
	 * retired once (every flag off, one "loading" notification), before the
	 * restored state is routed to anybody, so that work a listener starts
	 * from that announcement keeps its flag. They are retired by the state
	 * change of the restore itself (`handleStateChange`), the first thing the
	 * machine does once it has accepted the payload: a payload the machine
	 * refuses (it throws `WizardRestoreError` before it changes anything)
	 * changes nothing here either, not even the loading flags (FINDING-61),
	 * and the error propagates. (`isLoadingStep` is machine-owned and is not
	 * touched by this.)
	 *
	 * The state/navigation/validation channels are notified automatically via the
	 * machine's onStateChange auto-routing.
	 */
	async runRestore(serializedState: WizardSerializedState<T>): Promise<void> {
		const epoch = this.loadingEpoch;
		this.restoreEpoch = epoch;
		try {
			this.machine.restore(serializedState);
		} finally {
			// No state change was routed here (a manager that is not wired to
			// the machine's onStateChange, or a destroyed machine, where the
			// restore does nothing): a restore that was accepted retires the
			// references now. A refused one leaves everything as it was.
			if (this.restoreEpoch === epoch) {
				this.restoreEpoch = undefined;
			}
		}
		if (this.loadingEpoch === epoch && !this.machine.isDestroyed) {
			this.forceLoadingOff();
		}
	}

	/**
	 * Get visited steps from machine
	 */
	getVisitedSteps(): StepId[] {
		return this.machine.visited;
	}

	/**
	 * Get step history from machine
	 */
	getStepHistory(): StepId[] {
		return this.machine.history;
	}

	/**
	 * Entry point for the machine's `onStateChange` event: diffs `newState`
	 * against the last state this manager saw and routes the change to the
	 * affected channels. Bindings wire `events.onStateChange` straight to this
	 * (see createMachineAndManager) instead of tracking the previous state.
	 */
	handleMachineStateChange(newState: WizardState<T>): void {
		const previous = this.lastState;
		this.lastState = newState;
		this.handleStateChange(newState, previous);
	}

	/**
	 * Handle state change from machine - determine affected channels
	 * @param newState New wizard state
	 * @param oldState Previous wizard state
	 */
	handleStateChange(newState: WizardState<T>, oldState: WizardState<T>): void {
		// Keep lastState current for callers that still pass oldState themselves.
		this.lastState = newState;
		if (this.destroyed) return;
		// A cancel holds the machine (`isBusy`) from its first line to the reset
		// it ends with, so the first state change of a pending cancel that finds
		// the machine free IS the end of the cancel's session: its own reset, or
		// a reset / restore that superseded it. The references of that session
		// are retired here, before this change is routed to anybody: a listener
		// of the reset that starts the next move acquires its reference after
		// this line, in the new epoch.
		// The first state change of a restore is the restore itself: the
		// machine has accepted the payload and ended the session. Its
		// references are retired here, before the change is routed (see
		// runRestore()).
		if (this.restoreEpoch !== undefined) {
			const epoch = this.restoreEpoch;
			this.restoreEpoch = undefined;
			if (epoch === this.loadingEpoch) {
				this.forceLoadingOff();
			}
		}
		if (this.cancelEpoch !== undefined && !this.machine.isBusy) {
			const epoch = this.cancelEpoch;
			this.cancelEpoch = undefined;
			if (epoch === this.loadingEpoch) {
				this.forceLoadingOff();
			}
		}
		const affected: SubscriptionChannel[] = [];

		// Data changes affect state, navigation, and validation
		if (newState.data !== oldState.data) {
			affected.push("state", "navigation", "validation");
		}

		// Step changes affect state and navigation
		if (newState.currentStepId !== oldState.currentStepId) {
			affected.push("state", "navigation");
		}

		// Completion affects state, and navigation: a completed wizard refuses
		// every move (canGoNext / canGoPrevious / canGoBack are false).
		if (newState.isCompleted !== oldState.isCompleted) {
			affected.push("state", "navigation");
		}

		// Validation changes affect validation channel
		if (
			newState.isValid !== oldState.isValid ||
			newState.validationErrors !== oldState.validationErrors
		) {
			affected.push("validation");
		}

		// Step status changes affect state; they also accompany history-only
		// changes (clearHistory), so refresh navigation too.
		if (newState.stepStatuses !== oldState.stepStatuses) {
			affected.push("state", "navigation");
		}

		// History-only changes (clearHistory(), restore() onto the same step)
		// leave data and currentStepId untouched, so check the navigation inputs
		// directly against the navigation cache.
		if (
			newState.canGoBack !== oldState.canGoBack ||
			!this.stepIdsEqual(
				this.machine.history,
				this.navigationCache.stepHistory,
			) ||
			!this.stepIdsEqual(
				this.machine.visited,
				this.navigationCache.visitedSteps,
			)
		) {
			affected.push("navigation");
		}

		// WIZ-013: isLoadingStep is owned by the machine, and so is isEntering.
		// Mirror them into the loading cache.
		if (
			newState.isLoadingStep !== this.loadingCache.isLoadingStep ||
			newState.isEntering !== this.loadingCache.isEntering
		) {
			this.loadingCache = {
				...this.loadingCache,
				isLoadingStep: newState.isLoadingStep,
				isEntering: newState.isEntering,
			};
			affected.push("loading");
		}

		// WIZ-013: a lazy step finished loading in place (initial step, after
		// restore(), or a background preloadStep()/validateAll() of the current
		// step) and machine.currentStep changed identity without any other
		// state change, so the state slice must pick up the merged definition.
		if (this.machine.currentStep !== this.stateCache.currentStep) {
			affected.push("state");
		}

		if (affected.length > 0) {
			// Deduplicate channels
			const uniqueAffected = [...new Set(affected)];
			this.notifySubscribers(uniqueAffected);
		}
	}

	/**
	 * Get initial step ID
	 */
	getInitialStepId(): StepId {
		return this.initialStepId;
	}
}
