import { describe, expect, it, vi } from "vitest";
import { andGuards, notGuard, orGuards } from "../src/machine/transitions";
import { WizardMachine } from "../src/machine/wizard-machine";
import type { ErrorContext, WizardPlugin } from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";
import type { WizardStepDefinition } from "../src/types/step";
import type { StepGuard, StepTransition } from "../src/types/transitions";
import { tick, unhandledRejectionsDuring } from "./operation-fixtures";

/**
 * What the wizard asks on its own (FINDING-5).
 *
 * `snapshot.progress.isLastStep` needs the way forward, and the machine
 * finds it out without waiting: it calls the transition of the current step
 * and the guard of the step that leads to. Nobody navigates there, so three
 * things must hold:
 *
 * - a promise such a callback returns is never an unhandled rejection;
 * - a callback that fails, by throwing or by rejecting, is reported through
 *   `onError` once for the step and the data it failed for, and not at all
 *   once the wizard has left that state;
 * - the callbacks are called once per step and data, not once per read and
 *   not once per state write.
 */

type Data = { amount: number; name: string };

const DOWN = "The payment provider is down";

/** `a → b → c`; `overrides` replaces parts of a step. */
function definitionOf(
	overrides: Record<string, Partial<WizardStepDefinition<Data>>>,
): WizardDefinition<Data> {
	const step = (
		id: string,
		next: string | undefined,
	): WizardStepDefinition<Data> => ({
		id,
		...(next ? { next: { type: "static", to: next } } : {}),
		...overrides[id],
	});
	return {
		id: "peek",
		initialStepId: "a",
		steps: { a: step("a", "b"), b: step("b", "c"), c: step("c", undefined) },
	};
}

interface Setup {
	machine: WizardMachine<Data>;
	/** Messages `events.onError` received, in order. */
	errors: string[];
	/** Plugin `onError` calls, as `"<phase>@<step>: <message>"`. */
	pluginErrors: string[];
}

function setup(
	overrides: Record<string, Partial<WizardStepDefinition<Data>>>,
): Setup {
	const errors: string[] = [];
	const pluginErrors: string[] = [];
	const plugin: WizardPlugin<Data> = {
		name: "witness",
		onError: (error: Error, ctx: ErrorContext<Data>) => {
			pluginErrors.push(`${ctx.phase}@${ctx.stepId}: ${error.message}`);
		},
	};
	const machine = new WizardMachine<Data>(
		definitionOf(overrides),
		{},
		{ amount: 0, name: "" },
		{ onError: (error) => errors.push(error.message) },
		[plugin],
	);
	return { machine, errors, pluginErrors };
}

/** What a page does after a change: it reads the snapshot. */
const look = (machine: WizardMachine<Data>): boolean =>
	machine.snapshot.progress.isLastStep;

const rejecting = async (): Promise<never> => {
	throw new Error(DOWN);
};
const throwing = (): never => {
	throw new Error(DOWN);
};

/** Every way a transition or the next step's guard can fail on step `a`. */
const FAILING: Record<
	string,
	(
		fail: () => never | Promise<never>,
	) => Record<string, Partial<WizardStepDefinition<Data>>>
> = {
	"a resolver": (fail) => ({
		a: { next: { type: "resolver", resolve: fail } },
	}),
	"a conditional branch": (fail) => ({
		a: { next: { type: "conditional", branches: [{ when: fail, to: "b" }] } },
	}),
	"the guard of the next step": (fail) => ({ b: { enabled: fail } }),
	"the transition of a disabled next step": (fail) => ({
		b: { enabled: () => false, next: { type: "resolver", resolve: fail } },
	}),
};

