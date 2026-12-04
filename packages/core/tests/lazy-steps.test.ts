import { describe, expect, it, vi } from "vitest";
import {
	WizardAbortError,
	WizardNavigationError,
	WizardStepLoadError,
	WizardValidationError,
} from "../src/errors";
import {
	type WizardEvents,
	WizardMachine,
	type WizardSerializedState,
	type WizardState,
} from "../src/machine/wizard-machine";
import type { WizardPlugin } from "../src/plugins/types";
import type { WizardContext } from "../src/types/base";
import type { WizardDefinition } from "../src/types/definition";
import type {
	LazyStepImplementation,
	StepLoader,
	WizardStepDefinition,
} from "../src/types/step";

type Data = { name: string; passport: string };
const initialData: Data = { name: "", passport: "" };

const flush = () => new Promise((r) => setTimeout(r, 0));

function deferred<V = void>() {
	let resolve!: (v: V) => void;
	let reject!: (e: unknown) => void;
	const promise = new Promise<V>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	return { promise, resolve, reject };
}

/** A loader whose every call parks on a fresh deferred the test settles. */
function controlledLoader(impl: LazyStepImplementation<Data> = {}) {
	const pending: Array<
		ReturnType<typeof deferred<LazyStepImplementation<Data>>>
	> = [];
	const load = vi.fn(() => {
		const d = deferred<LazyStepImplementation<Data>>();
		pending.push(d);
		return d.promise;
	});
	return {
		load: load as unknown as StepLoader<Data> & typeof load,
		resolve: (i = pending.length - 1) => pending[i].resolve(impl),
		reject: (
			error: unknown = new Error("chunk failed"),
			i = pending.length - 1,
		) => pending[i].reject(error),
	};
}

/** A hook whose every call parks on a fresh deferred the test releases. */
function parkingHook() {
	const calls: Array<ReturnType<typeof deferred<void>>> = [];
	const fn = vi.fn(() => {
		const d = deferred<void>();
		calls.push(d);
		return d.promise;
	});
	return { fn, release: (i = calls.length - 1) => calls[i].resolve() };
}

/** account -> documents (lazy) -> summary */
function lazyDefinition(
	load: StepLoader<Data>,
	documents: Partial<WizardStepDefinition<Data>> = {},
): WizardDefinition<Data> {
	return {
		id: "lazy",
		initialStepId: "account",
		steps: {
			account: { id: "account", next: { type: "static", to: "documents" } },
			documents: {
				id: "documents",
				previous: { type: "static", to: "account" },
				next: { type: "static", to: "summary" },
				meta: { title: "Documents" },
				load,
				...documents,
			},
			summary: { id: "summary", previous: { type: "static", to: "documents" } },
		},
	};
}

function createMachine(
	definition: WizardDefinition<Data>,
	events: WizardEvents<Data> = {},
	plugins?: WizardPlugin<Data>[],
	context: WizardContext = {},
) {
	const states: Array<
		Pick<WizardState<Data>, "currentStepId" | "isLoadingStep">
	> = [];
	const machine = new WizardMachine<Data>(
		definition,
		context,
		initialData,
		{
			...events,
			onStateChange: (s) => {
				states.push({
					currentStepId: s.currentStepId,
					isLoadingStep: s.isLoadingStep,
				});
				events.onStateChange?.(s);
			},
		},
		plugins,
	);
	return { machine, states };
}

const documentsSnapshot: WizardSerializedState<Data> = {
	version: 1,
	currentStepId: "documents",
	data: initialData,
	isValid: true,
	isCompleted: false,
	stepStatuses: {
		account: "completed",
		documents: "active",
		summary: "pristine",
	},
	visitedSteps: ["account", "documents"],
	history: ["account", "documents"],
};

describe("WIZ-013 lazy steps — plumbing", () => {
	it("snapshot.isLoadingStep starts false and is not serialized", async () => {
		const { machine } = createMachine(lazyDefinition(vi.fn(async () => ({}))));
		await flush();
		expect(machine.snapshot.isLoadingStep).toBe(false);
		expect("isLoadingStep" in machine.serialize()).toBe(false);
	});

	it("currentStep is the skeleton before load and the merged definition after", async () => {
		const validate = vi.fn(() => ({ valid: true }));
		const { machine } = createMachine(
			lazyDefinition(vi.fn(async () => ({ validate }))),
		);
		await machine.goTo("documents", {
			skipValidation: true,
			skipLifecycle: true,
		});
		expect(machine.currentStep.validate).toBeUndefined();
		expect(machine.currentStep.meta?.title).toBe("Documents");

		await machine.preloadStep("documents");
		expect(machine.currentStep.validate).toBe(validate);
	});

	it("preloadStep never flips isLoadingStep and later navigation reuses the load", async () => {
		const load = vi.fn(async () => ({}));
		const { machine, states } = createMachine(lazyDefinition(load));
		await flush();
		const before = states.length;

		await machine.preloadStep("documents");
		expect(states.length).toBe(before);
		expect(load).toHaveBeenCalledTimes(1);

		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("documents");
		expect(load).toHaveBeenCalledTimes(1);
		expect(states.some((s) => s.isLoadingStep)).toBe(false);
	});

	it("isLoadingStep flips do not invalidate the cached progress", async () => {
		const run = async (lazy: boolean) => {
			const when = vi.fn(() => true);
			const def = lazyDefinition(vi.fn(async () => ({})));
			def.steps.account.next = {
				type: "conditional",
				branches: [{ when, to: "documents" }],
			};
			if (!lazy) {
				delete def.steps.documents.load;
			}
			const emitted: WizardState<Data>[] = [];
			const machine = new WizardMachine<Data>(def, {}, initialData, {
				onStateChange: (s) => emitted.push(s),
			});
			await flush();
			emitted.length = 0;
			when.mockClear();
			await machine.goNext();
			return { emitted, whenCalls: when.mock.calls.length };
		};

		const lazy = await run(true);
		const eager = await run(false);

		expect(lazy.emitted.map((s) => s.isLoadingStep)).toEqual([
			false, // validate()
			true,
			false,
			false, // navigation commit
		]);
		// The flag flips reuse the progress object of the preceding emission…
		expect(lazy.emitted[1].progress).toBe(lazy.emitted[0].progress);
		expect(lazy.emitted[2].progress).toBe(lazy.emitted[0].progress);
		// …so progress (and its sync branch predicates) is not recomputed.
		expect(lazy.whenCalls).toBe(eager.whenCalls);
	});

	it("preloadStep of the CURRENT step emits one onStateChange once its definition is replaced", async () => {
		const validate = vi.fn(() => ({ valid: true }));
		const { machine, states } = createMachine(
			lazyDefinition(vi.fn(async () => ({ validate }))),
			{
				onStateChange: () => {
					seen.push(machine.currentStep.validate);
				},
			},
		);
		const seen: unknown[] = [];
		await machine.goTo("documents", {
			skipValidation: true,
			skipLifecycle: true,
		});
		states.length = 0;
		seen.length = 0;

		await machine.preloadStep("documents");
		expect(states).toEqual([
			{ currentStepId: "documents", isLoadingStep: false },
		]);
		expect(seen).toEqual([validate]);

		// Already loaded: nothing to replace, no emission.
		await machine.preloadStep("documents");
		expect(states).toHaveLength(1);
	});

	it("preloadStep of the current step joining a foreground load adds no extra emission", async () => {
		const loader = controlledLoader({ validate: () => ({ valid: true }) });
		const { machine, states } = createMachine(lazyDefinition(loader.load));
		await machine.goTo("documents", {
			skipValidation: true,
			skipLifecycle: true,
		});
		states.length = 0;

		const v = machine.validate();
		const pre = machine.preloadStep("documents");
		await flush();
		loader.resolve();
		await Promise.all([v, pre]);
		await flush();
		expect(loader.load).toHaveBeenCalledTimes(1);
		expect(states.map((s) => s.isLoadingStep)).toEqual([
			true,
			false,
			false, // validate()
		]);
	});

	it("preloadStep rejects for an unknown step id", async () => {
		const { machine } = createMachine(lazyDefinition(vi.fn(async () => ({}))));
		const error = await machine.preloadStep("nope").catch((e) => e);
		expect(error).toBeInstanceOf(WizardNavigationError);
		expect(error.reason).toBe("not-found");
	});

	it("preloadStep failure rejects without onError, and the next attempt retries", async () => {
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({});
		const onError = vi.fn();
		const { machine } = createMachine(lazyDefinition(load), { onError });

		await expect(machine.preloadStep("documents")).rejects.toBeInstanceOf(
			WizardStepLoadError,
		);
		expect(onError).not.toHaveBeenCalled();

		await machine.preloadStep("documents");
		expect(load).toHaveBeenCalledTimes(2);
	});

	it("preloadStep resolves immediately for steps without load", async () => {
		const { machine } = createMachine(lazyDefinition(vi.fn(async () => ({}))));
		await expect(machine.preloadStep("account")).resolves.toBeUndefined();
	});

	it("progress, isLastStep and getAvailableSteps do not trigger loads", async () => {
		const load = vi.fn(async () => ({}));
		const { machine } = createMachine(lazyDefinition(load));
		const eager = createMachine(lazyDefinition(undefined as never)).machine;
		await flush();

		expect(machine.snapshot.progress).toEqual(eager.snapshot.progress);
		expect(await machine.getAvailableSteps()).toEqual(
			await eager.getAvailableSteps(),
		);
		expect(load).not.toHaveBeenCalled();
	});

	it("goTo with skipLifecycle does not load the target", async () => {
		const load = vi.fn(async () => ({}));
		const { machine } = createMachine(lazyDefinition(load));
		await machine.goTo("documents", {
			skipValidation: true,
			skipLifecycle: true,
		});
		expect(machine.snapshot.currentStepId).toBe("documents");
		expect(load).not.toHaveBeenCalled();
	});
});

