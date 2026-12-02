import { createGates } from "../../../gates";
import type { Gates, ScenarioFixture } from "../../../types";
import { createDraftServer, type DraftServer } from "./draft-api";
import type { ListingData, ServerDraftOptions } from "./types";

/** What the persistence plugin reported during one page load. */
export interface PageLoad {
	/** `"restored"`, `"skipped:<reason>"`, `"failed:<message>"`, oldest first. */
	reports: string[];
}

export interface ServerDraftFixture extends ScenarioFixture {
	/** `draft:load`, `draft:save`, `draft:delete` and `publish`. */
	gates: Gates;
	/** The mock draft endpoint: it outlives a reload of the wizard. */
	server: DraftServer;
	/** One entry per page load (`create()`), oldest first. */
	pageLoads: PageLoad[];
	openPage: () => PageLoad;
	/** Messages of `onSaveError`, oldest first. */
	saveErrors: string[];
	/** Every listing the listing service accepted. */
	published: ListingData[];
}

const ABANDONED = "skipped:destroyed";

/**
 * What a page ended up with. A load that was abandoned reports "destroyed":
 * the load of a page that was reloaded meanwhile, and under React StrictMode
 * also the load of the first of the two managers a mount builds. So the
 * first report that is not "destroyed" counts, and "destroyed" only when
 * there is nothing else.
 */
function outcome(page: PageLoad | undefined): string {
	return (
		page?.reports.find((report) => report !== ABANDONED) ??
		page?.reports[0] ??
		"pending"
	);
}

export function createServerDraftFixture(
	options: ServerDraftOptions = {},
): ServerDraftFixture {
	const gates = createGates(options.hold);
	const fixture: ServerDraftFixture = {
		gates,
		server: createDraftServer(options, gates),
		pageLoads: [],
		openPage() {
			const page: PageLoad = { reports: [] };
			fixture.pageLoads.push(page);
			return page;
		},
		saveErrors: [],
		published: [],
		observe: () => {
			const stored = fixture.server.draft?.state ?? null;
			return {
				/** What became of the draft on the page that is on screen. */
				restore: outcome(fixture.pageLoads.at(-1)),
				/** The same for every page load of the run. */
				restoreHistory: fixture.pageLoads.map(outcome),
				serverStep: stored?.currentStepId ?? null,
				serverTitle: stored?.data.title ?? null,
				serverData: stored?.data ?? null,
				received: fixture.server.received,
				lastSaveError: fixture.saveErrors.at(-1) ?? null,
				published: fixture.published,
				waiting: gates.waiting(),
			};
		},
	};
	return fixture;
}
