import type {
	StepId,
	WizardContext as WizardCoreContext,
	WizardData,
	WizardDefinition,
	WizardMachine,
	WizardPlugin,
	WizardState,
} from "@wizardkit/core";
import {
	createMachineAndManager,
	createWizardActions,
	type WizardBindingActions,
	type WizardStateManager,
} from "@wizardkit/state";
import {
	createContext,
	type ReactNode,
	useCallback,
	useContext,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { useCommitPlugins } from "./commit-plugins";

/**
 * Context for granular hooks - holds the WizardStateManager for fine-grained subscriptions.
 *
 * `initialData` is the prop captured at mount. It is kept for compatibility only:
 * `reset()` no longer reads it (the machine owns the reset baseline).
 */
interface WizardProviderContextValue<T extends WizardData> {
	manager: WizardStateManager<T>;
	initialData: T;
}

/**
 * The shape actually stored in the context. `actions` is the provider's single
 * action set (built once per manager by `createWizardActions`), shared by the
 * granular `useWizardNavigation` / `useWizardActions` hooks so every consumer
 * gets the same stable identities and the same reference-counted loading flags.
 * Its `reset`/`restore` report failures to this provider's current `onError`.
 *
 * Deliberately kept OFF `WizardProviderContextValue` — that is the return type of the
 * exported `useWizardProviderContext()`, so widening it would widen the package's public
 * type surface. `useWizardInternalContext` is not re-exported from `src/index.ts` and the
 * package's `exports` map has no deep-import entry, so this stays internal.
 */
interface WizardProviderInternalContextValue<T extends WizardData>
	extends WizardProviderContextValue<T> {
	actions: WizardBindingActions<T>;
}

// biome-ignore lint/suspicious/noExplicitAny: skip
type AnyWizardProviderContext = WizardProviderInternalContextValue<any>;

const WizardContext = createContext<AnyWizardProviderContext | null>(null);

export interface WizardProviderProps<T extends WizardData> {
	/**
	 * Read ONCE at mount and captured — NOT reactive. Changing this prop after the
	 * first render has no effect (the machine is created once). To reconfigure,
	 * remount the provider with a new `key`.
	 */
	definition: WizardDefinition<T>;
	/**
	 * Read ONCE at mount and captured — NOT reactive. Changing this prop after the
	 * first render has no effect (the machine is created once). To reconfigure,
	 * remount the provider with a new `key`.
	 */
	initialData: T;
	/**
	 * Read ONCE at mount and captured — NOT reactive. Changing this prop after the
	 * first render has no effect (the machine is created once). To reconfigure,
	 * remount the provider with a new `key`.
	 */
	context?: WizardCoreContext;
	onStateChange?: (state: WizardState<T>) => void;
	onStepEnter?: (stepId: StepId, data: T) => void;
	onStepLeave?: (stepId: StepId, data: T) => void;
	onComplete?: (data: T) => void;
	onCancel?: (data: T) => void | Promise<void>;
	onReset?: () => void;
	onError?: (error: Error) => void;
	onDataChange?: (prevData: T, nextData: T, changedFields: (keyof T)[]) => void;
	/**
	 * Plugins registered once per machine, at its commit (reference-stable — read once,
	 * NOT reactive). Memoize them (`useMemo` / `useState`) for a plugin object
	 * per mounted wizard, or define them outside render when only one wizard
	 * at a time uses them: a plugin object serves one wizard at a time, and a
	 * second wizard that is built from the same objects takes them over from
	 * the first (see `WizardPlugin`).
	 *
	 * The plugins are attached when the component commits (a layout effect),
	 * not while it renders: React builds wizards it never shows (a render
	 * that suspends, is discarded or throws), and those take no plugin from
	 * the wizard on screen. StrictMode mounts, unmounts and mounts again, so
	 * a plugin sees `onInit`, `destroy`, `onInit`, …: each wizard ends the
	 * plugin's life (`destroy()`) before the next one begins it, whatever the
	 * plugin's place in the list. Start from a clean state in `onInit` and
	 * release in `destroy()` what `onInit` acquired. Plugins are not
	 * initialised during a server render.
	 */
	plugins?: WizardPlugin<T>[];
	children: ReactNode;
}

/**
 * Provider for fine-grained subscriptions via granular hooks
 * Exposes a shared WizardStateManager instance for channel-based subscriptions
 */
export function WizardProvider<T extends WizardData>({
	definition,
	initialData,
	context = {},
	onStateChange,
	onStepEnter,
	onStepLeave,
	onComplete,
	onCancel,
	onReset,
	onError,
	onDataChange,
	plugins,
	children,
}: WizardProviderProps<T>) {
	// Store callbacks in refs to avoid stale closures
	const callbacksRef = useRef({
		onStateChange,
		onStepEnter,
		onStepLeave,
		onComplete,
		onCancel,
		onReset,
		onError,
		onDataChange,
	});

	// Update callbacks ref synchronously
	callbacksRef.current = {
		onStateChange,
		onStepEnter,
		onStepLeave,
		onComplete,
		onCancel,
		onReset,
		onError,
		onDataChange,
	};

	// Store initial values in refs
	const initialDataRef = useRef(initialData);
	const contextRef = useRef(context);
	const definitionRef = useRef(definition);
	const pluginsRef = useRef(plugins);

	// Reads `callbacksRef.current` at call time (never a snapshot), so it cannot go
	// stale despite the empty dependency array — same contract as the
	// `getCallbacks` reader passed to createMachineAndManager below.
	const reportError = useCallback((error: unknown) => {
		callbacksRef.current.onError?.(
			error instanceof Error ? error : new Error(String(error)),
		);
	}, []);

	// Ref-guarded lazy creation. useRef persists across StrictMode's double
	// render (same fiber) and across a discarded-then-retried render, so one
	// machine is built per live manager. Never construct in a useState
	// initializer (double-invoked) or unconditionally in render.
	// The machine is built WITHOUT its plugins: they are attached when this
	// component commits (`useCommitPlugins`), so a render that React does not
	// commit (it suspends, is discarded or throws; the first render of a
	// StrictMode mount under React 18, whose refs are not shared) builds a
	// machine that has nothing and takes nothing from the wizard on screen.
	const managerRef = useRef<{
		machine: WizardMachine<T>;
		manager: WizardStateManager<T>;
	} | null>(null);
	if (managerRef.current === null || managerRef.current.manager.isDestroyed) {
		// isDestroyed is only true after the StrictMode mount->unmount->remount
		// probe tore the previous manager down; the recreated machine gets the plugins at its commit.
		managerRef.current = createMachineAndManager<T>({
			definition: definitionRef.current,
			context: contextRef.current,
			initialData: initialDataRef.current,
			getCallbacks: () => callbacksRef.current,
		});
	}
	// `useState` holds the identity so a recreate triggers a re-render + resubscribe.
	const [, forceRerender] = useState(0);
	const { machine, manager } = managerRef.current;
	useCommitPlugins(machine, manager, pluginsRef.current, () =>
		forceRerender((n) => n + 1),
	);

	// Re-render the provider when the manager emits, so a navigation issued by a
	// consumer (which destroys/leaves M1 a zombie under StrictMode) drives the
	// render-phase recreate above. In production this is a normal subscription.
	useSyncExternalStore(
		useCallback((cb) => manager.subscribe(cb, "all"), [manager]),
		useCallback(() => manager.isDestroyed, [manager]),
		useCallback(() => manager.isDestroyed, [manager]),
	);

	// WIZ-007: tear down plugins on unmount. Cleanup must be synchronous; we
	// deliberately do NOT await the Promise<void> (destroy isolates its own
	// rejections internally). Keyed on `manager` so it re-registers after a
	// StrictMode-driven recreate.
	useEffect(() => {
		return () => {
			void manager.destroy();
			if (managerRef.current?.manager === manager) {
				// Drop the destroyed instance so the next render recreates it
				// (StrictMode remount, or a future live remount).
				managerRef.current = null;
				forceRerender((n) => n + 1);
			}
		};
	}, [manager]);

	// One action set per manager, shared by every granular hook.
	const actions = useMemo(
		() => createWizardActions(manager, reportError),
		[manager, reportError],
	);

	// Create a stable context value, keyed on `manager` so consumers rebind
	// after a StrictMode-driven recreate.
	const contextValue = useMemo(
		() => ({
			manager,
			initialData: initialDataRef.current,
			actions,
		}),
		[manager, actions],
	);

	return (
		<WizardContext.Provider value={contextValue}>
			{children}
		</WizardContext.Provider>
	);
}

/**
 * Get wizard provider context (internal use for granular hooks)
 * @throws {Error} if used outside of WizardProvider
 */
export function useWizardProviderContext<
	T extends WizardData,
>(): WizardProviderContextValue<T> {
	return useWizardInternalContext<T>();
}

/**
 * Same context, widened with the provider-owned `actions`. Package-internal: it is
 * NOT re-exported from `src/index.ts`, so the public surface stays
 * `useWizardProviderContext()`'s narrower `WizardProviderContextValue`.
 * @throws {Error} if used outside of WizardProvider
 */
export function useWizardInternalContext<
	T extends WizardData,
>(): WizardProviderInternalContextValue<T> {
	const context = useContext(WizardContext);
	if (!context) {
		throw new Error(
			"useWizardProviderContext must be used within <WizardProvider>",
		);
	}
	return context;
}
