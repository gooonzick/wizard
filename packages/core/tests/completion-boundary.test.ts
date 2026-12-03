import { describe, expect, it, vi } from "vitest";
import { WizardNavigationError } from "../src/errors";
import {
	WizardMachine,
	type WizardSerializedState,
} from "../src/machine/wizard-machine";
import type { WizardPlugin } from "../src/plugins/types";
import { tick } from "./operation-fixtures";

/**
 * FINDING-39, decision A: the completion boundary.
 *
 * `definition.onComplete` is where an application places the order. Once that
 * handler has been called, a change of the data can no longer take the
 * completion back: the wizard would stay open with the order placed, and the
 * next submit would place it again. So the operation captures the payload it
 * validated *before* it calls the handler; the handler, every plugin's
 * `onComplete` and the `onComplete` event are handed that payload; and when
 * the handler has answered, the wizard is completed, whatever was typed
 * meanwhile, as long as the session is still the one the operation started
 * in. `reset()` / `restore()` / `cancel()` / `destroy()` during the handler
 * still supersede the completion.
 */

type Data = { name: string; note: string };

function deferred<V = void>() {
	let resolve!: (value: V | PromiseLike<V>) => void;
	let reject!: (error: Error) => void;
	const promise = new Promise<V>((res, rej) => {
		resolve = res;
		reject = rej;
	});
	promise.catch(() => {});
	return { promise, resolve, reject };
}

interface Built {
	machine: WizardMachine<Data>;
	handler: ReturnType<typeof vi.fn>;
	event: ReturnType<typeof vi.fn>;
	plugin: ReturnType<typeof vi.fn>;
	errors: Error[];
	gate: { current: ReturnType<typeof deferred<void>> | undefined };
	guard: ReturnType<typeof vi.fn>;
}

function build(options: { guarded?: boolean } = {}): Built {
	const gate: Built["gate"] = { current: undefined };
	const handler = vi.fn(async (_data: Data) => {
		await gate.current?.promise;
	});
	const event = vi.fn();
	const plugin = vi.fn();
	const errors: Error[] = [];
	const guard = vi.fn(async () => true);
	const witness: WizardPlugin<Data> = {
		name: "witness",
		onComplete: (data) => plugin({ ...data }),
	};
	const machine = new WizardMachine<Data>(
		{
			id: "completion-boundary",
			initialStepId: "only",
			steps: {
				only: { id: "only", validate: () => ({ valid: true }) },
				...(options.guarded ? { extra: { id: "extra", enabled: guard } } : {}),
			},
			onComplete: (data) => handler({ ...data }),
		},
		{},
		{ name: "ada", note: "" },
		{
			onComplete: (data) => event({ ...data }),
			onError: (error) => errors.push(error),
		},
		[witness],
	);
	return { machine, handler, event, plugin, errors, gate, guard };
}

const settled = (operation: Promise<unknown>): Promise<string> =>
	operation.then(
		() => "resolved",
		(error: Error) => `rejected: ${error.message}`,
	);

const VALIDATED: Data = { name: "ada", note: "" };

const STARTERS = [
	{
		name: "submit()",
		start: (machine: WizardMachine<Data>) => machine.submit(),
	},
	{
		name: "goNext()",
		start: (machine: WizardMachine<Data>) => machine.goNext(),
	},
];

