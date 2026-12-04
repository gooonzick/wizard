import type { Gates } from "./types";

/**
 * Builds the gates of a scenario's mock services. `held` are the gates that
 * start closed, usually `options?.hold`. Every other gate is open, so a mock
 * that calls `await gates.pass("slots")` answers at once unless a walkthrough
 * asked for the gate to be held.
 *
 *     const gates = createGates(options?.hold);
 *     const slots = {
 *       async load() {
 *         await gates.pass("slots");
 *         return ["09:00", "10:30"];
 *       },
 *     };
 *
 * Give two calls that must be released separately two gates, for example
 * `gates.pass(`username:${name}`)`.
 *
 * The gates remember which names were held or released and which ones a call
 * reached. `unreached()` lists the difference, and a walkthrough run that
 * ends with one fails: nothing ever waited at that gate.
 */
export function createGates(held: readonly string[] = []): Gates {
	const closed = new Set(held);
	const waiters = new Map<string, Array<() => void>>();
	// The gates a walkthrough named, and the ones a mock came to.
	const named = new Set(held);
	const reached = new Set<string>();

	return {
		pass(name) {
			reached.add(name);
			if (!closed.has(name)) {
				return Promise.resolve();
			}
			return new Promise<void>((resolve) => {
				const queue = waiters.get(name) ?? [];
				queue.push(resolve);
				waiters.set(name, queue);
			});
		},
		hold(name) {
			named.add(name);
			closed.add(name);
		},
		release(name) {
			named.add(name);
			closed.delete(name);
			const queue = waiters.get(name) ?? [];
			waiters.delete(name);
			for (const resolve of queue) {
				resolve();
			}
		},
		waiting: () => [...waiters.keys()].sort(),
		unreached: () => [...named].filter((name) => !reached.has(name)).sort(),
	};
}
