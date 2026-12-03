import {
	WizardMachine,
	WizardNavigationError,
	type WizardState,
	WizardValidationError,
} from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import type { ScenarioInstance } from "../src";
import { reviewAndEdit } from "../src/scenarios/scale/review-and-edit";
import {
	createReviewAndEditFixture,
	type ReviewAndEditFixture,
} from "../src/scenarios/scale/review-and-edit/application-service";
import {
	initialRentalApplication,
	type RentalApplicationData,
} from "../src/scenarios/scale/review-and-edit/types";

// Dedicated test of the "review-and-edit" scenario: the questions only
// `WizardMachine` answers. No binding exposes `canNavigateToStep`,
// `getAvailableSteps`, `getStepStatus`, `setStepStatus` or `clearHistory`, so
// the generic runner has no control for them and no walkthrough can ask.

type Rental = RentalApplicationData;

const applicant = {
	fullName: "Ada Lovelace",
	email: "ada@example.com",
	phone: "+44 20 7946 0958",
};
const household = { adults: 2 };
const income = {
	employment: "employed" as const,
	employer: "Analytical Engines Ltd",
	monthlyIncome: 4000,
};
const guarantor = {
	guarantorName: "Annabella Byron",
	guarantorEmail: "annabella@example.com",
};
/** Every section complete, no guarantor needed, not confirmed yet. */
const complete: Rental = {
	...initialRentalApplication,
	...applicant,
	...household,
	...income,
};

const STEPS = ["applicant", "household", "income", "guarantor", "review"];

/** Lets the machine finish what it does in the background. */
const settled = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

interface Harness {
	machine: WizardMachine<Rental>;
	fixture: ReviewAndEditFixture;
	/** `onStateChange` notifications since the last call. */
	drain: () => WizardState<Rental>[];
	errors: Error[];
}

async function build(
	data: Rental = initialRentalApplication,
): Promise<Harness> {
	const fixture = createReviewAndEditFixture();
	const instance = reviewAndEdit.create(
		undefined,
		fixture,
	) as unknown as ScenarioInstance<Rental>;
	let emitted: WizardState<Rental>[] = [];
	const errors: Error[] = [];
	const machine = new WizardMachine<Rental>(
		instance.definition,
		instance.context ?? {},
		{ ...data },
		{
			onStateChange: (state) => emitted.push(state),
			onError: (error) => errors.push(error),
		},
	);
	// The first step is entered and the guards are evaluated in the background.
	await settled();
	return {
		machine,
		fixture,
		drain: () => {
			const seen = emitted;
			emitted = [];
			return seen;
		},
		errors,
	};
}

/** A machine that walked the three sections and stands on the review. */
async function onReview(data: Rental = complete): Promise<Harness> {
	const harness = await build(data);
	await harness.machine.goNext();
	await harness.machine.goNext();
	await harness.machine.goNext();
	expect(harness.machine.snapshot.currentStepId).toBe("review");
	harness.drain();
	return harness;
}

const canNavigate = (machine: WizardMachine<Rental>): Promise<boolean[]> =>
	Promise.all(STEPS.map((step) => machine.canNavigateToStep(step)));