describe("the completion boundary (FINDING-39, decision A)", () => {
	for (const starter of STARTERS) {
		it(`${starter.name}: a change of the data while the completion handler works does not take the completion back`, async () => {
			const built = build();
			await tick();
			built.gate.current = deferred();

			const finishing = settled(starter.start(built.machine));
			await tick();
			expect(built.handler).toHaveBeenCalledTimes(1);
			expect(built.machine.snapshot.isCompleted).toBe(false);

			built.machine.updateField("name", "typed meanwhile");
			built.gate.current.resolve(undefined);
			expect(await finishing).toBe("resolved");

			// Completed: the handler has run, and it is not going to run again.
			expect(built.machine.snapshot.isCompleted).toBe(true);
			expect(built.machine.snapshot.stepStatuses.only).toBe("completed");
			expect(built.machine.snapshot.progress.percentage).toBe(100);
			expect(built.handler).toHaveBeenCalledTimes(1);
			// Everybody is handed what was validated, not what was typed later.
			expect(built.handler).toHaveBeenCalledWith(VALIDATED);
			expect(built.plugin).toHaveBeenCalledTimes(1);
			expect(built.plugin).toHaveBeenCalledWith(VALIDATED);
			expect(built.event).toHaveBeenCalledTimes(1);
			expect(built.event).toHaveBeenCalledWith(VALIDATED);
			expect(built.errors).toEqual([]);
			// The data of the wizard is the application's: the later edit stays.
			expect(built.machine.snapshot.data.name).toBe("typed meanwhile");

			await expect(starter.start(built.machine)).rejects.toBeInstanceOf(
				WizardNavigationError,
			);
			expect(built.handler).toHaveBeenCalledTimes(1);
		});
	}

	it("an updater that changes the data in place while the handler works does not reach the payload", async () => {
		const built = build();
		await tick();
		built.gate.current = deferred();

		const finishing = settled(built.machine.submit());
		await tick();
		built.machine.updateData((data) => {
			data.name = "changed in place";
			return data;
		});
		built.gate.current.resolve(undefined);
		expect(await finishing).toBe("resolved");

		expect(built.machine.snapshot.isCompleted).toBe(true);
		expect(built.event).toHaveBeenCalledWith(VALIDATED);
		expect(built.plugin).toHaveBeenCalledWith(VALIDATED);
		expect(built.machine.snapshot.data.name).toBe("changed in place");
	});

	it("a handler that fails after the data changed is a failure all the same: reported, rejected, and the wizard is open", async () => {
		const built = build();
		await tick();
		built.gate.current = deferred();

		const finishing = settled(built.machine.submit());
		await tick();
		built.machine.updateField("name", "typed meanwhile");
		built.gate.current.reject(new Error("the order was refused"));

		expect(await finishing).toBe("rejected: the order was refused");
		expect(built.errors.map((error) => error.message)).toEqual([
			"the order was refused",
		]);
		expect(built.machine.snapshot.isCompleted).toBe(false);
		expect(built.event).not.toHaveBeenCalled();
		expect(built.plugin).not.toHaveBeenCalled();

		// The retry validates the data as it is now and hands that on.
		built.gate.current = undefined;
		await built.machine.submit();
		expect(built.machine.snapshot.isCompleted).toBe(true);
		expect(built.handler).toHaveBeenLastCalledWith({
			name: "typed meanwhile",
			note: "",
		});
		expect(built.event).toHaveBeenCalledWith({
			name: "typed meanwhile",
			note: "",
		});
	});

	it("before the handler is called the data still decides: a change while the guards answer drops the submit", async () => {
		const built = build({ guarded: true });
		await tick();
		const answer = deferred<boolean>();
		built.guard.mockImplementation(() => answer.promise);

		const finishing = settled(built.machine.submit());
		await tick();
		built.machine.updateField("name", "typed meanwhile");
		answer.resolve(true);

		expect(await finishing).toBe("resolved");
		expect(built.handler).not.toHaveBeenCalled();
		expect(built.machine.snapshot.isCompleted).toBe(false);
	});

	const saved: WizardSerializedState<Data> = {
		version: 1,
		currentStepId: "only",
		data: { name: "restored", note: "" },
		isValid: true,
		isCompleted: false,
		stepStatuses: { only: "active" },
		visitedSteps: ["only"],
		history: ["only"],
	};

	for (const [how, act] of [
		["reset()", (machine: WizardMachine<Data>) => machine.reset()],
		["restore()", (machine: WizardMachine<Data>) => machine.restore(saved)],
		[
			"cancel()",
			(machine: WizardMachine<Data>) => {
				void machine.cancel();
			},
		],
		[
			"destroy()",
			(machine: WizardMachine<Data>) => {
				void machine.destroy();
			},
		],
	] as Array<[string, (machine: WizardMachine<Data>) => void]>) {
		it(`${how} while the handler works still supersedes the completion`, async () => {
			const built = build();
			await tick();
			built.gate.current = deferred();

			const finishing = settled(built.machine.submit());
			await tick();
			act(built.machine);
			built.gate.current.resolve(undefined);

			expect(await finishing).toBe("resolved");
			await tick();
			expect(built.machine.snapshot.isCompleted).toBe(false);
			expect(built.event).not.toHaveBeenCalled();
			expect(built.plugin).not.toHaveBeenCalled();
			expect(built.errors).toEqual([]);
		});
	}
});
