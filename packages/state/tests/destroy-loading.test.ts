import type { WizardDefinition, WizardStepDefinition } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { createWizardActions } from "../src/actions";
import type { LoadingState } from "../src/types";
import { createMachineAndManager } from "../src/wiring";

/**
 * FINDING-74 (review round 3, F1): destroying a wizard while it is busy
 * leaves no loading flag on. `destroy()` retires every loading reference and
 * publishes one all-idle loading snapshot to the subscribers it still has,
 * before it drops them; a fresh read afterwards is all-idle too, and the
 * late end of the operation that was in flight turns nothing back on.
 */

type Data = { name: string };

const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

const IDLE: LoadingState = {
	isValidating: false,
	isSubmitting: false,
	isNavigating: false,
	isLoadingStep: false,
	isEntering: false,
};

interface Gate {
	promise: Promise<void>;
	open(): void;
}

function gate(): Gate {
	let open!: () => void;
	const promise = new Promise<void>((resolve) => {
		open = resolve;
	});
	return { promise, open };
}

function setup(options: { enterFirst?: boolean; lazySecond?: boolean } = {}) {
	const validation = gate();
	const enterFirst = gate();
	const cancel = gate();
	const load = gate();
	let holdValidation = false;
	const second: WizardStepDefinition<Data> = options.lazySecond
		? {
				id: "second",
				load: async () => {
					await load.promise;
					return {};
				},
			}
		: { id: "second" };
	const definition: WizardDefinition<Data> = {
		id: "destroy-loading",
		initialStepId: "first",
		steps: {
			first: {
				id: "first",
				next: { type: "static", to: "second" },
				onEnter: options.enterFirst ? () => enterFirst.promise : undefined,
				validate: async () => {
					if (holdValidation) {
						await validation.promise;
					}
					return { valid: true };
				},
			},
			second,
		},
		onCancel: () => cancel.promise,
	};
	const { machine, manager } = createMachineAndManager<Data>({
		definition,
		context: {},
		initialData: { name: "" },
		getCallbacks: () => ({ onError: () => undefined }),
	});
	const actions = createWizardActions(manager, () => undefined);
	const seen: LoadingState[] = [];
	manager.subscribe(() => {
		seen.push(manager.getLoadingSnapshot());
	}, "loading");
	return {
		machine,
		manager,
		actions,
		seen,
		validation,
		enterFirst,
		cancel,
		load,
		hold: () => {
			holdValidation = true;
		},
	};
}

describe("destroy() while busy leaves every loading flag off (FINDING-74)", () => {
	it("a navigation in flight: one all-idle snapshot to the subscribers, and a fresh read is idle", async () => {
		const { manager, actions, seen, validation, hold } = setup();
		hold();
		const move = actions.goNext();
		await tick();
		expect(manager.getLoadingSnapshot().isNavigating).toBe(true);
		const before = seen.length;

		void manager.destroy();

		expect(seen.slice(before)).toEqual([IDLE]);
		expect(manager.getLoadingSnapshot()).toEqual(IDLE);

		validation.open();
		await expect(move).resolves.toBe(false);
		await tick();
		expect(manager.getLoadingSnapshot()).toEqual(IDLE);
		expect(seen.slice(before)).toEqual([IDLE]);
	});

	it("a validation in flight", async () => {
		const { manager, actions, seen, validation, hold } = setup();
		hold();
		const check = actions.validate();
		await tick();
		expect(manager.getLoadingSnapshot().isValidating).toBe(true);
		const before = seen.length;

		void manager.destroy();
		expect(seen.slice(before)).toEqual([IDLE]);

		validation.open();
		await check;
		await tick();
		expect(manager.getLoadingSnapshot()).toEqual(IDLE);
	});

	it("a submit in flight", async () => {
		const { manager, actions, seen, validation, hold } = setup();
		hold();
		const submit = actions.submit();
		await tick();
		expect(manager.getLoadingSnapshot().isSubmitting).toBe(true);
		const before = seen.length;

		void manager.destroy();
		expect(seen.slice(before)).toEqual([IDLE]);

		validation.open();
		await expect(submit).resolves.toBe(false);
		await tick();
		expect(manager.getLoadingSnapshot()).toEqual(IDLE);
	});

	it("a cancel in flight", async () => {
		const { manager, actions, seen, cancel } = setup();
		const cancelling = actions.cancel().catch(() => undefined);
		await tick();
		expect(manager.getLoadingSnapshot().isNavigating).toBe(true);
		const before = seen.length;

		void manager.destroy();
		expect(seen.slice(before)).toEqual([IDLE]);

		cancel.open();
		await cancelling;
		await tick();
		expect(manager.getLoadingSnapshot()).toEqual(IDLE);
		expect(seen.slice(before)).toEqual([IDLE]);
	});

	it("the entry of the first step pending", async () => {
		const { manager, seen, enterFirst } = setup({ enterFirst: true });
		expect(manager.getLoadingSnapshot().isEntering).toBe(true);
		const before = seen.length;

		void manager.destroy();
		expect(seen.slice(before)).toEqual([IDLE]);
		expect(manager.getLoadingSnapshot()).toEqual(IDLE);

		enterFirst.open();
		await tick();
		expect(manager.getLoadingSnapshot()).toEqual(IDLE);
	});

	it("a lazy step loading", async () => {
		const { manager, actions, seen, load } = setup({ lazySecond: true });
		const move = actions.goNext();
		await tick();
		expect(manager.getLoadingSnapshot().isLoadingStep).toBe(true);
		const before = seen.length;

		void manager.destroy();
		expect(seen.slice(before)).toEqual([IDLE]);

		load.open();
		await expect(move).resolves.toBe(false);
		await tick();
		expect(manager.getLoadingSnapshot()).toEqual(IDLE);
	});

	it("a subscriber that starts an action from the terminal snapshot turns nothing on", async () => {
		const { manager, actions, validation, hold } = setup();
		hold();
		void actions.goNext();
		await tick();
		const started: Array<Promise<boolean>> = [];
		manager.subscribe(() => {
			if (started.length === 0) {
				started.push(actions.goNext(), actions.submit());
				void actions.validate();
			}
		}, "loading");

		void manager.destroy();

		expect(started).toHaveLength(2);
		expect(manager.getLoadingSnapshot()).toEqual(IDLE);
		validation.open();
		await expect(Promise.all(started)).resolves.toEqual([false, false]);
		await tick();
		expect(manager.getLoadingSnapshot()).toEqual(IDLE);
	});

	it("an idle wizard: destroy() announces nothing", async () => {
		const { manager, seen } = setup();
		await tick();
		const before = seen.length;
		await manager.destroy();
		expect(seen.length).toBe(before);
		expect(manager.getLoadingSnapshot()).toEqual(IDLE);
	});
});
