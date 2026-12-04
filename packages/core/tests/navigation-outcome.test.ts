import { describe, expect, it } from "vitest";
import { WizardNavigationError, WizardValidationError } from "../src/errors";
import {
	type NavigationOutcome,
	WizardMachine,
} from "../src/machine/wizard-machine";
import type { WizardPlugin } from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";
import {
	createGatedFlow,
	FINISH_PHASES,
	type GatedFlow,
	NEXT_PHASES,
	type Phase,
	tick,
} from "./operation-fixtures";

/**
 * Decision 12 (FINDING-2, FINDING-3): the machine resolves what became of a
 * navigation or a submit, so a binding can tell a move that was made from
 * one that was vetoed, superseded or dropped for its data, without comparing
 * step ids.
 */

type Data = { name: string; blocked?: boolean };

function threeSteps(): WizardDefinition<Data> {
	return {
		id: "outcome",
		initialStepId: "a",
		steps: {
			a: { id: "a", next: { type: "static", to: "b" } },
			b: {
				id: "b",
				next: { type: "static", to: "c" },
				previous: { type: "static", to: "a" },
			},
			c: { id: "c", previous: { type: "static", to: "b" } },
		},
	};
}

/** A plugin that vetoes every move while `data.blocked` is set. */
const vetoWhileBlocked: WizardPlugin<Data> = {
	name: "veto-while-blocked",
	beforeTransition: (event) => !event.data.blocked,
};

async function onStepB(plugins: WizardPlugin<Data>[] = []) {
	const machine = new WizardMachine<Data>(
		threeSteps(),
		{},
		{ name: "Ada" },
		{},
		plugins,
	);
	await tick();
	expect(await machine.goNext()).toBe("done");
	return machine;
}

describe("a move that was made resolves done", () => {
	it("goNext, goPrevious, goBack, goTo and goToStep", async () => {
		const machine = await onStepB();
		expect(machine.snapshot.currentStepId).toBe("b");
		expect(await machine.goPrevious()).toBe("done");
		expect(await machine.goTo("b")).toBe("done");
		expect(await machine.goToStep("c")).toBe("done");
		expect(await machine.goBack(1)).toBe("done");
		expect(machine.snapshot.currentStepId).toBe("b");
	});

	it("goTo() the step the wizard is on is done, and moves nothing", async () => {
		const machine = await onStepB();
		expect(await machine.goTo("b")).toBe("done");
		expect(machine.history).toEqual(["a", "b"]);
	});

	it("submit(): on a step with a next step (submitted) and on the last one (completed)", async () => {
		const machine = await onStepB();
		expect(await machine.submit()).toBe("done");
		expect(machine.snapshot.currentStepId).toBe("b");
		await machine.goNext();
		expect(await machine.submit()).toBe("done");
		expect(machine.snapshot.isCompleted).toBe(true);
	});

	it("a refusal is still a rejection, not an outcome", async () => {
		const machine = new WizardMachine<Data>(
			{
				...threeSteps(),
				steps: {
					...threeSteps().steps,
					a: {
						id: "a",
						next: { type: "static", to: "b" },
						validate: () => ({ valid: false, errors: { name: "required" } }),
					},
				},
			},
			{},
			{ name: "" },
		);
		await tick();
		await expect(machine.goNext()).rejects.toBeInstanceOf(
			WizardValidationError,
		);
		await expect(machine.goPrevious()).rejects.toBeInstanceOf(
			WizardNavigationError,
		);
	});
});