describe("a promise the progress calculation cannot wait for", () => {
	for (const [what, build] of Object.entries(FAILING)) {
		it(`is never an unhandled rejection: ${what} that rejects`, async () => {
			const { machine } = setup(build(rejecting));

			const unhandled = await unhandledRejectionsDuring(async () => {
				await tick();
				look(machine);
				await tick();
				machine.updateField("amount", 1);
				look(machine);
				await tick();
				machine.updateField("amount", 2);
				look(machine);
			});

			expect(unhandled).toEqual([]);
			expect(look(machine)).toBe(false);
		});
	}

	it("is never an unhandled rejection: a plain function that returns a rejected promise", async () => {
		const { machine } = setup({
			a: {
				next: {
					type: "resolver",
					resolve: () => Promise.reject(new Error(DOWN)),
				},
			},
		});

		const unhandled = await unhandledRejectionsDuring(() => {
			look(machine);
			machine.updateField("amount", 1);
			look(machine);
		});

		expect(unhandled).toEqual([]);
	});

	it("is never an unhandled rejection: a guard that throws behind an asynchronous one in a combinator", async () => {
		const { machine } = setup({
			b: {
				enabled: andGuards<Data>(
					async () => true,
					orGuards<Data>(throwing, () => true),
				),
			},
		});

		const unhandled = await unhandledRejectionsDuring(() => {
			look(machine);
			machine.updateField("amount", 1);
			look(machine);
		});

		expect(unhandled).toEqual([]);
	});

	it("is never an unhandled rejection through the read-only facade a plugin gets", async () => {
		const reads: boolean[] = [];
		const machine = new WizardMachine<Data>(
			definitionOf({ a: { next: { type: "resolver", resolve: rejecting } } }),
			{},
			{ amount: 0, name: "" },
			{},
			[
				{
					name: "reader",
					onDataChange: (_prev, _next, _fields) => undefined,
					onInit: (facade) => {
						reads.push(facade.snapshot.progress.isLastStep);
					},
				},
			],
		);

		const unhandled = await unhandledRejectionsDuring(() => {
			machine.updateField("amount", 1);
			void machine.serialize();
		});

		expect(reads).toEqual([false]);
		expect(unhandled).toEqual([]);
	});

	it("does not make snapshot throw when a thenable's then() throws", async () => {
		const hostile = {
			// biome-ignore lint/suspicious/noThenProperty: a hostile thenable is the case
			then: () => {
				throw new Error("then() exploded");
			},
		};
		const { machine, errors } = setup({
			a: {
				next: {
					type: "resolver",
					resolve: () => hostile as unknown as Promise<string>,
				},
			},
		});

		expect(() => machine.snapshot).not.toThrow();
		expect(look(machine)).toBe(false);
		await tick();
		expect(errors).toEqual(["then() exploded"]);
	});
});

