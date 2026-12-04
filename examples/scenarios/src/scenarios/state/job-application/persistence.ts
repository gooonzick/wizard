import {
	createPersistencePlugin,
	localStorageAdapter,
	type PersistencePlugin,
	type StorageLike,
	sessionStorageAdapter,
} from "@wizardkit/core";
import { DRAFT_KEY, DRAFT_MAX_AGE_MS, DRAFT_VERSION } from "./draft-storage";
import type { PageLoad } from "./fixture";
import type { JobApplicationData, JobApplicationOptions } from "./types";

/** Where the plugin reports what it did. */
export interface DraftReports {
	/** The page load this plugin belongs to. */
	page: PageLoad;
	saveErrors: string[];
}

/**
 * The draft of the application: one persistence plugin per wizard.
 *
 * `storage` is the Web Storage to use. Without one the built-in adapter
 * finds the browser's own, lazily, which is what an app does.
 */
export function createDraftPersistence(
	options: JobApplicationOptions,
	reports: DraftReports,
	storage?: StorageLike,
): PersistencePlugin<JobApplicationData> {
	const adapterOptions = storage ? { storage } : undefined;
	const adapter =
		options.storage === "session"
			? sessionStorageAdapter<JobApplicationData>(DRAFT_KEY, adapterOptions)
			: localStorageAdapter<JobApplicationData>(DRAFT_KEY, adapterOptions);

	return createPersistencePlugin<JobApplicationData>({
		adapter,
		// Bumped whenever the data or the steps change shape: a draft of
		// another version is discarded.
		version: DRAFT_VERSION,
		maxAgeMs: DRAFT_MAX_AGE_MS,
		debounceMs: options.debounceMs,
		clearOnComplete: !options.keepCompleted,
		restoreOnInit: !options.ignoreDraft,
		// A save that the debounce still holds back is written when the page
		// is hidden.
		flushOnUnload: true,
		// The salary expectation never reaches the device.
		beforeSave: (state) => ({
			...state,
			data: { ...state.data, salaryExpectation: null },
		}),
		onRestored: () => reports.page.report("restored"),
		onRestoreSkipped: (reason) => reports.page.report(`skipped:${reason}`),
		onRestoreError: (error) => reports.page.report(`failed:${error.message}`),
		onSaveError: (error) => {
			reports.saveErrors.push(error.message);
		},
	});
}
