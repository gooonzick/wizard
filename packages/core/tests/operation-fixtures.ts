import { vi } from "vitest";
import {
	type WizardEvents,
	WizardMachine,
} from "../src/machine/wizard-machine";
import type { WizardPlugin } from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";
import type { WizardStepDefinition } from "../src/types/step";
import { createEventSpies } from "./fixtures";

/** One macrotask: every microtask queued so far has run when it resolves. */
export const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

/**
 * The awaited parts of a navigation or a submit, in the order the machine
 * reaches them. Each one is a place where an operation can be superseded
 * (reset / cancel / restore) or cut off (destroy) while user code is pending.
 */
export type Phase =
	| "validate"
	| "onSubmit"
	| "resolver"
	| "beforeTransition"
	| "onLeave"
	| "lazyTarget"
	| "onEnter"
	| "onComplete";

export type FlowData = { name: string };

/** A request of user code that the test answers when it chooses to. */
export interface Hold {
	/** The pending call answers successfully. */
	release(): void;
	/** The pending call fails. */
	fail(error: Error): void;
}

export interface GatedFlow {
	machine: WizardMachine<FlowData>;
	events: Required<WizardEvents<FlowData>>;
	/** `onError` of the plugin registered with the machine. */
	pluginOnError: ReturnType<typeof vi.fn>;
	/** `destroy` of the plugin registered with the machine. */
	pluginDestroy: ReturnType<typeof vi.fn>;
	/** Every call of user code of the gated phase, as `"<phase>:<step id>"`. */
	calls: string[];
	/**
	 * From now on a call of the gated phase waits until the returned hold is
	 * released or failed. Calls already waiting keep the hold they started
	 * with.
	 */
	hold(): Hold;
	/** From now on a call of the gated phase answers at once. */
	pass(): void;
}

interface Deferred {
	promise: Promise<void>;
	resolve(): void;
	reject(error: Error): void;
	/** One promise per derived value, shared by every call under this hold. */
	derived: Map<string, Promise<unknown>>;
}

function createDeferred(): Deferred {
	let resolve!: () => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<void>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	// A hold may be failed while no call of user code is waiting on it: keep
	// that from being an unhandled rejection of the fixture itself. (The
	// machine handles the promises it is handed, also the one it only peeks at
	// for the progress.)
	promise.catch(() => {});
	return { promise, resolve, reject, derived: new Map() };
}

/**
 * A wizard `a → b → c` (with `previous` transitions) in which ONE phase waits
 * for the test:
 *
 * - `validate`, `onSubmit`, `onLeave`: the hook of every step;
 * - `onEnter`: the hook of `b` and `c` (never the initial step, whose entry
 *   belongs to the constructor and to `reset()`);
 * - `resolver`: the `next` transition of `a` and `b` is an async resolver;
 * - `beforeTransition`: a plugin hook;
 * - `lazyTarget`: `b` is a lazy step and its `load()` waits;
 * - `onComplete`: `definition.onComplete`.
 *
 * Nothing waits until `hold()` is called.
 */
