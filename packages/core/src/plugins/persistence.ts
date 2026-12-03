import {
	isInstanceOf,
	messageOf,
	toError,
	WizardRestoreError,
} from "../errors";
import type { WizardSerializedState } from "../machine/wizard-machine";
import type { WizardMachineReadonly, WizardPlugin } from "./types";

/** JSON-safe envelope actually handed to / returned by an adapter. */
export interface PersistedWizardSnapshot<TData> {
	/** Envelope format version, owned by the library. Currently always 1. */
	envelope: 1;
	/** App-controlled schema version (PersistencePluginConfig.version, default 1). */
	version: number;
	/** Date.now() at write time; used with `maxAgeMs`. */
	savedAt: number;
	/** The machine's own serialized state (carries its own `version: 1`). */
	state: WizardSerializedState<TData>;
}

/**
 * Storage backend contract. Async-first: every method may return a value OR a
 * promise, so localStorage, IndexedDB and server adapters share one interface.
 *
 * Error contract:
 * - `load()` returns `null` when nothing is stored. It may throw/reject when it
 *   cannot load. The plugin catches it, reports `onRestoreError` and starts the
 *   wizard clean, and it **clears the record only when the error says the record
 *   itself is corrupt**: a `WizardRestoreError` (what the built-in adapters throw
 *   for a record that is not JSON). Any other error (offline, unauthorized, a
 *   server error) says nothing about the record, and the record is kept.
 * - `save()` / `clear()` may throw/reject (quota, network) — the plugin catches and
 *   reports `onSaveError`. Writes are never retried.
 * - The returned value is treated as UNTRUSTED: the plugin re-validates the
 *   envelope and delegates deep validation to `machine.restore()`.
 */
export interface WizardPersistenceAdapter<TData> {
	/**
	 * Optional: names the record this adapter reads and writes. Two adapters
	 * that are the same object, or whose `key` is the same value (a string, or
	 * one and the same object), are taken to address the same record, and the
	 * persistence plugins that use them then work together across wizards: a
	 * wizard that loads the record starts from the save another wizard still
	 * holds back for it (its debounce), a load waits for a write of the record
	 * that is still in flight, a write that is held back is dropped once
	 * another wizard has scheduled a newer one, and no two adapter calls for
	 * the record overlap. That is what lets a wizard that replaces another in
	 * the same task (a new `key` in React, a route change) start from the
	 * draft of the one it replaces.
	 *
	 * The built-in Web Storage adapters set it, to an identity of their
	 * storage object and key, and to `null` where there is no storage (on
	 * the server): `null` says that the adapter addresses no record at the
	 * moment, and the plugins then share nothing through it, also when they
	 * share the adapter object. Give a custom adapter a `key` when a new adapter
	 * object is created for every mount (an adapter object that is shared by
	 * the mounts needs none), and make it name the record and nothing else:
	 * `` `draft:${userId}:${formId}` ``, not `"draft"`. Two wizards that are
	 * handed the same key are handed the same record.
	 */
	readonly key?: string | object | null;
	load():
		| PersistedWizardSnapshot<TData>
		| null
		| Promise<PersistedWizardSnapshot<TData> | null>;
	save(snapshot: PersistedWizardSnapshot<TData>): void | Promise<void>;
	clear(): void | Promise<void>;
}

/** Why a stored snapshot was intentionally NOT applied. */
export type PersistenceSkipReason =
	/** restoreOnInit: false */
	| "disabled"
	/** the facade exposes no serialize/restore (hand-rolled view) */
	| "unsupported"
	/** the adapter returned null/undefined */
	| "empty"
	/** envelope.version !== config.version */
	| "version-mismatch"
	/** maxAgeMs exceeded */
	| "expired"
	/** the snapshot was isCompleted and clearOnComplete is on */
	| "completed"
	/** the wizard already moved on / was busy by the time the load resolved */
	| "stale"
	/** the plugin was destroyed or superseded before the load resolved */
	| "destroyed";

/** Result of the plugin's single restore attempt. */
export type PersistenceRestoreOutcome<TData> =
	| { status: "restored"; state: WizardSerializedState<TData> }
	| { status: "skipped"; reason: PersistenceSkipReason }
	| { status: "failed"; error: Error };

