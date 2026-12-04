import { createWizard, WizardDestroyedError } from "@wizardkit/core";
import { describe, expect, it, vi } from "vitest";
import { createWizardActions } from "../src/actions";
import { createMachineAndManager } from "../src/wiring";

/**
 * FINDING-24: `isNavigating` is on for the whole of a cancel, whatever else
 * settles meanwhile, and a cancel that was superseded leaves the flags of the
 * session after it alone.
 */

type Data = { name: string };

const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
	/** One entry per call of `definition.onCancel`. */
	const discards: Array<{ resolve(): void; reject(error: Error): void }> = [];
	/** One entry per call of the validator of step "name". */
	const checks: Array<() => void> = [];
	let slowValidator = false;
	const definition = createWizard<Data>("cancel-loading")
		.step("name", (step) =>
			step.next("finish").validate(async (data) => {
				if (slowValidator) {
					await new Promise<void>((resolve) => checks.push(resolve));
				}
				return data.name
					? { valid: true }
					: { valid: false, errors: { name: "name is required" } };
			}),
		)
		.step("finish", (step) => step.previous("name"))
		.onCancel(
			() =>
				new Promise<void>((resolve, reject) => {
					discards.push({ resolve, reject });
				}),
		)
		.build();
	const onError = vi.fn();
	const { machine, manager } = createMachineAndManager<Data>({
		definition,
		context: {},
		initialData: { name: "" },
		getCallbacks: () => ({ onError }),
	});
	const actions = createWizardActions(manager, () => {});
	const loading = () => manager.getLoadingSnapshot();
	return {
		machine,
		manager,
		actions,
		discards,
		checks,
		onError,
		loading,
		slow: (value: boolean) => {
			slowValidator = value;
		},
	};
}

