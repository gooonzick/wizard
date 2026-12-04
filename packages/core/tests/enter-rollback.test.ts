import { describe, expect, it, vi } from "vitest";
import { WizardMachine } from "../src/machine/wizard-machine";
import type { WizardPlugin } from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";
import type { WizardStepDefinition } from "../src/types/step";
import { createEventSpies } from "./fixtures";
import { tick } from "./operation-fixtures";

/**
 * Decision 2 (FINDING-21): a move whose target fails in its `onEnter` is
 * taken back. The wizard stays on the step it left, with its status, history,
 * visited list and validation state of before the attempt; the navigation is
 * refused (it rejects, a binding resolves `false`) and the same call retries.
 * What the source side ran (validator, `onSubmit`, `beforeTransition`,
 * `onLeave`, `onStepLeave`) has run and runs again on the retry.
 */

type Data = { name: string; note?: string };

interface Booking {
	machine: WizardMachine<Data>;
	events: ReturnType<typeof createEventSpies<Data>>;
	calls: string[];
	/** The next `onEnter` of `slot` fails (once). */
	failNextEntry(error?: Error): void;
	/** The next `onEnter` of `slot` waits until the returned function is called. */
	holdNextEntry(): (error?: Error) => void;
	plugin: Required<Pick<WizardPlugin<Data>, "beforeTransition">> &
		WizardPlugin<Data>;
}

function booking(
	options: {
		lazySlot?: boolean;
		onEnterOfSlot?: (machine: WizardMachine<Data>) => void;
	} = {},
): Booking {
	const calls: string[] = [];
	let failure: Error | undefined;
	let gate: Promise<void> | undefined;
	let machineRef: WizardMachine<Data> | undefined;

	const slotOnEnter = async () => {
		calls.push("onEnter:slot");
		options.onEnterOfSlot?.(machineRef as WizardMachine<Data>);
		if (gate) {
			const waiting = gate;
			gate = undefined;
			await waiting;
		}
		if (failure) {
			const error = failure;
			failure = undefined;
			throw error;
		}
	};
	const slot: WizardStepDefinition<Data> = {
		id: "slot",
		next: { type: "static", to: "contact" },
		previous: { type: "static", to: "date" },
		onLeave: () => void calls.push("onLeave:slot"),
	};
	if (options.lazySlot) {
		slot.load = async () => ({ onEnter: slotOnEnter });
	} else {
		slot.onEnter = slotOnEnter;
	}
	const definition: WizardDefinition<Data> = {
		id: "booking",
		initialStepId: "date",
		steps: {
			date: {
				id: "date",
				next: { type: "static", to: "slot" },
				validate: () => {
					calls.push("validate:date");
					return { valid: true };
				},
				onSubmit: () => void calls.push("onSubmit:date"),
				onLeave: () => void calls.push("onLeave:date"),
			},
			slot,
			contact: {
				id: "contact",
				previous: { type: "static", to: "slot" },
				onEnter: () => void calls.push("onEnter:contact"),
				onLeave: () => void calls.push("onLeave:contact"),
			},
		},
	};
	const plugin = {
		name: "witness",
		beforeTransition: vi.fn(
			(event: { fromStepId: string; toStepId: string }) => {
				calls.push(`beforeTransition:${event.fromStepId}->${event.toStepId}`);
				return undefined;
			},
		),
		afterTransition: vi.fn(),
		onError: vi.fn(),
	};
	const events = createEventSpies<Data>();
	const machine = new WizardMachine<Data>(
		definition,
		{},
		{ name: "Ada" },
		events,
		[plugin as unknown as WizardPlugin<Data>],
	);
	machineRef = machine;
	return {
		machine,
		events,
		calls,
		plugin: plugin as unknown as Booking["plugin"],
		failNextEntry(error = new Error("The free times could not be loaded")) {
			failure = error;
		},
		holdNextEntry() {
			let open!: () => void;
			gate = new Promise<void>((resolve) => {
				open = resolve;
			});
			return (error?: Error) => {
				failure = error;
				open();
			};
		},
	};
}