describe("FINDING-2: a vetoed move resolves vetoed", () => {
	it("for every kind of navigation, and nothing moves", async () => {
		const machine = await onStepB([vetoWhileBlocked]);
		machine.updateField("blocked", true);

		const results: NavigationOutcome[] = [
			await machine.goNext(),
			await machine.goPrevious(),
			await machine.goBack(1),
			await machine.goTo("c"),
			await machine.goTo("a", { skipValidation: true }),
			await machine.goToStep("c"),
		];
		expect(results).toEqual(Array(6).fill("vetoed"));
		expect(machine.snapshot.currentStepId).toBe("b");
		expect(machine.history).toEqual(["a", "b"]);

		machine.updateField("blocked", false);
		expect(await machine.goNext()).toBe("done");
	});

	it("an asynchronous veto, after a check that took time", async () => {
		const machine = await onStepB([
			{
				name: "slow-veto",
				beforeTransition: async (event) => {
					await tick();
					return !event.data.blocked;
				},
			},
		]);
		machine.updateField("blocked", true);
		expect(await machine.goNext()).toBe("vetoed");
		expect(machine.snapshot.currentStepId).toBe("b");
	});

	it("a veto of the move from the last step's Next is no veto: completing asks no plugin", async () => {
		const machine = await onStepB([vetoWhileBlocked]);
		await machine.goNext();
		machine.updateField("blocked", true);
		expect(await machine.goNext()).toBe("done");
		expect(machine.snapshot.isCompleted).toBe(true);
	});
});

describe("FINDING-3: a superseded move resolves superseded", () => {
	type Ending = "reset" | "cancel" | "restore" | "destroy";
	const endings: Ending[] = ["reset", "cancel", "restore", "destroy"];

	async function end(flow: GatedFlow, ending: Ending): Promise<void> {
		const saved = flow.machine.serialize();
		switch (ending) {
			case "reset":
				flow.machine.reset();
				return;
			case "cancel":
				await flow.machine.cancel();
				return;
			case "restore":
				flow.machine.restore(saved);
				return;
			case "destroy":
				await flow.machine.destroy();
				return;
		}
	}

	for (const phase of NEXT_PHASES) {
		for (const ending of endings) {
			it(`goNext(): a ${ending}() while it waits in ${phase}`, async () => {
				const flow = createGatedFlow(phase);
				await tick();
				const hold = flow.hold();
				const moving = flow.machine.goNext();
				await tick();
				await end(flow, ending);
				hold.release();
				expect(await moving).toBe("superseded");
			});
		}
	}

	for (const phase of FINISH_PHASES) {
		for (const ending of endings) {
			it(`submit() on the last step: a ${ending}() while it waits in ${phase}`, async () => {
				const flow = createGatedFlow(phase);
				await tick();
				await flow.machine.goTo("c", { skipValidation: true });
				const hold = flow.hold();
				const finishing = flow.machine.submit();
				await tick();
				await end(flow, ending);
				hold.release();
				expect(await finishing).toBe("superseded");
				expect(flow.machine.snapshot.isCompleted).toBe(false);
			});
		}
	}

	for (const phase of ["beforeTransition", "onLeave", "onEnter"] as Phase[]) {
		it(`goPrevious() and goTo(): a reset() while they wait in ${phase}`, async () => {
			const flow = createGatedFlow(phase);
			await tick();
			await flow.machine.goNext();
			await flow.machine.goNext();
			expect(flow.machine.history).toEqual(["a", "b", "c"]);

			let hold = flow.hold();
			const back = flow.machine.goPrevious(); // to "b"
			await tick();
			flow.machine.reset();
			hold.release();
			expect(await back).toBe("superseded");

			flow.pass();
			await flow.machine.goTo("c", { skipValidation: true });
			hold = flow.hold();
			const jump = flow.machine.goTo("b", { skipValidation: true });
			await tick();
			flow.machine.reset();
			hold.release();
			expect(await jump).toBe("superseded");
		});
	}

	it("a superseded move whose request then fails still resolves superseded", async () => {
		const flow = createGatedFlow("onSubmit");
		await tick();
		const hold = flow.hold();
		const moving = flow.machine.goNext();
		await tick();
		flow.machine.reset();
		hold.fail(new Error("expired session"));
		expect(await moving).toBe("superseded");
	});
});

