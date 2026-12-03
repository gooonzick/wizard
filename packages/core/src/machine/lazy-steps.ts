import { WizardStepLoadError } from "../errors";
import type { StepId, WizardContext } from "../types/base";
import type {
	LazyStepImplementation,
	WizardStepDefinition,
} from "../types/step";
import { combineValidators } from "./validators";

/** The only keys read from a loaded implementation (WIZ-013). */
const LAZY_KEYS = ["validate", "onEnter", "onLeave", "onSubmit"] as const;

function isObject(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

/**
 * Unwraps a module namespace (`{ default: impl }`) and returns the
 * implementation object, or `null` when the value is not an object.
 * When an object `default` export is present it wins; named exports are then
 * ignored.
 */
export function normalizeLazyModule<T>(
	raw: unknown,
): LazyStepImplementation<T> | null {
	if (!isObject(raw)) {
		return null;
	}
	if (Object.hasOwn(raw, "default") && isObject(raw.default)) {
		return raw.default as LazyStepImplementation<T>;
	}
	return raw as LazyStepImplementation<T>;
}

export type LifecycleKey = "onEnter" | "onLeave" | "onSubmit";
export type LifecycleFn<T> = NonNullable<WizardStepDefinition<T>[LifecycleKey]>;

/**
 * Internal (not exported from the package entry): tags a composed lifecycle
 * hook with its parts `[skeleton, loaded]` so the machine can run them one by
 * one and stop between them when the operation is superseded (see
 * `WizardMachine.runLifecycleHook`). Non-enumerable, so the hook still looks
 * like a plain function to everyone else.
 */
export const COMPOSED_HOOK_PARTS: unique symbol = Symbol(
	"wizard.composedHookParts",
);

type ComposedHook<T> = LifecycleFn<T> & {
	readonly [COMPOSED_HOOK_PARTS]?: readonly [LifecycleFn<T>, LifecycleFn<T>];
};

/** The parts of a hook built by `mergeLazyImplementation`, or `undefined`. */
export function getComposedHookParts<T>(
	hook: LifecycleFn<T>,
): readonly [LifecycleFn<T>, LifecycleFn<T>] | undefined {
	return (hook as ComposedHook<T>)[COMPOSED_HOOK_PARTS];
}

/**
 * What a hook returned, as a data patch: the value itself when it is a plain
 * object (an object literal, or one without a prototype), `undefined` for
 * everything else. Only `onSubmit` returns a patch; `undefined`, `null`, a
 * primitive, an array and an instance of a class are no patch and are
 * ignored, as every return value of a hook was before `onSubmit` could
 * return one.
 */
export function asDataPatch<T>(returned: unknown): Partial<T> | undefined {
	if (typeof returned !== "object" || returned === null) {
		return undefined;
	}
	const prototype = Object.getPrototypeOf(returned);
	return prototype === Object.prototype || prototype === null
		? (returned as Partial<T>)
		: undefined;
}

/**
 * The patches two parts of a composed hook returned, as one: the fields of
 * the later part win. `undefined` when neither returned a patch.
 */
export function mergeDataPatches<T>(
	first: Partial<T> | undefined,
	second: Partial<T> | undefined,
): Partial<T> | undefined {
	if (first === undefined || second === undefined) {
		return first ?? second;
	}
	return { ...first, ...second };
}

/**
 * Runs `first` then `second`, each awaited, with the same arguments. The
 * result is tagged with its parts (`COMPOSED_HOOK_PARTS`); called directly it
 * always runs both, and resolves the patches the two returned as one (the
 * skeleton's `onSubmit` and the loaded one may both return a patch).
 */
function sequence<T>(
	first: LifecycleFn<T>,
	second: LifecycleFn<T>,
): LifecycleFn<T> {
	const composed = async (
		data: T,
		ctx: WizardContext,
	): Promise<Partial<T> | undefined> => {
		const patch = asDataPatch<T>(await first(data, ctx));
		return mergeDataPatches(patch, asDataPatch<T>(await second(data, ctx)));
	};
	Object.defineProperty(composed, COMPOSED_HOOK_PARTS, {
		value: Object.freeze([first, second] as const),
	});
	return composed;
}

/**
 * Returns a new definition: the skeleton composed with every lazy hook the
 * loaded implementation defines. When only one side defines a hook, that
 * hook is used as-is (a loaded key that is `undefined` keeps the skeleton's
 * hook). When BOTH define it, they are composed — the loaded implementation
 * never silently drops a skeleton hook (e.g. a builder's `.required(...)`):
 * - `validate` → `combineValidators(skeleton, loaded)`: both must pass, their
 *   errors are merged;
 * - `onEnter` / `onLeave` / `onSubmit` → the skeleton hook runs first, then
 *   the loaded one, each awaited (a throw stops the sequence). The machine
 *   runs the parts itself and stops between them when the operation is
 *   superseded (reset/cancel/restore). Both parts of an `onSubmit` are
 *   handed the same data, and the patches they return are applied as one
 *   (the fields of the loaded one win).
 * Keys outside `LAZY_KEYS` are ignored.
 */
export function mergeLazyImplementation<T>(
	skeleton: WizardStepDefinition<T>,
	impl: LazyStepImplementation<T>,
): WizardStepDefinition<T> {
	const merged: WizardStepDefinition<T> = { ...skeleton };
	// A loaded step is no longer lazy.
	delete merged.load;
	if (impl.validate) {
		merged.validate = skeleton.validate
			? combineValidators(skeleton.validate, impl.validate)
			: impl.validate;
	}
	// One loop for the three hooks: `onSubmit` differs from the other two
	// only in what it may return, which `sequence` passes on.
	const hooks = merged as Record<LifecycleKey, LifecycleFn<T> | undefined>;
	for (const key of ["onEnter", "onLeave", "onSubmit"] as const) {
		const loaded = impl[key];
		if (loaded) {
			const own = skeleton[key];
			hooks[key] = own ? sequence(own, loaded) : loaded;
		}
	}
	return merged;
}

/**
 * Runs `skeleton.load()` and returns the merged definition. Every failure —
 * a rejection, a synchronous throw, or a non-object result — rejects with
 * `WizardStepLoadError` (original failure as `cause`).
 */
export async function loadStepDefinition<T>(
	stepId: StepId,
	skeleton: WizardStepDefinition<T>,
): Promise<WizardStepDefinition<T>> {
	let raw: unknown;
	try {
		raw = await skeleton.load?.();
	} catch (cause) {
		throw new WizardStepLoadError(stepId, { cause });
	}
	const impl = normalizeLazyModule<T>(raw);
	if (!impl) {
		throw new WizardStepLoadError(stepId, {
			cause: new TypeError(
				`Step loader for "${stepId}" must resolve to an object`,
			),
		});
	}
	for (const key of LAZY_KEYS) {
		const hook: unknown = impl[key];
		if (hook !== undefined && typeof hook !== "function") {
			throw new WizardStepLoadError(stepId, {
				cause: new TypeError(
					`Step loader for "${stepId}" returned a non-function "${key}"`,
				),
			});
		}
	}
	return mergeLazyImplementation(skeleton, impl);
}
