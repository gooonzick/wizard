import type { PersistedWizardSnapshot } from "@wizardkit/core";
import { createGates } from "../../../gates";
import type { Gates, ScenarioFixture } from "../../../types";
import {
	createDraftStorage,
	DRAFT_KEY,
	type DraftStorage,
	seedValue,
} from "./draft-storage";
import type {
	DraftStorageKind,
	JobApplicationData,
	JobApplicationOptions,
} from "./types";

/**
 * What the persistence plugin said about one page load. A reload opens a new
 * one, so a walkthrough sees the outcome of the page that is on screen.
 */
export interface PageLoad {
	/**
	 * `"restored"`, `"skipped:<reason>"` or `"failed:<message>"`; `"none"`
	 * until the plugin has reported.
	 *
	 * The first report counts. React StrictMode builds the wizard twice from
	 * the same plugin, and the second manager finds what the first one left:
	 * an expired record, for instance, is gone by then and reads as "empty".
	 */
	outcome: string;
	report: (outcome: string) => void;
}

export interface JobApplicationFixture extends ScenarioFixture {
	/** `submit`: the application service answers when it is released. */
	gates: Gates;
	/** Both storages, so that a test can see which one a draft went to. */
	storages: Record<DraftStorageKind, DraftStorage>;
	/** The storage the wizard was told to use. */
	kind: DraftStorageKind;
	pageLoads: PageLoad[];
	openPage: () => PageLoad;
	/** Messages of `onSaveError`, oldest first. */
	saveErrors: string[];
	/** Every application the service accepted. */
	submitted: JobApplicationData[];
}

export function createJobApplicationFixture(
	options: JobApplicationOptions = {},
): JobApplicationFixture {
	const kind = options.storage ?? "local";
	const limits = {
		quotaChars: options.quotaChars,
		blocked: options.storageBlocked,
	};
	const storages: Record<DraftStorageKind, DraftStorage> = {
		local: createDraftStorage(kind === "local" ? limits : {}),
		session: createDraftStorage(kind === "session" ? limits : {}),
	};
	if (options.seed) {
		storages[kind].setItem(DRAFT_KEY, seedValue(options.seed));
	}

	/** The stored draft, or `null` when there is none that can be read. */
	const saved = (): PersistedWizardSnapshot<JobApplicationData> | null => {
		const raw = storages[kind].peek(DRAFT_KEY);
		if (raw === null) {
			return null;
		}
		try {
			return JSON.parse(raw) as PersistedWizardSnapshot<JobApplicationData>;
		} catch {
			return null;
		}
	};

	const fixture: JobApplicationFixture = {
		gates: createGates(options.hold),
		storages,
		kind,
		pageLoads: [],
		openPage() {
			const page: PageLoad = {
				outcome: "none",
				report(outcome) {
					if (page.outcome === "none") {
						page.outcome = outcome;
					}
				},
			};
			fixture.pageLoads.push(page);
			return page;
		},
		saveErrors: [],
		submitted: [],
		observe: () => ({
			/** What the plugin made of the storage when this page was opened. */
			restore: fixture.pageLoads.at(-1)?.outcome ?? "none",
			savedStep: saved()?.state?.currentStepId ?? null,
			savedCompleted: saved()?.state?.isCompleted ?? null,
			savedData: saved()?.state?.data ?? null,
			savedVersion: saved()?.version ?? null,
			localKeys: storages.local.keys(),
			sessionKeys: storages.session.keys(),
			lastSaveError: fixture.saveErrors.at(-1) ?? null,
			submitted: fixture.submitted,
			waiting: fixture.gates.waiting(),
		}),
	};
	return fixture;
}