describe("a failure the progress calculation finds", () => {
	for (const [how, fail] of [
		["rejects", rejecting],
		["throws", throwing],
	] as const) {
		for (const [what, build] of Object.entries(FAILING)) {
			it(`is reported once per step and data: ${what} that ${how}`, async () => {
				const { machine, errors, pluginErrors } = setup(build(fail));
				await tick();
				// Nobody has looked. The entry of the first step asked every
				// `enabled` guard, once, and reported the one that failed; a
				// transition has not been asked at all.
				expect(errors).toEqual(
					what === "the guard of the next step" ? [DOWN] : [],
				);
				errors.length = 0;
				pluginErrors.length = 0;

				look(machine);
				look(machine);
				void machine.serialize();
				await tick();
				expect(errors).toEqual([DOWN]);
				expect(pluginErrors).toEqual([`transition@a: ${DOWN}`]);

				// Writes that change neither the step nor the data: a verdict, a
				// status. The failure is the one that was reported already.
				await machine.validate();
				look(machine);
				// validateAll() asks every guard itself: a failing one makes its
				// step invalid in the summary and is reported nowhere
				// (FINDING-38). The error mark it writes is a status.
				const summary = await machine.validateAll({ updateStatuses: true });
				expect(summary.invalidStepIds).toEqual(
					what === "the guard of the next step" ? ["b"] : [],
				);
				look(machine);
				machine.setStepStatus("c", "visited");
				look(machine);
				machine.clearHistory();
				look(machine);
				await tick();
				expect(errors).toEqual(
					// clearHistory() asks the `enabled` guards again, like the
					// entry of the first step, and reports the one that fails.
					what === "the guard of the next step" ? [DOWN, DOWN] : [DOWN],
				);
				errors.length = 0;

				// New data: asked again, and it fails again.
				machine.updateField("amount", 1);
				look(machine);
				look(machine);
				await tick();
				expect(errors).toEqual([DOWN]);

				// A write of the value the field holds is no change.
				machine.updateField("amount", 1);
				look(machine);
				await tick();
				expect(errors).toEqual([DOWN]);
			});
		}
	}

	it("is reported outside the call stack of the read, so an onError that reads the snapshot does not recurse", async () => {
		const errors: string[] = [];
		let reads = 0;
		const machine: WizardMachine<Data> = new WizardMachine<Data>(
			definitionOf({ a: { next: { type: "resolver", resolve: throwing } } }),
			{},
			{ amount: 0, name: "" },
			{
				onError: (error) => {
					errors.push(error.message);
					reads++;
					void machine.snapshot.progress;
				},
			},
		);

		look(machine);
		// Not yet: the report is deferred.
		expect(errors).toEqual([]);
		await tick();

		expect(errors).toEqual([DOWN]);
		expect(reads).toBe(1);
	});

	it("is reported by the navigation that needs the answer as well, which rejects", async () => {
		for (const fail of [rejecting, throwing]) {
			const { machine, errors } = setup({
				a: { next: { type: "resolver", resolve: fail } },
			});
			look(machine);
			await tick();
			expect(errors).toEqual([DOWN]);

			await expect(machine.goNext()).rejects.toThrow(DOWN);
			look(machine);
			await tick();

			// Once by the read, once by the move that was refused; the read after
			// the refusal finds the same step and data and reports nothing new.
			expect(errors).toEqual([DOWN, DOWN]);
			expect(machine.snapshot.currentStepId).toBe("a");
			expect(machine.isBusy).toBe(false);
		}
	});

	it("is not reported once more by a goTo() that leaves the step", async () => {
		const errors: string[] = [];
		const looks = vi.fn();
		// A binding reads the snapshot on every change, also on the verdict the
		// move writes before it leaves the step.
		const machine = new WizardMachine<Data>(
			definitionOf({
				a: {
					next: { type: "resolver", resolve: throwing },
					validate: () => ({ valid: true, errors: {} }),
				},
			}),
			{},
			{ amount: 0, name: "" },
			{
				onStateChange: (state) => looks(state.progress.isLastStep),
				onError: (error) => errors.push(error.message),
			},
		);
		await tick();
		look(machine);
		await tick();
		expect(errors).toEqual([DOWN]);
		looks.mockClear();

		await machine.goTo("c");
		await tick();

		expect(machine.snapshot.currentStepId).toBe("c");
		// The verdict was announced on the old step and the move after it.
		expect(looks.mock.calls.length).toBeGreaterThanOrEqual(2);
		// The move went through, and nothing was reported during it.
		expect(errors).toEqual([DOWN]);
	});
});

