import {
	andGuards,
	combineValidators,
	createValidator,
	createWizard,
	notGuard,
	orGuards,
	type StepGuard,
	type WizardDefinition,
} from "@wizardkit/core";
import type { InsuranceQuoteData } from "./types";
import type { QuoteContext } from "./underwriting";

type QuoteGuard = StepGuard<InsuranceQuoteData>;

// The facts the underwriting rules are made of. Each is a pure, synchronous
// function of the answers (and, for one of them, of the context).
const insuresCar: QuoteGuard = (data) => data.product === "auto";
const insuresHome: QuoteGuard = (data) => data.product === "home";
const insuresLife: QuoteGuard = (data) => data.product === "life";
const wantsNamedDriver: QuoteGuard = (data) => data.addNamedDriver;
const isUnder25: QuoteGuard = (data) => data.age !== null && data.age < 25;
const namedDriverIsUnder25: QuoteGuard = (data) =>
	data.addNamedDriver &&
	data.namedDriverAge !== null &&
	data.namedDriverAge < 25;
const hasPreviousClaims: QuoteGuard = (data) => data.previousClaims;
// The one fact that is not in the answers alone: the age limit is a rule of
// the underwriter, read from the context.
const reachesExamAge: QuoteGuard = (data, ctx) =>
	data.age !== null &&
	data.age >= (ctx as QuoteContext).underwriting.medicalExamAge();
const smokes: QuoteGuard = (data) => data.smoker;

// The rules. A guard built with `andGuards`, `orGuards` or `notGuard` is as
// synchronous as its parts: these answer at once, like the plain functions
// they are made of.
const needsNamedDriver = andGuards(insuresCar, wantsNamedDriver);
const needsDrivingHistory = andGuards(
	insuresCar,
	orGuards(isUnder25, namedDriverIsUnder25, hasPreviousClaims),
);
const needsMedicalExam = andGuards(
	insuresLife,
	orGuards(reachesExamAge, smokes),
);
// A life policy is priced without the claims record.
const needsClaimsRecord = andGuards(hasPreviousClaims, notGuard(insuresLife));

const CURRENT_YEAR = 2026;

/**
 * product → applicant → vehicle → named-driver → driving-history → property →
 * health → medical-exam → claims → quote.
 *
 * The steps are chained in one line with static `next` transitions and the
 * branching is left to the `enabled` guards: `goNext()` passes over every
 * step whose guard says no. A step the guards rule out is "skipped" and does
 * not count towards the progress.
 *
 * Function guards are evaluated when the wizard navigates, not when an answer
 * changes: the statuses and the progress follow the answers one Next later.
 */
export function createInsuranceQuoteDefinition(): WizardDefinition<InsuranceQuoteData> {
	return createWizard<InsuranceQuoteData>("insurance-quote")
		.step("product", (step) =>
			step
				.title("Product")
				.next("applicant")
				.required("product", {
					messages: { product: "Choose what you want to insure" },
				}),
		)
		.step("applicant", (step) =>
			step
				.title("About you")
				.next("vehicle")
				.validate(
					combineValidators(
						createValidator(
							(data) => data.fullName.trim() !== "",
							"Enter your full name",
							"fullName",
						),
						createValidator(
							(data) => data.age !== null && data.age >= 18 && data.age <= 99,
							"You must be between 18 and 99 to get a quote online",
							"age",
						),
					),
				),
		)
		.step("vehicle", (step) =>
			step
				.title("Your car")
				.enabled(insuresCar)
				.next("named-driver")
				.validate(
					combineValidators(
						createValidator(
							(data) => data.vehicleMake.trim() !== "",
							"Enter the make of the car",
							"vehicleMake",
						),
						createValidator(
							(data) =>
								data.vehicleYear !== null &&
								data.vehicleYear >= 1980 &&
								data.vehicleYear <= CURRENT_YEAR,
							`Enter a registration year between 1980 and ${CURRENT_YEAR}`,
							"vehicleYear",
						),
					),
				),
		)
		.step("named-driver", (step) =>
			step
				.title("Named driver")
				.enabled(needsNamedDriver)
				.next("driving-history")
				.validate(
					combineValidators(
						// Unticking the box on this very step removes the driver: there
						// is nothing left to check then.
						createValidator(
							(data) =>
								!data.addNamedDriver || data.namedDriverName.trim() !== "",
							"Enter the named driver's name",
							"namedDriverName",
						),
						createValidator(
							(data) =>
								!data.addNamedDriver ||
								(data.namedDriverAge !== null && data.namedDriverAge >= 17),
							"A named driver must be at least 17",
							"namedDriverAge",
						),
					),
				),
		)
		.step("driving-history", (step) =>
			step
				.title("Driving history")
				.enabled(needsDrivingHistory)
				.next("property")
				.validate(
					combineValidators(
						createValidator(
							(data) => data.licenceYears !== null && data.licenceYears >= 0,
							"Enter how many years the licence has been held",
							"licenceYears",
						),
						createValidator(
							(data) =>
								data.penaltyPoints !== null &&
								data.penaltyPoints >= 0 &&
								data.penaltyPoints <= 12,
							"Enter the penalty points on the licence, from 0 to 12",
							"penaltyPoints",
						),
					),
				),
		)
		.step("property", (step) =>
			step
				.title("Your home")
				.enabled(insuresHome)
				.next("health")
				.validate(
					combineValidators(
						createValidator(
							(data) => data.propertyType !== "",
							"Choose the type of property",
							"propertyType",
						),
						createValidator(
							(data) => data.rebuildCost !== null && data.rebuildCost >= 50_000,
							"Enter a rebuild cost of at least 50,000",
							"rebuildCost",
						),
					),
				),
		)
		.step("health", (step) =>
			step
				.title("Your health")
				.enabled(insuresLife)
				.next("medical-exam")
				.required("coverAmount", {
					messages: { coverAmount: "Choose how much cover you need" },
				}),
		)
		.step("medical-exam", (step) =>
			step
				.title("Medical exam")
				.enabled(needsMedicalExam)
				.next("claims")
				.required("examDate", {
					messages: { examDate: "Choose a date for the medical exam" },
				}),
		)
		.step("claims", (step) =>
			step
				.title("Previous claims")
				.enabled(needsClaimsRecord)
				.next("quote")
				.validate(
					combineValidators(
						createValidator(
							(data) => data.claimsCount !== null && data.claimsCount >= 1,
							"Enter how many claims you made",
							"claimsCount",
						),
						createValidator(
							(data) => data.claimsTotal !== null && data.claimsTotal >= 0,
							"Enter the total amount that was paid out",
							"claimsTotal",
						),
					),
				),
		)
		.step("quote", (step) =>
			step.title("Your quote").validate(
				combineValidators(
					createValidator(
						(data) => data.email.trim() !== "",
						"Enter an email address for the quote",
						"email",
					),
					createValidator(
						(data) => data.acceptQuote,
						"Accept the quote to finish",
						"acceptQuote",
					),
				),
			),
		)
		.build();
}