export interface PersistencePluginConfig<TData> {
	/** REQUIRED storage backend. */
	adapter: WizardPersistenceAdapter<TData>;
	/** Plugin name (must be unique per machine). Default: "persistence". */
	name?: string;
	/** Read + apply a stored snapshot in onInit. Default: true. */
	restoreOnInit?: boolean;
	/** Trailing-edge debounce for data-change writes, ms. Default: 300. 0 = next microtask. */
	debounceMs?: number;
	/** App-controlled schema version written into / checked against the envelope. Default: 1. */
	version?: number;
	/** Discard snapshots older than this many ms. Default: undefined (never expire). */
	maxAgeMs?: number;
	/** Save after every committed transition. Default: true. */
	saveOnTransition?: boolean;
	/** Save (debounced) after every data change. Default: true. */
	saveOnDataChange?: boolean;
	/** Clear the record when the wizard completes (and refuse completed snapshots). Default: true. */
	clearOnComplete?: boolean;
	/** Clear the record on reset()/cancel(). Default: true. */
	clearOnReset?: boolean;
	/** Register a `pagehide` listener that flushes pending writes. Default: false. */
	flushOnUnload?: boolean;
	/** Last chance to redact/transform before writing. Return null to skip this write. */
	beforeSave?(
		state: WizardSerializedState<TData>,
	): WizardSerializedState<TData> | null;
	/** A snapshot was successfully applied to the machine. */
	onRestored?(state: WizardSerializedState<TData>): void;
	/** A snapshot was intentionally NOT applied. */
	onRestoreSkipped?(reason: PersistenceSkipReason): void;
	/**
	 * Load/parse/validate/restore failed. `raw` is the untrusted adapter value
	 * (undefined when `load()` itself failed). The record is cleared when it is
	 * known to be corrupt (a `WizardRestoreError`: not JSON, a malformed
	 * envelope, a state `machine.restore()` refuses) and kept otherwise.
	 */
	onRestoreError?(error: Error, raw: unknown): void;
	/** A save() or clear() failed. */
	onSaveError?(error: Error): void;
}

/** A WizardPlugin augmented with imperative persistence controls. */
export type PersistencePlugin<TData> = WizardPlugin<TData> & {
	/**
	 * Outcome of the restore attempt of the LATEST `onInit`. NEVER rejects.
	 * Each `onInit` whose predecessor attempt already settled (e.g. a React
	 * StrictMode re-init or a remount re-using a hoisted plugin instance) re-arms
	 * this with a fresh promise, so read it AFTER the machine was constructed /
	 * `use()` returned — a reference captured earlier may reflect a previous
	 * machine (e.g. `{ skipped: "destroyed" }`).
	 */
	readonly ready: Promise<PersistenceRestoreOutcome<TData>>;
	/**
	 * Cancels the debounce and writes what is pending, now: with a
	 * synchronous adapter the record has been written when this returns
	 * (unless an earlier asynchronous write of the record is still in flight,
	 * which it then waits for). Resolves when the adapter has settled.
	 */
	flush(): Promise<void>;
	/**
	 * Cancels the debounce, drops any pending save and clears the stored
	 * record, now, under the same conditions as `flush()`.
	 */
	clear(): Promise<void>;
};

type MachineView<TData> = WizardMachineReadonly<TData>;

type EventTargetLike = {
	addEventListener?: (type: string, handler: () => void) => void;
	removeEventListener?: (type: string, handler: () => void) => void;
};

/**
 * What the persistence plugins of a page share about ONE stored record (see
 * `WizardPersistenceAdapter.key`): the writes that are held back for it and
 * the adapter call that is in flight. A wizard is often replaced by another
 * one over the same record before its own teardown has run, or while that
 * teardown is still writing, and the plugin of the new wizard has to know.
 */
interface StoredRecord {
	/**
	 * Settles when every adapter call that was issued or queued for the
	 * record so far has settled. Never rejects.
	 */
	tail: Promise<void>;
	/** The adapter call that returned a promise which has not settled yet. */
	inFlight: Promise<void> | null;
	/** Queued drains that have not run to their end. */
	jobs: number;
	/** The plugin sessions that hold a write back, in the order they began to. */
	holders: Set<RecordHolder>;
	/**
	 * Counts the writes that were scheduled for the record. A load remembers
	 * it, and throws a record away (an expired, foreign, malformed or
	 * completed one) only while nobody has scheduled a write since: that
	 * write is newer than what the load found (FINDING-47).
	 */
	revision: number;
	/** Loads of the record that have not been applied yet. */
	loads: number;
}

/** A session that holds a write of a record back, as the others see it. */
interface RecordHolder {
	/**
	 * What the session would write now: the snapshot, or `null` when it would
	 * clear the record. `undefined` when it cannot say (its own load is still
	 * out, or there is nothing to write).
	 */
	heldBack(): unknown;
	/** Another wizard scheduled a newer write of the record: this one is void. */
	supersede(): void;
}

