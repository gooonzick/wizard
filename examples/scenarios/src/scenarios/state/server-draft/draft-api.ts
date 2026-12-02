import type {
	PersistedWizardSnapshot,
	WizardPersistenceAdapter,
} from "@wizardkit/core";
import type { Gates } from "../../../types";
import {
	initialListingData,
	type ListingData,
	type ServerDraftOptions,
} from "./types";

export type ListingDraft = PersistedWizardSnapshot<ListingData>;

/** The three requests of the draft endpoint. */
export interface DraftApi {
	getDraft: () => Promise<ListingDraft | null>;
	putDraft: (draft: ListingDraft) => Promise<void>;
	deleteDraft: () => Promise<void>;
}

/**
 * A custom persistence adapter: three methods, each of which may return a
 * promise. The plugin serializes the calls, so a `save` never overlaps
 * another `save` or a `clear`.
 */
export function createServerDraftAdapter(
	api: DraftApi,
): WizardPersistenceAdapter<ListingData> {
	return {
		load: () => api.getDraft(),
		save: (draft) => api.putDraft(draft),
		clear: () => api.deleteDraft(),
	};
}

export const SAVE_ERROR = "The draft service is unavailable (503)";
export const LOAD_ERROR = "The draft service could not return the draft (500)";

/** What the mock server holds and what it was asked to do. */
export interface DraftServer {
	/** The stored draft, `null` when there is none. */
	draft: ListingDraft | null;
	/** Every save request that arrived, as `<step>:<title>`, oldest first. */
	received: string[];
	api: DraftApi;
}

/**
 * The draft endpoint, in memory. Every request waits at its gate
 * (`draft:load`, `draft:save`, `draft:delete`), so a walkthrough decides when
 * the server answers, and the switches of the options make it fail.
 */
export function createDraftServer(
	options: ServerDraftOptions,
	gates: Gates,
): DraftServer {
	let saveFailuresLeft = options.failSaves ?? 0;
	const latency = async (): Promise<void> => {
		if ((options.latencyMs ?? 0) > 0) {
			await new Promise<void>((resolve) =>
				setTimeout(resolve, options.latencyMs),
			);
		}
	};

	const server: DraftServer = {
		draft: options.serverDraft ? structuredClone(draftOnDetails) : null,
		received: [],
		api: {
			async getDraft() {
				await gates.pass("draft:load");
				await latency();
				if (options.failLoad) {
					throw new Error(LOAD_ERROR);
				}
				// A response is a copy, as it would be after `response.json()`.
				return server.draft === null ? null : structuredClone(server.draft);
			},
			async putDraft(draft) {
				// The request body is fixed when the request is sent.
				const body = structuredClone(draft);
				server.received.push(
					`${body.state.currentStepId}:${body.state.data.title}`,
				);
				await gates.pass("draft:save");
				await latency();
				if (saveFailuresLeft > 0) {
					saveFailuresLeft -= 1;
					throw new Error(SAVE_ERROR);
				}
				server.draft = body;
			},
			async deleteDraft() {
				await gates.pass("draft:delete");
				await latency();
				server.draft = null;
			},
		},
	};
	return server;
}

/** What `serverDraft: true` puts on the server. */
export const draftData: ListingData = {
	...initialListingData,
	title: "Sunny flat by the park",
	propertyType: "flat",
	bedrooms: 2,
	monthlyRent: 1450,
};

const draftOnDetails: ListingDraft = {
	envelope: 1,
	version: 1,
	savedAt: Date.UTC(2026, 10, 30),
	state: {
		version: 1,
		currentStepId: "details",
		data: draftData,
		isValid: true,
		isCompleted: false,
		stepStatuses: {
			basics: "completed",
			details: "active",
			availability: "pristine",
			publish: "pristine",
		},
		visitedSteps: ["basics", "details"],
		history: ["basics", "details"],
	},
};
