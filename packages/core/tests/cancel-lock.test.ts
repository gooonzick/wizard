import { describe, expect, it, vi } from "vitest";
import { requiredFields } from "../src/machine/validators";
import {
	type WizardEvents,
	WizardMachine,
} from "../src/machine/wizard-machine";
import type { WizardDefinition } from "../src/types/definition";
import { createEventSpies } from "./fixtures";
import { createGatedFlow, tick } from "./operation-fixtures";

/**
 * cancel() owns the wizard while its handlers run (FINDING-23):
 *
 * - navigation and submit() are refused as busy until the cancel has ended;
 * - a second cancel() joins the one that is pending: the handlers run once;
 * - a reset() or a restore() during a pending cancel supersedes it: the
 *   cancel does not reset a second time when its handler answers.
 */

type Draft = { name: string };

interface CancelFlow {
	machine: WizardMachine<Draft>;
	events: Required<WizardEvents<Draft>>;
	/** One entry per call of `definition.onCancel`, to answer it. */
	discards: Array<{ resolve(): void; reject(error: Error): void }>;
	/** Names `definition.onComplete` was called with. */
	created: string[];
	validated: ReturnType<typeof vi.fn>;
}

function createCancelFlow(
	options: { eventOnCancel?: WizardEvents<Draft>["onCancel"] } = {},
): CancelFlow {
	const discards: CancelFlow["discards"] = [];
	const created: string[] = [];
	const validated = vi.fn();
	const required = requiredFields<Draft>("name");
	const definition: WizardDefinition<Draft> = {
		id: "cancel",
		initialStepId: "name",
		steps: {
			name: {
				id: "name",
				next: { type: "static", to: "finish" },
				validate: (data, ctx) => {
					validated();
					return required(data, ctx);
				},
			},
			finish: { id: "finish", previous: { type: "static", to: "name" } },
		},
		onComplete: (data) => {
			created.push(data.name);
		},
		// The server takes a moment to discard the draft.
		onCancel: () =>
			new Promise<void>((resolve, reject) => {
				discards.push({ resolve, reject });
			}),
	};
	const events = createEventSpies<Draft>();
	if (options.eventOnCancel) {
		vi.mocked(events.onCancel).mockImplementation(options.eventOnCancel);
	}
	const machine = new WizardMachine<Draft>(
		definition,
		{},
		{ name: "" },
		events,
	);
	return { machine, events, discards, created, validated };
}

const outcomeOf = (operation: Promise<unknown>): Promise<string> =>
	operation.then(
		() => "resolved",
		(error: Error & { reason?: string }) =>
			`rejected: ${error.reason ?? error.message}`,
	);

