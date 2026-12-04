import {
	type StepId,
	type WizardData,
	WizardMachine,
	WizardNavigationError,
} from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { supportTriage } from "../src/scenarios/branching/support-triage";

// Dedicated tests of the scenario "support-triage": what its walkthroughs
// cannot reach. A walkthrough goes back with goBack(n) on the machine only
// (the runners have no control for it), and getPreviousStepId() and
// clearHistory() exist on the machine alone.

/** Lets the wizard enter its first step and ask its guards. */
const settled = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

async function startSession() {
	const { definition, context, initialData } = supportTriage.create();
	const events: string[] = [];
	const machine = new WizardMachine<WizardData>(
		definition,
		context ?? {},
		initialData,
		{
			onStepEnter: (stepId) => events.push(`enter:${stepId}`),
			onStepLeave: (stepId) => events.push(`leave:${stepId}`),
		},
	);
	await settled();
	return { machine, events };
}

type Session = Awaited<ReturnType<typeof startSession>>;

/** Answers the question of the current step and presses Next. */
async function answer(
	{ machine }: Session,
	field: string,
	value: string,
): Promise<void> {
	machine.updateField(field, value);
	await machine.goNext();
}

/** scope → router-lights → cable-check → line-test → contact-support. */
async function toContactSupport(session: Session): Promise<void> {
	await answer(session, "scope", "all-devices");
	await answer(session, "routerLights", "red");
	await answer(session, "internetLight", "red");
	await answer(session, "lineTest", "fault");
	expect(session.machine.snapshot.currentStepId).toBe("contact-support");
}

/** router-lights → wifi-signal by the step list, guards skipped → contact-support. */
async function throughAClosedStep(session: Session): Promise<void> {
	const { machine } = session;
	await answer(session, "scope", "all-devices");
	machine.updateField("routerLights", "green");
	await machine.goTo("wifi-signal", { skipGuards: true });
	await answer(session, "networkVisible", "yes");
	expect(machine.history).toEqual([
		"scope",
		"router-lights",
		"wifi-signal",
		"contact-support",
	]);
}

describe("support-triage: getPreviousStepId()", () => {
	it("names the step goPrevious() goes to, on every level", async () => {
		const session = await startSession();
		const { machine } = session;
		await toContactSupport(session);

		const wayBack: Array<StepId | null> = [];
		while (machine.history.length > 1) {
			const announced = await machine.getPreviousStepId();
			await machine.goPrevious();
			expect(machine.snapshot.currentStepId).toBe(announced);
			wayBack.push(announced);
		}

		expect(wayBack).toEqual([
			"line-test",
			"cable-check",
			"router-lights",
			"scope",
		]);
		expect(await machine.getPreviousStepId()).toBeNull();
		await expect(machine.goPrevious()).rejects.toThrow(WizardNavigationError);
		expect(machine.snapshot.currentStepId).toBe("scope");
	});

	it("passes over a step of the history that has closed, as goPrevious() does", async () => {
		const session = await startSession();
		const { machine } = session;
		await throughAClosedStep(session);

		expect(machine.snapshot.stepStatuses["wifi-signal"]).toBe("skipped");
		expect(await machine.getPreviousStepId()).toBe("router-lights");
		await machine.goPrevious();
		expect(machine.snapshot.currentStepId).toBe("router-lights");
		expect(machine.history).toEqual(["scope", "router-lights"]);
	});
});

describe("support-triage: goBack(n)", () => {
	it("ends where n calls of goPrevious() end, and enters nothing on the way", async () => {
		const jumping = await startSession();
		const walking = await startSession();
		await toContactSupport(jumping);
		await toContactSupport(walking);
		jumping.events.length = 0;
		walking.events.length = 0;

		await jumping.machine.goBack(3);
		for (let level = 0; level < 3; level += 1) {
			await walking.machine.goPrevious();
		}

		expect(jumping.machine.snapshot.currentStepId).toBe("router-lights");
		expect(jumping.machine.history).toEqual(walking.machine.history);
		expect(jumping.machine.visited).toEqual(walking.machine.visited);
		expect(jumping.machine.snapshot.stepStatuses).toEqual(
			walking.machine.snapshot.stepStatuses,
		);
		expect(jumping.machine.snapshot.progress).toEqual(
			walking.machine.snapshot.progress,
		);
		expect(jumping.events).toEqual([
			"leave:contact-support",
			"enter:router-lights",
		]);
		expect(walking.events).toEqual([
			"leave:contact-support",
			"enter:line-test",
			"leave:line-test",
			"enter:cable-check",
			"leave:cable-check",
			"enter:router-lights",
		]);
	});

	it("refuses a closed step, which goPrevious() passes over", async () => {
		const session = await startSession();
		const { machine } = session;
		await throughAClosedStep(session);

		await expect(machine.goBack(1)).rejects.toThrow(
			'Step "wifi-signal" is no longer enabled',
		);
		expect(machine.snapshot.currentStepId).toBe("contact-support");
		expect(machine.history).toHaveLength(4);

		await machine.goBack(2);
		expect(machine.snapshot.currentStepId).toBe("router-lights");
	});

	it("refuses to go further back than the history reaches", async () => {
		const session = await startSession();
		const { machine } = session;
		await toContactSupport(session);
		const before = machine.snapshot;

		await expect(machine.goBack(5)).rejects.toThrow(
			"Cannot go back 5 steps, only 4 steps in history",
		);

		expect(machine.snapshot.currentStepId).toBe("contact-support");
		expect(machine.snapshot.stepStatuses).toEqual(before.stepStatuses);
		expect(machine.history).toHaveLength(5);
		expect(machine.isBusy).toBe(false);
	});
});

