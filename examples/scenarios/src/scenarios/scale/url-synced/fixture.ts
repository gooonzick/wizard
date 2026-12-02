import type { ScenarioFixture } from "../../../types";
import {
	createMemoryRouter,
	type MemoryRouter,
	type StepRouter,
} from "./router";
import type { UrlSyncedOptions } from "./types";

/**
 * The router belongs to the run, not to the wizard: it is the browser tab,
 * and it is still there after a reload (`remount`). A test that brings its
 * own router (vue-router, the History API) passes `{ router }` as the fixture.
 */
export interface UrlSyncedFixture extends ScenarioFixture {
	router: StepRouter;
}

export function createUrlSyncedFixture(
	options: UrlSyncedOptions = {},
): UrlSyncedFixture & { router: MemoryRouter } {
	// The user came from the landing page.
	const router = createMemoryRouter("/", options.blockNavigation);
	return {
		router,
		// The address bar and what Back and Forward would return to.
		observe: () => ({
			path: router.current(),
			back: router.entries().slice(0, router.index()),
			forward: router.entries().slice(router.index() + 1),
		}),
	};
}