describe("FINDING-3: a move dropped for its data resolves outdated", () => {
	for (const phase of [
		"validate",
		"onSubmit",
		"resolver",
		"beforeTransition",
		"onLeave",
	] as Phase[]) {
		it(`goNext(): a change of the data while it waits in ${phase}`, async () => {
			const flow = createGatedFlow(phase);
			await tick();
			const hold = flow.hold();
			const moving = flow.machine.goNext();
			await tick();
			flow.machine.updateField("name", "typed meanwhile");
			hold.release();
			expect(await moving).toBe("outdated");
			expect(flow.machine.snapshot.currentStepId).toBe("a");
		});
	}

	it("goTo() and submit() as well; goTo() with skipValidation is never outdated", async () => {
		const flow = createGatedFlow("validate");
		await tick();
		let hold = flow.hold();
		const jump = flow.machine.goTo("c");
		await tick();
		flow.machine.updateField("name", "one");
		hold.release();
		expect(await jump).toBe("outdated");

		hold = flow.hold();
		const finishing = flow.machine.submit();
		await tick();
		flow.machine.updateField("name", "two");
		hold.release();
		expect(await finishing).toBe("outdated");

		flow.pass();
		const plain = createGatedFlow("onLeave");
		await tick();
		const leaving = plain.hold();
		const skip = plain.machine.goTo("c", { skipValidation: true });
		await tick();
		plain.machine.updateField("name", "three");
		leaving.release();
		expect(await skip).toBe("done");
		expect(plain.machine.snapshot.currentStepId).toBe("c");
	});

	it("a change during the onEnter of the target comes after the move: done", async () => {
		const flow = createGatedFlow("onEnter");
		await tick();
		const hold = flow.hold();
		const moving = flow.machine.goNext();
		await tick();
		flow.machine.updateField("name", "typed on the new step");
		hold.release();
		expect(await moving).toBe("done");
		expect(flow.machine.snapshot.currentStepId).toBe("b");
	});
});

describe("the announcement is the line: a session that ends after it does not undo the outcome", () => {
	function withListeners(events: {
		onStepEnter?: (machine: WizardMachine<Data>) => void;
		onStateChange?: (machine: WizardMachine<Data>) => void;
		onComplete?: (machine: WizardMachine<Data>) => void;
	}) {
		let armed = false;
		const fire = (listener?: (machine: WizardMachine<Data>) => void) => {
			if (armed && listener) {
				armed = false;
				listener(machine);
			}
		};
		const machine: WizardMachine<Data> = new WizardMachine<Data>(
			threeSteps(),
			{},
			{ name: "Ada" },
			{
				onStepEnter: () => fire(events.onStepEnter),
				onStateChange: (state) => {
					// Only the state change of the completion.
					if (state.isCompleted) {
						fire(events.onStateChange);
					}
				},
				onComplete: () => fire(events.onComplete),
			},
		);
		return { machine, arm: () => (armed = true) };
	}

	it("a reset from the onComplete event: the submit completed, done", async () => {
		const { machine, arm } = withListeners({ onComplete: (m) => m.reset() });
		await tick();
		await machine.goTo("c", { skipValidation: true });
		arm();
		expect(await machine.submit()).toBe("done");
		expect(machine.snapshot.currentStepId).toBe("a");
	});

	it("a destroy from the state change that announced the completion: done", async () => {
		const { machine, arm } = withListeners({
			onStateChange: (m) => void m.destroy(),
		});
		await tick();
		await machine.goTo("c", { skipValidation: true });
		arm();
		expect(await machine.submit()).toBe("done");
		expect(machine.snapshot.isCompleted).toBe(true);
	});

	it("a reset from onStepEnter, before the state change announced the move: superseded", async () => {
		const { machine, arm } = withListeners({ onStepEnter: (m) => m.reset() });
		await tick();
		arm();
		expect(await machine.goNext()).toBe("superseded");
		expect(machine.snapshot.currentStepId).toBe("a");
	});
});