/**
 * Keyed by the identity of the record: `adapter.key`, or the adapter object
 * when it has none. An entry lives only while somebody holds a write back, a
 * call is under way or queued, or a load is out.
 */
const storedRecords = new Map<unknown, StoredRecord>();

/**
 * Built-in state persistence (WIZ-006). Restores a stored snapshot in `onInit`,
 * then auto-saves — debounced on data changes, immediately after every committed
 * transition — and clears the record on completion / reset.
 *
 * The plugin drives the machine through the OPTIONAL `serialize` / `restore` /
 * `isBusy` members of `WizardMachineReadonly`; against a facade that lacks them it
 * degrades to inert (`ready` settles `{ skipped: "unsupported" }`) instead of throwing.
 *
 * `onInit` never throws and never returns a promise, so a persistence failure is
 * NEVER routed into the machine's error channel or other plugins' `onError`; it is
 * surfaced only through `onRestoreError` / `onSaveError` (or a single console.warn
 * per category when neither is supplied).
 *
 * With a synchronous adapter the restore is applied inside `onInit`, i.e. before
 * `use()` / the `WizardMachine` constructor returns. With an asynchronous adapter
 * there is no ordering guarantee, so a late load is DISCARDED when the wizard has
 * moved on, is busy, or the plugin was destroyed/superseded — never force-applied.
 * `await plugin.ready` (read after the machine / `use()` call — it re-arms per
 * `onInit`) to observe the outcome.
 *
 * **One plugin object, several wizards in a row.** Everything the plugin knows
 * about a wizard lives in a session that begins with `onInit` and ends with
 * `destroy()`: the machine it serializes, the write it holds back, its timer.
 * A teardown therefore writes the draft of the wizard that is torn down, also
 * when its write is still under way after the plugin has been initialised
 * for the next wizard, and never touches what that one has set up.
 *
 * **A teardown that cannot be awaited.** `destroy()` writes what is pending
 * before it returns when the adapter is synchronous, and has sent it when the
 * adapter is asynchronous. A wizard that loads a record (`onInit`) looks at
 * the plugins of the same record first (`WizardPersistenceAdapter.key`): it
 * starts from the snapshot one of them still holds back, without calling an
 * adapter, and otherwise waits for a write that is in flight before it loads.
 * So a wizard that replaces another one in the same task finds the draft of
 * its predecessor, whichever of the two the framework handles first: Vue,
 * Svelte and Solid tear the old wizard down before they build the new one,
 * React attaches the plugins of the new one first (a layout effect of its
 * commit) and runs the cleanup of the old one afterwards (a passive effect).
 * The write itself stays with the wizard that held it back, at its teardown,
 * so nothing is written to start the new one. And a
 * write that is held back is dropped as soon as another wizard schedules a
 * newer write of the record: a draft that the new wizard discarded is not
 * written back by the teardown of the old one.
 */