describe("WIZ-013 lazy steps — navigation", () => {
	it("loads the target on first entry, runs the loaded onEnter, and flips isLoadingStep around the commit", async () => {
		const onEnter = vi.fn();
		const loader = controlledLoader({ onEnter });
		const onStepEnter = vi.fn();
		const { machine, states } = createMachine(lazyDefinition(loader.load), {
			onStepEnter,
		});
		await flush();
		states.length = 0;

		const p = machine.goNext();
		await flush();
		expect(machine.snapshot.isLoadingStep).toBe(true);
		expect(machine.snapshot.currentStepId).toBe("account");
		expect(machine.isBusy).toBe(true);

		loader.resolve();
		await p;

		expect(onEnter).toHaveBeenCalledTimes(1);
		expect(onStepEnter).toHaveBeenCalledWith("documents", initialData);
		expect(states).toEqual([
			{ currentStepId: "account", isLoadingStep: false }, // validate()
			{ currentStepId: "account", isLoadingStep: true },
			{ currentStepId: "account", isLoadingStep: false },
			{ currentStepId: "documents", isLoadingStep: false },
		]);
	});

	it("does not reload on repeated navigation (including after reset) and adds no emissions for loaded steps", async () => {
		const load = vi.fn(async () => ({}));
		const { machine, states } = createMachine(lazyDefinition(load));
		await machine.goNext();
		await machine.goPrevious();
		machine.reset();
		await flush();
		states.length = 0;

		await machine.goNext();
		expect(load).toHaveBeenCalledTimes(1);
		expect(states.every((s) => !s.isLoadingStep)).toBe(true);
	});

	it("target load failure: rejects with WizardStepLoadError, reports phase 'load' once, stays put, retry succeeds", async () => {
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("chunk failed"))
			.mockResolvedValue({});
		const onError = vi.fn();
		const pluginError = vi.fn();
		const beforeTransition = vi.fn(() => true);
		const accountLeave = vi.fn();
		const def = lazyDefinition(load);
		def.steps.account.onLeave = accountLeave;
		const { machine } = createMachine(def, { onError }, [
			{ name: "spy", onError: pluginError, beforeTransition },
		]);
		await flush();

		const error = await machine.goNext().catch((e) => e);
		expect(error).toBeInstanceOf(WizardStepLoadError);
		expect(error.stepId).toBe("documents");
		expect(onError).toHaveBeenCalledTimes(1);
		expect(onError).toHaveBeenCalledWith(error);
		expect(pluginError).toHaveBeenCalledTimes(1);
		expect(pluginError.mock.calls[0][1]).toMatchObject({
			phase: "load",
			stepId: "documents",
		});
		expect(beforeTransition).not.toHaveBeenCalled();
		expect(accountLeave).not.toHaveBeenCalled();
		expect(machine.snapshot.currentStepId).toBe("account");
		expect(machine.snapshot.isLoadingStep).toBe(false);

		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("documents");
		expect(load).toHaveBeenCalledTimes(2);
	});

	it("loaded hooks compose with skeleton hooks (skeleton first); absent loaded hooks keep the skeleton's", async () => {
		const skeletonEnter = vi.fn();
		const loadedEnter = vi.fn();
		const skeletonValidate = vi.fn(() => ({ valid: true }));
		const { machine } = createMachine(
			lazyDefinition(
				vi.fn(async () => ({ onEnter: loadedEnter })),
				{
					onEnter: skeletonEnter,
					validate: skeletonValidate,
				},
			),
		);
		await machine.goNext();
		await machine.goNext();

		expect(loadedEnter).toHaveBeenCalledTimes(1);
		expect(skeletonEnter).toHaveBeenCalledTimes(1);
		expect(skeletonEnter.mock.invocationCallOrder[0]).toBeLessThan(
			loadedEnter.mock.invocationCallOrder[0],
		);
		expect(skeletonValidate).toHaveBeenCalled();
	});

	it("accepts a module namespace with a default export", async () => {
		const onEnter = vi.fn();
		const { machine } = createMachine(
			lazyDefinition(vi.fn(async () => ({ default: { onEnter } }))),
		);
		await machine.goNext();
		expect(onEnter).toHaveBeenCalledTimes(1);
	});

	it("goPrevious from an unloaded lazy current step loads it to run its onLeave", async () => {
		const onLeave = vi.fn();
		const load = vi.fn(async () => ({ onLeave }));
		const { machine } = createMachine(lazyDefinition(load));
		await machine.goTo("documents", {
			skipValidation: true,
			skipLifecycle: true,
		});
		await machine.goPrevious();
		expect(load).toHaveBeenCalledTimes(1);
		expect(onLeave).toHaveBeenCalledTimes(1);
		expect(machine.snapshot.currentStepId).toBe("account");
	});

	it("leaving an unloaded current step whose load fails is not blocked: reported once, skeleton onLeave runs", async () => {
		const load = vi.fn<StepLoader<Data>>().mockRejectedValue(new Error("down"));
		const skeletonLeave = vi.fn();
		const onError = vi.fn();
		const onStepLeave = vi.fn();
		const pluginError = vi.fn();
		const { machine } = createMachine(
			lazyDefinition(load, { onLeave: skeletonLeave }),
			{ onError, onStepLeave },
			[{ name: "spy", onError: pluginError }],
		);
		await flush();
		machine.restore(documentsSnapshot);
		await flush(); // restore() loads the step; the load fails and is reported
		onError.mockClear();
		pluginError.mockClear();

		await machine.goPrevious();

		expect(machine.snapshot.currentStepId).toBe("account");
		expect(load).toHaveBeenCalledTimes(2);
		expect(onError).toHaveBeenCalledTimes(1);
		expect(onError.mock.calls[0][0]).toBeInstanceOf(WizardStepLoadError);
		expect(onError.mock.calls[0][0].stepId).toBe("documents");
		expect(pluginError).toHaveBeenCalledTimes(1);
		expect(pluginError.mock.calls[0][1]).toMatchObject({
			phase: "load",
			stepId: "documents",
		});
		expect(skeletonLeave).toHaveBeenCalledTimes(1);
		expect(onStepLeave).toHaveBeenCalledWith("documents", initialData);
		expect(machine.snapshot.isLoadingStep).toBe(false);
	});

	it("a failing TARGET load still blocks even when the current step's load fails too", async () => {
		const load = vi.fn<StepLoader<Data>>().mockRejectedValue(new Error("down"));
		const def = lazyDefinition(load);
		const summaryLoad = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValue(new Error("summary down"));
		def.steps.summary.load = summaryLoad;
		const onStepLeave = vi.fn();
		const { machine } = createMachine(def, { onStepLeave });
		await machine.goTo("documents", {
			skipValidation: true,
			skipLifecycle: true,
		});

		const error = await machine
			.goTo("summary", { skipValidation: true })
			.catch((e) => e);
		expect(error).toBeInstanceOf(WizardStepLoadError);
		expect(error.stepId).toBe("summary");
		expect(onStepLeave).not.toHaveBeenCalled();
		expect(machine.snapshot.currentStepId).toBe("documents");
	});

	it("current-step load failure: goNext/goTo/submit reject with WizardStepLoadError, step not marked 'error'", async () => {
		const load = vi.fn<StepLoader<Data>>().mockRejectedValue(new Error("down"));
		const onError = vi.fn();
		const { machine } = createMachine(lazyDefinition(load), { onError });
		await machine.goTo("documents", {
			skipValidation: true,
			skipLifecycle: true,
		});

		for (const run of [
			() => machine.goNext(),
			() => machine.goTo("account"),
			() => machine.submit(),
		]) {
			onError.mockClear();
			const error = await run().catch((e) => e);
			expect(error).toBeInstanceOf(WizardStepLoadError);
			expect(error).not.toBeInstanceOf(WizardValidationError);
			// once per operation (each operation is a fresh failed attempt)
			expect(onError).toHaveBeenCalledTimes(1);
			expect(machine.snapshot.stepStatuses.documents).not.toBe("error");
			expect(machine.snapshot.currentStepId).toBe("documents");
		}
	});

	it("regression: non-lazy wizards gain no await — goNext() then a synchronous reset() still supersedes validation", async () => {
		const onValidation = vi.fn();
		const def: WizardDefinition<Data> = {
			id: "eager",
			initialStepId: "a",
			steps: {
				a: {
					id: "a",
					validate: (d) =>
						d.name
							? { valid: true }
							: { valid: false, errors: { name: "req" } },
					next: { type: "static", to: "b" },
				},
				b: { id: "b" },
			},
		};
		const { machine } = createMachine(def, { onValidation });
		await flush();

		const p = machine.goNext().catch(() => {});
		machine.reset();
		await p;
		await flush();
		expect(onValidation).not.toHaveBeenCalled();
		expect(machine.snapshot.validationErrors).toBeUndefined();
	});

	it("regression: non-lazy wizards run validate() synchronously in goNext/goTo/submit (no added microtask)", async () => {
		for (const run of [
			(m: WizardMachine<Data>) => m.goNext(),
			(m: WizardMachine<Data>) => m.goTo("b"),
			(m: WizardMachine<Data>) => m.submit(),
		]) {
			const validate = vi.fn(() => ({
				valid: false,
				errors: { name: "req" },
			}));
			const def: WizardDefinition<Data> = {
				id: "eager",
				initialStepId: "a",
				steps: {
					a: { id: "a", validate, next: { type: "static", to: "b" } },
					b: { id: "b" },
				},
			};
			const { machine } = createMachine(def);
			await flush();

			const p = run(machine).catch(() => {});
			expect(validate).toHaveBeenCalledTimes(1);
			await p;
		}
	});

	it("after destroy(), a lazy goNext() never flips isLoadingStep to true", async () => {
		const load = vi.fn(async () => ({}));
		const { machine, states } = createMachine(lazyDefinition(load));
		await flush();
		await machine.destroy();
		states.length = 0;

		await machine.goNext().catch(() => {});
		await flush();
		expect(machine.snapshot.isLoadingStep).toBe(false);
		expect(states.some((s) => s.isLoadingStep)).toBe(false);
	});

	it("canSubmit() on an unloaded lazy last step loads in the background: no isLoadingStep, no onError, false on failure", async () => {
		const def = lazyDefinition(vi.fn(async () => ({})));
		def.steps.summary.load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValue(new Error("down"));
		const onError = vi.fn();
		const { machine, states } = createMachine(def, { onError });
		await machine.goTo("summary", {
			skipValidation: true,
			skipLifecycle: true,
		});
		states.length = 0;

		await expect(machine.canSubmit()).resolves.toBe(false);
		expect(def.steps.summary.load).toHaveBeenCalledTimes(1);
		expect(states.some((s) => s.isLoadingStep)).toBe(false);
		expect(onError).not.toHaveBeenCalled();
	});

	it("canSubmit() returns true once a valid lazy last step loads in the background", async () => {
		const validate = vi.fn(() => ({ valid: true }));
		const def = lazyDefinition(vi.fn(async () => ({})));
		def.steps.summary.load = vi.fn(async () => ({ validate }));
		const { machine, states } = createMachine(def);
		await machine.goTo("summary", {
			skipValidation: true,
			skipLifecycle: true,
		});
		states.length = 0;

		await expect(machine.canSubmit()).resolves.toBe(true);
		expect(validate).toHaveBeenCalledTimes(1);
		expect(states.some((s) => s.isLoadingStep)).toBe(false);
	});

	it("submit() on a lazy last step runs the LOADED onSubmit", async () => {
		const onSubmit = vi.fn();
		const def = lazyDefinition(vi.fn(async () => ({})));
		def.steps.summary.load = vi.fn(async () => ({ onSubmit }));
		const { machine } = createMachine(def);
		await machine.goTo("summary", {
			skipValidation: true,
			skipLifecycle: true,
		});

		await machine.submit();
		expect(onSubmit).toHaveBeenCalledTimes(1);
		expect(machine.snapshot.isCompleted).toBe(true);
	});
});