describe("review-and-edit: canNavigateToStep", () => {
	it("answers from the guard of the target, also for a step that was never visited", async () => {
		const { machine } = await build();

		// Only the first step is open on an empty form.
		expect(await canNavigate(machine)).toEqual([
			true,
			false,
			false,
			false,
			false,
		]);
		expect(await machine.canNavigateToStep("no-such-step")).toBe(false);

		// The answer follows the data at once, without a navigation.
		machine.updateData((data) => ({ ...data, ...applicant, ...household }));
		expect(await canNavigate(machine)).toEqual([
			true,
			true,
			true,
			false,
			false,
		]);
		// "Can navigate" is about the guard only: the step was never visited
		// and its status still says "skipped".
		expect(machine.getStepStatus("income")).toBe("skipped");
		expect(machine.visited).toEqual(["applicant"]);

		// A student needs a guarantor: that step opens (its guard is the async
		// `andGuards`), and the review stays locked behind it.
		machine.updateData((data) => ({
			...data,
			employment: "student",
			monthlyIncome: 900,
		}));
		expect(await canNavigate(machine)).toEqual([true, true, true, true, false]);
		machine.updateData((data) => ({ ...data, ...guarantor }));
		expect(await canNavigate(machine)).toEqual([true, true, true, true, true]);
		await machine.destroy();
	});

	it("does not say whether goTo() will go: that also validates the current step", async () => {
		const { machine } = await onReview();

		// The review is not confirmed, so it does not let the user leave…
		expect(await machine.canNavigateToStep("applicant")).toBe(true);
		await expect(machine.goTo("applicant")).rejects.toBeInstanceOf(
			WizardValidationError,
		);
		expect(machine.snapshot.currentStepId).toBe("review");
		// …unless the jump skips the validation.
		await machine.goTo("applicant", { skipValidation: true });
		expect(machine.snapshot.currentStepId).toBe("applicant");
		await machine.destroy();
	});

	it("still says yes on a finished wizard, where every goTo() is refused", async () => {
		const { machine } = await onReview({ ...complete, confirmAccurate: true });
		await machine.submit();
		expect(machine.snapshot.isCompleted).toBe(true);

		expect(await machine.canNavigateToStep("applicant")).toBe(true);
		await expect(
			machine.goTo("applicant", { skipValidation: true }),
		).rejects.toThrow("Wizard is already completed");
		await machine.destroy();
	});
});

describe("review-and-edit: getAvailableSteps", () => {
	it("lists the steps whose guard passes, in definition order, the current one included", async () => {
		const { machine } = await build();

		expect(await machine.getAvailableSteps()).toEqual(["applicant"]);

		machine.updateData((data) => ({ ...data, ...applicant }));
		expect(await machine.getAvailableSteps()).toEqual([
			"applicant",
			"household",
		]);

		machine.updateData((data) => ({ ...data, ...household, ...income }));
		// The guarantor step is not needed, so it is not available.
		expect(await machine.getAvailableSteps()).toEqual([
			"applicant",
			"household",
			"income",
			"review",
		]);
		await machine.destroy();
	});

	it("follows the data at once, while the statuses and the progress wait for a navigation", async () => {
		const { machine } = await onReview();
		await machine.goTo("income", { skipValidation: true });

		// The edit that makes a guarantor necessary.
		machine.updateField("monthlyIncome", 2000);

		expect(await machine.getAvailableSteps()).toEqual([
			"applicant",
			"household",
			"income",
			"guarantor",
		]);
		// The progress is computed from the statuses, which have not moved.
		expect(machine.getStepStatus("guarantor")).toBe("skipped");
		expect(machine.getStepStatus("review")).toBe("visited");
		expect(machine.snapshot.progress.enabledStepIds).toEqual([
			"applicant",
			"household",
			"income",
			"review",
		]);

		// The next navigation brings the two views together.
		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("guarantor");
		expect(machine.snapshot.progress.enabledStepIds).toEqual([
			"applicant",
			"household",
			"income",
			"guarantor",
		]);
		expect(await machine.getAvailableSteps()).toEqual(
			machine.snapshot.progress.enabledStepIds,
		);
		await machine.destroy();
	});
});