describe("FINDING-21: a target whose onEnter fails", () => {
	it("goNext(): the move is taken back, refused, reported once, and the same click retries", async () => {
		const b = booking();
		await tick();
		const before = b.machine.snapshot;
		b.calls.length = 0;
		for (const spy of Object.values(b.events)) {
			vi.mocked(spy).mockClear();
		}

		b.failNextEntry();
		await expect(b.machine.goNext()).rejects.toThrow(
			"The free times could not be loaded",
		);

		expect(b.machine.snapshot.currentStepId).toBe("date");
		expect(b.machine.snapshot.stepStatuses).toEqual(before.stepStatuses);
		expect(b.machine.snapshot.isValid).toBe(before.isValid);
		expect(b.machine.snapshot.validationErrors).toBe(before.validationErrors);
		expect(b.machine.snapshot.canGoBack).toBe(false);
		expect(b.machine.history).toEqual(["date"]);
		expect(b.machine.visited).toEqual(["date"]);
		// The verdict of the validator, then the move taken back: no state
		// change ever showed the target.
		expect(
			vi
				.mocked(b.events.onStateChange)
				.mock.calls.map(([state]) => state.currentStepId),
		).toEqual(["date", "date"]);
		// The error is reported once, with the step the wizard is on.
		expect(b.events.onError).toHaveBeenCalledTimes(1);
		expect(b.plugin.onError).toHaveBeenCalledTimes(1);
		expect(
			(b.plugin.onError as ReturnType<typeof vi.fn>).mock.calls[0][1],
		).toMatchObject({ phase: "transition", stepId: "date" });
		// The source side ran; the target was not entered.
		expect(b.calls).toEqual([
			"validate:date",
			"onSubmit:date",
			"beforeTransition:date->slot",
			"onLeave:date",
			"onEnter:slot",
		]);
		expect(b.events.onStepLeave).toHaveBeenCalledTimes(1);
		expect(b.events.onStepEnter).not.toHaveBeenCalled();
		expect(b.plugin.afterTransition).not.toHaveBeenCalled();

		// The retry is the same click, and a real move: it runs the source side
		// again and enters the target; it does not complete from a half-entered
		// step.
		b.calls.length = 0;
		expect(await b.machine.goNext()).toBe("done");
		expect(b.calls).toEqual([
			"validate:date",
			"onSubmit:date",
			"beforeTransition:date->slot",
			"onLeave:date",
			"onEnter:slot",
		]);
		expect(b.machine.snapshot.currentStepId).toBe("slot");
		expect(b.machine.snapshot.stepStatuses).toMatchObject({
			date: "completed",
			slot: "active",
		});
		expect(b.machine.history).toEqual(["date", "slot"]);
		expect(b.events.onStepLeave).toHaveBeenCalledTimes(2);
		expect(b.events.onStepEnter).toHaveBeenCalledWith(
			"slot",
			expect.anything(),
		);
		expect(b.machine.snapshot.isCompleted).toBe(false);
	});

	it("goPrevious(): the history it popped is put back", async () => {
		const b = booking();
		await tick();
		await b.machine.goNext();
		await b.machine.goNext();
		expect(b.machine.history).toEqual(["date", "slot", "contact"]);
		const statuses = b.machine.snapshot.stepStatuses;

		b.failNextEntry();
		await expect(b.machine.goPrevious()).rejects.toThrow();
		expect(b.machine.snapshot.currentStepId).toBe("contact");
		expect(b.machine.history).toEqual(["date", "slot", "contact"]);
		expect(b.machine.snapshot.stepStatuses).toEqual(statuses);
		expect(b.machine.snapshot.canGoBack).toBe(true);
		// The target had been visited before: it stays visited.
		expect(b.machine.visited).toEqual(["date", "slot", "contact"]);

		expect(await b.machine.goPrevious()).toBe("done");
		expect(b.machine.snapshot.currentStepId).toBe("slot");
		expect(b.machine.history).toEqual(["date", "slot"]);
	});

	it("goTo() and goBack(): taken back the same way; goTo() with skipLifecycle enters nothing", async () => {
		const b = booking();
		await tick();
		await b.machine.goNext();
		await b.machine.goNext();

		b.failNextEntry();
		await expect(b.machine.goTo("slot")).rejects.toThrow();
		expect(b.machine.snapshot.currentStepId).toBe("contact");
		expect(b.machine.history).toEqual(["date", "slot", "contact"]);

		b.failNextEntry();
		await expect(b.machine.goBack(1)).rejects.toThrow();
		expect(b.machine.snapshot.currentStepId).toBe("contact");
		expect(b.machine.history).toEqual(["date", "slot", "contact"]);

		// The failure is still armed: skipLifecycle does not run onEnter.
		expect(
			await b.machine.goTo("slot", {
				skipLifecycle: true,
				skipValidation: true,
			}),
		).toBe("done");
		expect(b.machine.snapshot.currentStepId).toBe("slot");
	});

	it("a lazy target that loads and then fails to enter", async () => {
		const b = booking({ lazySlot: true });
		await tick();
		b.failNextEntry();
		await expect(b.machine.goNext()).rejects.toThrow();
		expect(b.machine.snapshot.currentStepId).toBe("date");
		expect(b.machine.history).toEqual(["date"]);
		expect(b.machine.snapshot.isLoadingStep).toBe(false);

		expect(await b.machine.goNext()).toBe("done");
		expect(b.machine.snapshot.currentStepId).toBe("slot");
	});

	it("data typed during the failed onEnter stays, and the failure is still a refusal", async () => {
		const b = booking();
		await tick();
		const fail = b.holdNextEntry();
		const moving = b.machine.goNext();
		await tick();
		expect(b.machine.snapshot.currentStepId).toBe("slot");
		b.machine.updateField("note", "typed while the times load");
		fail(new Error("times down"));

		await expect(moving).rejects.toThrow("times down");
		expect(b.machine.snapshot.currentStepId).toBe("date");
		expect(b.machine.snapshot.data.note).toBe("typed while the times load");
		expect(b.events.onError).toHaveBeenCalledTimes(1);
	});

	it("an onEnter that writes data before it fails: the write stays, the move does not", async () => {
		const b = booking({
			onEnterOfSlot: (machine) => machine.updateField("note", "half loaded"),
		});
		await tick();
		b.failNextEntry();
		await expect(b.machine.goNext()).rejects.toThrow();
		expect(b.machine.snapshot.currentStepId).toBe("date");
		expect(b.machine.snapshot.data.note).toBe("half loaded");
		// The last announcement shows where the wizard is.
		expect(
			vi.mocked(b.events.onStateChange).mock.calls.at(-1)?.[0].currentStepId,
		).toBe("date");
	});

	it("a validate() of the target during its onEnter cannot write onto the step the wizard is back on", async () => {
		let answer!: (verdict: {
			valid: boolean;
			errors?: Record<string, string>;
		}) => void;
		const b = booking();
		const slot = (
			b.machine as unknown as {
				definition: WizardDefinition<Data>;
			}
		).definition.steps.slot;
		slot.validate = () =>
			new Promise((resolve) => {
				answer = resolve;
			});
		await tick();

		const fail = b.holdNextEntry();
		const moving = b.machine.goNext();
		await tick();
		const checking = b.machine.validate();
		fail(new Error("times down"));
		await expect(moving).rejects.toThrow();
		answer({ valid: false, errors: { slot: "required" } });
		await checking;

		expect(b.machine.snapshot.currentStepId).toBe("date");
		expect(b.machine.snapshot.isValid).toBe(true);
		expect(b.machine.snapshot.validationErrors).toBeUndefined();
		expect(b.machine.snapshot.stepStatuses.date).toBe("active");
	});

	it('an "error" mark of validateAll() on the source comes back with the move', async () => {
		const b = booking();
		const date = (
			b.machine as unknown as {
				definition: WizardDefinition<Data>;
			}
		).definition.steps.date;
		await tick();
		date.validate = (data) =>
			data.name
				? { valid: true }
				: { valid: false, errors: { name: "required" } };
		b.machine.updateField("name", "");
		await b.machine.validateAll({ updateStatuses: true });
		expect(b.machine.snapshot.stepStatuses.date).toBe("error");
		// A jump that validates nothing leaves the mark alone; the failed entry
		// gives it back as validateAll's own, so a passing run takes it off.
		b.machine.updateField("name", "Ada");
		b.failNextEntry();
		await expect(
			b.machine.goTo("slot", { skipValidation: true }),
		).rejects.toThrow();
		expect(b.machine.snapshot.currentStepId).toBe("date");
		expect(b.machine.snapshot.stepStatuses.date).toBe("error");
		await b.machine.validateAll({ updateStatuses: true });
		expect(b.machine.snapshot.stepStatuses.date).toBe("active");
	});
});