describe("WIZ-013 lazy steps — initial step, validate, restore", () => {
	function lazyInitialDefinition(
		load: StepLoader<Data>,
	): WizardDefinition<Data> {
		return {
			id: "lazy-initial",
			initialStepId: "start",
			steps: {
				start: { id: "start", load, next: { type: "static", to: "end" } },
				optional: {
					id: "optional",
					enabled: () => false,
					next: { type: "static", to: "end" },
				},
				end: { id: "end" },
			},
		};
	}

	it("loads a lazy initial step, then runs its onEnter and onStepEnter", async () => {
		const onEnter = vi.fn();
		const loader = controlledLoader({ onEnter });
		const onStepEnter = vi.fn();
		const { machine } = createMachine(lazyInitialDefinition(loader.load), {
			onStepEnter,
		});
		expect(machine.snapshot.isLoadingStep).toBe(true);

		loader.resolve();
		await flush();
		expect(onEnter).toHaveBeenCalledTimes(1);
		expect(onStepEnter).toHaveBeenCalledWith("start", initialData);
		expect(machine.snapshot.isLoadingStep).toBe(false);
	});

	it("initial load failure: reported, guard statuses still computed; a later validate() loads the step and replays its entry once, before the validator", async () => {
		const onEnter = vi.fn();
		const validate = vi.fn(() => ({ valid: true }));
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ onEnter, validate });
		const onError = vi.fn();
		const onStepEnter = vi.fn();
		const pluginError = vi.fn();
		const { machine } = createMachine(
			lazyInitialDefinition(load),
			{ onError, onStepEnter },
			[{ name: "spy", onError: pluginError }],
		);
		await flush();

		expect(onError).toHaveBeenCalledTimes(1);
		expect(onError.mock.calls[0][0]).toBeInstanceOf(WizardStepLoadError);
		expect(pluginError.mock.calls[0][1]).toMatchObject({ phase: "load" });
		expect(onStepEnter).not.toHaveBeenCalled();
		expect(machine.snapshot.stepStatuses.optional).toBe("skipped");
		expect(machine.snapshot.isLoadingStep).toBe(false);

		await machine.validate();
		expect(load).toHaveBeenCalledTimes(2);
		expect(validate).toHaveBeenCalledTimes(1);
		expect(onEnter).toHaveBeenCalledTimes(1);
		expect(onStepEnter).toHaveBeenCalledTimes(1);
		expect(onStepEnter).toHaveBeenCalledWith("start", initialData);
		expect(onEnter.mock.invocationCallOrder[0]).toBeLessThan(
			onStepEnter.mock.invocationCallOrder[0],
		);
		expect(onStepEnter.mock.invocationCallOrder[0]).toBeLessThan(
			validate.mock.invocationCallOrder[0],
		);

		await machine.validate();
		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("end");
		expect(onEnter).toHaveBeenCalledTimes(1);
		expect(onStepEnter).toHaveBeenCalledTimes(2); // start (replayed), end
	});

	it("initial load failure: goNext() loads the step and replays its entry before navigating", async () => {
		const onEnter = vi.fn();
		const validate = vi.fn(() => ({ valid: true }));
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ onEnter, validate });
		const onStepEnter = vi.fn();
		const { machine } = createMachine(lazyInitialDefinition(load), {
			onStepEnter,
		});
		await flush();

		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("end");
		expect(onEnter).toHaveBeenCalledTimes(1);
		expect(onStepEnter.mock.calls.map((c) => c[0])).toEqual(["start", "end"]);
		expect(onEnter.mock.invocationCallOrder[0]).toBeLessThan(
			validate.mock.invocationCallOrder[0],
		);
	});

	it("initial load failure: preloadStep() then goNext() replays the entry once", async () => {
		const onEnter = vi.fn();
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ onEnter });
		const onStepEnter = vi.fn();
		const { machine } = createMachine(lazyInitialDefinition(load), {
			onStepEnter,
		});
		await flush();

		await machine.preloadStep("start");
		expect(onEnter).not.toHaveBeenCalled();

		await machine.goNext();
		expect(load).toHaveBeenCalledTimes(2);
		expect(onEnter).toHaveBeenCalledTimes(1);
		expect(onStepEnter.mock.calls.map((c) => c[0])).toEqual(["start", "end"]);
	});

	it("initial load failure: leaving the never-entered step without validation skips its load and leave hooks; coming back enters it once", async () => {
		const onEnter = vi.fn();
		const onLeave = vi.fn();
		const skeletonOnLeave = vi.fn();
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ onEnter, onLeave });
		const def = lazyInitialDefinition(load);
		def.steps.start.onLeave = skeletonOnLeave;
		const onStepEnter = vi.fn();
		const onStepLeave = vi.fn();
		const afterTransition = vi.fn();
		const { machine } = createMachine(def, { onStepEnter, onStepLeave }, [
			{ name: "spy", afterTransition },
		]);
		await flush();
		expect(load).toHaveBeenCalledTimes(1);

		await machine.goTo("end", { skipValidation: true });
		expect(load).toHaveBeenCalledTimes(1);
		expect(onEnter).not.toHaveBeenCalled();
		expect(onLeave).not.toHaveBeenCalled();
		expect(skeletonOnLeave).not.toHaveBeenCalled();
		expect(onStepEnter).not.toHaveBeenCalledWith("start", expect.anything());
		expect(onStepLeave).not.toHaveBeenCalled();
		expect(afterTransition).toHaveBeenCalledTimes(1);
		expect(afterTransition.mock.calls[0][0]).toMatchObject({
			type: "goTo",
			fromStepId: "start",
			toStepId: "end",
		});
		expect(machine.snapshot.currentStepId).toBe("end");
		expect(machine.snapshot.stepStatuses.start).toBe("visited");
		expect(machine.snapshot.isLoadingStep).toBe(false);

		// Back to the initial step: loaded as the target, entered exactly once.
		await machine.goTo("start", { skipValidation: true });
		expect(load).toHaveBeenCalledTimes(2);
		expect(machine.snapshot.currentStepId).toBe("start");
		expect(onEnter).toHaveBeenCalledTimes(1);
		expect(onStepEnter.mock.calls.map((c) => c[0])).toEqual(["end", "start"]);

		// A validate() now does not replay an entry that already happened.
		await machine.validate();
		expect(onEnter).toHaveBeenCalledTimes(1);
		expect(onStepEnter).toHaveBeenCalledTimes(2);
	});

	it("initial load failure: goNext() replays the entry, then leaves the step normally (onEnter, onStepEnter, onLeave, onStepLeave)", async () => {
		const onEnter = vi.fn();
		const onLeave = vi.fn();
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ onEnter, onLeave });
		const onStepEnter = vi.fn();
		const onStepLeave = vi.fn();
		const { machine } = createMachine(lazyInitialDefinition(load), {
			onStepEnter,
			onStepLeave,
		});
		await flush();

		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("end");
		expect(onEnter).toHaveBeenCalledTimes(1);
		expect(onLeave).toHaveBeenCalledTimes(1);
		expect(onStepLeave).toHaveBeenCalledTimes(1);
		expect(onStepLeave).toHaveBeenCalledWith("start", initialData);
		const order = [
			onEnter.mock.invocationCallOrder[0],
			onStepEnter.mock.invocationCallOrder[0],
			onLeave.mock.invocationCallOrder[0],
			onStepLeave.mock.invocationCallOrder[0],
		];
		expect(order).toEqual([...order].sort((a, b) => a - b));
		expect(onStepEnter.mock.calls[0][0]).toBe("start");
	});

	it("initial load failure: a preloaded but never-entered initial step is still left without its leave hooks", async () => {
		const onEnter = vi.fn();
		const onLeave = vi.fn();
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ onEnter, onLeave });
		const onStepLeave = vi.fn();
		const { machine } = createMachine(lazyInitialDefinition(load), {
			onStepLeave,
		});
		await flush();
		await machine.preloadStep("start");

		await machine.goTo("end", { skipValidation: true });
		expect(machine.snapshot.currentStepId).toBe("end");
		expect(onEnter).not.toHaveBeenCalled();
		expect(onLeave).not.toHaveBeenCalled();
		expect(onStepLeave).not.toHaveBeenCalled();
	});

	it("a replayed initial onEnter that throws is reported (phase 'lifecycle'), skips onStepEnter, and the operation continues", async () => {
		const onEnter = vi.fn(() => {
			throw new Error("enter boom");
		});
		const validate = vi.fn(() => ({ valid: true }));
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ onEnter, validate });
		const onStepEnter = vi.fn();
		const pluginError = vi.fn();
		const { machine } = createMachine(
			lazyInitialDefinition(load),
			{ onStepEnter },
			[{ name: "spy", onError: pluginError }],
		);
		await flush();
		pluginError.mockClear();

		await expect(machine.validate()).resolves.toEqual({ valid: true });
		expect(onEnter).toHaveBeenCalledTimes(1);
		expect(validate).toHaveBeenCalledTimes(1);
		expect(onStepEnter).not.toHaveBeenCalled();
		expect(pluginError).toHaveBeenCalledTimes(1);
		expect(pluginError.mock.calls[0][1]).toMatchObject({ phase: "lifecycle" });

		await machine.validate();
		expect(onEnter).toHaveBeenCalledTimes(1);
	});

	it("reset() and restore() discard a pending initial entry", async () => {
		for (const supersede of [
			(m: WizardMachine<Data>) => m.reset(),
			(m: WizardMachine<Data>) =>
				m.restore({
					version: 1,
					currentStepId: "start",
					data: initialData,
					isValid: true,
					isCompleted: false,
					stepStatuses: {
						start: "active",
						optional: "skipped",
						end: "pristine",
					},
					visitedSteps: ["start"],
					history: ["start"],
				}),
		]) {
			const onEnter = vi.fn();
			const load = vi
				.fn<StepLoader<Data>>()
				.mockRejectedValueOnce(new Error("offline"))
				.mockResolvedValue({ onEnter });
			const { machine } = createMachine(lazyInitialDefinition(load));
			await flush();

			supersede(machine);
			await flush();
			// reset() re-enters the initial step itself (once); restore() never
			// enters it. Neither replays the superseded pending entry.
			const entered = onEnter.mock.calls.length;
			expect(entered).toBeLessThanOrEqual(1);

			await machine.validate();
			await machine.goNext();
			expect(onEnter).toHaveBeenCalledTimes(entered);
		}
	});

	it("restore() onto a lazy step starts the load; an explicit validate() joins it", async () => {
		const validate = vi.fn(() => ({
			valid: false,
			errors: { passport: "bad" },
		}));
		const loader = controlledLoader({ validate });
		const { machine, states } = createMachine(lazyDefinition(loader.load));
		await flush();

		machine.restore(documentsSnapshot);
		expect(machine.snapshot.isLoadingStep).toBe(true);
		const result = machine.validate();
		await flush();
		expect(loader.load).toHaveBeenCalledTimes(1);

		loader.resolve();
		await expect(result).resolves.toEqual({
			valid: false,
			errors: { passport: "bad" },
		});
		await flush();
		// Only the explicit one: restore() loads the step and validates nothing
		// (FINDING-27).
		expect(validate).toHaveBeenCalledTimes(1);
		expect(machine.snapshot.isLoadingStep).toBe(false);
		expect(states.some((s) => s.isLoadingStep)).toBe(true);
	});

	it("validate() with a failing load: invalid result, reported once, and written like any failed validation", async () => {
		const load = vi.fn<StepLoader<Data>>().mockRejectedValue(new Error("down"));
		const onError = vi.fn();
		const onValidation = vi.fn();
		const { machine } = createMachine(lazyDefinition(load), {
			onError,
			onValidation,
		});
		await machine.goTo("documents", {
			skipValidation: true,
			skipLifecycle: true,
		});
		const failed = {
			valid: false,
			errors: { general: "Failed to load step" },
		};

		const result = await machine.validate();
		expect(result).toEqual(failed);
		expect(onError).toHaveBeenCalledTimes(1);
		// The state says what the call resolved (decision 5 of the findings
		// log: a validation that could not be made is a failed validation).
		expect(onValidation).toHaveBeenCalledTimes(1);
		expect(onValidation).toHaveBeenCalledWith(failed);
		expect(machine.snapshot.isValid).toBe(false);
		expect(machine.snapshot.validationErrors).toEqual(failed.errors);
	});
});

