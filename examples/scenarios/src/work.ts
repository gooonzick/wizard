import type {
	StepId,
	StepTransition,
	WizardData,
	WizardDefinition,
	WizardStepDefinition,
} from "@wizardkit/core";
import type { ScenarioInstance } from "./types";

// Why this exists. A test may only look at a wizard that has stopped working,
// and the library does not say all of it: `isEntering` covers the entry of
// the initial step (after the mount, a reset or a cancel), but no flag is on
// while a binding recomputes its navigation slice, or while the snapshot asks
// a guard or a resolver for `progress.isLastStep`. These wait for code of the
// scenario, so the harness watches that code as well: every function of the
// definition that returns a promise is "running" until the promise settles.

const HOOKS = ["validate", "onEnter", "onLeave", "onSubmit"] as const;

type AnyFunction = (...args: never[]) => unknown;

function isThenable(value: unknown): value is PromiseLike<unknown> {
	return typeof (value as { then?: unknown } | null)?.then === "function";
}

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

export interface TrackedInstance<T extends WizardData> {
	/** The instance to build the wizard from: its definition reports its work. */
	instance: ScenarioInstance<T>;
	/**
	 * Labels of the scenario code that is still running, sorted and unique:
	 * `"<hook>:<step>"` for `validate`, `onEnter`, `onLeave`, `onSubmit`,
	 * `load`, `enabled`, `next` and `previous`, and `"onComplete"` /
	 * `"onCancel"` for the handlers of the definition.
	 */
	running: () => string[];
}

/**
 * Wraps every function of the instance's definition so that the harness
 * knows while it is running. A wrapper calls the original with the same
 * receiver and the same arguments and returns the very value it returned: a
 * synchronous function stays synchronous, an error is thrown where it was
 * thrown, and a promise is observed, not replaced, so the library sees the
 * timing it would see without the harness. That includes what the library
 * reads from a return value: the patch an `onSubmit` returns (or resolves) is
 * the object, or the promise, the scenario handed back. A step keeps its
 * prototype, and a function the library would find there is watched there.
 *
 * Two things are not as without the harness, and cannot be:
 *
 * - observing a promise means attaching handlers to it. A promise the
 *   library dropped would therefore never be an unhandled rejection under
 *   the harness, whichever function returned it: no walkthrough can find
 *   such a bug (FINDING-5 was one, and is pinned by tests on a bare
 *   machine);
 * - a lazy step's `load()` returns a promise of its own making, because the
 *   implementation it resolves with has to be the watched one. It settles
 *   the way the loader's promise does, one microtask later.
 *
 * `onChange` is called whenever `running()` may have changed.
 */