describe("cancel() holds the wizard while its handlers run (FINDING-23)", () => {
	it("is busy from the call until the cancel has reset the wizard", async () => {
		const flow = createCancelFlow();
		await tick();
		expect(flow.machine.isBusy).toBe(false);

		const cancelling = flow.machine.cancel();
		expect(flow.machine.isBusy).toBe(true);
		await tick();
		expect(flow.machine.isBusy).toBe(true);

		flow.discards[0].resolve();
		await cancelling;
		expect(flow.machine.isBusy).toBe(false);
		expect(flow.events.onReset).toHaveBeenCalledTimes(1);
	});

	it("refuses navigation and submit() as busy while the cancel is pending", async () => {
		const flow = createCancelFlow();
		await tick();
		flow.machine.updateField("name", "Acme");
		await flow.machine.goNext();
		expect(flow.machine.snapshot.currentStepId).toBe("finish");
		flow.validated.mockClear();
		vi.mocked(flow.events.onError).mockClear();
		vi.mocked(flow.events.onStepLeave).mockClear();

		const cancelling = flow.machine.cancel();
		await tick();

		expect(await outcomeOf(flow.machine.submit())).toBe("rejected: busy");
		expect(await outcomeOf(flow.machine.goNext())).toBe("rejected: busy");
		expect(await outcomeOf(flow.machine.goPrevious())).toBe("rejected: busy");
		expect(await outcomeOf(flow.machine.goBack())).toBe("rejected: busy");
		expect(await outcomeOf(flow.machine.goTo("name"))).toBe("rejected: busy");
		expect(await outcomeOf(flow.machine.goToStep("name"))).toBe(
			"rejected: busy",
		);

		// Refused at the door: no validator, no hook, no completion, and (as for
		// every busy refusal) no report.
		expect(flow.validated).not.toHaveBeenCalled();
		expect(flow.created).toEqual([]);
		expect(flow.events.onComplete).not.toHaveBeenCalled();
		expect(flow.events.onStepLeave).not.toHaveBeenCalled();
		expect(flow.events.onError).not.toHaveBeenCalled();
		expect(flow.machine.snapshot.currentStepId).toBe("finish");
		expect(flow.machine.snapshot.isCompleted).toBe(false);

		flow.discards[0].resolve();
		await cancelling;
		expect(flow.machine.snapshot.currentStepId).toBe("name");
		expect(flow.machine.snapshot.isCompleted).toBe(false);
		expect(flow.created).toEqual([]);

		// The wizard is usable again.
		flow.machine.updateField("name", "Acme");
		await flow.machine.goNext();
		await flow.machine.submit();
		expect(flow.created).toEqual(["Acme"]);
	});

	it("a second cancel() joins the pending one: the handlers run once", async () => {
		const flow = createCancelFlow();
		await tick();
		vi.mocked(flow.events.onStepEnter).mockClear();

		const first = flow.machine.cancel();
		const second = flow.machine.cancel();
		await tick();
		const third = flow.machine.cancel();
		expect(second).toBe(first);
		expect(third).toBe(first);
		expect(flow.discards).toHaveLength(1);

		flow.discards[0].resolve();
		await Promise.all([first, second, third]);
		await tick();
		expect(flow.discards).toHaveLength(1);
		expect(flow.events.onCancel).toHaveBeenCalledTimes(1);
		expect(flow.events.onReset).toHaveBeenCalledTimes(1);
		expect(flow.events.onStepEnter).toHaveBeenCalledTimes(1);

		// A cancel() after the first one has ended is a new cancel.
		const again = flow.machine.cancel();
		expect(again).not.toBe(first);
		await tick();
		expect(flow.discards).toHaveLength(2);
		flow.discards[1].resolve();
		await again;
	});

	it("keeps the lock while events.onCancel is pending, and joins there too", async () => {
		let releaseEvent: (() => void) | undefined;
		const flow = createCancelFlow({
			eventOnCancel: () =>
				new Promise<void>((resolve) => {
					releaseEvent = resolve;
				}),
		});
		await tick();

		const first = flow.machine.cancel();
		await tick();
		flow.discards[0].resolve();
		await tick();
		expect(flow.events.onCancel).toHaveBeenCalledTimes(1);
		expect(flow.machine.isBusy).toBe(true);
		expect(flow.machine.cancel()).toBe(first);
		expect(await outcomeOf(flow.machine.goNext())).toBe("rejected: busy");
		expect(flow.events.onReset).not.toHaveBeenCalled();

		releaseEvent?.();
		await first;
		expect(flow.discards).toHaveLength(1);
		expect(flow.events.onCancel).toHaveBeenCalledTimes(1);
		expect(flow.events.onReset).toHaveBeenCalledTimes(1);
		expect(flow.machine.isBusy).toBe(false);
	});

	it("a joined cancel() rejects with the first one when the handler fails, and the wizard is reset once", async () => {
		const flow = createCancelFlow();
		await tick();
		flow.machine.updateField("name", "Acme");

		const first = outcomeOf(flow.machine.cancel());
		const second = outcomeOf(flow.machine.cancel());
		await tick();
		flow.discards[0].reject(new Error("the draft could not be discarded"));

		expect(await first).toBe("rejected: the draft could not be discarded");
		expect(await second).toBe("rejected: the draft could not be discarded");
		expect(flow.events.onError).toHaveBeenCalledTimes(1);
		expect(flow.events.onReset).toHaveBeenCalledTimes(1);
		// events.onCancel is not fired when definition.onCancel failed.
		expect(flow.events.onCancel).not.toHaveBeenCalled();
		expect(flow.machine.snapshot.data).toEqual({ name: "" });
		expect(flow.machine.isBusy).toBe(false);
	});

	it("what is typed during a pending cancel is discarded with the rest when it ends", async () => {
		const flow = createCancelFlow();
		await tick();
		const cancelling = flow.machine.cancel();
		await tick();
		flow.machine.updateField("name", "typed while cancelling");
		expect(flow.machine.snapshot.data.name).toBe("typed while cancelling");

		flow.discards[0].resolve();
		await cancelling;
		expect(flow.machine.snapshot.data).toEqual({ name: "" });
	});

	it("validate() is not locked out by a pending cancel, and its result goes with the reset", async () => {
		const flow = createCancelFlow();
		await tick();
		const cancelling = flow.machine.cancel();
		await tick();

		const result = await flow.machine.validate();
		expect(result.valid).toBe(false);
		expect(flow.machine.snapshot.isValid).toBe(false);

		flow.discards[0].resolve();
		await cancelling;
		expect(flow.machine.snapshot.isValid).toBe(true);
		expect(flow.machine.snapshot.validationErrors).toBeUndefined();
	});

	it("supersedes a navigation in flight and takes the lock over from it", async () => {
		let releaseDiscard: (() => void) | undefined;
		const flow = createGatedFlow("onLeave", {
			onCancel: () =>
				new Promise<void>((resolve) => {
					releaseDiscard = resolve;
				}),
		});
		await tick();
		const held = flow.hold();
		const moving = outcomeOf(flow.machine.goNext());
		await tick();
		expect(flow.machine.isBusy).toBe(true);

		const cancelling = flow.machine.cancel();
		flow.pass();
		await tick();
		expect(flow.machine.isBusy).toBe(true);

		// The abandoned navigation returns while the cancel is pending: the lock
		// is the cancel's now and stays.
		held.release();
		expect(await moving).toBe("resolved");
		await tick();
		expect(flow.machine.isBusy).toBe(true);
		expect(flow.machine.snapshot.currentStepId).toBe("a");
		expect(await outcomeOf(flow.machine.goNext())).toBe("rejected: busy");
		expect(flow.events.onStepLeave).not.toHaveBeenCalled();

		releaseDiscard?.();
		await cancelling;
		expect(flow.machine.isBusy).toBe(false);
		await flow.machine.goNext();
		expect(flow.machine.snapshot.currentStepId).toBe("b");
	});

	it("cancels a completed wizard, as before", async () => {
		const flow = createCancelFlow();
		await tick();
		flow.machine.updateField("name", "Acme");
		await flow.machine.goNext();
		await flow.machine.submit();
		expect(flow.machine.snapshot.isCompleted).toBe(true);

		const cancelling = flow.machine.cancel();
		await tick();
		flow.discards[0].resolve();
		await cancelling;
		expect(flow.machine.snapshot.isCompleted).toBe(false);
		expect(flow.machine.snapshot.currentStepId).toBe("name");
	});

	it("without handlers resets in the same task and never looks busy afterwards", () => {
		const onReset = vi.fn();
		const machine = new WizardMachine<Draft>(
			{
				id: "no-handlers",
				initialStepId: "name",
				steps: { name: { id: "name" } },
			},
			{},
			{ name: "" },
			{ onReset },
		);
		machine.updateField("name", "typed");
		void machine.cancel();
		expect(machine.snapshot.data).toEqual({ name: "" });
		expect(machine.isBusy).toBe(false);
		expect(onReset).toHaveBeenCalledTimes(1);
	});
});