describe("review-and-edit: getStepStatus and setStepStatus", () => {
	it("reads the status the snapshot holds", async () => {
		const { machine } = await onReview();

		for (const step of STEPS) {
			expect(machine.getStepStatus(step)).toBe(
				machine.snapshot.stepStatuses[step],
			);
		}
		expect(STEPS.map((step) => machine.getStepStatus(step))).toEqual([
			"completed",
			"completed",
			"completed",
			"skipped",
			"active",
		]);
		// An unknown step has no status. It is not an error to ask.
		expect(machine.getStepStatus("no-such-step")).toBeUndefined();
		await machine.destroy();
	});

	it("overrides a status with one notification, and the progress follows", async () => {
		const { machine, drain } = await onReview();
		expect(machine.snapshot.progress.percentage).toBe(75);

		// The letting agency sent the application back: the income needs work.
		machine.setStepStatus("income", "error");

		const notified = drain();
		expect(notified).toHaveLength(1);
		expect(notified[0]?.stepStatuses.income).toBe("error");
		expect(machine.getStepStatus("income")).toBe("error");
		expect(machine.snapshot.progress).toMatchObject({
			completedSteps: 2,
			enabledSteps: 4,
			percentage: 50,
		});
		await machine.destroy();
	});

	it("rejects an unknown step", async () => {
		const { machine, drain } = await onReview();

		expect(() => machine.setStepStatus("no-such-step", "completed")).toThrow(
			WizardNavigationError,
		);
		expect(drain()).toEqual([]);
		await machine.destroy();
	});

	it("a manual error status lasts until the step is entered", async () => {
		const { machine } = await onReview();
		machine.setStepStatus("income", "error");

		// Opening another section leaves it alone…
		await machine.goTo("applicant", { skipValidation: true });
		expect(machine.getStepStatus("income")).toBe("error");
		// …and entering the flagged one takes the flag away, before anything
		// was changed there.
		await machine.goTo("income");
		expect(machine.getStepStatus("income")).toBe("active");
		await machine.destroy();
	});

	it("gives the completed steps their status back after an edit round trip", async () => {
		// What the walkthrough "edit-from-review" ends with: the household
		// step was left by a jump after an error, so it is "visited" and the
		// finished wizard would report 75%.
		const { machine, fixture } = await onReview();
		await machine.goTo("household", { skipValidation: true });
		machine.updateField("hasPets", true);
		await expect(machine.goTo("review")).rejects.toBeInstanceOf(
			WizardValidationError,
		);
		machine.updateField("petDetails", "One cat");
		await machine.goTo("review");
		expect(machine.getStepStatus("household")).toBe("visited");
		expect(machine.snapshot.progress.percentage).toBe(50);

		// The application knows the section is valid again: it says so.
		machine.setStepStatus("household", "completed");
		expect(machine.snapshot.progress.percentage).toBe(75);

		machine.updateField("confirmAccurate", true);
		await machine.submit();
		expect(machine.snapshot.isCompleted).toBe(true);
		expect(machine.snapshot.progress.percentage).toBe(100);
		expect(fixture.submitted).toHaveLength(1);
		await machine.destroy();
	});

	it("a manual status on a guarded step is overruled by its guard at the next navigation", async () => {
		const { machine } = await onReview();

		// No guarantor is needed, so the guard of that step says no.
		machine.setStepStatus("guarantor", "completed");
		expect(machine.snapshot.progress).toMatchObject({
			completedSteps: 4,
			enabledSteps: 5,
			percentage: 80,
		});

		await machine.goTo("income", { skipValidation: true });
		expect(machine.getStepStatus("guarantor")).toBe("skipped");
		expect(machine.snapshot.progress).toMatchObject({
			completedSteps: 3,
			enabledSteps: 4,
		});

		// The other way round: a step whose guard passes cannot be kept out.
		machine.setStepStatus("household", "skipped");
		expect(machine.snapshot.progress.enabledStepIds).not.toContain("household");
		await machine.goTo("review");
		expect(machine.getStepStatus("household")).toBe("pristine");
		await machine.destroy();
	});

	it("a manual 'skipped' on a step without a guard survives, and changes nothing but the progress", async () => {
		const { machine } = await onReview();

		// The first step has no guard, so no navigation re-evaluates it.
		machine.setStepStatus("applicant", "skipped");
		await machine.goTo("household", { skipValidation: true });
		expect(machine.getStepStatus("applicant")).toBe("skipped");
		expect(machine.snapshot.progress.enabledStepIds).toEqual([
			"household",
			"income",
			"review",
		]);

		// A status is a label: the wizard still goes there.
		expect(await machine.canNavigateToStep("applicant")).toBe(true);
		await machine.goTo("applicant");
		expect(machine.snapshot.currentStepId).toBe("applicant");
		expect(machine.getStepStatus("applicant")).toBe("active");
		await machine.destroy();
	});
});