describe("a failure that arrives when the wizard has moved on", () => {
	/** Step `a` with a resolver whose promise the test settles. */
	function gatedResolver() {
		const pending: { reject: (error: Error) => void; resolve: () => void }[] =
			[];
		const resolve = vi.fn(
			() =>
				new Promise<string>((res, rej) => {
					pending.push({ reject: rej, resolve: () => res("b") });
				}),
		);
		const built = setup({ a: { next: { type: "resolver", resolve } } });
		return { ...built, pending, resolve };
	}

	it("is reported while the wizard is still on that step with that data", async () => {
		const { machine, errors, pending } = gatedResolver();
		look(machine);
		expect(pending).toHaveLength(1);

		pending[0].reject(new Error(DOWN));
		await tick();

		expect(errors).toEqual([DOWN]);
	});

	it("is dropped after the data changed", async () => {
		const { machine, errors, pending } = gatedResolver();
		look(machine);
		machine.updateField("amount", 1);

		const unhandled = await unhandledRejectionsDuring(() => {
			pending[0].reject(new Error(DOWN));
		});

		expect(unhandled).toEqual([]);
		expect(errors).toEqual([]);
	});

	it("is dropped after the wizard left the step", async () => {
		const { machine, errors, pending } = gatedResolver();
		look(machine);
		await machine.goTo("c");

		const unhandled = await unhandledRejectionsDuring(() => {
			pending[0].reject(new Error(DOWN));
		});

		expect(unhandled).toEqual([]);
		expect(errors).toEqual([]);
		expect(machine.snapshot.currentStepId).toBe("c");
	});

	for (const [how, end] of [
		["reset()", (machine: WizardMachine<Data>) => machine.reset()],
		["cancel()", (machine: WizardMachine<Data>) => machine.cancel()],
		[
			"restore()",
			(machine: WizardMachine<Data>) => machine.restore(machine.serialize()),
		],
		["destroy()", (machine: WizardMachine<Data>) => machine.destroy()],
	] as const) {
		it(`is dropped after ${how}`, async () => {
			const { machine, errors, pluginErrors, pending } = gatedResolver();
			look(machine);
			await end(machine);

			const unhandled = await unhandledRejectionsDuring(() => {
				pending[0].reject(new Error(DOWN));
			});

			expect(unhandled).toEqual([]);
			expect(errors).toEqual([]);
			expect(pluginErrors).toEqual([]);
		});
	}

	it("reports nothing for a promise that fulfils", async () => {
		const { machine, errors, pending } = gatedResolver();
		expect(look(machine)).toBe(false);

		pending[0].resolve();
		await tick();

		expect(errors).toEqual([]);
		// The answer is not waited for: for that there is getNextStepId().
		expect(look(machine)).toBe(false);
	});
});

describe("how often the progress calculation calls user code", () => {
	it("calls the transition and the next step's guard once per step and data", async () => {
		const resolve = vi.fn((data: Data) => (data.amount > 100 ? "c" : "b"));
		const enabled = vi.fn(() => true);
		const { machine } = setup({
			a: {
				next: { type: "resolver", resolve },
				validate: (data) => ({
					valid: data.name !== "",
					errors: data.name === "" ? { name: "Required" } : undefined,
				}),
			},
			b: { enabled },
		});
		await tick();
		// The entry of the first step refreshed the statuses.
		enabled.mockClear();
		expect(resolve).not.toHaveBeenCalled();

		look(machine);
		look(machine);
		void machine.serialize();
		expect(resolve).toHaveBeenCalledTimes(1);
		expect(enabled).toHaveBeenCalledTimes(1);

		// State writes that change neither the step nor the data.
		await machine.validate();
		look(machine);
		machine.setStepStatus("c", "visited");
		look(machine);
		await expect(machine.goNext()).rejects.toThrow();
		look(machine);
		expect(machine.snapshot.stepStatuses.a).toBe("error");
		expect(resolve).toHaveBeenCalledTimes(1);
		expect(enabled).toHaveBeenCalledTimes(1);

		// New data.
		machine.updateField("amount", 500);
		expect(resolve).toHaveBeenCalledTimes(1);
		look(machine);
		look(machine);
		expect(resolve).toHaveBeenCalledTimes(2);
		// The resolver leads to "c" now: the guard of "b" is not asked.
		expect(enabled).toHaveBeenCalledTimes(1);
	});

	it("asks again on another step, and again when the wizard is back", async () => {
		const resolve = vi.fn(() => "b");
		const { machine } = setup({ a: { next: { type: "resolver", resolve } } });
		look(machine);
		expect(resolve).toHaveBeenCalledTimes(1);

		await machine.goNext();
		// The move itself asked, once.
		expect(resolve).toHaveBeenCalledTimes(2);
		look(machine);
		expect(resolve).toHaveBeenCalledTimes(2);

		await machine.goPrevious();
		look(machine);
		look(machine);
		expect(resolve).toHaveBeenCalledTimes(3);
	});

	it("asks again after reset() and after restore(), which hand out new data", async () => {
		const resolve = vi.fn(() => "b");
		const { machine } = setup({ a: { next: { type: "resolver", resolve } } });
		look(machine);
		expect(resolve).toHaveBeenCalledTimes(1);

		machine.reset();
		look(machine);
		look(machine);
		expect(resolve).toHaveBeenCalledTimes(2);

		machine.restore(machine.serialize());
		look(machine);
		look(machine);
		expect(resolve).toHaveBeenCalledTimes(3);
	});

	it("keeps the answer it found: isLastStep follows the data", async () => {
		const { machine } = setup({
			a: {
				next: {
					type: "conditional",
					branches: [{ when: (data: Data) => data.amount > 0, to: "b" }],
				},
			},
		});
		expect(look(machine)).toBe(true);
		await machine.validate();
		expect(look(machine)).toBe(true);
		machine.updateField("amount", 5);
		expect(look(machine)).toBe(false);
		machine.updateField("amount", 0);
		expect(look(machine)).toBe(true);
	});

	it("does not ask again when the implementation of a lazy current step has loaded", async () => {
		const resolve = vi.fn(() => "b");
		const { machine } = setup({
			a: {
				next: { type: "resolver", resolve },
				load: async () => ({ onEnter: () => undefined }),
			},
		});
		const skeleton = machine.currentStep;
		look(machine);
		expect(resolve).toHaveBeenCalledTimes(1);

		await tick();
		expect(machine.currentStep).not.toBe(skeleton);
		look(machine);
		await machine.validate();
		look(machine);

		// A transition is part of the skeleton: the load cannot change it.
		expect(resolve).toHaveBeenCalledTimes(1);
	});
});

