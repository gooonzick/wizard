import { WizardRestoreError } from "../errors";
import type {
	PersistedWizardSnapshot,
	WizardPersistenceAdapter,
} from "./persistence";

/** Minimal structural subset of the Web Storage API (injectable for tests/SSR). */
export interface StorageLike {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
}

export interface WebStorageAdapterOptions {
	/** Explicit storage; when omitted the matching global is resolved lazily. */
	storage?: StorageLike;
}

/**
 * Lazy + throw-safe: the module must never touch a browser global at import time
 * (SSR / node), and reading `globalThis.localStorage` itself can throw in hardened
 * or private-mode browsers.
 */
function resolveStorage(
	kind: "local" | "session",
	override?: StorageLike,
): StorageLike | null {
	if (override) return override;
	try {
		const g = globalThis as {
			localStorage?: StorageLike;
			sessionStorage?: StorageLike;
		};
		return (kind === "local" ? g.localStorage : g.sessionStorage) ?? null;
	} catch {
		return null;
	}
}

/**
 * A number per storage object, for the record identity below. Weak: a
 * storage object that is gone takes its number with it, and nothing is kept
 * per key (FINDING-49).
 */
const storageIds = new WeakMap<object, number>();
let nextStorageId = 0;

/**
 * One identity per storage object and key: what the built-in adapters give
 * as `WizardPersistenceAdapter.key`. Two adapters name the same record when
 * they write the same key of the same storage, and only then: the same key
 * in another storage (a fake one in the next test) is another record. It is
 * a string, so the plugins keep it only while they coordinate writes of the
 * record.
 */
function recordIdentity(storage: StorageLike, key: string): string {
	let id = storageIds.get(storage);
	if (id === undefined) {
		id = ++nextStorageId;
		storageIds.set(storage, id);
	}
	return `wizardkit:web-storage#${id}:${key}`;
}

function createWebStorageAdapter<TData>(
	kind: "local" | "session",
	key: string,
	options?: WebStorageAdapterOptions,
): WizardPersistenceAdapter<TData> {
	return {
		// The record this adapter addresses: every adapter over this storage
		// and key reads and writes the same one (WizardPersistenceAdapter.key).
		// Resolved per read, like the storage itself. `null` without a
		// storage (on the server, or where it is disabled): there is no record,
		// and the plugins share nothing through this adapter (FINDING-45).
		get key(): string | null {
			const s = resolveStorage(kind, options?.storage);
			return s ? recordIdentity(s, key) : null;
		},
		load(): PersistedWizardSnapshot<TData> | null {
			const s = resolveStorage(kind, options?.storage);
			if (!s) return null; // SSR / disabled
			let raw: string | null;
			try {
				raw = s.getItem(key);
			} catch {
				return null;
			}
			if (raw === null) return null;
			try {
				return JSON.parse(raw) as PersistedWizardSnapshot<TData>;
			} catch {
				throw new WizardRestoreError(
					`Stored wizard snapshot at "${key}" is not valid JSON`,
				);
			}
		},
		save(snapshot: PersistedWizardSnapshot<TData>): void {
			const s = resolveStorage(kind, options?.storage);
			if (!s) return; // silent no-op on SSR: save() runs on every keystroke
			// Quota / cyclic data throws -> the plugin reports it via onSaveError.
			s.setItem(key, JSON.stringify(snapshot));
		},
		clear(): void {
			const s = resolveStorage(kind, options?.storage);
			if (!s) return;
			try {
				s.removeItem(key);
			} catch {
				/* ignore */
			}
		},
	};
}

/**
 * `localStorage`-backed adapter. Storage is resolved lazily per call, so importing
 * this module is safe on the server. Namespace the key per wizard, e.g.
 * `localStorageAdapter(\`wizard:${definition.id}\`)` — two wizards sharing a key
 * destroy each other's progress.
 *
 * Two adapters over the same storage object and key are known to address one
 * record (`WizardPersistenceAdapter.key`), so each mount may create its own.
 * Without a storage (on the server) the adapter names no record (`key` is
 * `null`): loads find nothing, saves are dropped, and the plugins that share
 * the adapter object share nothing through it.
 * A storage that is wrapped (to watch the writes, say) is another object:
 * hand every mount the same wrapper, or the plugins cannot tell.
 */
export function localStorageAdapter<TData>(
	key: string,
	options?: WebStorageAdapterOptions,
): WizardPersistenceAdapter<TData> {
	return createWebStorageAdapter<TData>("local", key, options);
}

/** `sessionStorage`-backed adapter. Same contract as `localStorageAdapter`. */
export function sessionStorageAdapter<TData>(
	key: string,
	options?: WebStorageAdapterOptions,
): WizardPersistenceAdapter<TData> {
	return createWebStorageAdapter<TData>("session", key, options);
}
