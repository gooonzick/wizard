import type { SyncOrAsync, WizardContext } from "./base";

/**
 * Creates a new wizard context with optional initial values
 */
export function createWizardContext(
	initial?: Partial<WizardContext>,
): WizardContext {
	return {
		...initial,
	};
}

/**
 * Type-safe context extension helper: `Base` with the members of `Extra`.
 *
 * @example
 * type MyContext = ExtendContext<RouterContext, { tenantId: string }>;
 */
export type ExtendContext<Base extends WizardContext, Extra> = Base & Extra;

/*
 * Common context extensions. They are type aliases, not interfaces: an
 * object type alias satisfies the index signature of `WizardContext`, so a
 * value of one of these types (or of an intersection of them, or of
 * `WizardContext &` one of them) is a wizard context. An interface would not
 * be (see `WizardData`). To add members, intersect:
 * `type AppContext = RouterContext & LoggerContext & { tenantId: string }`.
 */

/** A context with a logger. */
export type LoggerContext = {
	logger?: {
		log: (message: string, ...args: unknown[]) => void;
		error: (message: string, error?: unknown) => void;
		debug: (message: string, ...args: unknown[]) => void;
	};
};

/**
 * A context with a router. Both methods may return a promise, which a hook
 * can await (`await ctx.router?.navigate(path)`).
 */
export type RouterContext = {
	router?: {
		navigate: (path: string) => SyncOrAsync<void>;
		back: () => SyncOrAsync<void>;
	};
};

/** A context with an API client. */
export type ApiContext = {
	api?: {
		fetch: <T>(url: string, options?: RequestInit) => Promise<T>;
	};
};