describe("guard combinators in the progress calculation", () => {
	const wantsMore: StepGuard<Data> = (data) => data.name !== "no";

	const surveyWith = (
		guard: StepGuard<Data>,
	): Record<string, Partial<WizardStepDefinition<Data>>> => ({
		b: { enabled: guard },
		c: { enabled: guard },
	});

	it("keep a synchronous graph synchronous: isLastStep is true on a last step guarded with andGuards", () => {
		for (const guard of [
			wantsMore,
			andGuards(wantsMore),
			andGuards(wantsMore, () => true),
			orGuards(wantsMore, () => false),
			notGuard(notGuard(wantsMore)),
			andGuards(
				orGuards(wantsMore),
				notGuard<Data>(() => false),
			),
		]) {
			const { machine } = setup(surveyWith(guard));
			expect(look(machine)).toBe(false);
			machine.updateField("name", "no");
			expect(look(machine)).toBe(true);
		}
	});

	it("stay undecided with an asynchronous part, as before", () => {
		const { machine } = setup(
			surveyWith(andGuards(wantsMore, async () => true)),
		);
		machine.updateField("name", "no");
		// The first part says no at once: nothing asynchronous was asked.
		expect(look(machine)).toBe(true);

		const { machine: other } = setup(
			surveyWith(andGuards<Data>(async () => true, wantsMore)),
		);
		other.updateField("name", "no");
		expect(look(other)).toBe(false);
	});

	it("report a guard that throws inside a combinator like one that throws on its own", async () => {
		const transition: StepTransition<Data> = { type: "static", to: "b" };
		const { machine, errors } = setup({
			a: { next: transition },
			b: { enabled: andGuards<Data>(() => true, orGuards(throwing)) },
		});
		await tick();
		// The entry of the first step asked every guard and reported the
		// failure, once.
		expect(errors).toEqual([DOWN]);

		const unhandled = await unhandledRejectionsDuring(() => {
			look(machine);
			machine.updateField("amount", 1);
			look(machine);
		});

		expect(unhandled).toEqual([]);
		// Once for the data the wizard holds when the report is made.
		expect(errors).toEqual([DOWN, DOWN]);
	});
});