describe("WIZ-013 lazy steps — validateAll", () => {
	it("loads enabled lazy steps, skips disabled ones, and reports load failures as _error without plugin dispatch", async () => {
		const documentsValidate = vi.fn(() => ({
			valid: false,
			errors: { passport: "required" },
		}));
		const disabledLoad = vi.fn(async () => ({}));
		const failingLoad = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValue(new Error("x"));
		const def = lazyDefinition(
			vi.fn(async () => ({ validate: documentsValidate })),
		);
		def.steps.disabled = { id: "disabled", enabled: false, load: disabledLoad };
		def.steps.summary.load = failingLoad;
		const onError = vi.fn();
		const pluginError = vi.fn();
		const { machine, states } = createMachine(def, { onError }, [
			{ name: "spy", onError: pluginError },
		]);
		await flush();
		const before = states.length;

		const summary = await machine.validateAll();

		expect(disabledLoad).not.toHaveBeenCalled();
		expect(summary.steps.map((s) => s.stepId)).toEqual([
			"account",
			"documents",
			"summary",
		]);
		expect(summary.steps[1]).toMatchObject({
			valid: false,
			errors: { passport: "required" },
		});
		expect(summary.steps[2]).toMatchObject({
			valid: false,
			errors: { _error: 'Failed to load step "summary": x' },
		});
		expect(summary.invalidStepIds).toEqual(["documents", "summary"]);
		expect(onError).not.toHaveBeenCalled();
		expect(pluginError).not.toHaveBeenCalled();
		expect(states.length).toBe(before); // no emission, no isLoadingStep flip
	});

	it("emits exactly one onStateChange when it loaded the CURRENT step (with or without a status write)", async () => {
		for (const updateStatuses of [false, true]) {
			const validate = vi.fn(() => ({
				valid: false,
				errors: { passport: "required" },
			}));
			const { machine, states } = createMachine(
				lazyDefinition(vi.fn(async () => ({ validate }))),
			);
			await machine.goTo("documents", {
				skipValidation: true,
				skipLifecycle: true,
			});
			states.length = 0;

			await machine.validateAll({ updateStatuses });
			expect(states).toEqual([
				{ currentStepId: "documents", isLoadingStep: false },
			]);
			expect(machine.currentStep.validate).toBe(validate);
			expect(machine.snapshot.stepStatuses.documents).toBe(
				updateStatuses ? "error" : "active",
			);
		}
	});
});

