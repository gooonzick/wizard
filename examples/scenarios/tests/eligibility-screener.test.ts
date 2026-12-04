import { type StepId, type WizardData, WizardMachine } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { eligibilityScreener } from "../src/scenarios/branching/eligibility-screener";

// Dedicated tests of the scenario "eligibility-screener": the two queries
// of the machine that know where a wizard ends when `progress.isLastStep`
// cannot. The generic runner has no control for either.

/** Lets the wizard enter its first step and ask its guards. */
const settled = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

/** A wizard that holds `answers` and stands on `stepId`. */
async function standingOn(stepId: StepId, answers: WizardData) {
	const { definition, context, initialData } = eligibilityScreener.create();
	const machine = new WizardMachine<WizardData>(definition, context ?? {}, {
		...initialData,
		...answers,
	});
	await settled();
	await machine.goTo(stepId, {
		skipValidation: true,
		skipGuards: true,
		skipLifecycle: true,
	});
	return machine;
}

const north = { residency: "resident", region: "north" };
const south = { residency: "resident", region: "south" };
// A single person may earn 1800 in the north.
const aboveLimit = { ...north, householdSize: 1, monthlyIncome: 2000 };
const belowLimit = { ...north, householdSize: 1, monthlyIncome: 1700 };
const contact = { email: "ada@example.com", consent: true };

describe("eligibility-screener: where the wizard ends", () => {
	it.each([
		{
			situation: "nothing answered",
			step: "residency",
			answers: {},
			next: "household",
			isLastStep: false,
		},
		{
			situation: "lives abroad (synchronous transition)",
			step: "residency",
			answers: { residency: "abroad" },
			next: null,
			isLastStep: true,
		},
		{
			situation: "income below the limit (async resolver)",
			step: "household",
			answers: belowLimit,
			next: "circumstances",
			isLastStep: false,
		},
		{
			situation: "income above the limit (async resolver)",
			step: "household",
			answers: aboveLimit,
			next: null,
			// The conservative answer: the machine cannot know synchronously.
			isLastStep: false,
		},
		{
			situation: "contact step, region with a hardship fund (async guard)",
			step: "contact",
			answers: { ...south, ...contact },
			next: "hardship-grant",
			isLastStep: false,
		},
		{
			situation: "contact step, region without a fund (async guard)",
			step: "contact",
			answers: { ...north, ...contact },
			next: null,
			isLastStep: false,
		},
		{
			situation: "the grant step",
			step: "hardship-grant",
			answers: south,
			next: null,
			isLastStep: true,
		},
	])("getNextStepId() is the authority: $situation", async ({
		step,
		answers,
		next,
		isLastStep,
	}) => {
		const machine = await standingOn(step, answers);

		expect(machine.snapshot.currentStepId).toBe(step);
		expect(await machine.getNextStepId()).toBe(next);
		expect(machine.snapshot.progress.isLastStep).toBe(isLastStep);
		// `true` is never wrong: it is only given for a certain end.
		if (machine.snapshot.progress.isLastStep) {
			expect(next).toBeNull();
		}
	});

	it.each([
		{
			situation: "an income above the limit ends the wizard",
			step: "household",
			answers: aboveLimit,
			canSubmit: true,
		},
		{
			situation: "an income below the limit does not",
			step: "household",
			answers: belowLimit,
			canSubmit: false,
		},
		{
			situation: "an income above the limit and an invalid household size",
			step: "household",
			answers: { ...aboveLimit, householdSize: 0 },
			canSubmit: false,
		},
		{
			situation: "living abroad ends the wizard",
			step: "residency",
			answers: { residency: "abroad" },
			canSubmit: true,
		},
		{
			situation: "a resident without a region is invalid and has a next step",
			step: "residency",
			answers: { residency: "resident" },
			canSubmit: false,
		},
		{
			situation: "the contact step ends the wizard where there is no fund",
			step: "contact",
			answers: { ...north, ...contact },
			canSubmit: true,
		},
		{
			situation: "the contact step without consent",
			step: "contact",
			answers: { ...north, ...contact, consent: false },
			canSubmit: false,
		},
		{
			situation: "the contact step does not end it where there is a fund",
			step: "contact",
			answers: { ...south, ...contact },
			canSubmit: false,
		},
	])("canSubmit(): $situation", async ({ step, answers, canSubmit }) => {
		const machine = await standingOn(step, answers);

		expect(await machine.canSubmit()).toBe(canSubmit);
		expect(machine.snapshot.isCompleted).toBe(false);
	});

	it("canSubmit() is false once the wizard has ended", async () => {
		const machine = await standingOn("household", aboveLimit);
		expect(await machine.canSubmit()).toBe(true);

		// The button reads "Next", and this is the call it makes.
		await machine.goNext();

		expect(machine.snapshot.isCompleted).toBe(true);
		expect(machine.snapshot.currentStepId).toBe("household");
		expect(await machine.canSubmit()).toBe(false);
	});
});
