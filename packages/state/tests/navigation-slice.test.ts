import { createWizard } from "@wizardkit/core";
import { describe, expect, it, vi } from "vitest";
import { createWizardActions } from "../src/actions";
import { createMachineAndManager } from "../src/wiring";

/**
 * FINDING-18: the navigation slice belongs to the step and the data the
 * wizard holds. A computation that is still waiting for a slow resolver of
 * a step the wizard has left, or of a session a reset ended, holds nothing
 * up, and a slow `next` resolver holds up only `canGoNext` / `isLastStep`.
 */

type Data = { approved: boolean };

const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

function setup() {
	const answers: Array<(stepId: string | null) => void> = [];
	const failures: Array<(error: Error) => void> = [];
	const resolver = vi.fn(
		() =>
			new Promise<string | null>((resolve, reject) => {
				answers.push(resolve);
				failures.push(reject);
			}),
	);
	const definition = createWizard<Data>("stale")
		.step("intro", (step) => step.next("review"))
		// A scoring service that takes its time.
		.step("review", (step) => step.nextResolver(resolver).previous("intro"))
		.step("offer", (step) => step.enabled((data) => data.approved))
		.build();
	const reported: string[] = [];
	const { manager } = createMachineAndManager<Data>({
		definition,
		context: {},
		initialData: { approved: true },
		getCallbacks: () => ({
			onError: (error) => reported.push(error.message),
		}),
	});
	const actions = createWizardActions(manager, () => {});
	const nav = () => manager.getNavigationSnapshot();
	return { manager, actions, nav, answers, failures, reported };
}

describe("FINDING-18: the navigation slice does not wait for a step the wizard has left", () => {
	it("on the step whose resolver is pending, canGoPrevious and availableSteps are its own", async () => {
		const { actions, nav, answers } = setup();
		await tick();
		await actions.goNext();
		await tick();

		expect(answers.length).toBeGreaterThan(0);
		expect(nav()).toMatchObject({
			isFirstStep: false,
			canGoPrevious: true,
			availableSteps: ["intro", "review", "offer"],
		});

		for (const answer of answers) {
			answer("offer");
		}
		await tick();
		expect(nav()).toMatchObject({ canGoNext: true, isLastStep: false });
	});

	it("after a reset, the slice is that of the fresh first step at once, and the late answer changes nothing", async () => {
		const { actions, nav, answers } = setup();
		await tick();
		await actions.goNext();
		await tick();
		const pending = [...answers];

		actions.reset({ approved: false });
		await tick();
		const fresh = {
			isFirstStep: true,
			canGoPrevious: false,
			canGoNext: true,
			isLastStep: false,
			availableSteps: ["intro", "review"],
		};
		expect(nav()).toMatchObject(fresh);

		for (const answer of pending) {
			answer("offer");
		}
		await tick();
		expect(nav()).toMatchObject(fresh);
	});

	it("after Back, the first step's slice does not wait for the resolver of the step it left", async () => {
		const { actions, nav } = setup();
		await tick();
		await actions.goNext();
		await tick();
		expect(await actions.goPrevious()).toBe(true);
		await tick();
		expect(nav()).toMatchObject({
			isFirstStep: true,
			canGoPrevious: false,
			canGoNext: true,
		});
	});

	it("the latest answer wins: a resolver of an older question that answers last is dropped", async () => {
		const { actions, nav, answers } = setup();
		await tick();
		await actions.goNext();
		await tick();
		const first = answers.length;
		// A change of the data asks again.
		actions.updateField("approved", false);
		await tick();
		expect(answers.length).toBeGreaterThan(first);

		answers[answers.length - 1](null);
		await tick();
		expect(nav()).toMatchObject({ canGoNext: false, isLastStep: true });
		answers[first - 1]("offer");
		await tick();
		expect(nav()).toMatchObject({ canGoNext: false, isLastStep: true });
	});

	it("a resolver of an older question that fails is not reported; the latest one is", async () => {
		const { actions, failures, reported } = setup();
		await tick();
		await actions.goNext();
		await tick();
		const first = failures.length;
		actions.updateField("approved", false);
		await tick();

		for (const fail of failures.slice(0, first)) {
			fail(new Error("old question"));
		}
		await tick();
		// The answers to the question before the edit belong to data the wizard
		// no longer holds: nobody is told.
		expect(reported).toEqual([]);
		for (const fail of failures.slice(first)) {
			fail(new Error("bureau down"));
		}
		await tick();
		// The failure of the latest question is reported once by the slice, and
		// once by the machine's own peek at the way forward (see FINDING-5).
		expect(reported).toEqual(["bureau down", "bureau down"]);
	});
});