describe("WIZ-013 lazy steps — supersede, destroy, dedupe", () => {
	for (const [name, supersede] of [
		["reset()", (m: WizardMachine<Data>) => m.reset()],
		["cancel()", (m: WizardMachine<Data>) => void m.cancel()],
		[
			"restore()",
			(m: WizardMachine<Data>) =>
				m.restore({
					...documentsSnapshot,
					currentStepId: "account",
					history: ["account"],
					visitedSteps: ["account"],
					stepStatuses: {
						account: "active",
						documents: "pristine",
						summary: "pristine",
					},
				}),
		],
	] as const) {
		it(`${name} during a pending target load supersedes the transition`, async () => {
			const onEnter = vi.fn();
			const loader = controlledLoader({ onEnter });
			const onStepEnter = vi.fn();
			const onError = vi.fn();
			const { machine, states } = createMachine(lazyDefinition(loader.load), {
				onStepEnter,
				onError,
			});
			await flush();

			const p = machine.goNext();
			await flush();
			expect(machine.snapshot.isLoadingStep).toBe(true);
			supersede(machine);
			await flush();
			expect(machine.snapshot.isLoadingStep).toBe(false);
			const count = states.length;

			loader.resolve();
			await expect(p).resolves.toBe("superseded");
			await flush();
			expect(machine.snapshot.currentStepId).toBe("account");
			expect(onEnter).not.toHaveBeenCalled();
			expect(onStepEnter).not.toHaveBeenCalledWith(
				"documents",
				expect.anything(),
			);
			expect(states.length).toBe(count);
			expect(onError).not.toHaveBeenCalled();
		});
	}

	it("a superseded load FAILURE is not reported", async () => {
		const loader = controlledLoader();
		const onError = vi.fn();
		const { machine } = createMachine(lazyDefinition(loader.load), { onError });
		await flush();

		const p = machine.goNext();
		await flush();
		machine.reset();
		loader.reject();
		await expect(p).resolves.toBe("superseded");
		expect(onError).not.toHaveBeenCalled();
	});

	it("destroy() during a pending load: no navigation, hooks, emissions or reports", async () => {
		const onEnter = vi.fn();
		const loader = controlledLoader({ onEnter });
		const onError = vi.fn();
		const { machine, states } = createMachine(lazyDefinition(loader.load), {
			onError,
		});
		await flush();

		const p = machine.goNext();
		await flush();
		await machine.destroy();
		const count = states.length;

		loader.resolve();
		await p;
		await flush();
		expect(machine.snapshot.currentStepId).toBe("account");
		expect(onEnter).not.toHaveBeenCalled();
		expect(states.length).toBe(count);
		expect(onError).not.toHaveBeenCalled();
	});

	it("concurrent validate() + goNext() on an unloaded current step share one load", async () => {
		const validate = vi.fn(() => ({ valid: true }));
		const loader = controlledLoader({ validate });
		const { machine } = createMachine(lazyDefinition(loader.load));
		await machine.goTo("documents", {
			skipValidation: true,
			skipLifecycle: true,
		});

		const v = machine.validate();
		const n = machine.goNext();
		await flush();
		expect(loader.load).toHaveBeenCalledTimes(1);

		loader.resolve();
		await Promise.all([v, n]);
		expect(machine.snapshot.currentStepId).toBe("summary");
	});

	it("a failed attempt awaited by two callers is reported once", async () => {
		const loader = controlledLoader();
		const onError = vi.fn();
		const { machine } = createMachine(lazyDefinition(loader.load), { onError });
		await machine.goTo("documents", {
			skipValidation: true,
			skipLifecycle: true,
		});

		const v = machine.validate();
		const n = machine.goNext().catch((e) => e);
		await flush();
		loader.reject();
		await v;
		const error = await n;
		expect(error).toBeInstanceOf(WizardStepLoadError);
		expect(onError).toHaveBeenCalledTimes(1);
	});

	it("a preload in flight that a navigation joins, then fails: onError once with phase 'load', the preload promise rejects with the same WizardStepLoadError instance, one loader call", async () => {
		const loader = controlledLoader();
		const onError = vi.fn();
		const pluginError = vi.fn();
		const { machine } = createMachine(
			lazyDefinition(loader.load),
			{ onError },
			[{ name: "spy", onError: pluginError }],
		);
		await flush();

		const pre = machine.preloadStep("documents");
		// Attach the handler up front so the rejection is never unhandled.
		const preError = pre.catch((e) => e);
		const nav = machine.goNext().catch((e) => e);
		await flush();
		loader.reject();

		const navError = await nav;
		expect(navError).toBeInstanceOf(WizardStepLoadError);
		expect(await preError).toBe(navError);
		expect(onError).toHaveBeenCalledTimes(1);
		expect(onError.mock.calls[0][0]).toBe(navError);
		expect(pluginError).toHaveBeenCalledTimes(1);
		expect(pluginError.mock.calls[0][1]).toMatchObject({ phase: "load" });
		expect(loader.load).toHaveBeenCalledTimes(1);
	});
});

describe("WIZ-013 lazy steps — drift during a pending load", () => {
	function lazyInitialDefinition(
		load: StepLoader<Data>,
	): WizardDefinition<Data> {
		return {
			id: "lazy-initial",
			initialStepId: "start",
			steps: {
				start: { id: "start", load, next: { type: "static", to: "end" } },
				end: { id: "end" },
			},
		};
	}

	for (const [name, supersede] of [
		["reset()", (m: WizardMachine<Data>) => m.reset()],
		["destroy()", (m: WizardMachine<Data>) => m.destroy()],
	] as const) {
		it(`validateAll({ updateStatuses }) superseded by ${name} during the load does not write or emit`, async () => {
			const validate = vi.fn(() => ({
				valid: false,
				errors: { passport: "required" },
			}));
			const loader = controlledLoader({ validate });
			const { machine, states } = createMachine(lazyDefinition(loader.load));
			await flush();

			const p = machine.validateAll({ updateStatuses: true });
			await flush();
			expect(loader.load).toHaveBeenCalledTimes(1);
			await supersede(machine);
			await flush();
			const count = states.length;

			loader.resolve();
			const summary = await p;
			await flush();
			// The run ended with the session: no summary (FINDING-39.3), and the
			// loaded validator is not called for a wizard that was reset.
			expect(summary).toEqual({
				valid: false,
				steps: [],
				firstInvalidStepId: null,
				invalidStepIds: [],
			});
			expect(validate).not.toHaveBeenCalled();
			expect(machine.snapshot.stepStatuses.documents).toBe("pristine");
			expect(states.length).toBe(count);
		});
	}

	it("validate() re-targets the new current step when the user left during the load", async () => {
		const documentsValidate = vi.fn(() => ({ valid: true }));
		const loader = controlledLoader({ validate: documentsValidate });
		const summaryValidate = vi.fn(() => ({
			valid: false,
			errors: { name: "required" },
		}));
		const def = lazyDefinition(loader.load);
		def.steps.summary.load = vi.fn(async () => ({ validate: summaryValidate }));
		const onValidation = vi.fn();
		const onError = vi.fn();
		const { machine, states } = createMachine(def, { onValidation, onError });
		await machine.goTo("documents", {
			skipValidation: true,
			skipLifecycle: true,
		});
		await machine.preloadStep("summary");

		const v = machine.validate();
		await flush();
		await machine.goTo("summary", {
			skipValidation: true,
			skipLifecycle: true,
		});
		const before = machine.snapshot;
		const count = states.length;

		expect(before.isValid).toBe(true);

		loader.resolve();
		const expected = { valid: false, errors: { name: "required" } };
		await expect(v).resolves.toEqual(expected);
		await flush();
		// The step the user left is not validated; the new current step is.
		expect(documentsValidate).not.toHaveBeenCalled();
		expect(summaryValidate).toHaveBeenCalledTimes(1);
		expect(onValidation).toHaveBeenCalledTimes(1);
		expect(onValidation).toHaveBeenCalledWith(expected);
		expect(onError).not.toHaveBeenCalled();
		expect(machine.snapshot.currentStepId).toBe("summary");
		expect(machine.snapshot.isValid).toBe(false);
		expect(machine.snapshot.validationErrors).toEqual({ name: "required" });
		// The foreground-load flag clears, then the re-targeted validation emits.
		expect(states.slice(count)).toEqual([
			{ currentStepId: "summary", isLoadingStep: false },
			{ currentStepId: "summary", isLoadingStep: false },
		]);
	});

	it("an abort during the load does not reject a validate() that re-targets the new current step", async () => {
		const documentsValidate = vi.fn(() => ({ valid: true }));
		const loader = controlledLoader({ validate: documentsValidate });
		const summaryValidate = vi.fn(() => ({ valid: true }));
		const def = lazyDefinition(loader.load, {});
		def.steps.summary.validate = summaryValidate;
		const controller = new AbortController();
		const { machine } = createMachine(def, {}, undefined, {
			signal: controller.signal,
		});
		await machine.goTo("documents", {
			skipValidation: true,
			skipLifecycle: true,
		});

		const v = machine.validate();
		await flush();
		await machine.goTo("summary", {
			skipValidation: true,
			skipLifecycle: true,
		});
		controller.abort();

		loader.resolve();
		await expect(v).resolves.toEqual({ valid: true });
		expect(documentsValidate).not.toHaveBeenCalled();
		expect(summaryValidate).toHaveBeenCalledTimes(1);

		// The abort signal is still checked on entry to a fresh public call.
		await expect(machine.validate()).rejects.toThrow(WizardAbortError);
		expect(summaryValidate).toHaveBeenCalledTimes(1);
	});

	it("validate() still returns the superseded result when reset() lands during the load", async () => {
		const documentsValidate = vi.fn(() => ({ valid: true }));
		const loader = controlledLoader({ validate: documentsValidate });
		const onValidation = vi.fn();
		const { machine } = createMachine(lazyDefinition(loader.load), {
			onValidation,
		});
		await machine.goTo("documents", {
			skipValidation: true,
			skipLifecycle: true,
		});

		const v = machine.validate();
		await flush();
		machine.reset();
		loader.resolve();
		await expect(v).resolves.toEqual({
			valid: false,
			errors: { general: "Validation error occurred" },
		});
		expect(documentsValidate).not.toHaveBeenCalled();
		expect(onValidation).not.toHaveBeenCalled();
	});

	it("the initial step is not entered after the user left it during its load", async () => {
		const onEnter = vi.fn();
		const loader = controlledLoader({ onEnter });
		const onStepEnter = vi.fn();
		const { machine } = createMachine(lazyInitialDefinition(loader.load), {
			onStepEnter,
		});

		await machine.goTo("end", { skipValidation: true, skipLifecycle: true });
		loader.resolve();
		await flush();
		expect(machine.snapshot.currentStepId).toBe("end");
		expect(onEnter).not.toHaveBeenCalled();
		expect(onStepEnter).not.toHaveBeenCalledWith("start", expect.anything());
		expect(machine.snapshot.isLoadingStep).toBe(false);
	});

	it("a NON-lazy initial step the user left: its late onEnter announces nothing either (FINDING-63)", async () => {
		const gate = deferred();
		const onEnter = vi.fn(() => gate.promise);
		const onStepEnter = vi.fn();
		const { machine } = createMachine(
			{
				id: "eager-initial",
				initialStepId: "start",
				steps: {
					start: { id: "start", onEnter, next: { type: "static", to: "end" } },
					end: { id: "end" },
				},
			},
			{ onStepEnter },
		);
		expect(onEnter).toHaveBeenCalledTimes(1);

		await machine.goTo("end", { skipValidation: true, skipLifecycle: true });
		gate.resolve();
		await flush();
		expect(machine.snapshot.currentStepId).toBe("end");
		expect(onStepEnter).not.toHaveBeenCalledWith("start", expect.anything());
	});

	for (const outcome of ["resolves", "rejects"] as const) {
		it(`leaving the initial step while its first load is in flight (${outcome}) skips its load and leave hooks and never enters it`, async () => {
			const onEnter = vi.fn();
			const onLeave = vi.fn();
			const skeletonOnLeave = vi.fn();
			const loader = controlledLoader({ onEnter, onLeave });
			const def = lazyInitialDefinition(loader.load);
			def.steps.start.onLeave = skeletonOnLeave;
			const onStepEnter = vi.fn();
			const onStepLeave = vi.fn();
			const onError = vi.fn();
			const { machine } = createMachine(def, {
				onStepEnter,
				onStepLeave,
				onError,
			});
			expect(machine.snapshot.isLoadingStep).toBe(true);

			await machine.goTo("end", { skipValidation: true });
			expect(machine.snapshot.currentStepId).toBe("end");
			expect(loader.load).toHaveBeenCalledTimes(1);
			expect(onLeave).not.toHaveBeenCalled();
			expect(skeletonOnLeave).not.toHaveBeenCalled();
			expect(onStepLeave).not.toHaveBeenCalled();
			expect(onEnter).not.toHaveBeenCalled();
			expect(onStepEnter).not.toHaveBeenCalledWith("start", expect.anything());

			if (outcome === "resolves") {
				loader.resolve();
			} else {
				loader.reject();
			}
			await flush();
			expect(loader.load).toHaveBeenCalledTimes(1);
			expect(onEnter).not.toHaveBeenCalled();
			expect(onStepEnter).not.toHaveBeenCalledWith("start", expect.anything());
			expect(onLeave).not.toHaveBeenCalled();
			expect(onError).not.toHaveBeenCalled();
			expect(machine.snapshot.isLoadingStep).toBe(false);
		});
	}

	it("an initial load failure for a step the user already left is not reported", async () => {
		const loader = controlledLoader();
		const onError = vi.fn();
		const { machine } = createMachine(lazyInitialDefinition(loader.load), {
			onError,
		});

		await machine.goTo("end", { skipValidation: true, skipLifecycle: true });
		loader.reject();
		await flush();
		expect(machine.snapshot.currentStepId).toBe("end");
		expect(onError).not.toHaveBeenCalled();
		expect(machine.snapshot.isLoadingStep).toBe(false);
	});

	it("reset() during the constructor's pending initial load enters once and clears isLoadingStep", async () => {
		const onEnter = vi.fn();
		const loader = controlledLoader({ onEnter });
		const { machine } = createMachine(lazyInitialDefinition(loader.load));
		expect(machine.snapshot.isLoadingStep).toBe(true);

		machine.reset();
		loader.resolve();
		await flush();
		expect(onEnter).toHaveBeenCalledTimes(1);
		expect(loader.load).toHaveBeenCalledTimes(1);
		expect(machine.snapshot.isLoadingStep).toBe(false);
	});
});

