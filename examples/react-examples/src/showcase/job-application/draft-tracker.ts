import type { PersistedWizardSnapshot, StorageLike } from "@wizardkit/core";
import { DRAFT_KEY } from "@wizardkit/example-scenarios/scenarios/state/job-application/draft-storage";
import type { DraftReports } from "@wizardkit/example-scenarios/scenarios/state/job-application/persistence";

/** What the page knows about the draft on this device. */
export interface DraftState {
	/** The plugin put a stored draft back when the page was opened. */
	restored: boolean;
	status:
		| { kind: "none" }
		/** A field changed; the plugin writes after its debounce. */
		| { kind: "unsaved" }
		| { kind: "saved"; at: number }
		/** The last write was refused: a full or a blocked storage. */
		| { kind: "failed"; reason: string }
		/** A stored draft could not be read and is gone. */
		| { kind: "unreadable" };
}

export interface DraftTracker {
	/** The storage to give the persistence adapter in place of the real one. */
	storage: StorageLike;
	/** Where the persistence plugin reports what it did with a stored draft. */
	reports: DraftReports;
	/** A field has changed and is not written yet. */
	touch: () => void;
	subscribe: (listener: () => void) => () => void;
	getSnapshot: () => DraftState;
}

/** What happened to the stored draft, as the watched storage saw it. */
type StorageEvent =
	| { kind: "saved" }
	| { kind: "failed"; reason: string }
	| { kind: "removed" };

interface WatchedStorage {
	storage: StorageLike;
	watchers: Set<(event: StorageEvent) => void>;
}

/**
 * One watched view per storage, shared by every mount of the example.
 *
 * The persistence plugins of two wizards know that they keep the same draft
 * when their adapters write the same key of the same storage *object*: that
 * is how a wizard that replaces another one (the Showcase's "Restart")
 * starts from what the first had not written yet. A wrapper of its own for
 * every mount would be a storage of its own for every mount.
 */
const watchedStorages = new WeakMap<StorageLike, WatchedStorage>();

function watch(backing: StorageLike): WatchedStorage {
	const known = watchedStorages.get(backing);
	if (known) {
		return known;
	}
	const watchers = new Set<(event: StorageEvent) => void>();
	const tell = (event: StorageEvent): void => {
		for (const watcher of [...watchers]) {
			watcher(event);
		}
	};
	const watched: WatchedStorage = {
		watchers,
		storage: {
			getItem: (key) => backing.getItem(key),
			setItem(key, value) {
				try {
					backing.setItem(key, value);
				} catch (error) {
					tell({ kind: "failed", reason: messageOf(error) });
					// The plugin still has to hear it: `onSaveError`.
					throw error;
				}
				tell({ kind: "saved" });
			},
			removeItem(key) {
				backing.removeItem(key);
				tell({ kind: "removed" });
			},
		},
	};
	watchedStorages.set(backing, watched);
	return watched;
}

/**
 * Follows the draft for the UI. The persistence plugin tells what it did
 * with a stored draft (`onRestored`, `onRestoreSkipped`, `onRestoreError`)
 * and when a write failed (`onSaveError`), but not when a write succeeded.
 * So the tracker watches the storage the adapter writes to.
 *
 * It is a store for `useSyncExternalStore`: the plugin restores a draft
 * while the wizard is being built, which is during a render. It watches the
 * storage only while somebody is subscribed to it, and looks at the storage
 * again when the first one subscribes: the wizard this one replaced writes
 * what it still held back when it is taken down, which is after this
 * tracker was built and before React subscribes to it.
 */
export function createDraftTracker(backing: () => StorageLike): DraftTracker {
	const listeners = new Set<() => void>();
	let state: DraftState = { restored: false, status: savedStatus(backing) };
	let reported = false;

	const update = (change: Partial<DraftState>): void => {
		state = { ...state, ...change };
		for (const listener of listeners) {
			listener();
		}
	};

	const onStorage = (event: StorageEvent): void => {
		if (event.kind === "saved") {
			update({ status: { kind: "saved", at: Date.now() } });
		} else if (event.kind === "failed") {
			update({ status: { kind: "failed", reason: event.reason } });
		} else if (state.status.kind !== "unreadable") {
			update({ status: { kind: "none" } });
		}
	};

	// A storage that cannot be reached at all (blocked) is not watched: the
	// plugin gets one that fails the same way, and reports it.
	let watched: WatchedStorage | undefined;
	try {
		watched = watch(backing());
	} catch {
		watched = undefined;
	}
	const storage: StorageLike = watched?.storage ?? {
		getItem: (key) => backing().getItem(key),
		setItem: (key, value) => backing().setItem(key, value),
		removeItem: (key) => backing().removeItem(key),
	};

	return {
		storage,
		reports: {
			page: {
				outcome: "none",
				report(outcome) {
					// The first report counts: React StrictMode builds the wizard
					// twice, and the second one finds what the first one left.
					if (reported) {
						return;
					}
					reported = true;
					if (outcome === "restored") {
						update({ restored: true });
					} else if (outcome.startsWith("failed:")) {
						// FINDING-26: a record that is not JSON is reported and left
						// where it is, to fail again on every page load. Remove it.
						try {
							backing().removeItem(DRAFT_KEY);
						} catch {
							// A storage that cannot be written to keeps its record.
						}
						update({ status: { kind: "unreadable" } });
					}
				},
			},
			saveErrors: [],
		},
		touch() {
			if (state.status.kind !== "unsaved") {
				update({ status: { kind: "unsaved" } });
			}
		},
		subscribe(listener) {
			if (listeners.size === 0) {
				watched?.watchers.add(onStorage);
				// What was written, or removed, while nobody was looking.
				if (state.status.kind === "none" || state.status.kind === "saved") {
					state = { ...state, status: savedStatus(backing) };
				}
			}
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
				if (listeners.size === 0) {
					watched?.watchers.delete(onStorage);
				}
			};
		},
		getSnapshot: () => state,
	};
}

/** What the storage holds when the page is opened. */
function savedStatus(backing: () => StorageLike): DraftState["status"] {
	try {
		const raw = backing().getItem(DRAFT_KEY);
		if (raw !== null) {
			const { savedAt } = JSON.parse(raw) as PersistedWizardSnapshot<unknown>;
			if (typeof savedAt === "number") {
				return { kind: "saved", at: savedAt };
			}
		}
	} catch {
		// Blocked or unreadable: the plugin reports it, see `report()` above.
	}
	return { kind: "none" };
}

const messageOf = (error: unknown): string =>
	error instanceof Error ? error.message : String(error);
