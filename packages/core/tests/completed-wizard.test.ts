import { describe, expect, it, vi } from "vitest";
import { WizardNavigationError } from "../src/errors";
import { WizardMachine } from "../src/machine/wizard-machine";
import type { WizardDefinition } from "../src/types/definition";
import { createEventSpies } from "./fixtures";
import { tick } from "./operation-fixtures";

/**
 * Decision 1 (FINDING-17): Back on a completed wizard is refused like every
 * other move ("Wizard is already completed"), and the machine says so in
 * `snapshot.canGoBack`.
 */

type Data = { name: string };

function finished() {
	const hooks: string[] = [];
	const guard = vi.fn(() => true);
	const definition: WizardDefinition<Data> = {
		id: "finished",
		initialStepId: "a",
		steps: {
			a: {
				id: "a",
				next: { type: "static", to: "b" },
				onEnter: () => void hooks.push("onEnter:a"),
			},
			b: {
				id: "b",
				next: { type: "static", to: "c" },
				previous: { type: "static", to: "a" },
				enabled: guard,
				onEnter: () => void hooks.push("onEnter:b"),
			},
			c: {
				id: "c",
				previous: { type: "static", to: "b" },
				onLeave: () => void hooks.push("onLeave:c"),
			},
		},
	};
	const events = createEventSpies<Data>();
	const machine = new WizardMachine<Data>(
		definition,
		{},
		{ name: "Ada" },
		events,
		[{ name: "witness", beforeTransition: vi.fn(() => undefined) }],
	);
	return { machine, events, hooks, guard };
}

async function complete(machine: WizardMachine<Data>): Promise<void> {
	await tick();
	await machine.goNext();
	await machine.goNext();
	expect(await machine.submit()).toBe("done");
	expect(machine.snapshot.isCompleted).toBe(true);
}

describe("FINDING-17: Back on a completed wizard", () => {
	it("goPrevious() and goBack() are refused like goNext(), goTo() and submit()", async () => {
		const { machine, events, hooks, guard } = finished();
		await complete(machine);
		hooks.length = 0;
		guard.mockClear();
		for (const spy of Object.values(events)) {
			vi.mocked(spy).mockClear();
		}

		for (const move of [
			() => machine.goPrevious(),
			() => machine.goBack(1),
			() => machine.goBack(2),
			() => machine.goNext(),
			() => machine.goTo("a", { skipValidation: true }),
			() => machine.submit(),
		]) {
			const refusal = await move().then(
				() => undefined,
				(error: unknown) => error,
			);
			expect(refusal).toBeInstanceOf(WizardNavigationError);
			expect((refusal as Error).message).toBe("Wizard is already completed");
		}

		expect(machine.snapshot.currentStepId).toBe("c");
		expect(machine.snapshot.isCompleted).toBe(true);
		expect(machine.history).toEqual(["a", "b", "c"]);
		// Nothing of the application ran: no hook, no guard, no step event.
		expect(hooks).toEqual([]);
		expect(guard).not.toHaveBeenCalled();
		expect(events.onStepLeave).not.toHaveBeenCalled();
		expect(events.onStepEnter).not.toHaveBeenCalled();
		expect(events.onStateChange).not.toHaveBeenCalled();
		// Each refusal is reported, like that of the other moves.
		expect(events.onError).toHaveBeenCalledTimes(6);
	});

	it("snapshot.canGoBack is false on a completed wizard, also after a restore of one", async () => {
		const { machine } = finished();
		await tick();
		await machine.goNext();
		await machine.goNext();
		expect(machine.snapshot.canGoBack).toBe(true);
		await machine.submit();
		expect(machine.snapshot.canGoBack).toBe(false);

		const saved = machine.serialize();
		const other = finished().machine;
		await tick();
		other.restore(saved);
		expect(other.snapshot.isCompleted).toBe(true);
		expect(other.snapshot.canGoBack).toBe(false);
		await expect(other.goPrevious()).rejects.toThrow(
			"Wizard is already completed",
		);
	});

	it("reset() starts it again, and Back works there", async () => {
		const { machine } = finished();
		await complete(machine);
		machine.reset();
		await tick();
		expect(machine.snapshot.isCompleted).toBe(false);
		await machine.goNext();
		expect(machine.snapshot.canGoBack).toBe(true);
		expect(await machine.goPrevious()).toBe("done");
		expect(machine.snapshot.currentStepId).toBe("a");
	});

	it("a goPrevious() already on its way when the wizard completes is not affected: the lock keeps them apart", async () => {
		// Completing and going back cannot overlap: both take the lock. A Back
		// pressed during the submit is refused as busy, and one pressed after
		// it as completed.
		const { machine } = finished();
		await tick();
		await machine.goNext();
		await machine.goNext();
		const finishing = machine.submit();
		await expect(machine.goPrevious()).rejects.toThrow(
			"Navigation already in progress",
		);
		await finishing;
		await expect(machine.goPrevious()).rejects.toThrow(
			"Wizard is already completed",
		);
	});
});