describe("WIZ-013 lazy steps — goBack and plugin veto", () => {
	const summarySnapshot: WizardSerializedState<Data> = {
		...documentsSnapshot,
		currentStepId: "summary",
		stepStatuses: {
			account: "completed",
			documents: "completed",
			summary: "active",
		},
		visitedSteps: ["account", "documents", "summary"],
		history: ["account", "documents", "summary"],
	};

	it("goBack(1) into an unloaded lazy step loads it and runs its loaded onEnter", async () => {
		const onEnter = vi.fn();
		const loader = controlledLoader({ onEnter });
		const { machine, states } = createMachine(lazyDefinition(loader.load));
		await flush();
		machine.restore(summarySnapshot);
		await flush();
		expect(loader.load).not.toHaveBeenCalled();
		states.length = 0;

		const p = machine.goBack(1);
		await flush();
		expect(machine.snapshot.isLoadingStep).toBe(true);
		expect(machine.snapshot.currentStepId).toBe("summary");

		loader.resolve();
		await p;
		expect(loader.load).toHaveBeenCalledTimes(1);
		expect(onEnter).toHaveBeenCalledTimes(1);
		expect(machine.snapshot.currentStepId).toBe("documents");
		expect(machine.snapshot.isLoadingStep).toBe(false);
	});

	it("goBack(1) out of an unloaded lazy current step loads it to run its onLeave", async () => {
		const onLeave = vi.fn();
		const load = vi.fn(async () => ({ onLeave }));
		const { machine } = createMachine(lazyDefinition(load));
		await machine.goTo("documents", {
			skipValidation: true,
			skipLifecycle: true,
		});
		expect(load).not.toHaveBeenCalled();

		await machine.goBack(1);
		expect(load).toHaveBeenCalledTimes(1);
		expect(onLeave).toHaveBeenCalledTimes(1);
		expect(machine.snapshot.currentStepId).toBe("account");
		expect(machine.snapshot.isLoadingStep).toBe(false);
	});

	it("a beforeTransition veto after a successful target load stays put; the step stays loaded", async () => {
		const onEnter = vi.fn();
		const load = vi.fn(async () => ({ onEnter }));
		let veto = true;
		const plugin: WizardPlugin<Data> = {
			name: "veto",
			beforeTransition: () => (veto ? false : undefined),
		};
		const { machine, states } = createMachine(lazyDefinition(load), {}, [
			plugin,
		]);
		await flush();
		states.length = 0;

		await machine.goNext();
		expect(load).toHaveBeenCalledTimes(1);
		expect(machine.snapshot.currentStepId).toBe("account");
		expect(machine.snapshot.isLoadingStep).toBe(false);
		expect(onEnter).not.toHaveBeenCalled();
		expect(states.at(-1)?.isLoadingStep).toBe(false);

		veto = false;
		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("documents");
		expect(load).toHaveBeenCalledTimes(1);
		expect(onEnter).toHaveBeenCalledTimes(1);
	});
});

describe("WIZ-013 lazy steps — composed hooks stop when superseded", () => {
	function lazyStartDefinition(
		load: StepLoader<Data>,
		start: Partial<WizardStepDefinition<Data>> = {},
	): WizardDefinition<Data> {
		return {
			id: "lazy-start",
			initialStepId: "start",
			steps: {
				start: {
					id: "start",
					load,
					next: { type: "static", to: "end" },
					...start,
				},
				end: { id: "end" },
			},
		};
	}

	for (const op of ["goNext", "submit"] as const) {
		it(`${op}(): reset() during the skeleton onSubmit skips the loaded onSubmit`, async () => {
			const skeleton = parkingHook();
			const loaded = vi.fn();
			const load = vi.fn(async () => ({ onSubmit: loaded }));
			const onSubmit = vi.fn();
			const { machine } = createMachine(
				lazyDefinition(load, { onSubmit: skeleton.fn }),
				{ onSubmit },
			);
			await flush();
			await machine.goNext();
			expect(machine.snapshot.currentStepId).toBe("documents");

			const p = op === "goNext" ? machine.goNext() : machine.submit();
			await flush();
			expect(skeleton.fn).toHaveBeenCalledTimes(1);
			machine.reset();
			skeleton.release();
			await expect(p).resolves.toBe("superseded");
			await flush();

			expect(loaded).not.toHaveBeenCalled();
			expect(onSubmit).not.toHaveBeenCalled();
			expect(machine.snapshot.currentStepId).toBe("account");
		});
	}

	it("reset() during the skeleton onLeave skips the loaded onLeave", async () => {
		const skeleton = parkingHook();
		const loaded = vi.fn();
		const load = vi.fn(async () => ({ onLeave: loaded }));
		const onStepLeave = vi.fn();
		const { machine } = createMachine(
			lazyDefinition(load, { onLeave: skeleton.fn }),
			{ onStepLeave },
		);
		await flush();
		await machine.goNext();

		const p = machine.goNext();
		await flush();
		expect(skeleton.fn).toHaveBeenCalledTimes(1);
		machine.reset();
		skeleton.release();
		await expect(p).resolves.toBe("superseded");
		await flush();

		expect(loaded).not.toHaveBeenCalled();
		expect(onStepLeave).not.toHaveBeenCalledWith(
			"documents",
			expect.anything(),
		);
		expect(machine.snapshot.currentStepId).toBe("account");
	});

	it("reset() during the skeleton onEnter of a navigation skips the loaded onEnter", async () => {
		const skeleton = parkingHook();
		const loaded = vi.fn();
		const load = vi.fn(async () => ({ onEnter: loaded }));
		const onStepEnter = vi.fn();
		const { machine } = createMachine(
			lazyDefinition(load, { onEnter: skeleton.fn }),
			{ onStepEnter },
		);
		await flush();

		const p = machine.goNext();
		await flush();
		expect(skeleton.fn).toHaveBeenCalledTimes(1);
		machine.reset();
		skeleton.release();
		await expect(p).resolves.toBe("superseded");
		await flush();

		expect(loaded).not.toHaveBeenCalled();
		expect(onStepEnter).not.toHaveBeenCalledWith(
			"documents",
			expect.anything(),
		);
	});

	it("reset() during the initial step's skeleton onEnter skips the superseded loaded onEnter", async () => {
		const skeleton = parkingHook();
		const loaded = vi.fn();
		const load = vi.fn(async () => ({ onEnter: loaded }));
		const onStepEnter = vi.fn();
		const { machine } = createMachine(
			lazyStartDefinition(load, { onEnter: skeleton.fn }),
			{ onStepEnter },
		);
		await flush();
		expect(skeleton.fn).toHaveBeenCalledTimes(1);

		machine.reset();
		await flush();
		expect(skeleton.fn).toHaveBeenCalledTimes(2);
		skeleton.release(0);
		await flush();
		expect(loaded).not.toHaveBeenCalled();
		expect(onStepEnter).not.toHaveBeenCalled();

		skeleton.release(1);
		await flush();
		expect(loaded).toHaveBeenCalledTimes(1);
		expect(onStepEnter).toHaveBeenCalledTimes(1);
	});

	it("reset() during a replayed skeleton onEnter skips the superseded loaded onEnter", async () => {
		const skeleton = parkingHook();
		const loaded = vi.fn();
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ onEnter: loaded });
		const onStepEnter = vi.fn();
		const { machine } = createMachine(
			lazyStartDefinition(load, { onEnter: skeleton.fn }),
			{ onStepEnter },
		);
		await flush();
		expect(skeleton.fn).not.toHaveBeenCalled();

		const v = machine.validate();
		await flush();
		expect(skeleton.fn).toHaveBeenCalledTimes(1);
		machine.reset();
		await flush();
		expect(skeleton.fn).toHaveBeenCalledTimes(2);
		skeleton.release(0);
		await v;
		await flush();
		expect(loaded).not.toHaveBeenCalled();
		expect(onStepEnter).not.toHaveBeenCalled();

		skeleton.release(1);
		await flush();
		expect(loaded).toHaveBeenCalledTimes(1);
		expect(onStepEnter).toHaveBeenCalledTimes(1);
	});

	it("an unsuperseded composed hook still runs both parts in order", async () => {
		const order: string[] = [];
		const load = vi.fn(async () => ({
			onSubmit: () => {
				order.push("loaded");
			},
		}));
		const { machine } = createMachine(
			lazyDefinition(load, {
				onSubmit: async () => {
					order.push("skeleton");
				},
			}),
		);
		await flush();
		await machine.goNext();
		await machine.goNext();
		expect(order).toEqual(["skeleton", "loaded"]);
		expect(machine.snapshot.currentStepId).toBe("summary");
	});
});

