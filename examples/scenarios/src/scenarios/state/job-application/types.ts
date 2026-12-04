import type { ScenarioCreateOptions } from "../../../types";

export type JobApplicationData = {
	// personal
	fullName: string;
	email: string;
	phone: string;
	// experience
	currentTitle: string;
	yearsOfExperience: number | null;
	/** Optional, and never written to the device: see `beforeSave`. */
	salaryExpectation: number | null;
	// education
	degree: "" | "none" | "bachelor" | "master" | "doctorate";
	school: string;
	// skills
	primarySkill: "" | "frontend" | "backend" | "design" | "data";
	skillNotes: string;
	// documents
	resumeUrl: string;
	coverLetter: string;
	// review
	confirmAccuracy: boolean;
};

export const initialJobApplicationData: JobApplicationData = {
	fullName: "",
	email: "",
	phone: "",
	currentTitle: "",
	yearsOfExperience: null,
	salaryExpectation: null,
	degree: "",
	school: "",
	primarySkill: "",
	skillNotes: "",
	resumeUrl: "",
	coverLetter: "",
	confirmAccuracy: false,
};

/** Which Web Storage the draft is kept in. */
export type DraftStorageKind = "local" | "session";

/**
 * What the storage already holds when the page is opened for the first time:
 * a record the persistence plugin must refuse, each for another reason.
 */
export type DraftSeed =
	/** Saved long ago: older than `maxAgeMs`. */
	| "expired"
	/** Saved by a release with another `version`. */
	| "older-version"
	/** A finished application that was never cleared. */
	| "completed"
	/** Saved by a release that had a step this one does not have. */
	| "unknown-step"
	/** Not JSON at all: a truncated write, another program. */
	| "not-json"
	/** JSON, but not a snapshot: another app used the same key. */
	| "foreign-data";

export interface JobApplicationOptions extends ScenarioCreateOptions {
	/** `localStorageAdapter` (default) or `sessionStorageAdapter`. */
	storage?: DraftStorageKind;
	/**
	 * Debounce of the saves that typing causes, in ms. Default: the plugin's
	 * own 300. A walkthrough that looks at the storage right after typing
	 * sets 0 (saved in the next microtask).
	 */
	debounceMs?: number;
	/** A record that is in the storage before the wizard is first built. */
	seed?: DraftSeed;
	/** `clearOnComplete: false`: a finished application stays stored. */
	keepCompleted?: boolean;
	/** `restoreOnInit: false`: a stored draft is not applied. */
	ignoreDraft?: boolean;
	/** The storage refuses a value longer than this many characters. */
	quotaChars?: number;
	/** Every access to the storage throws, as in a hardened browser. */
	storageBlocked?: boolean;
}
