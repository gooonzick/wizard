import type {
	PersistedWizardSnapshot,
	StorageLike,
	WizardSerializedState,
} from "@wizardkit/core";
import {
	type DraftSeed,
	initialJobApplicationData,
	type JobApplicationData,
} from "./types";

/** The key the draft is stored under. One key per wizard. */
export const DRAFT_KEY = "wizard:job-application";

/**
 * The app's own schema version of the draft. It was 1 before the education
 * step was added; a draft of that release is discarded, not migrated.
 */
export const DRAFT_VERSION = 2;

/** A draft is kept for thirty days. */
export const DRAFT_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export const QUOTA_ERROR = "The quota has been exceeded.";
export const BLOCKED_ERROR = "The operation is insecure.";

/**
 * An in-memory Web Storage that a test owns: what the built-in adapters get
 * as `options.storage`. It survives a reload of the wizard, and it can be
 * made to fail the way a browser's storage does.
 */
export interface DraftStorage extends StorageLike {
	/** The keys that hold a value, sorted. */
	keys: () => string[];
	/** What a key holds, read past the failure switches. */
	peek: (key: string) => string | null;
}

export function createDraftStorage(
	limits: { quotaChars?: number; blocked?: boolean } = {},
): DraftStorage {
	const items = new Map<string, string>();
	const named = (name: string, message: string): Error =>
		Object.assign(new Error(message), { name });
	const access = (): void => {
		if (limits.blocked) {
			throw named("SecurityError", BLOCKED_ERROR);
		}
	};

	return {
		getItem(key) {
			access();
			return items.get(key) ?? null;
		},
		setItem(key, value) {
			access();
			// As in a browser: the write is refused as a whole and the previous
			// value stays.
			if (limits.quotaChars !== undefined && value.length > limits.quotaChars) {
				throw named("QuotaExceededError", QUOTA_ERROR);
			}
			items.set(key, value);
		},
		removeItem(key) {
			access();
			items.delete(key);
		},
		keys: () => [...items.keys()].sort(),
		peek: (key) => items.get(key) ?? null,
	};
}

/** A draft that stopped on the education step: valid in every respect. */
const midFlow: WizardSerializedState<JobApplicationData> = {
	version: 1,
	currentStepId: "education",
	data: {
		...initialJobApplicationData,
		fullName: "Ada Lovelace",
		email: "ada@example.com",
		currentTitle: "Analyst",
		yearsOfExperience: 4,
	},
	isValid: true,
	isCompleted: false,
	stepStatuses: {
		personal: "completed",
		experience: "completed",
		education: "active",
		skills: "pristine",
		documents: "pristine",
		review: "pristine",
	},
	visitedSteps: ["personal", "experience", "education"],
	history: ["personal", "experience", "education"],
};

/** Long before any test run: older than `DRAFT_MAX_AGE_MS` for good. */
const SAVED_LONG_AGO = Date.UTC(2020, 0, 15);

/**
 * The raw value of a seed. Every snapshot but the expired one was saved
 * "just now", so that the reason it is refused for is the one it is named
 * after.
 */
export function seedValue(seed: DraftSeed): string {
	const envelope = (
		change: Partial<PersistedWizardSnapshot<JobApplicationData>>,
	): string =>
		JSON.stringify({
			envelope: 1,
			version: DRAFT_VERSION,
			savedAt: Date.now(),
			state: midFlow,
			...change,
		} satisfies PersistedWizardSnapshot<JobApplicationData>);

	switch (seed) {
		case "expired":
			return envelope({ savedAt: SAVED_LONG_AGO });
		case "older-version":
			return envelope({ version: DRAFT_VERSION - 1 });
		case "completed":
			return envelope({
				state: {
					...midFlow,
					currentStepId: "review",
					isCompleted: true,
					stepStatuses: {
						personal: "completed",
						experience: "completed",
						education: "completed",
						skills: "completed",
						documents: "completed",
						review: "completed",
					},
					visitedSteps: [
						...midFlow.visitedSteps,
						"skills",
						"documents",
						"review",
					],
					history: [...midFlow.history, "skills", "documents", "review"],
				},
			});
		case "unknown-step":
			return envelope({
				state: {
					...midFlow,
					currentStepId: "references",
					stepStatuses: { ...midFlow.stepStatuses, references: "active" },
					visitedSteps: [...midFlow.visitedSteps, "references"],
					history: [...midFlow.history, "references"],
				},
			});
		case "not-json":
			// A write that was cut off half way.
			return envelope({}).slice(0, 80);
		case "foreign-data":
			return JSON.stringify({ theme: "dark", sidebar: "collapsed" });
	}
}