describe("WIZ-013 lazy steps — operations started during the initial-entry replay run next to it (FINDING-88)", () => {
	/** start (lazy; first load fails, then the implementation loads) -> end */
	function setup(plugins?: WizardPlugin<Data>[]) {
		const onEnter = parkingHook();
		const validate = vi.fn(() => ({ valid: true }));
		const onSubmit = vi.fn();
		const onLeave = vi.fn();
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ onEnter: onEnter.fn, validate, onSubmit, onLeave });
		const onStepEnter = vi.fn();
		const onStepLeave = vi.fn();
		const { machine } = createMachine(
			{
				id: "replay",
				initialStepId: "start",
				steps: {
					start: { id: "start", load, next: { type: "static", to: "end" } },
					end: { id: "end" },
				},
			},
			{ onStepEnter, onStepLeave },
			plugins,
		);
		return {
			machine,
			load,
			onEnter,
			validate,
			onSubmit,
			onLeave,
			onStepEnter,
			onStepLeave,
		};
	}

	it("goNext() started during a validate()-driven replay does not wait for onEnter: it validates, submits, leaves and navigates", async () => {
		const t = setup();
		await flush();

		const v = t.machine.validate();
		await flush();
		expect(t.onEnter.fn).toHaveBeenCalledTimes(1);

		await expect(t.machine.goNext()).resolves.toBe("done");
		expect(t.validate).toHaveBeenCalledTimes(1);
		expect(t.onSubmit).toHaveBeenCalledTimes(1);
		expect(t.onLeave).toHaveBeenCalledTimes(1);
		expect(t.onStepLeave).toHaveBeenCalledWith("start", initialData);
		expect(t.machine.snapshot.currentStepId).toBe("end");

		// The step was left while its replayed entry was pending: the entry
		// is over, as an entry made by the constructor would be. The
		// validation that replayed it answers for the step the wizard is on.
		t.onEnter.release();
		await expect(v).resolves.toMatchObject({ valid: true });
		await flush();

		expect(t.onEnter.fn).toHaveBeenCalledTimes(1);
		expect(t.load).toHaveBeenCalledTimes(2);
		expect(t.validate).toHaveBeenCalledTimes(1);
		expect(t.onStepEnter.mock.calls.map((c) => c[0])).toEqual(["end"]);
	});

	it("goTo(x, { skipValidation }) started during the replay leaves at once and runs the loaded onLeave", async () => {
		const t = setup();
		await flush();

		const v = t.machine.validate();
		await flush();
		await expect(t.machine.goTo("end", { skipValidation: true })).resolves.toBe(
			"done",
		);
		expect(t.onLeave).toHaveBeenCalledTimes(1);
		expect(t.onStepLeave).toHaveBeenCalledWith("start", initialData);
		expect(t.machine.snapshot.currentStepId).toBe("end");

		t.onEnter.release();
		await v;
		await flush();

		expect(t.onEnter.fn).toHaveBeenCalledTimes(1);
		expect(t.onStepEnter.mock.calls.map((c) => c[0])).toEqual(["end"]);
	});

	it("a second validate() during the replay validates at once and does not replay again", async () => {
		const t = setup();
		await flush();

		const v1 = t.machine.validate();
		await flush();
		await expect(t.machine.validate()).resolves.toMatchObject({ valid: true });
		expect(t.validate).toHaveBeenCalledTimes(1);
		expect(t.onStepEnter).not.toHaveBeenCalled();

		t.onEnter.release();
		await expect(v1).resolves.toMatchObject({ valid: true });
		expect(t.onEnter.fn).toHaveBeenCalledTimes(1);
		expect(t.onStepEnter).toHaveBeenCalledTimes(1);
		expect(t.validate).toHaveBeenCalledTimes(2);
		expect(t.onStepEnter.mock.invocationCallOrder[0]).toBeLessThan(
			t.validate.mock.invocationCallOrder[1],
		);
	});

	it("left and come back to while the replayed onEnter is pending: the replay announces nothing more", async () => {
		const t = setup();
		await flush();

		const v = t.machine.validate();
		await flush();
		await t.machine.goTo("end", { skipValidation: true });
		// The return is an entry of its own.
		const back = t.machine.goPrevious();
		await flush();
		expect(t.onEnter.fn).toHaveBeenCalledTimes(2);
		t.onEnter.release(1);
		await expect(back).resolves.toBe("done");
		expect(t.machine.snapshot.currentStepId).toBe("start");
		expect(t.onStepEnter.mock.calls.map((c) => c[0])).toEqual(["end", "start"]);

		t.onEnter.release(0);
		await v;
		await flush();
		expect(t.onStepEnter.mock.calls.map((c) => c[0])).toEqual(["end", "start"]);
	});

	it("a move away that is taken back gives the replayed entry back: it goes on where it was", async () => {
		const onEnter = parkingHook();
		const onStepEnter = vi.fn();
		const onError = vi.fn();
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ onEnter: onEnter.fn });
		const enterEnd = deferred<void>();
		const { machine } = createMachine(
			{
				id: "replay-rollback",
				initialStepId: "start",
				steps: {
					start: { id: "start", load, next: { type: "static", to: "end" } },
					end: { id: "end", onEnter: () => enterEnd.promise },
				},
			},
			{ onStepEnter, onError },
		);
		await flush();
		onError.mockClear();

		const v = machine.validate();
		await flush();
		const move = machine.goNext();
		await flush();
		expect(machine.snapshot.currentStepId).toBe("end");

		// The replayed hook ends while the move can still be taken back:
		// nothing is announced until the move is decided.
		onEnter.release();
		await flush();
		expect(onStepEnter).not.toHaveBeenCalled();

		enterEnd.reject(new Error("end failed to enter"));
		await expect(move).rejects.toThrow("end failed to enter");
		await expect(v).resolves.toMatchObject({ valid: true });
		await flush();

		expect(machine.snapshot.currentStepId).toBe("start");
		expect(onStepEnter.mock.calls.map((c) => c[0])).toEqual(["start"]);
	});

	/** start (lazy, replayed): its validator passes only once `onEnter` has finished. */
	function readyAfterEnter(events: WizardEvents<Data> = {}) {
		const hook = deferred<void>();
		let ready = false;
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({
				onEnter: async () => {
					await hook.promise;
					ready = true;
				},
				validate: () =>
					ready
						? { valid: true }
						: { valid: false, errors: { name: "not loaded" } },
			});
		const { machine } = createMachine(
			{
				id: "replay-verdict",
				initialStepId: "start",
				steps: {
					start: { id: "start", load, next: { type: "static", to: "end" } },
					end: { id: "end" },
				},
			},
			events,
		);
		return { machine, hook };
	}

	it("the validation that replayed the entry writes its verdict, though one that ran during the hook answered first (FINDING-89)", async () => {
		const onValidation = vi.fn();
		const { machine, hook } = readyAfterEnter({ onValidation });
		await flush();

		const starter = machine.validate();
		await flush();
		await expect(machine.validate()).resolves.toMatchObject({ valid: false });
		expect(machine.snapshot.isValid).toBe(false);

		// The starter's validator runs last, after the hook: its verdict is
		// the one the state shows.
		hook.resolve();
		await expect(starter).resolves.toMatchObject({ valid: true });
		expect(machine.snapshot.isValid).toBe(true);
		expect(machine.snapshot.validationErrors).toBeUndefined();
		expect(onValidation.mock.calls.map(([result]) => result.valid)).toEqual([
			false,
			true,
		]);
	});

	it("a goNext() refused during the hook leaves no stale error once the starter has validated (FINDING-89)", async () => {
		const { machine, hook } = readyAfterEnter();
		await flush();

		const starter = machine.validate();
		await flush();
		await expect(machine.goNext()).rejects.toThrow(WizardValidationError);
		expect(machine.getStepStatus("start")).toBe("error");

		hook.resolve();
		await expect(starter).resolves.toMatchObject({ valid: true });
		expect(machine.snapshot.isValid).toBe(true);
		expect(machine.getStepStatus("start")).toBe("active");
		await expect(machine.goNext()).resolves.toBe("done");
	});

	it("the replay does not cut off the original entry while it still asks the guards", async () => {
		const guard = deferred<boolean>();
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ validate: () => ({ valid: true }) });
		const { machine } = createMachine({
			id: "replay-guards",
			initialStepId: "start",
			steps: {
				start: { id: "start", load, next: { type: "static", to: "extra" } },
				extra: {
					id: "extra",
					enabled: () => guard.promise,
					next: { type: "static", to: "end" },
				},
				end: { id: "end" },
			},
		});
		// The load has failed; the original entry is asking the guards.
		await flush();

		await machine.validate();
		guard.resolve(false);
		await flush();

		// The entry that the replay shares its identity with still ends.
		expect(machine.getStepStatus("extra")).toBe("skipped");
		expect(machine.snapshot.isEntering).toBe(false);
	});

	it("a move away that is kept ends the replayed entry: nothing is announced for the step that was left", async () => {
		const onEnter = parkingHook();
		const onStepEnter = vi.fn();
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ onEnter: onEnter.fn });
		const enterEnd = deferred<void>();
		const { machine } = createMachine(
			{
				id: "replay-kept",
				initialStepId: "start",
				steps: {
					start: { id: "start", load, next: { type: "static", to: "end" } },
					end: { id: "end", onEnter: () => enterEnd.promise },
				},
			},
			{ onStepEnter },
		);
		await flush();

		const starter = machine.validate();
		await flush();
		const move = machine.goNext();
		await flush();
		// The replayed hook ends while the move is undecided.
		onEnter.release();
		await flush();
		expect(onStepEnter).not.toHaveBeenCalled();

		enterEnd.resolve();
		await expect(move).resolves.toBe("done");
		await expect(starter).resolves.toMatchObject({ valid: true });
		await flush();

		expect(machine.snapshot.currentStepId).toBe("end");
		expect(onStepEnter.mock.calls.map((c) => c[0])).toEqual(["end"]);
	});

	/** A wizard whose replayed `onEnter` is `hook`; the replay is started by `validate()`. */
	function replayWith(hook: (machine: WizardMachine<Data>) => Promise<void>) {
		const validate = vi.fn(() => ({ valid: true }));
		const onStepEnter = vi.fn();
		let machine!: WizardMachine<Data>;
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ onEnter: () => hook(machine), validate });
		({ machine } = createMachine(
			{
				id: "replay-inside",
				initialStepId: "start",
				steps: {
					start: { id: "start", load, next: { type: "static", to: "end" } },
					end: { id: "end" },
				},
			},
			{ onStepEnter },
		));
		return { machine, validate, onStepEnter };
	}

	it("a replayed onEnter that awaits a validate() it starts at once ends, and so does the operation that replayed it (FINDING-87)", async () => {
		let hookEnded = false;
		const { machine, validate, onStepEnter } = replayWith(async (wizard) => {
			await wizard.validate();
			hookEnded = true;
		});
		await flush();

		let outcome: unknown;
		void machine.goNext().then((result) => {
			outcome = result;
		});
		await flush();
		await flush();

		expect(hookEnded).toBe(true);
		expect(outcome).toBe("done");
		expect(machine.isBusy).toBe(false);
		expect(machine.snapshot.currentStepId).toBe("end");
		expect(onStepEnter.mock.calls.map(([stepId]) => stepId)).toEqual([
			"start",
			"end",
		]);
		// The hook's validation, then the one of the move.
		expect(validate).toHaveBeenCalledTimes(2);
	});

	it("a replayed onEnter that awaits a validate() it starts after its first await ends (FINDING-88)", async () => {
		let hookEnded = false;
		const { machine, validate, onStepEnter } = replayWith(async (wizard) => {
			await Promise.resolve();
			await wizard.validate();
			hookEnded = true;
		});
		await flush();

		let outcome: unknown;
		void machine.goNext().then((result) => {
			outcome = result;
		});
		await flush();
		await flush();

		expect(hookEnded).toBe(true);
		expect(outcome).toBe("done");
		expect(machine.isBusy).toBe(false);
		expect(machine.snapshot.currentStepId).toBe("end");
		expect(onStepEnter.mock.calls.map(([stepId]) => stepId)).toEqual([
			"start",
			"end",
		]);
		expect(validate).toHaveBeenCalledTimes(2);
	});

	it("a replayed onEnter that awaits a goNext() it starts ends: the wizard moves, and the replay announces nothing more (FINDING-88)", async () => {
		let inner: unknown;
		const { machine, validate, onStepEnter } = replayWith(async (wizard) => {
			inner = await wizard.goNext();
		});
		await flush();

		let outer: unknown;
		void machine.validate().then((result) => {
			outer = result;
		});
		await flush();
		await flush();

		expect(inner).toBe("done");
		expect(outer).toMatchObject({ valid: true });
		expect(machine.isBusy).toBe(false);
		expect(machine.snapshot.currentStepId).toBe("end");
		// The step was left by its own hook: its entry is over.
		expect(onStepEnter.mock.calls.map(([stepId]) => stepId)).toEqual(["end"]);
		// The validation of the move; the one that replayed the entry
		// answers for the step the wizard is on by then.
		expect(validate).toHaveBeenCalledTimes(1);
	});

	it("a replayed onEnter that restores the wizard and throws at once: nothing of the replay comes after (FINDING-82)", async () => {
		const onStepEnter = vi.fn();
		const onError = vi.fn();
		const changes: string[] = [];
		let machine!: WizardMachine<Data>;
		let saved: WizardSerializedState<Data> | undefined;
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({
				onEnter: () => {
					if (saved) {
						machine.restore(saved);
					}
					throw new Error("start failed to enter");
				},
			});
		({ machine } = createMachine(
			{
				id: "replay-sync",
				initialStepId: "start",
				steps: {
					start: { id: "start", load, next: { type: "static", to: "end" } },
					end: { id: "end" },
				},
			},
			{
				onStepEnter,
				onError,
				onStateChange: (state) => changes.push(state.currentStepId),
			},
		));
		await flush();
		saved = {
			...machine.serialize(),
			currentStepId: "end",
			history: ["start", "end"],
			visitedSteps: ["start", "end"],
		};
		onError.mockClear();
		changes.length = 0;

		await machine.validate();
		await flush();

		expect(machine.snapshot.currentStepId).toBe("end");
		expect(onError).not.toHaveBeenCalled();
		expect(onStepEnter).not.toHaveBeenCalled();
		expect(changes.filter((step) => step === "end")).toEqual(["end"]);
		expect(changes.at(-1)).toBe("end");
	});

	it("operations of a new generation do not wait for a superseded replay", async () => {
		const t = setup();
		await flush();

		void t.machine.validate();
		await flush();
		expect(t.onEnter.fn).toHaveBeenCalledTimes(1);

		t.machine.reset();
		await flush();
		// reset() re-enters the (now loaded) initial step; release that entry.
		expect(t.onEnter.fn).toHaveBeenCalledTimes(2);
		t.onEnter.release(1);
		await flush();

		// The superseded replay (call 0) is still parked.
		await t.machine.goNext();
		expect(t.machine.snapshot.currentStepId).toBe("end");
		t.onEnter.release(0);
		await flush();
	});
});

