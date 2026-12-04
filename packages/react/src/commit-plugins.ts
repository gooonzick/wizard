import type { WizardData, WizardMachine, WizardPlugin } from "@wizardkit/core";
import type { WizardStateManager } from "@wizardkit/state";
import { useEffect, useLayoutEffect } from "react";

/** `useLayoutEffect` in a browser, `useEffect` (which never runs) on the server. */
const useIsomorphicLayoutEffect =
	typeof window === "undefined" ? useEffect : useLayoutEffect;

/** The machines whose plugins have been attached (once per machine). */
const attached = new WeakSet<object>();

/**
 * Attaches `plugins` to `machine` when the component that owns it commits,
 * never while it renders (FINDING-50).
 *
 * React builds wizards it never shows: a render that suspends or is
 * discarded, a render that throws, the first render of a StrictMode mount
 * under React 18. A plugin object serves one wizard at a time, and a wizard
 * that registers it takes it over from the wizard that has it (see
 * `WizardPlugin`). Registered while rendering, the plugins went to a wizard
 * that never appeared, and the wizard on screen went on without them. Here
 * the machine is built without plugins and `machine.use(...plugins)` runs in
 * a layout effect, so an uncommitted render takes nothing and initialises
 * nothing.
 *
 * The layout effect runs before the browser paints: a plugin that changes
 * the wizard in its `onInit` (the persistence plugin restoring a draft from
 * a synchronous storage) is shown in the first paint, because `rerender` is
 * called when the state changed meanwhile. A layout effect of a new wizard
 * still runs before the passive cleanup of the one it replaces, so a keyed
 * remount with the same plugin objects takes them over from the old wizard
 * (its `destroy()` first), as it did when they were registered in render.
 */
export function useCommitPlugins<T extends WizardData>(
	machine: WizardMachine<T>,
	manager: WizardStateManager<T>,
	plugins: WizardPlugin<T>[] | undefined,
	rerender: () => void,
): void {
	useIsomorphicLayoutEffect(() => {
		if (!plugins || plugins.length === 0) {
			return;
		}
		// Once per machine: a layout effect runs again when a Suspense
		// boundary shows its content anew, and twice under StrictMode. A
		// machine that the StrictMode probe destroyed is replaced by the next
		// render, which attaches the plugins to the new one.
		if (attached.has(machine) || manager.isDestroyed) {
			return;
		}
		attached.add(machine);
		let changed = false;
		const unsubscribe = manager.subscribe(() => {
			changed = true;
		}, "all");
		try {
			const [first, ...more] = plugins;
			machine.use(first, ...more);
		} finally {
			unsubscribe();
		}
		if (changed) {
			rerender();
		}
	}, [machine, manager]);
}