export function trackWork<T extends WizardData>(
	instance: ScenarioInstance<T>,
	onChange: () => void,
): TrackedInstance<T> {
	const counts = new Map<string, number>();

	const end = (label: string): void => {
		const left = (counts.get(label) ?? 1) - 1;
		if (left > 0) {
			counts.set(label, left);
		} else {
			counts.delete(label);
		}
		onChange();
	};

	const watch = <F extends AnyFunction>(label: string, fn: F): F => {
		const watched = function (this: unknown, ...args: never[]): unknown {
			const result = fn.apply(this, args);
			if (isThenable(result)) {
				counts.set(label, (counts.get(label) ?? 0) + 1);
				onChange();
				// Observed on the side: the caller gets the original promise.
				result.then(
					() => end(label),
					() => end(label),
				);
			}
			return result;
		};
		return watched as unknown as F;
	};

	const watchTransition = (
		label: string,
		transition: StepTransition<T>,
	): StepTransition<T> => {
		switch (transition.type) {
			case "conditional":
				return {
					...transition,
					branches: transition.branches.map((branch) => ({
						...branch,
						when: watch(label, branch.when),
					})),
				};
			case "resolver":
				return { ...transition, resolve: watch(label, transition.resolve) };
			default:
				return transition;
		}
	};

	/**
	 * A copy of `source` that the library cannot tell from the original: the
	 * same prototype, the same own properties. `replace(key, value)` then puts
	 * a watched function where the original has one, as an own property when
	 * the original owns it and one level up when it inherits it. The library
	 * reads a hook with `step.validate` or `implementation.onEnter`, which
	 * finds an inherited one, and it copies a lazy skeleton with a spread,
	 * which does not: both must see what they would see without the harness.
	 */
	const mirror = <S extends object>(
		source: S,
	): { copy: S; replace: (key: string, value: unknown) => void } => {
		const copy = Object.create(
			Object.getPrototypeOf(source),
			Object.getOwnPropertyDescriptors(source),
		) as S;
		// Between the copy and the original's prototype: where the watched
		// versions of inherited functions go. Made when the first one is needed,
		// so a plain object stays a plain object.
		let inherited: object | undefined;
		return {
			copy,
			replace: (key, value) => {
				const own = Object.getOwnPropertyDescriptor(source, key);
				if (!own && !inherited) {
					inherited = Object.create(Object.getPrototypeOf(source)) as object;
					Object.setPrototypeOf(copy, inherited);
				}
				Object.defineProperty(own ? copy : (inherited as object), key, {
					value,
					writable: true,
					configurable: true,
					enumerable: own?.enumerable ?? false,
				});
			},
		};
	};

	/** The hooks of a step, or of the implementation a lazy step loads. */
	const watchHooks = <S extends object>(
		stepId: StepId,
		hooks: S,
	): { copy: S; replace: (key: string, value: unknown) => void } => {
		const mirrored = mirror(hooks);
		for (const hook of HOOKS) {
			// Read like the library reads it: own or inherited.
			const fn = (hooks as Record<string, unknown>)[hook];
			if (typeof fn === "function") {
				mirrored.replace(hook, watch(`${hook}:${stepId}`, fn as AnyFunction));
			}
		}
		return mirrored;
	};

	/**
	 * What a lazy step's `load()` produced, with its hooks watched. A module
	 * namespace (`{ default: implementation }`) is accepted, as the library
	 * does; anything that is no object is handed on as it is, for the library
	 * to refuse.
	 */
	const watchLoaded = (stepId: StepId, loaded: unknown): unknown => {
		if (!isObject(loaded)) {
			return loaded;
		}
		if (Object.hasOwn(loaded, "default") && isObject(loaded.default)) {
			return { ...loaded, default: watchHooks(stepId, loaded.default).copy };
		}
		return watchHooks(stepId, loaded).copy;
	};

	const watchStep = (
		stepId: StepId,
		step: WizardStepDefinition<T>,
	): WizardStepDefinition<T> => {
		const { copy, replace } = watchHooks(stepId, step);
		if (typeof step.enabled === "function") {
			replace("enabled", watch(`enabled:${stepId}`, step.enabled));
		}
		if (step.next) {
			replace("next", watchTransition(`next:${stepId}`, step.next));
		}
		if (step.previous) {
			replace("previous", watchTransition(`previous:${stepId}`, step.previous));
		}
		const load = step.load;
		if (typeof load === "function") {
			// The loaded implementation is watched too, so the loader cannot
			// return its own promise untouched: it returns one that settles the
			// same way with the watched implementation. Everything else is as
			// without the harness: the receiver the library calls it with, a
			// value returned at once, an error thrown at once.
			replace(
				"load",
				watch(`load:${stepId}`, function (this: unknown): unknown {
					const result: unknown = (load as () => unknown).call(this);
					return isThenable(result)
						? Promise.resolve(result).then((loaded) =>
								watchLoaded(stepId, loaded),
							)
						: watchLoaded(stepId, result);
				} as unknown as AnyFunction),
			);
		}
		return copy;
	};

	const definition = instance.definition;
	const steps: Record<StepId, WizardStepDefinition<T>> = {};
	for (const [stepId, step] of Object.entries(definition.steps)) {
		steps[stepId] = watchStep(stepId, step);
	}
	const watchedDefinition: WizardDefinition<T> = { ...definition, steps };
	if (definition.onComplete) {
		watchedDefinition.onComplete = watch("onComplete", definition.onComplete);
	}
	if (definition.onCancel) {
		watchedDefinition.onCancel = watch("onCancel", definition.onCancel);
	}

	return {
		instance: { ...instance, definition: watchedDefinition },
		running: () => [...counts.keys()].sort(),
	};
}
