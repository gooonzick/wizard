import type { StepId, WizardContext } from "../types/base";
import type { StepGuard, StepTransition } from "../types/transitions";

/**
 * Resolves a transition to determine the next step ID.
 *
 * `shouldStop` is optional and for callers that may lose interest while a
 * branch of a conditional transition is answering (the wizard was reset or
 * destroyed meanwhile): it is asked after every branch, and once it says yes
 * no further branch is asked and the result is `null`. The caller that
 * passes it must check the same thing before it uses the result.
 */
export async function resolveTransition<T>(
	transition: StepTransition<T> | undefined,
	data: T,
	ctx: WizardContext,
	shouldStop?: () => boolean,
): Promise<StepId | null> {
	if (!transition) {
		return null;
	}

	switch (transition.type) {
		case "static":
			return transition.to;

		case "conditional":
			for (const branch of transition.branches) {
				const canProceed = await branch.when(data, ctx);
				if (shouldStop?.()) {
					return null;
				}
				if (canProceed) {
					return branch.to;
				}
			}
			return null;

		case "resolver":
			return transition.resolve(data, ctx);

		default: {
			// TypeScript exhaustiveness check
			const exhaustiveCheck: never = transition;
			return exhaustiveCheck;
		}
	}
}

/**
 * Evaluates a guard to determine if it passes
 */
export async function evaluateGuard<T>(
	guard: boolean | StepGuard<T> | undefined,
	data: T,
	ctx: WizardContext,
): Promise<boolean> {
	if (guard === undefined) {
		return true;
	}
	if (typeof guard === "boolean") {
		return guard;
	}
	return guard(data, ctx);
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
	return typeof (value as { then?: unknown } | null)?.then === "function";
}

/**
 * Shared body of `andGuards` (`stopOn: false`) and `orGuards` (`stopOn:
 * true`): the guards are asked in order and the first answer equal to
 * `stopOn` decides. The combined guard is as synchronous as its parts: it
 * answers at once while every guard it has to ask answers at once, and
 * returns a promise from the first guard on that returns one.
 */
function combineGuards<T>(
	guards: readonly StepGuard<T>[],
	stopOn: boolean,
): StepGuard<T> {
	return (data: T, ctx: WizardContext) => {
		for (let index = 0; index < guards.length; index++) {
			const result = guards[index](data, ctx);
			if (isThenable(result)) {
				return combineGuardsFrom(guards, stopOn, result, index + 1, data, ctx);
			}
			if (Boolean(result) === stopOn) {
				return stopOn;
			}
		}
		return !stopOn;
	};
}

/** The rest of `combineGuards` once a guard has answered with a promise. */
async function combineGuardsFrom<T>(
	guards: readonly StepGuard<T>[],
	stopOn: boolean,
	pending: PromiseLike<unknown>,
	from: number,
	data: T,
	ctx: WizardContext,
): Promise<boolean> {
	if (Boolean(await pending) === stopOn) {
		return stopOn;
	}
	for (let index = from; index < guards.length; index++) {
		if (Boolean(await guards[index](data, ctx)) === stopOn) {
			return stopOn;
		}
	}
	return !stopOn;
}

/**
 * Creates a guard that combines multiple guards with AND logic: the guards
 * are asked in order and the first one that says no decides (the rest is not
 * asked).
 *
 * The result is **synchronous while its parts are**: it returns a boolean as
 * long as every guard it asks returns one, and a promise from the first
 * guard on that returns a promise. A wizard guarded with combinators of
 * plain functions therefore keeps a synchronous graph (see
 * `WizardProgress.isLastStep`), and a guard that throws inside a combinator
 * throws, where one behind an asynchronous guard rejects. Await the result
 * (or use `evaluateGuard`) when you call it yourself.
 */
export function andGuards<T>(...guards: StepGuard<T>[]): StepGuard<T> {
	return combineGuards(guards, false);
}

/**
 * Creates a guard that combines multiple guards with OR logic: the guards
 * are asked in order and the first one that says yes decides. Synchronous
 * while its parts are, see {@link andGuards}.
 */
export function orGuards<T>(...guards: StepGuard<T>[]): StepGuard<T> {
	return combineGuards(guards, true);
}

/**
 * Creates a guard that negates another guard. Synchronous when that guard
 * is, see {@link andGuards}.
 */
export function notGuard<T>(guard: StepGuard<T>): StepGuard<T> {
	return (data: T, ctx: WizardContext) => {
		const result = guard(data, ctx);
		return isThenable(result)
			? Promise.resolve(result).then((value) => !value)
			: !result;
	};
}