describe("isNavigating during cancel() (FINDING-24)", () => {
	it("stays on while a navigation is refused and a validation settles, until the cancel has ended", async () => {
		const { actions, discards, loading } = setup();
		await tick();

		const cancelling = actions.cancel();
		await tick();
		expect(loading().isNavigating).toBe(true);

		// Refused: the machine is busy while it cancels.
		await expect(actions.goNext()).resolves.toBe(false);
		expect(loading().isNavigating).toBe(true);
		await expect(actions.goTo("finish")).resolves.toBe(false);
		await expect(actions.goPrevious()).resolves.toBe(false);
		await expect(actions.submit()).resolves.toBe(false);
		expect(loading()).toMatchObject({
			isNavigating: true,
			isSubmitting: false,
		});

		await actions.validate();
		expect(loading()).toMatchObject({
			isNavigating: true,
			isValidating: false,
		});

		discards[0].resolve();
		await cancelling;
		expect(loading()).toMatchObject({
			isNavigating: false,
			isSubmitting: false,
			isValidating: false,
		});
	});

	it("a refused navigation during the cancel is not reported and runs no validator", async () => {
		const { actions, discards, onError, checks, slow } = setup();
		await tick();
		slow(true);
		const cancelling = actions.cancel();
		await tick();

		await expect(actions.goNext()).resolves.toBe(false);
		expect(checks).toHaveLength(0);
		expect(onError).not.toHaveBeenCalled();

		discards[0].resolve();
		await cancelling;
	});

	it("a second cancel() joins the first: one handler, one flag, both settle together", async () => {
		const { actions, manager, discards, loading } = setup();
		await tick();
		const listener = vi.fn();
		manager.subscribe(listener, "loading");

		const first = actions.cancel();
		await tick();
		const notifiedAfterFirst = listener.mock.calls.length;
		const second = actions.cancel();
		await tick();
		expect(discards).toHaveLength(1);
		expect(loading().isNavigating).toBe(true);
		// The joining call changes no flag.
		expect(listener.mock.calls.length).toBe(notifiedAfterFirst);

		let secondSettled = false;
		void second.then(() => {
			secondSettled = true;
		});
		await tick();
		expect(secondSettled).toBe(false);

		discards[0].resolve();
		await Promise.all([first, second]);
		expect(discards).toHaveLength(1);
		expect(loading().isNavigating).toBe(false);
	});

	it("a joined cancel() rejects with the first when the handler fails, and the flags go off", async () => {
		const { actions, machine, discards, loading } = setup();
		await tick();
		actions.updateField("name", "Acme");
		const first = actions.cancel();
		const second = actions.cancel();
		await tick();

		discards[0].reject(new Error("the draft could not be discarded"));
		await expect(first).rejects.toThrow("the draft could not be discarded");
		await expect(second).rejects.toThrow("the draft could not be discarded");
		expect(loading().isNavigating).toBe(false);
		expect(machine.snapshot.data).toEqual({ name: "" });
	});

	it("is on from the call when the cancel supersedes a navigation in flight", async () => {
		const { actions, discards, checks, loading, slow } = setup();
		await tick();
		actions.updateField("name", "Acme");
		slow(true);
		const moving = actions.goNext();
		await tick();
		expect(checks).toHaveLength(1);
		expect(loading().isNavigating).toBe(true);

		const cancelling = actions.cancel();
		expect(loading().isNavigating).toBe(true);
		// The abandoned navigation returns while the cancel is pending.
		checks[0]();
		await moving;
		await tick();
		expect(loading().isNavigating).toBe(true);

		discards[0].resolve();
		await cancelling;
		expect(loading().isNavigating).toBe(false);
	});

	for (const how of ["reset", "restore"] as const) {
		it(`${how}() during a pending cancel turns the flag off at once, and the cancel leaves the new session's flags alone`, async () => {
			const { actions, machine, discards, checks, loading, slow } = setup();
			await tick();
			const saved = machine.serialize();

			const cancelling = actions.cancel();
			await tick();
			expect(loading().isNavigating).toBe(true);

			if (how === "reset") {
				actions.reset();
			} else {
				actions.restore(saved);
			}
			// The cancel no longer owns the wizard: it is free, and looks it.
			expect(machine.isBusy).toBe(false);
			expect(loading().isNavigating).toBe(false);
			await tick();

			// The new session starts a navigation that waits for its validator.
			actions.updateField("name", "Typed after the reset");
			slow(true);
			const moving = actions.goNext();
			await tick();
			expect(checks).toHaveLength(1);
			expect(loading().isNavigating).toBe(true);

			// The handler of the superseded cancel answers: neither the data nor
			// the flag of the navigation in flight is touched.
			discards[0].resolve();
			await cancelling;
			await tick();
			expect(loading().isNavigating).toBe(true);
			expect(machine.snapshot.data).toEqual({ name: "Typed after the reset" });

			checks[0]();
			await expect(moving).resolves.toBe(true);
			expect(machine.snapshot.currentStepId).toBe("finish");
			expect(loading().isNavigating).toBe(false);
		});
	}

	it("a cancel() after a reset that superseded one is a new cancel with its own flag", async () => {
		const { actions, discards, loading } = setup();
		await tick();
		const first = actions.cancel();
		await tick();
		actions.reset();
		expect(loading().isNavigating).toBe(false);

		const second = actions.cancel();
		await tick();
		expect(discards).toHaveLength(2);
		expect(loading().isNavigating).toBe(true);

		// The first handler answers: the second cancel still holds the flag.
		discards[0].resolve();
		await first;
		await tick();
		expect(loading().isNavigating).toBe(true);

		discards[1].resolve();
		await second;
		expect(loading().isNavigating).toBe(false);
	});

	it("cancel() of a destroyed wizard rejects and leaves the flags off", async () => {
		const { actions, manager, discards, loading } = setup();
		await tick();
		await manager.destroy();

		await expect(actions.cancel()).rejects.toBeInstanceOf(WizardDestroyedError);
		expect(discards).toHaveLength(0);
		expect(loading().isNavigating).toBe(false);
	});
});