describe("WIZ-013 lazy steps — the departing step's definition is read right before onLeave", () => {
	it("a replay completed during beforeTransition: the LOADED onLeave runs together with onStepLeave", async () => {
		const gate = deferred<void>();
		const onEnter = vi.fn();
		const onLeave = vi.fn();
		const skeletonOnLeave = vi.fn();
		const load = vi
			.fn<StepLoader<Data>>()
			.mockRejectedValueOnce(new Error("offline"))
			.mockResolvedValue({ onEnter, onLeave });
		const onStepLeave = vi.fn();
		const afterTransition = vi.fn();
		const { machine } = createMachine(
			{
				id: "reread",
				initialStepId: "start",
				steps: {
					start: {
						id: "start",
						load,
						onLeave: skeletonOnLeave,
						next: { type: "static", to: "end" },
					},
					end: { id: "end" },
				},
			},
			{ onStepLeave },
			[
				{
					name: "gate",
					beforeTransition: () => gate.promise.then(() => true),
					afterTransition,
				},
			],
		);
		await flush();

		const g = machine.goTo("end", { skipValidation: true });
		await flush();
		await machine.validate();
		expect(load).toHaveBeenCalledTimes(2);
		expect(onEnter).toHaveBeenCalledTimes(1);
		expect(onLeave).not.toHaveBeenCalled();

		gate.resolve();
		await expect(g).resolves.toBe("done");

		expect(machine.snapshot.currentStepId).toBe("end");
		expect(skeletonOnLeave).toHaveBeenCalledTimes(1);
		expect(onLeave).toHaveBeenCalledTimes(1);
		expect(onStepLeave).toHaveBeenCalledTimes(1);
		expect(onStepLeave).toHaveBeenCalledWith("start", initialData);
		const order = [
			skeletonOnLeave.mock.invocationCallOrder[0],
			onLeave.mock.invocationCallOrder[0],
			onStepLeave.mock.invocationCallOrder[0],
		];
		expect(order).toEqual([...order].sort((a, b) => a - b));
		expect(afterTransition.mock.calls[0][0]).toMatchObject({
			fromStepId: "start",
			toStepId: "end",
		});
	});
});