describe("a reset() or a restore() during a pending cancel supersedes it (FINDING-23)", () => {
	it("reset(): what is typed afterwards survives the end of the cancel", async () => {
		const flow = createCancelFlow();
		await tick();
		const cancelling = outcomeOf(flow.machine.cancel());
		await tick();

		flow.machine.reset();
		expect(flow.machine.isBusy).toBe(false);
		expect(flow.events.onReset).toHaveBeenCalledTimes(1);
		flow.machine.updateField("name", "Typed after the reset");
		await flow.machine.goNext();
		expect(flow.machine.snapshot.currentStepId).toBe("finish");
		await tick();
		vi.mocked(flow.events.onStateChange).mockClear();
		vi.mocked(flow.events.onStepEnter).mockClear();

		flow.discards[0].resolve();
		expect(await cancelling).toBe("resolved");
		await tick();

		expect(flow.machine.snapshot.data).toEqual({
			name: "Typed after the reset",
		});
		expect(flow.machine.snapshot.currentStepId).toBe("finish");
		// The cancel that was superseded does nothing more: no second reset, no
		// events.onCancel, no state change.
		expect(flow.events.onReset).toHaveBeenCalledTimes(1);
		expect(flow.events.onCancel).not.toHaveBeenCalled();
		expect(flow.events.onStateChange).not.toHaveBeenCalled();
		expect(flow.events.onStepEnter).not.toHaveBeenCalled();
		expect(flow.machine.isBusy).toBe(false);
	});

	it("reset(): a cancel handler that fails late reaches nobody", async () => {
		const flow = createCancelFlow();
		await tick();
		const cancelling = outcomeOf(flow.machine.cancel());
		await tick();
		flow.machine.reset();
		flow.machine.updateField("name", "new session");

		flow.discards[0].reject(new Error("401: the session has expired"));
		expect(await cancelling).toBe("resolved");
		await tick();
		expect(flow.events.onError).not.toHaveBeenCalled();
		expect(flow.events.onReset).toHaveBeenCalledTimes(1);
		expect(flow.machine.snapshot.data).toEqual({ name: "new session" });
	});

	it("restore(): the restored session survives the end of the cancel", async () => {
		const flow = createCancelFlow();
		await tick();
		flow.machine.updateField("name", "Acme");
		await flow.machine.goNext();
		const saved = flow.machine.serialize();

		const cancelling = outcomeOf(flow.machine.cancel());
		await tick();
		flow.machine.restore(saved);
		expect(flow.machine.isBusy).toBe(false);
		await tick();

		flow.discards[0].resolve();
		expect(await cancelling).toBe("resolved");
		await tick();
		expect(flow.machine.snapshot.currentStepId).toBe("finish");
		expect(flow.machine.snapshot.data).toEqual({ name: "Acme" });
		expect(flow.events.onReset).not.toHaveBeenCalled();
		expect(flow.events.onCancel).not.toHaveBeenCalled();

		await flow.machine.submit();
		expect(flow.created).toEqual(["Acme"]);
	});

	it("a superseded cancel does not release the lock of a navigation of the new session", async () => {
		let releaseDiscard: (() => void) | undefined;
		const flow = createGatedFlow("validate", {
			onCancel: () =>
				new Promise<void>((resolve) => {
					releaseDiscard = resolve;
				}),
		});
		await tick();
		const cancelling = outcomeOf(flow.machine.cancel());
		await tick();
		flow.machine.reset();

		const held = flow.hold();
		const moving = outcomeOf(flow.machine.goNext());
		await tick();
		expect(flow.machine.isBusy).toBe(true);

		releaseDiscard?.();
		expect(await cancelling).toBe("resolved");
		await tick();
		expect(flow.machine.isBusy).toBe(true);
		expect(await outcomeOf(flow.machine.goNext())).toBe("rejected: busy");

		held.release();
		expect(await moving).toBe("resolved");
		expect(flow.machine.snapshot.currentStepId).toBe("b");
	});

	it("a cancel() after the reset is a new cancel and runs the handler again", async () => {
		const flow = createCancelFlow();
		await tick();
		const first = flow.machine.cancel();
		await tick();
		flow.machine.reset();

		const second = flow.machine.cancel();
		expect(second).not.toBe(first);
		await tick();
		expect(flow.discards).toHaveLength(2);
		expect(flow.machine.isBusy).toBe(true);

		// The first handler answers: its cancel was superseded and must not end
		// the second one.
		flow.discards[0].resolve();
		await first;
		await tick();
		expect(flow.machine.isBusy).toBe(true);
		expect(flow.events.onCancel).not.toHaveBeenCalled();

		flow.discards[1].resolve();
		await second;
		expect(flow.machine.isBusy).toBe(false);
		expect(flow.events.onCancel).toHaveBeenCalledTimes(1);
	});
});