describe("support-triage: clearHistory()", () => {
	async function clearedAtLineTest() {
		const session = await startSession();
		await answer(session, "scope", "all-devices");
		await answer(session, "routerLights", "red");
		await answer(session, "internetLight", "red");
		const { machine } = session;
		const before = machine.snapshot;
		expect(before.currentStepId).toBe("line-test");
		// The other branch is closed, and the progress counts the trail only.
		expect(before.stepStatuses.connection).toBe("skipped");
		expect(before.progress.enabledStepIds).toEqual([
			"scope",
			"router-lights",
			"cable-check",
			"line-test",
			"contact-support",
		]);
		machine.clearHistory();
		await settled();
		return { session, machine, before };
	}

	it("forgets the way back and stays on the step", async () => {
		const { session, machine } = await clearedAtLineTest();

		expect(machine.snapshot.currentStepId).toBe("line-test");
		expect(machine.history).toEqual(["line-test"]);
		expect(machine.snapshot.canGoBack).toBe(false);
		expect(machine.snapshot.data.routerLights).toBe("red");
		expect(await machine.getPreviousStepId()).toBeNull();
		await expect(machine.goPrevious()).rejects.toThrow(
			"No previous step available",
		);
		// Documented: the statuses start over too.
		expect(machine.snapshot.stepStatuses.scope).toBe("pristine");
		expect(machine.snapshot.stepStatuses["line-test"]).toBe("active");

		await answer(session, "lineTest", "fault");
		expect(machine.history).toEqual(["line-test", "contact-support"]);
		await machine.goPrevious();
		expect(machine.snapshot.currentStepId).toBe("line-test");
	});

	// clearHistory() resets the statuses to their initial values, and the
	// initial value of a step whose function guard says no is "skipped": the
	// branches that were not taken stay closed, in `stepStatuses` and in
	// `progress`, as on a new machine and after reset(). (FINDING-19: they
	// used to be "pristine" until the next navigation, all thirteen steps
	// counted.)
	it("keeps the steps off the trail closed", async () => {
		const session = await startSession();
		await answer(session, "scope", "all-devices");
		await answer(session, "routerLights", "red");
		await answer(session, "internetLight", "red");
		const { machine } = session;
		const before = machine.snapshot;
		expect(before.stepStatuses.connection).toBe("skipped");

		machine.clearHistory();

		// At once, without waiting for the guards to be asked again.
		const trail = [
			"scope",
			"router-lights",
			"cable-check",
			"line-test",
			"contact-support",
		];
		expect(machine.snapshot.currentStepId).toBe("line-test");
		expect(machine.snapshot.stepStatuses.connection).toBe("skipped");
		expect(machine.snapshot.progress.enabledStepIds).toEqual(trail);
		expect(machine.snapshot.progress.completedSteps).toBe(0);

		await settled();
		// They were asked again and say the same.
		expect(machine.snapshot.stepStatuses.connection).toBe("skipped");
		expect(machine.snapshot.progress.enabledStepIds).toEqual(trail);
		// Every step off the trail, and none on it.
		const skipped = Object.entries(machine.snapshot.stepStatuses)
			.filter(([, status]) => status === "skipped")
			.map(([stepId]) => stepId);
		expect(skipped).toEqual([
			"power-check",
			"restart-router",
			"connection",
			"wifi-signal",
			"reconnect",
			"wired-test",
			"resolved",
			"replace-router",
		]);
	});

	it("asks the guards again: an answer changed since the last move opens the other branch", async () => {
		const { session, machine } = await clearedAtLineTest();
		expect(machine.snapshot.stepStatuses["contact-support"]).toBe("pristine");
		expect(machine.snapshot.stepStatuses.resolved).toBe("skipped");

		// The line test passes after all. A data change alone asks no guard.
		session.machine.updateField("lineTest", "ok");
		expect(machine.snapshot.stepStatuses.resolved).toBe("skipped");
		const closedBefore = machine.snapshot.progress.enabledStepIds;

		machine.clearHistory();
		// What the guards said last, until they have answered.
		expect(machine.snapshot.progress.enabledStepIds).toEqual(closedBefore);
		await settled();

		// The trail leads on to a restart of the router now.
		expect(closedBefore).not.toContain("restart-router");
		expect(machine.snapshot.stepStatuses["restart-router"]).toBe("pristine");
		expect(machine.snapshot.progress.enabledStepIds).toContain(
			"restart-router",
		);
		expect(machine.snapshot.progress.enabledStepIds).toEqual(
			await machine.getAvailableSteps(),
		);
	});
});