describe("review-and-edit: clearHistory", () => {
	it("keeps the current step and the data, and forgets the path", async () => {
		const { machine, drain } = await onReview();
		await machine.goTo("applicant", { skipValidation: true });
		machine.updateField("fullName", "Ada King");
		await machine.goTo("review");
		expect(machine.history).toEqual([
			"applicant",
			"household",
			"income",
			"review",
			"applicant",
			"review",
		]);
		drain();

		machine.clearHistory();

		expect(drain()).toHaveLength(1);
		expect(machine.history).toEqual(["review"]);
		expect(machine.snapshot.currentStepId).toBe("review");
		expect(machine.snapshot.canGoBack).toBe(false);
		expect(machine.snapshot.data.fullName).toBe("Ada King");
		// The visited steps are not part of the history: they stay.
		expect(machine.visited).toEqual([
			"applicant",
			"household",
			"income",
			"review",
		]);
		await machine.destroy();
	});

	it("leaves no way back: the steps of this form have no `previous` transition", async () => {
		const { machine, errors } = await onReview();
		machine.clearHistory();

		expect(await machine.getPreviousStepId()).toBeNull();
		await expect(machine.goPrevious()).rejects.toThrow(
			"No previous step available",
		);
		expect(machine.snapshot.currentStepId).toBe("review");
		expect(errors.map((error) => error.message)).toEqual([
			"No previous step available",
		]);

		// The step list still works.
		await machine.goTo("income", { skipValidation: true });
		expect(machine.history).toEqual(["review", "income"]);
		await machine.destroy();
	});

	it("resets every status: the completed steps are pristine again and the progress is back at zero", async () => {
		const { machine } = await onReview();
		expect(machine.snapshot.progress.percentage).toBe(75);

		machine.clearHistory();

		// Documented: "Resets all step statuses to their initial values".
		expect(machine.getStepStatus("applicant")).toBe("pristine");
		expect(machine.getStepStatus("household")).toBe("pristine");
		expect(machine.getStepStatus("income")).toBe("pristine");
		expect(machine.getStepStatus("review")).toBe("active");
		expect(machine.snapshot.progress.completedSteps).toBe(0);
		expect(machine.snapshot.progress.percentage).toBe(0);
		await machine.destroy();
	});

	// The guard of the guarantor step says no, and the status of that step
	// is "skipped" on a new machine and after reset(). clearHistory() resets
	// the statuses to those initial values, so the step stays "skipped" and
	// out of the progress. (FINDING-19: it used to be "pristine", one of five,
	// until the next navigation.)
	it("keeps a step that its guard disables out of the progress", async () => {
		const { machine, drain } = await onReview();
		expect(machine.getStepStatus("guarantor")).toBe("skipped");
		expect(machine.snapshot.progress.enabledSteps).toBe(4);
		drain();

		machine.clearHistory();

		// At once, in the one state change of the call.
		expect(machine.getStepStatus("guarantor")).toBe("skipped");
		expect(machine.snapshot.progress.enabledSteps).toBe(4);
		await settled();

		// The guards were asked again and said the same: nothing more to tell.
		expect(drain()).toHaveLength(1);
		expect(await machine.canNavigateToStep("guarantor")).toBe(false);
		expect(machine.getStepStatus("guarantor")).toBe("skipped");
		expect(machine.snapshot.progress.enabledStepIds).toEqual([
			"applicant",
			"household",
			"income",
			"review",
		]);
		await machine.destroy();
	});

	it("asks the guards again: a section that an edit has broken locks the ones after it", async () => {
		const { machine, drain } = await onReview();
		// On the review the phone number is removed. A data change alone asks
		// no guard: the sections stay "completed".
		machine.updateField("phone", "");
		expect(machine.getStepStatus("household")).toBe("completed");
		drain();

		machine.clearHistory();

		// The statuses start over; nothing was known to be closed but the
		// guarantor step.
		expect(machine.snapshot.stepStatuses).toEqual({
			applicant: "pristine",
			household: "pristine",
			income: "pristine",
			guarantor: "skipped",
			review: "active",
		});
		await settled();

		// A second state change: the guards say what the data is now.
		expect(drain()).toHaveLength(2);
		expect(machine.snapshot.stepStatuses).toEqual({
			applicant: "pristine",
			household: "skipped",
			income: "skipped",
			guarantor: "skipped",
			// The current step is never skipped.
			review: "active",
		});
		expect(machine.snapshot.progress.enabledStepIds).toEqual([
			"applicant",
			"review",
		]);

		// A navigation finds nothing to add.
		await machine.goTo("applicant", { skipValidation: true });
		expect(machine.getStepStatus("household")).toBe("skipped");
		expect(machine.getStepStatus("review")).toBe("skipped");
		await machine.destroy();
	});
});