describe("FINDING-21: a session that ends during the failing onEnter keeps what it made", () => {
	for (const ending of ["reset", "cancel", "restore", "destroy"] as const) {
		it(`${ending}() during the onEnter, which then fails: superseded, nothing taken back, nothing reported`, async () => {
			const b = booking();
			await tick();
			const saved = b.machine.serialize();
			const fail = b.holdNextEntry();
			const moving = b.machine.goNext();
			await tick();
			if (ending === "reset") {
				b.machine.reset({ name: "Grace" });
			} else if (ending === "cancel") {
				await b.machine.cancel();
			} else if (ending === "restore") {
				b.machine.restore({ ...saved, data: { name: "Restored" } });
			} else {
				await b.machine.destroy();
			}
			// What the ending does on its own has settled: a reset or a cancel
			// enters the first step again. (A restore validates nothing any more,
			// FINDING-27: it has nothing to settle.)
			await tick();
			const state = b.machine.snapshot;
			const history = b.machine.history;
			vi.mocked(b.events.onStateChange).mockClear();
			fail(new Error("expired session"));

			expect(await moving).toBe("superseded");
			expect(b.machine.snapshot).toEqual(state);
			expect(b.machine.history).toEqual(history);
			expect(b.events.onStateChange).not.toHaveBeenCalled();
			expect(b.events.onError).not.toHaveBeenCalled();
			expect(b.plugin.onError).not.toHaveBeenCalled();
		});
	}
});
