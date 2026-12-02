import type { RouterContext, StepId, WizardContext } from "@wizardkit/core";

// The wizard does not know about URLs. It gets a router through its context
// (`RouterContext`), and the hooks of the definition tell that router where
// the wizard is. This file holds the two halves of that arrangement: the
// routes, and an in-memory router that stands in for the browser.

export const STEP_IDS = ["account", "team", "plan", "billing", "confirm"];

const BASE = "/signup";

/** Where the user lands once the workspace exists. */
export const WELCOME_PATH = `${BASE}/welcome`;

export const stepPath = (step: StepId): string => `${BASE}/${step}`;

/** The step a path stands for, or `null` when it is no step of the wizard. */
export function stepOfPath(path: string): StepId | null {
	const step = path.startsWith(`${BASE}/`) ? path.slice(BASE.length + 1) : "";
	return STEP_IDS.includes(step) ? step : null;
}

/**
 * What the wizard needs from the application's router. `navigate` and `back`
 * are the two methods of `RouterContext`. The other two tell the wizard
 * where the address bar is, so that it neither pushes the page it is on nor
 * grows the history when the user steps back.
 *
 * Both methods may return a promise: the hook that calls them returns it,
 * and the wizard waits for the router before it reports the step as entered.
 */
export interface StepRouter extends NonNullable<RouterContext["router"]> {
	/** Pushes a new entry. Rejects or throws when the router refuses. */
	navigate: (path: string) => void | Promise<void>;
	/** One entry back, as the browser's Back button. */
	back: () => void | Promise<void>;
	/** The path in the address bar. */
	current: () => string;
	/** The path Back would return to, or `null` at the start of the history. */
	behind: () => string | null;
}

/** What the sign-up wizard expects to find in its context. */
export type UrlSyncedContext = WizardContext & { router: StepRouter };

/**
 * The session history of a browser tab, in memory. A walkthrough reads it
 * (`entries`, `index`); a dedicated test also plays the user at the address
 * bar (`forward`, `open`, `listen`).
 */
export interface MemoryRouter extends StepRouter {
	navigate: (path: string) => void;
	back: () => void;
	/** The browser's Forward button. Does nothing at the end of the history. */
	forward: () => void;
	/** A typed address or a followed link: replaces the current entry. */
	open: (path: string) => void;
	/**
	 * Calls `listener` with the new path when Back or Forward moved through
	 * the history: the `popstate` event of a browser. A `navigate` does not
	 * fire it, and it fires whoever went back, the user or the wizard.
	 */
	listen: (listener: (path: string) => void) => () => void;
	entries: () => string[];
	index: () => number;
}

export const blockedError = (path: string): string =>
	`Navigation to ${path} was cancelled by a route guard`;

/**
 * @param start The page the user was on before the wizard.
 * @param blocked How often `navigate` refuses a path, by path. The counts
 *   are consumed: the router owns them for its whole life.
 */
export function createMemoryRouter(
	start = "/",
	blocked: Record<string, number> = {},
): MemoryRouter {
	const refusalsLeft = { ...blocked };
	let entries = [start];
	let index = 0;
	const listeners = new Set<(path: string) => void>();

	const go = (to: number): void => {
		if (to < 0 || to >= entries.length || to === index) {
			return;
		}
		index = to;
		const path = entries[index] as string;
		for (const listener of [...listeners]) {
			listener(path);
		}
	};

	return {
		navigate(path) {
			if ((refusalsLeft[path] ?? 0) > 0) {
				refusalsLeft[path] = (refusalsLeft[path] ?? 1) - 1;
				throw new Error(blockedError(path));
			}
			// A new entry drops everything Forward could have returned to.
			entries = [...entries.slice(0, index + 1), path];
			index = entries.length - 1;
		},
		back: () => go(index - 1),
		forward: () => go(index + 1),
		open(path) {
			entries = [...entries.slice(0, index), path];
			index = entries.length - 1;
		},
		current: () => entries[index] as string,
		behind: () => entries[index - 1] ?? null,
		listen(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},
		entries: () => [...entries],
		index: () => index,
	};
}