export function createGatedFlow(
	phase: Phase,
	options: { onCancel?: WizardDefinition<FlowData>["onCancel"] } = {},
): GatedFlow {
	const calls: string[] = [];
	let current: Deferred | undefined;

	const gated = async (label: string): Promise<void> => {
		calls.push(label);
		if (current) {
			await current.promise;
		}
	};
	/** The same promise for every call under one hold (see createDeferred). */
	const gatedValue = <V>(label: string, value: V): V | Promise<V> => {
		calls.push(label);
		const deferred = current;
		if (!deferred) {
			return value;
		}
		let derived = deferred.derived.get(label) as Promise<V> | undefined;
		if (!derived) {
			derived = deferred.promise.then(() => value);
			derived.catch(() => {});
			deferred.derived.set(label, derived);
		}
		return derived;
	};

	const step = (
		id: string,
		next: string | undefined,
		previous: string | undefined,
	): WizardStepDefinition<FlowData> => {
		const definition: WizardStepDefinition<FlowData> = { id };
		if (previous) {
			definition.previous = { type: "static", to: previous };
		}
		if (next) {
			definition.next =
				phase === "resolver"
					? {
							type: "resolver",
							resolve: () => gatedValue(`resolver:${id}`, next),
						}
					: { type: "static", to: next };
		}
		if (phase === "validate") {
			definition.validate = async () => {
				await gated(`validate:${id}`);
				return { valid: true };
			};
		}
		if (phase === "onSubmit") {
			definition.onSubmit = () => gated(`onSubmit:${id}`);
		}
		if (phase === "onLeave") {
			definition.onLeave = () => gated(`onLeave:${id}`);
		}
		if (phase === "onEnter" && id !== "a") {
			definition.onEnter = () => gated(`onEnter:${id}`);
		}
		if (phase === "lazyTarget" && id === "b") {
			definition.load = async () => {
				await gated(`lazyTarget:${id}`);
				return {};
			};
		}
		return definition;
	};

	const definition: WizardDefinition<FlowData> = {
		id: `gated-${phase}`,
		initialStepId: "a",
		steps: {
			a: step("a", "b", undefined),
			b: step("b", "c", "a"),
			c: step("c", undefined, "b"),
		},
		onCancel: options.onCancel,
	};
	if (phase === "onComplete") {
		definition.onComplete = () => gated("onComplete");
	}

	const pluginOnError = vi.fn();
	const pluginDestroy = vi.fn();
	const plugin: WizardPlugin<FlowData> = {
		name: "witness",
		onError: pluginOnError,
		destroy: pluginDestroy,
	};
	if (phase === "beforeTransition") {
		plugin.beforeTransition = async (event) => {
			await gated(`beforeTransition:${event.fromStepId}`);
			return undefined;
		};
	}

	const events = createEventSpies<FlowData>();
	const machine = new WizardMachine<FlowData>(
		definition,
		{},
		{ name: "" },
		events,
		[plugin],
	);

	return {
		machine,
		events,
		pluginOnError,
		pluginDestroy,
		calls,
		hold() {
			const deferred = createDeferred();
			current = deferred;
			return {
				release: () => deferred.resolve(),
				fail: (error) => deferred.reject(error),
			};
		},
		pass() {
			current = undefined;
		},
	};
}

/** The phases a `goNext()` from `a` waits in, in order. */
export const NEXT_PHASES: Phase[] = [
	"validate",
	"onSubmit",
	"resolver",
	"beforeTransition",
	"onLeave",
	"lazyTarget",
	"onEnter",
];

/** The phases a `submit()` (or a `goNext()`) on the last step waits in. */
export const FINISH_PHASES: Phase[] = ["validate", "onSubmit", "onComplete"];

/** Clears every spy of a flow, so a test can assert "nothing after this". */
export function clearSpies(flow: GatedFlow): void {
	for (const spy of Object.values(flow.events)) {
		vi.mocked(spy).mockClear();
	}
	flow.pluginOnError.mockClear();
	flow.calls.length = 0;
}

/** Fails with the list of calls when any event spy of `flow` was called. */
export function eventsFired(flow: GatedFlow): string[] {
	const fired: string[] = [];
	for (const [name, spy] of Object.entries(flow.events)) {
		const count = vi.mocked(spy).mock.calls.length;
		if (count > 0) {
			fired.push(`${name} x${count}`);
		}
	}
	return fired;
}

// The tests run in Node, and this file is also compiled by projects that do
// not have Node's types: hence the narrow local type.
type RejectionListener = (reason: unknown) => void;
const nodeProcess = (
	globalThis as unknown as {
		process: {
			listeners(event: "unhandledRejection"): RejectionListener[];
			removeAllListeners(event: "unhandledRejection"): void;
			on(event: "unhandledRejection", listener: RejectionListener): void;
			off(event: "unhandledRejection", listener: RejectionListener): void;
		};
	}
).process;

/**
 * Runs `work`, waits one macrotask, and returns the reasons of the promise
 * rejections nobody handled meanwhile, one entry per rejection. Vitest's own
 * listener (which fails the whole run for one of them, without saying which
 * test it was) is taken off for that time and put back afterwards.
 */
export async function unhandledRejectionsDuring(
	work: () => void | Promise<void>,
): Promise<string[]> {
	const others = nodeProcess.listeners("unhandledRejection");
	const seen: string[] = [];
	const record: RejectionListener = (reason) => {
		seen.push(reason instanceof Error ? reason.message : String(reason));
	};
	nodeProcess.removeAllListeners("unhandledRejection");
	nodeProcess.on("unhandledRejection", record);
	try {
		await work();
		await tick();
	} finally {
		nodeProcess.off("unhandledRejection", record);
		for (const listener of others) {
			nodeProcess.on("unhandledRejection", listener);
		}
	}
	return seen;
}