export function createPersistencePlugin<TData>(
	config: PersistencePluginConfig<TData>,
): PersistencePlugin<TData> {
	const {
		adapter,
		name = "persistence",
		restoreOnInit = true,
		debounceMs = 300,
		version = 1,
		maxAgeMs,
		saveOnTransition = true,
		saveOnDataChange = true,
		clearOnComplete = true,
		clearOnReset = true,
		flushOnUnload = false,
	} = config;

	// `ready` is a per-onInit deferred: onInit re-arms it (a fresh, unsettled
	// promise) whenever the current one has already settled, so a re-used plugin
	// instance (React StrictMode probe, a remount with a hoisted plugin) reports
	// the NEW machine's restore outcome. It never rejects. Each session settles
	// only the deferred it holds (`Session.ready`): a session that is over,
	// whose code is still running (a restore callback that built the next
	// wizard), cannot settle the one of the next life (FINDING-48).
	type Deferred = {
		promise: Promise<PersistenceRestoreOutcome<TData>>;
		resolve: (o: PersistenceRestoreOutcome<TData>) => void;
		settled: boolean;
	};

	/** One life of the plugin on a wizard: from `onInit` to `destroy()`. */
	interface Session {
		/** Null for hooks that are called before any `onInit` (nothing to serialize). */
		readonly view: MachineView<TData> | null;
		/** The record the session reads and writes (`storedRecords`). */
		readonly recordId: unknown;
		/** `destroy()` was called for it, or the plugin was initialised again. */
		ended: boolean;
		/** The wizard advanced past its initial state. */
		movedOn: boolean;
		/** Completed + cleared: ignore further saves. */
		inert: boolean;
		/** The load of this session is under way: writes wait for it. */
		restorePending: boolean;
		timer: ReturnType<typeof setTimeout> | null;
		pendingOp: "save" | "clear" | null;
		unloadHandler: (() => void) | null;
		/** The session as the other plugins of its record see it. */
		readonly holder: RecordHolder;
		/**
		 * The `ready` this session settles; `null` once it was handed on to the
		 * next session unsettled.
		 */
		ready: Deferred | null;
		/** `StoredRecord.revision` when the load of this session began. */
		loadRevision: number;
	}

	/** The session of the latest `onInit`; it stays here after its `destroy()`. */
	let current: Session | null = null;
	/**
	 * Counts the beginnings and ends of the plugin's lives (`onInit`,
	 * `destroy()`). An `onInit` takes a number before it runs any code of the
	 * application (the adapter's `key` getter) and installs nothing when the
	 * count moved meanwhile: that code took the plugin away from the wizard
	 * being initialised, or began its next life elsewhere (FINDING-52).
	 */
	let lives = 0;
	let warnedRestore = false;
	let warnedSave = false;

	const createDeferred = (): Deferred => {
		let resolve!: (o: PersistenceRestoreOutcome<TData>) => void;
		const promise = new Promise<PersistenceRestoreOutcome<TData>>((res) => {
			resolve = res;
		});
		return { promise, resolve, settled: false };
	};
	/** The `ready` of the latest session (or of the first one, before it). */
	let deferred = createDeferred();
	const settleOnce = (
		session: Session,
		o: PersistenceRestoreOutcome<TData>,
	): void => {
		const ready = session.ready;
		if (!ready || ready.settled) return;
		ready.settled = true;
		ready.resolve(o);
	};

	const isPromise = (v: unknown): v is Promise<unknown> =>
		typeof (v as { then?: unknown } | null | undefined)?.then === "function";

	/** Invoke a user callback; never let it escape. */
	function safe(
		fn: (() => void) | undefined,
		onThrow?: (e: Error) => void,
	): void {
		if (!fn) return;
		try {
			fn();
		} catch (err) {
			onThrow?.(toError(err));
		}
	}

	function reportRestoreError(err: unknown, raw: unknown): void {
		const e = toError(err);
		if (config.onRestoreError) {
			try {
				config.onRestoreError(e, raw);
			} catch {
				/* no recursion: mirrors PluginHost.dispatchError */
			}
			return;
		}
		if (!warnedRestore) {
			warnedRestore = true;
			console.warn(`[wizard:persistence] restore failed: ${messageOf(e)}`);
		}
	}

	function reportSaveError(err: unknown): void {
		const e = toError(err);
		if (config.onSaveError) {
			try {
				config.onSaveError(e);
			} catch {
				/* no recursion */
			}
			return;
		}
		if (!warnedSave) {
			warnedSave = true;
			console.warn(`[wizard:persistence] save failed: ${messageOf(e)}`);
		}
	}

	/**
	 * Whether a failure of the load says that the stored record itself is
	 * unusable (FINDING-26). Only then is it cleared: an adapter that cannot
	 * reach its server, or is not allowed to, keeps the draft it could not
	 * load. By name as well, for an adapter built against another copy of
	 * the library or in another realm (an iframe, a `vm` context), where
	 * `instanceof Error` does not hold (FINDING-60): any object whose `name`
	 * is `"WizardRestoreError"`.
	 */
	function isCorrupt(err: unknown): boolean {
		if (isInstanceOf(err, WizardRestoreError)) {
			return true;
		}
		// Reading the name of a value that cannot be looked at (a revoked
		// proxy) throws: such a failure says nothing about the record.
		try {
			return (
				typeof err === "object" &&
				err !== null &&
				(err as { name?: unknown }).name === "WizardRestoreError"
			);
		} catch {
			return false;
		}
	}

	function skip(session: Session, reason: PersistenceSkipReason): void {
		safe(
			() => config.onRestoreSkipped?.(reason),
			(e) => reportRestoreError(e, undefined),
		);
		settleOnce(session, { status: "skipped", reason });
	}

	// ── the stored record ────────────────────────────────────────────
	/**
	 * The identity of the record, asked once per session: a built-in adapter
	 * answers from the storage it finds at that moment.
	 */
	function identifyRecord(): unknown {
		let key: unknown;
		try {
			key = adapter.key;
		} catch {
			key = undefined;
		}
		if (typeof key === "string") return `key:${key}`;
		// No record (a Web Storage adapter without a storage): a record of the
		// session's own, shared with nobody (FINDING-45).
		if (key === null) return {};
		return typeof key === "object" ? key : adapter;
	}

	function record(recordId: unknown): StoredRecord {
		let found = storedRecords.get(recordId);
		if (!found) {
			found = {
				tail: Promise.resolve(),
				inFlight: null,
				jobs: 0,
				holders: new Set(),
				revision: 0,
				loads: 0,
			};
			storedRecords.set(recordId, found);
		}
		return found;
	}

	/**
	 * Forgets a record nobody is writing or loading: nothing held back, in
	 * flight or queued, and no load out.
	 */
	function release(recordId: unknown, rec: StoredRecord): void {
		if (
			rec.holders.size === 0 &&
			rec.inFlight === null &&
			rec.jobs === 0 &&
			rec.loads === 0 &&
			storedRecords.get(recordId) === rec
		) {
			storedRecords.delete(recordId);
		}
	}

	/**
	 * Sets what a session holds back, and tells the record that it does. The
	 * last write that was scheduled for a record wins, across the wizards
	 * that share it: what the others still hold back is older, and dropped.
	 */
	function hold(session: Session, op: "save" | "clear" | null): void {
		session.pendingOp = op;
		if (op !== null) {
			const rec = record(session.recordId);
			rec.revision++;
			// Its own entry first: the record must not look abandoned, and be
			// forgotten, while the others leave it.
			rec.holders.add(session.holder);
			for (const other of [...rec.holders]) {
				if (other !== session.holder) {
					other.supersede();
				}
			}
			return;
		}
		const rec = storedRecords.get(session.recordId);
		if (rec?.holders.delete(session.holder)) {
			release(session.recordId, rec);
		}
	}

	// ── writes ───────────────────────────────────────────────────────
	// One write is held back per session (the last scheduled op wins), and no
	// adapter call for a record ever overlaps another one. The payload is built
	// when the adapter is called, never when the write is scheduled, so it is
	// always the newest state of the session's own wizard.
	function buildSnapshot(
		session: Session,
	): PersistedWizardSnapshot<TData> | null {
		const m = session.view;
		if (!m?.serialize) return null;
		const state = m.serialize();
		const finalState = config.beforeSave ? config.beforeSave(state) : state;
		if (!finalState) return null;
		return { envelope: 1, version, savedAt: Date.now(), state: finalState };
	}

	/**
	 * Calls the adapter for what `session` holds back. Only while no call for
	 * the record is in flight. Never throws; returns a promise (that never
	 * rejects) when the adapter did, and that call is then the one in flight.
	 *
	 * The record is **reserved before any user code runs** (`beforeSave`,
	 * `save`, `clear`): a write that such code asks for meanwhile (a
	 * `plugin.clear()` from inside `save()`) finds a call in flight and is
	 * queued behind this one, instead of reaching the adapter across it
	 * (FINDING-46). The reservation ends on every way out: when the call
	 * returned something other than a promise, threw, or its promise settled.
	 */
	function issue(
		session: Session,
		rec: StoredRecord,
	): Promise<void> | undefined {
		const op = session.pendingOp;
		if (op === null) return undefined;
		// Claim before the call. The record stays where it is until the caller
		// lets go of it (`release`): the adapter is user code.
		session.pendingOp = null;
		rec.holders.delete(session.holder);
		let endReservation!: () => void;
		const reservation = new Promise<void>((resolve) => {
			endReservation = resolve;
		});
		rec.inFlight = reservation;
		const end = (): void => {
			if (rec.inFlight === reservation) {
				rec.inFlight = null;
			}
			endReservation();
		};
		let result: unknown;
		try {
			if (op === "clear") {
				result = adapter.clear();
			} else {
				const payload = buildSnapshot(session);
				if (payload === null) {
					end();
					return undefined; // no machine, or beforeSave returned null
				}
				result = adapter.save(payload);
			}
		} catch (err) {
			end();
			reportSaveError(err);
			return undefined;
		}
		if (!isPromise(result)) {
			end();
			return undefined;
		}
		return result.then(undefined, reportSaveError).then(() => {
			end();
			release(session.recordId, rec);
		});
	}

	/**
	 * Queues the write of `session` behind whatever the record is doing. The
	 * adapter is called a microtask later at the earliest.
	 */
	function drain(session: Session): Promise<void> {
		const rec = record(session.recordId);
		rec.jobs++;
		rec.tail = rec.tail.then(async () => {
			try {
				for (;;) {
					while (rec.inFlight !== null) {
						await rec.inFlight;
					}
					if (session.pendingOp === null) break;
					issue(session, rec);
				}
			} finally {
				rec.jobs--;
				release(session.recordId, rec);
			}
		});
		return rec.tail;
	}

	function cancelTimer(session: Session): void {
		if (session.timer !== null) {
			clearTimeout(session.timer);
			session.timer = null;
		}
	}

	/**
	 * Writes what `session` holds back, NOW when it can: the adapter is called
	 * before this returns unless a call for the record is still in flight, in
	 * which case the write is queued behind it. Returns a promise when the
	 * write has not completed by the time this returns.
	 */
	function writeNow(session: Session): Promise<void> | undefined {
		cancelTimer(session);
		if (session.pendingOp === null) return undefined;
		const rec = record(session.recordId);
		if (rec.inFlight !== null) {
			return drain(session);
		}
		const settled = issue(session, rec);
		if (!settled) {
			release(session.recordId, rec);
			return undefined;
		}
		rec.tail = Promise.all([rec.tail, settled]).then(() => undefined);
		return rec.tail;
	}

	function schedule(
		session: Session,
		op: "save" | "clear",
		immediate: boolean,
	): void {
		if (session.ended) return;
		hold(session, op);
		cancelTimer(session);
		if (session.restorePending) return; // suppressed until the in-flight load settles
		if (immediate || debounceMs <= 0) {
			void drain(session);
			return;
		}
		session.timer = setTimeout(() => {
			session.timer = null;
			void drain(session);
		}, debounceMs);
	}

	/** Clear that bypasses `ended`/debounce (used by the restore failure paths). */
	function hardClear(session: Session): Promise<void> {
		cancelTimer(session);
		hold(session, "clear");
		return drain(session);
	}

	/**
	 * Throws away the record the load of `session` found (it is expired, of
	 * another version, malformed or of a completed wizard), unless a write of
	 * the record was scheduled since that load began: that write is newer
	 * than what was found, and replaces it anyway (FINDING-47).
	 */
	function discardLoaded(session: Session): void {
		const rec = storedRecords.get(session.recordId);
		if ((rec?.revision ?? 0) !== session.loadRevision) return;
		void hardClear(session);
	}

	function createSession(
		view: MachineView<TData> | null,
		ready: Deferred | null,
		recordId: unknown = identifyRecord(),
	): Session {
		const session: Session = {
			view,
			ready,
			loadRevision: 0,
			recordId,
			ended: false,
			movedOn: false,
			inert: false,
			restorePending: false,
			timer: null,
			pendingOp: null,
			unloadHandler: null,
			holder: {
				heldBack: () => {
					// While this session's own load is out it does not know the
					// record itself: what it holds back says nothing about it.
					if (session.restorePending || session.pendingOp === null) {
						return undefined;
					}
					if (session.pendingOp === "clear") {
						return null;
					}
					try {
						return buildSnapshot(session) ?? undefined;
					} catch {
						return undefined; // reported when the write is made
					}
				},
				supersede: () => {
					cancelTimer(session);
					hold(session, null);
				},
			},
		};
		return session;
	}

	/** The session the hooks without a machine argument are about. */
	function sessionOfHook(): Session {
		// Hooks before any onInit (a hand-driven plugin): a session with nothing
		// to serialize, so a save writes nothing and a clear still clears.
		current ??= createSession(null, deferred);
		return current;
	}

	// ── unload listener ──────────────────────────────────────────────
	function unregisterUnload(session: Session): void {
		if (!session.unloadHandler) return;
		const g = globalThis as EventTargetLike;
		if (typeof g.removeEventListener === "function") {
			g.removeEventListener("pagehide", session.unloadHandler);
		}
		session.unloadHandler = null;
	}

	function registerUnload(session: Session): void {
		if (!flushOnUnload) return;
		const g = globalThis as EventTargetLike;
		if (typeof g.addEventListener !== "function") return;
		session.unloadHandler = (): void => {
			void writeNow(session);
		};
		g.addEventListener("pagehide", session.unloadHandler);
	}

	/**
	 * Ends a session: nothing is scheduled for it any more, and what it still
	 * holds back is written (never speculatively: only a pending write).
	 */
	function endSession(session: Session): void | Promise<void> {
		session.ended = true;
		unregisterUnload(session);
		settleOnce(session, { status: "skipped", reason: "destroyed" });
		return writeNow(session); // bypasses the `ended` guard in schedule()
	}

	// ── restore ──────────────────────────────────────────────────────
	function failLoad(session: Session, err: unknown): void {
		reportRestoreError(err, undefined);
		// A superseded init's late rejection must not release the current
		// init's write suppression or settle its `ready`.
		if (session !== current) return;
		session.restorePending = false;
		settleOnce(session, { status: "failed", error: toError(err) });
		if (isCorrupt(err)) {
			// Bytes that will never load: gone, so that they do not fail every
			// page load (unless a write was scheduled since the load began).
			discardLoaded(session);
		}
		if (session.pendingOp !== null) void drain(session);
	}

	function load(session: Session): void {
		// The record is kept, with its revision, while the load is out.
		const rec = record(session.recordId);
		rec.loads++;
		session.loadRevision = rec.revision;
		const done = (): void => {
			rec.loads--;
			release(session.recordId, rec);
		};
		let loaded: unknown;
		try {
			// A session that ended while it waited for a write of the record
			// reads nothing: `applyLoaded` reports it as skipped.
			loaded = session.ended ? null : adapter.load();
		} catch (err) {
			failLoad(session, err);
			done();
			return;
		}
		if (isPromise(loaded)) {
			session.restorePending = true;
			loaded
				.then(
					(v) => applyLoaded(v, session),
					(err) => failLoad(session, err),
				)
				.finally(done);
			return;
		}
		try {
			applyLoaded(loaded, session);
		} finally {
			done();
		}
	}

	function applyLoaded(raw: unknown, session: Session): void {
		if (session !== current) {
			// Superseded by a newer onInit: that init owns the pending writes and
			// the current `ready` deferred — touch none of them.
			session.restorePending = false;
			safe(
				() => config.onRestoreSkipped?.("destroyed"),
				(e) => reportRestoreError(e, undefined),
			);
			return;
		}
		session.restorePending = false;
		const m = session.view;
		if (session.ended || !m) {
			skip(session, "destroyed");
			return;
		}
		try {
			if (raw === null || raw === undefined) {
				skip(session, "empty");
				return;
			}
			const env = raw as PersistedWizardSnapshot<TData>;
			if (
				typeof env !== "object" ||
				env.envelope !== 1 ||
				typeof env.state !== "object" ||
				env.state === null
			) {
				throw new WizardRestoreError(
					"Persisted wizard snapshot envelope is malformed",
				);
			}
			if (env.version !== version) {
				discardLoaded(session);
				skip(session, "version-mismatch");
				return;
			}
			if (
				maxAgeMs !== undefined &&
				typeof env.savedAt === "number" &&
				Date.now() - env.savedAt > maxAgeMs
			) {
				discardLoaded(session);
				skip(session, "expired");
				return;
			}
			if (env.state.isCompleted && clearOnComplete) {
				discardLoaded(session);
				skip(session, "completed");
				return;
			}
			if (session.movedOn || m.isBusy === true) {
				skip(session, "stale");
				return;
			}
			if (!m.restore) {
				skip(session, "unsupported");
				return;
			}
			m.restore(env.state); // may throw WizardRestoreError
			safe(
				() => config.onRestored?.(env.state),
				(e) => reportRestoreError(e, raw),
			);
			settleOnce(session, { status: "restored", state: env.state });
		} catch (err) {
			reportRestoreError(err, raw);
			if (isCorrupt(err)) {
				discardLoaded(session); // drop the poison record
			}
			settleOnce(session, { status: "failed", error: toError(err) });
		} finally {
			if (session.pendingOp !== null) void drain(session); // release suppressed writes
		}
	}

	/**
	 * What another wizard still holds back for the record, if any: the newest
	 * state of the record there is, although no adapter has seen it yet.
	 */
	function heldBackElsewhere(session: Session): { raw: unknown } | undefined {
		const rec = storedRecords.get(session.recordId);
		if (!rec) return undefined;
		let found: { raw: unknown } | undefined;
		for (const holder of rec.holders) {
			const raw = holder.heldBack();
			if (raw !== undefined) {
				found = { raw }; // the one that began to hold back last
			}
		}
		return found;
	}

	return {
		name,
		get ready(): Promise<PersistenceRestoreOutcome<TData>> {
			return deferred.promise;
		},

		flush(): Promise<void> {
			const session = sessionOfHook();
			void writeNow(session);
			return storedRecords.get(session.recordId)?.tail ?? Promise.resolve();
		},

		clear(): Promise<void> {
			const session = sessionOfHook();
			hold(session, "clear");
			void writeNow(session);
			return storedRecords.get(session.recordId)?.tail ?? Promise.resolve();
		},

		onInit(view: WizardMachineReadonly<TData>): void {
			// The adapter names its record first: the `key` getter is code of
			// the application, and may remove the plugin from this wizard or
			// register it on another one. Then this life is over before it
			// began, and nothing of it is installed (FINDING-52).
			const life = ++lives;
			const recordId = identifyRecord();
			if (life !== lives) {
				return;
			}
			// A new life, on a new machine. The host ends the previous one with
			// destroy() first; for a caller that does not, it ends here, with its
			// pending write (and without settling `ready`: see below).
			const previous = current;
			// Re-arm `ready` only when the previous attempt already settled; an
			// unsettled deferred is carried over to this init, and the previous
			// session no longer settles it.
			if (deferred.settled) {
				deferred = createDeferred();
			}
			if (previous?.ready === deferred) {
				previous.ready = null;
			}
			const session = createSession(view, deferred, recordId);
			// A wizard that is completed when the plugin arrives (`use()` after
			// the completion, or an earlier plugin restored a completed state)
			// is saved no more than one that completes later (FINDING-66).
			session.inert = clearOnComplete && view.snapshot?.isCompleted === true;
			current = session;
			if (previous && !previous.ended) {
				void endSession(previous);
				// The teardown wrote through the adapter: application code,
				// which may have ended this life already.
				if (session.ended) {
					return;
				}
			}
			registerUnload(session); // no-op unless flushOnUnload
			if (!restoreOnInit) {
				skip(session, "disabled");
				return;
			}
			if (
				typeof view.serialize !== "function" ||
				typeof view.restore !== "function"
			) {
				skip(session, "unsupported");
				return;
			}
			// The record as another wizard has it in its hands, not yet written
			// (the wizard this one replaces, inside its debounce): start from
			// that. Its write stays its own, at its teardown.
			const held = heldBackElsewhere(session);
			if (held) {
				session.loadRevision =
					storedRecords.get(session.recordId)?.revision ?? 0;
				applyLoaded(held.raw, session);
				return;
			}
			// A write of the record that is still in flight (the teardown of the
			// wizard this one replaces, over an asynchronous adapter): load once
			// it has landed.
			const rec = storedRecords.get(session.recordId);
			if (rec && rec.inFlight !== null) {
				session.restorePending = true;
				void rec.tail.then(() => load(session));
				return; // MUST return void, not the promise
			}
			load(session);
		},

		beforeTransition(): undefined {
			sessionOfHook().movedOn = true;
			return undefined;
		},

		afterTransition(): void {
			const session = sessionOfHook();
			session.movedOn = true;
			if (session.inert || !saveOnTransition) return;
			schedule(session, "save", true);
		},

		onDataChange(): void {
			const session = sessionOfHook();
			session.movedOn = true;
			if (session.inert || !saveOnDataChange) return;
			schedule(session, "save", false);
		},

		onComplete(): void {
			const session = sessionOfHook();
			session.movedOn = true;
			if (clearOnComplete) {
				session.inert = true;
				schedule(session, "clear", true);
			} else {
				schedule(session, "save", true);
			}
		},

		onRestore(state): void {
			// The wizard was put somewhere: by this plugin's own load (which is
			// then over), or by the application while the load is still out. A
			// late load must not overwrite that restore ("stale").
			const session = sessionOfHook();
			session.movedOn = true;
			// Whether the wizard is finished is what was restored: an unfinished
			// draft put back after a completion is saved again, a completed
			// state put back is not (with `clearOnComplete`), as on completion
			// (FINDING-57).
			session.inert = clearOnComplete && state.isCompleted;
			if (session.inert) {
				// As on completion: a save that is still held back (a debounce
				// that has not run out) would write the completed wizard when it
				// runs, so it is dropped, and the record is cleared (FINDING-65).
				cancelTimer(session);
				hold(session, null);
				schedule(session, "clear", true);
			}
		},

		onReset(): void {
			const session = sessionOfHook();
			session.movedOn = true;
			session.inert = false;
			cancelTimer(session);
			hold(session, null); // DROP the pre-reset payload
			schedule(session, clearOnReset ? "clear" : "save", true);
		},

		destroy(): void | Promise<void> {
			// Ends whatever life there is, also one whose `onInit` is still
			// running application code (see `lives`).
			lives++;
			const session = sessionOfHook();
			if (session.ended) return;
			return endSession(session);
		},
	};
}
