import type { KnownIssue, Walkthrough } from "../../../types";
import {
	type InsuranceQuoteData,
	type InsuranceQuoteOptions,
	initialInsuranceQuoteData,
} from "./types";
import { RULES_UNAVAILABLE } from "./underwriting";

type QuoteWalkthrough = Walkthrough<InsuranceQuoteData, InsuranceQuoteOptions>;

// Definition order: product, applicant, vehicle, named-driver,
// driving-history, property, health, medical-exam, claims, quote.
// "x of y" in the comments below: completed steps of the steps that are not
// skipped, which is what `progress.percentage` is made of.

const ada: Partial<InsuranceQuoteData> = { fullName: "Ada Lovelace", age: 41 };
const car: Partial<InsuranceQuoteData> = {
	vehicleMake: "Mini",
	vehicleYear: 2019,
};
const acceptedQuote: Partial<InsuranceQuoteData> = {
	email: "ada@example.com",
	acceptQuote: true,
};

const autoYoungDriver: QuoteWalkthrough = {
	id: "auto-young-driver",
	title: "Car insurance for a driver under 25: the driving history is asked",
	steps: [
		{
			expect: {
				step: "product",
				completed: false,
				isLastStep: false,
				progress: 0,
				// Nothing is chosen yet, so every rule says no.
				statuses: {
					product: "active",
					applicant: "pristine",
					vehicle: "skipped",
					"named-driver": "skipped",
					"driving-history": "skipped",
					property: "skipped",
					health: "skipped",
					"medical-exam": "skipped",
					claims: "skipped",
					quote: "pristine",
				},
				visibleFields: ["product"],
				history: ["product"],
				navigation: {
					canGoNext: true,
					canGoPrevious: false,
					isFirstStep: true,
					isLastStep: false,
					availableSteps: ["product", "applicant", "quote"],
				},
			},
		},
		{
			do: "fill",
			data: { product: "auto" },
			expect: {
				// The guards are asked again when the wizard navigates. Until then
				// the statuses and the progress describe the old answer…
				statuses: { vehicle: "skipped" },
				progress: 0,
				// …while a binding asks them after every change.
				navigation: {
					availableSteps: ["product", "applicant", "vehicle", "quote"],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "applicant",
				// The car step opened: 1 of 4.
				progress: 25,
				statuses: {
					product: "completed",
					applicant: "active",
					vehicle: "pristine",
					"named-driver": "skipped",
					"driving-history": "skipped",
					property: "skipped",
					health: "skipped",
				},
				visibleFields: ["fullName", "age", "previousClaims"],
				events: ["leave:product", "enter:applicant"],
				navigation: {
					canGoPrevious: true,
					isFirstStep: false,
					availableSteps: ["product", "applicant", "vehicle", "quote"],
				},
			},
		},
		{
			do: "fill",
			data: { fullName: "Ada Lovelace", age: 22 },
			expect: {
				statuses: { "driving-history": "skipped" },
				progress: 25,
				navigation: {
					availableSteps: [
						"product",
						"applicant",
						"vehicle",
						"driving-history",
						"quote",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "vehicle",
				// Under 25: the driving history opened, 2 of 5.
				progress: 40,
				statuses: {
					applicant: "completed",
					vehicle: "active",
					"named-driver": "skipped",
					"driving-history": "pristine",
					claims: "skipped",
				},
				visibleFields: ["vehicleMake", "vehicleYear", "addNamedDriver"],
			},
		},
		{ do: "fill", data: car },
		{
			do: "next",
			expect: {
				// The named driver step is passed over.
				step: "driving-history",
				progress: 60,
				isLastStep: false,
				statuses: {
					vehicle: "completed",
					"named-driver": "skipped",
					"driving-history": "active",
				},
				visibleFields: ["licenceYears", "penaltyPoints"],
				history: ["product", "applicant", "vehicle", "driving-history"],
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{ do: "fill", data: { licenceYears: 3, penaltyPoints: 0 } },
		{
			do: "next",
			expect: {
				// Home, life and claims steps are passed over in one move.
				step: "quote",
				progress: 80,
				isLastStep: true,
				statuses: {
					"driving-history": "completed",
					property: "skipped",
					health: "skipped",
					"medical-exam": "skipped",
					claims: "skipped",
					quote: "active",
				},
				visibleFields: ["email", "acceptQuote"],
				history: [
					"product",
					"applicant",
					"vehicle",
					"driving-history",
					"quote",
				],
				events: ["leave:driving-history", "enter:quote"],
				navigation: {
					canGoNext: false,
					canGoPrevious: true,
					isLastStep: true,
					availableSteps: [
						"product",
						"applicant",
						"vehicle",
						"driving-history",
						"quote",
					],
				},
			},
		},
		{ do: "fill", data: acceptedQuote },
		{
			do: "next",
			expect: {
				step: "quote",
				completed: true,
				progress: 100,
				banner: null,
				statuses: {
					product: "completed",
					applicant: "completed",
					vehicle: "completed",
					"named-driver": "skipped",
					"driving-history": "completed",
					property: "skipped",
					health: "skipped",
					"medical-exam": "skipped",
					claims: "skipped",
					quote: "completed",
				},
				events: ["complete"],
			},
		},
	],
};

const autoNamedYoungDriver: QuoteWalkthrough = {
	id: "auto-named-young-driver",
	title:
		"An experienced driver skips the driving history until a young named driver is added",
	steps: [
		{ do: "fill", data: { product: "auto" } },
		{ do: "next", expect: { step: "applicant", progress: 25 } },
		{ do: "fill", data: ada },
		{
			do: "next",
			expect: {
				step: "vehicle",
				// 41 and no claims: 2 of 4, the driving history stays closed.
				progress: 50,
				statuses: { "driving-history": "skipped", vehicle: "active" },
				isLastStep: false,
				navigation: {
					isLastStep: false,
					availableSteps: ["product", "applicant", "vehicle", "quote"],
				},
			},
		},
		{ do: "fill", data: car },
		{
			do: "next",
			expect: {
				step: "quote",
				progress: 75,
				isLastStep: true,
				statuses: {
					vehicle: "completed",
					"named-driver": "skipped",
					"driving-history": "skipped",
				},
				history: ["product", "applicant", "vehicle", "quote"],
			},
		},
		{
			do: "previous",
			expect: {
				step: "vehicle",
				// A completed step stays completed while the user is back on it.
				statuses: { vehicle: "completed", quote: "visited" },
				progress: 75,
				isLastStep: false,
				history: ["product", "applicant", "vehicle"],
			},
		},
		{
			do: "fill",
			data: { addNamedDriver: true },
			expect: {
				statuses: { "named-driver": "skipped" },
				progress: 75,
				navigation: {
					availableSteps: [
						"product",
						"applicant",
						"vehicle",
						"named-driver",
						"quote",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "named-driver",
				// One more step to do: 3 of 5.
				progress: 60,
				statuses: {
					"named-driver": "active",
					"driving-history": "skipped",
					quote: "visited",
				},
				visibleFields: ["addNamedDriver", "namedDriverName", "namedDriverAge"],
			},
		},
		{
			// Either driver under 25 opens the driving history (orGuards).
			do: "fill",
			data: { namedDriverName: "Charles Babbage", namedDriverAge: 19 },
			expect: {
				statuses: { "driving-history": "skipped" },
				navigation: {
					availableSteps: [
						"product",
						"applicant",
						"vehicle",
						"named-driver",
						"driving-history",
						"quote",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "driving-history",
				// 4 of 6.
				progress: 67,
				statuses: {
					"named-driver": "completed",
					"driving-history": "active",
				},
				history: [
					"product",
					"applicant",
					"vehicle",
					"named-driver",
					"driving-history",
				],
			},
		},
		{ do: "fill", data: { licenceYears: 20, penaltyPoints: 3 } },
		{
			do: "next",
			expect: { step: "quote", progress: 83, statuses: { quote: "active" } },
		},
		{ do: "fill", data: acceptedQuote },
		{ do: "next", expect: { completed: true, progress: 100 } },
	],
};

const homeWithClaims: QuoteWalkthrough = {
	id: "home-with-claims",
	title: "Home insurance with a claims record",
	steps: [
		{ do: "fill", data: { product: "home" } },
		{
			do: "next",
			expect: {
				step: "applicant",
				progress: 25,
				statuses: { vehicle: "skipped", property: "pristine" },
				navigation: {
					availableSteps: ["product", "applicant", "property", "quote"],
				},
			},
		},
		{
			do: "fill",
			data: { fullName: "Grace Hopper", age: 35, previousClaims: true },
		},
		{
			do: "next",
			expect: {
				// The car steps are passed over although the claims would open the
				// driving history of a car policy (andGuards).
				step: "property",
				// The claims step opened: 2 of 5.
				progress: 40,
				statuses: {
					vehicle: "skipped",
					"driving-history": "skipped",
					property: "active",
					claims: "pristine",
				},
				visibleFields: ["propertyType", "rebuildCost"],
				navigation: {
					availableSteps: [
						"product",
						"applicant",
						"property",
						"claims",
						"quote",
					],
				},
			},
		},
		{ do: "fill", data: { propertyType: "house", rebuildCost: 250000 } },
		{
			do: "next",
			expect: {
				step: "claims",
				progress: 60,
				isLastStep: false,
				visibleFields: ["claimsCount", "claimsTotal"],
				history: ["product", "applicant", "property", "claims"],
			},
		},
		{ do: "fill", data: { claimsCount: 1, claimsTotal: 1200.5 } },
		{ do: "next", expect: { step: "quote", progress: 80, isLastStep: true } },
		{ do: "fill", data: acceptedQuote },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				statuses: {
					vehicle: "skipped",
					property: "completed",
					health: "skipped",
					claims: "completed",
					quote: "completed",
				},
				data: { claimsTotal: 1200.5, rebuildCost: 250000 },
			},
		},
	],
};

const lifeOverFifty: QuoteWalkthrough = {
	id: "life-over-fifty",
	title: "Life insurance at 55: a medical exam, and no claims record",
	steps: [
		{ do: "fill", data: { product: "life" } },
		{
			do: "next",
			expect: {
				step: "applicant",
				progress: 25,
				statuses: { health: "pristine", "medical-exam": "skipped" },
			},
		},
		{
			do: "fill",
			data: { fullName: "Alan Turing", age: 55, previousClaims: true },
			expect: {
				statuses: { "medical-exam": "skipped", claims: "skipped" },
				navigation: {
					// The claims do not matter for a life policy (notGuard).
					availableSteps: [
						"product",
						"applicant",
						"health",
						"medical-exam",
						"quote",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "health",
				// 2 of 5.
				progress: 40,
				statuses: {
					health: "active",
					"medical-exam": "pristine",
					claims: "skipped",
				},
				visibleFields: ["smoker", "coverAmount"],
				data: { smoker: false, coverAmount: "" },
			},
		},
		{ do: "fill", data: { coverAmount: "250000" } },
		{
			do: "next",
			expect: {
				step: "medical-exam",
				progress: 60,
				visibleFields: ["examDate"],
				history: ["product", "applicant", "health", "medical-exam"],
			},
		},
		{ do: "fill", data: { examDate: "2027-01-15" } },
		{
			do: "next",
			expect: {
				step: "quote",
				progress: 80,
				statuses: { "medical-exam": "completed", claims: "skipped" },
			},
		},
		{ do: "fill", data: acceptedQuote },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				data: { examDate: "2027-01-15", previousClaims: true },
			},
		},
	],
};

const lifeSmoker: QuoteWalkthrough = {
	id: "life-smoker",
	title: "Life insurance at 30: the exam appears when the applicant smokes",
	steps: [
		{ do: "fill", data: { product: "life" } },
		{ do: "next" },
		{ do: "fill", data: { fullName: "Alan Turing", age: 30 } },
		{
			do: "next",
			expect: {
				step: "health",
				// No exam under 50: 2 of 4.
				progress: 50,
				statuses: { "medical-exam": "skipped" },
			},
		},
		{ do: "fill", data: { coverAmount: "100000" } },
		{
			do: "next",
			expect: {
				step: "quote",
				progress: 75,
				history: ["product", "applicant", "health", "quote"],
			},
		},
		{ do: "previous", expect: { step: "health", progress: 75 } },
		{
			do: "fill",
			data: { smoker: true },
			expect: {
				statuses: { "medical-exam": "skipped" },
				progress: 75,
				navigation: {
					availableSteps: [
						"product",
						"applicant",
						"health",
						"medical-exam",
						"quote",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "medical-exam",
				// 3 of 5.
				progress: 60,
				statuses: { health: "completed", "medical-exam": "active" },
			},
		},
		{ do: "fill", data: { examDate: "2027-02-01" } },
		{ do: "next", expect: { step: "quote", progress: 80 } },
		{ do: "fill", data: acceptedQuote },
		{ do: "next", expect: { completed: true, progress: 100 } },
	],
};

const validationFailures: QuoteWalkthrough = {
	id: "validation-failures",
	title: "Every step refuses invalid answers and names the fields",
	steps: [
		{
			do: "next",
			refused: true,
			expect: {
				step: "product",
				errors: { product: "Choose what you want to insure" },
				statuses: { product: "error" },
				banner: null,
				progress: 0,
			},
		},
		{ do: "fill", data: { product: "auto" } },
		{ do: "next", expect: { step: "applicant", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					fullName: "Enter your full name",
					age: "You must be between 18 and 99 to get a quote online",
				},
				statuses: { applicant: "error" },
			},
		},
		{ do: "fill", data: { fullName: "Ada Lovelace", age: 16 } },
		{
			do: "next",
			refused: true,
			expect: { step: "applicant", errors: ["age"] },
		},
		{ do: "fill", data: { age: 24, previousClaims: true } },
		{ do: "next", expect: { step: "vehicle", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					vehicleMake: "Enter the make of the car",
					vehicleYear: "Enter a registration year between 1980 and 2026",
				},
			},
		},
		{ do: "fill", data: { vehicleMake: "Mini", vehicleYear: 2031 } },
		{ do: "next", refused: true, expect: { errors: ["vehicleYear"] } },
		{ do: "fill", data: { vehicleYear: 2019, addNamedDriver: true } },
		{ do: "next", expect: { step: "named-driver" } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					namedDriverName: "Enter the named driver's name",
					namedDriverAge: "A named driver must be at least 17",
				},
				statuses: { "named-driver": "error" },
			},
		},
		{
			do: "fill",
			data: { namedDriverName: "Charles Babbage", namedDriverAge: 30 },
		},
		{ do: "next", expect: { step: "driving-history" } },
		{ do: "fill", data: { licenceYears: 2, penaltyPoints: 15 } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					penaltyPoints:
						"Enter the penalty points on the licence, from 0 to 12",
				},
			},
		},
		{ do: "fill", data: { penaltyPoints: 6 } },
		{ do: "next", expect: { step: "claims" } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					claimsCount: "Enter how many claims you made",
					claimsTotal: "Enter the total amount that was paid out",
				},
			},
		},
		{ do: "fill", data: { claimsCount: 2, claimsTotal: 900 } },
		{
			do: "next",
			expect: {
				step: "quote",
				// 6 of 7: every car step and the claims step.
				progress: 86,
				statuses: { "named-driver": "completed", claims: "completed" },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "quote",
				completed: false,
				errors: {
					email: "Enter an email address for the quote",
					acceptQuote: "Accept the quote to finish",
				},
				statuses: { quote: "error" },
			},
		},
		{ do: "fill", data: acceptedQuote },
		{ do: "next", expect: { completed: true, errors: [], progress: 100 } },
	],
};

const validationFailuresOtherProducts: QuoteWalkthrough = {
	id: "validation-failures-home-and-life",
	title: "The home and life steps refuse invalid answers too",
	steps: [
		{ do: "fill", data: { product: "home" } },
		{ do: "next" },
		{ do: "fill", data: ada },
		{ do: "next", expect: { step: "property" } },
		{ do: "fill", data: { rebuildCost: 20000 } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					propertyType: "Choose the type of property",
					rebuildCost: "Enter a rebuild cost of at least 50,000",
				},
				statuses: { property: "error" },
			},
		},
		// The other product instead: go back and change the first answer.
		{ do: "previous", expect: { step: "applicant" } },
		{
			do: "previous",
			expect: { step: "product", statuses: { property: "visited" } },
		},
		{ do: "fill", data: { product: "life" } },
		{
			do: "next",
			expect: {
				step: "applicant",
				statuses: { property: "skipped", health: "pristine" },
			},
		},
		{ do: "next", expect: { step: "health" } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: { coverAmount: "Choose how much cover you need" },
			},
		},
		{ do: "fill", data: { smoker: true, coverAmount: "500000" } },
		{ do: "next", expect: { step: "medical-exam" } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: { examDate: "Choose a date for the medical exam" },
				statuses: { "medical-exam": "error" },
			},
		},
		{ do: "fill", data: { examDate: "2027-03-09" } },
		{
			do: "next",
			expect: {
				step: "quote",
				progress: 80,
				// What was typed for the home quote is kept.
				data: { rebuildCost: 20000 },
			},
		},
	],
};

const answersChangedAfterBack: QuoteWalkthrough = {
	id: "answers-changed-after-back",
	title:
		"Going back and changing the age closes a completed step; a claim opens two",
	steps: [
		{ do: "fill", data: { product: "auto" } },
		{ do: "next" },
		{ do: "fill", data: { fullName: "Ada Lovelace", age: 22 } },
		{ do: "next" },
		{ do: "fill", data: car },
		{ do: "next", expect: { step: "driving-history" } },
		{ do: "fill", data: { licenceYears: 3, penaltyPoints: 0 } },
		{ do: "next", expect: { step: "quote", progress: 80 } },
		{
			do: "previous",
			expect: {
				step: "driving-history",
				statuses: { "driving-history": "completed", quote: "visited" },
				progress: 80,
			},
		},
		{ do: "previous", expect: { step: "vehicle" } },
		{
			do: "previous",
			expect: { step: "applicant", history: ["product", "applicant"] },
		},
		{
			// 41 now: no driving history is needed any more.
			do: "fill",
			data: { age: 41 },
			expect: {
				// Still what the wizard knew when it last navigated.
				statuses: { "driving-history": "completed" },
				progress: 80,
				navigation: {
					availableSteps: ["product", "applicant", "vehicle", "quote"],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "vehicle",
				// The completed driving history is skipped: 3 of 4.
				statuses: {
					applicant: "completed",
					vehicle: "completed",
					"driving-history": "skipped",
					quote: "visited",
				},
				progress: 75,
			},
		},
		{
			do: "next",
			expect: {
				step: "quote",
				progress: 75,
				history: ["product", "applicant", "vehicle", "quote"],
				visited: [
					"product",
					"applicant",
					"vehicle",
					"driving-history",
					"quote",
				],
			},
		},
		{ do: "previous", expect: { step: "vehicle" } },
		{ do: "previous", expect: { step: "applicant" } },
		{
			// A claim opens the driving history again, and the claims step.
			do: "fill",
			data: { previousClaims: true },
			expect: {
				statuses: { "driving-history": "skipped", claims: "skipped" },
				progress: 75,
				navigation: {
					availableSteps: [
						"product",
						"applicant",
						"vehicle",
						"driving-history",
						"claims",
						"quote",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "vehicle",
				// A step that opens again starts over as "pristine": 3 of 6.
				statuses: { "driving-history": "pristine", claims: "pristine" },
				progress: 50,
			},
		},
		{
			do: "next",
			expect: {
				step: "driving-history",
				statuses: { "driving-history": "active" },
				progress: 50,
				// Its answers were kept while it was closed.
				data: { licenceYears: 3, penaltyPoints: 0 },
			},
		},
		{ do: "next", expect: { step: "claims", progress: 67 } },
		{ do: "fill", data: { claimsCount: 1, claimsTotal: 400 } },
		{
			do: "next",
			expect: {
				step: "quote",
				progress: 83,
				history: [
					"product",
					"applicant",
					"vehicle",
					"driving-history",
					"claims",
					"quote",
				],
			},
		},
		{ do: "fill", data: acceptedQuote },
		{ do: "next", expect: { completed: true, progress: 100 } },
	],
};

const switchProduct: QuoteWalkthrough = {
	id: "switch-product",
	title:
		"Switching from car to life on the last step closes the completed car steps",
	steps: [
		{ do: "fill", data: { product: "auto" } },
		{ do: "next" },
		{ do: "fill", data: ada },
		{ do: "next" },
		{ do: "fill", data: car },
		{ do: "next", expect: { step: "quote", progress: 75 } },
		{
			// goTo validates the step it leaves.
			do: "goTo",
			step: "product",
			refused: true,
			expect: {
				step: "quote",
				errors: {
					email: "Enter an email address for the quote",
					acceptQuote: "Accept the quote to finish",
				},
				statuses: { quote: "error" },
				banner: null,
				history: ["product", "applicant", "vehicle", "quote"],
			},
		},
		{
			do: "goTo",
			step: "product",
			options: { skipValidation: true },
			expect: {
				step: "product",
				errors: [],
				statuses: { product: "completed", quote: "visited" },
				progress: 75,
				// A jump is a move forward in the history, also to the first step.
				history: ["product", "applicant", "vehicle", "quote", "product"],
				navigation: { isFirstStep: true, canGoPrevious: true },
			},
		},
		{
			do: "fill",
			data: { product: "life" },
			expect: {
				statuses: { vehicle: "completed", health: "skipped" },
				progress: 75,
				navigation: {
					availableSteps: ["product", "applicant", "health", "quote"],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "applicant",
				// The car step is closed, the health step open: 2 of 4.
				statuses: {
					applicant: "completed",
					vehicle: "skipped",
					health: "pristine",
					"medical-exam": "skipped",
					quote: "visited",
				},
				progress: 50,
			},
		},
		{
			do: "next",
			expect: {
				step: "health",
				progress: 50,
				statuses: { health: "active", vehicle: "skipped" },
			},
		},
		{ do: "fill", data: { coverAmount: "100000" } },
		{
			do: "next",
			expect: {
				step: "quote",
				progress: 75,
				history: [
					"product",
					"applicant",
					"vehicle",
					"quote",
					"product",
					"applicant",
					"health",
					"quote",
				],
			},
		},
		// Back walks the history, which still holds the car step.
		{ do: "previous", expect: { step: "health" } },
		{ do: "previous", expect: { step: "applicant" } },
		{
			do: "previous",
			expect: {
				step: "product",
				history: ["product", "applicant", "vehicle", "quote", "product"],
			},
		},
		{
			do: "previous",
			expect: {
				step: "quote",
				history: ["product", "applicant", "vehicle", "quote"],
			},
		},
		{
			// The car step is no part of this quote any more: Back passes over it.
			do: "previous",
			expect: {
				step: "applicant",
				statuses: { vehicle: "skipped" },
				history: ["product", "applicant"],
			},
		},
		{ do: "next", expect: { step: "health" } },
		{ do: "next", expect: { step: "quote", progress: 75 } },
		{ do: "fill", data: acceptedQuote },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				statuses: {
					product: "completed",
					applicant: "completed",
					vehicle: "skipped",
					health: "completed",
					quote: "completed",
				},
				// The answers of the abandoned product are kept.
				data: { product: "life", vehicleMake: "Mini", vehicleYear: 2019 },
			},
		},
	],
};

const goToDisabledStep: QuoteWalkthrough = {
	id: "go-to-disabled-step",
	title:
		"A jump to a disabled step is refused; forced with skipGuards, the step is left skipped behind",
	steps: [
		{ do: "fill", data: { product: "auto" } },
		{ do: "next" },
		{ do: "fill", data: ada },
		{
			do: "goTo",
			step: "driving-history",
			refused: true,
			expect: {
				step: "applicant",
				banner: 'Step "driving-history" is not enabled',
				errors: [],
				statuses: { applicant: "active", "driving-history": "skipped" },
				progress: 25,
				history: ["product", "applicant"],
				events: ["error:WizardNavigationError"],
			},
		},
		{
			do: "goTo",
			step: "driving-history",
			options: { skipGuards: true },
			expect: {
				step: "driving-history",
				banner: null,
				// The current step is never "skipped", whatever its guard says, so
				// it counts: 1 of 5.
				statuses: {
					applicant: "visited",
					vehicle: "pristine",
					"driving-history": "active",
				},
				progress: 20,
				isLastStep: false,
				history: ["product", "applicant", "driving-history"],
				navigation: {
					canGoNext: true,
					canGoPrevious: true,
					isLastStep: false,
					// A binding asks the guards, and they say no.
					availableSteps: ["product", "applicant", "vehicle", "quote"],
				},
			},
		},
		{ do: "fill", data: { licenceYears: 20, penaltyPoints: 3 } },
		{
			do: "next",
			expect: {
				step: "quote",
				// Left behind, the step is skipped although it was just completed:
				// 1 of 4.
				statuses: {
					applicant: "visited",
					vehicle: "pristine",
					"driving-history": "skipped",
					quote: "active",
				},
				progress: 25,
				history: ["product", "applicant", "driving-history", "quote"],
				data: { licenceYears: 20 },
			},
		},
		{
			// Back passes over the history entry that is disabled.
			do: "previous",
			expect: {
				step: "applicant",
				statuses: { applicant: "active", quote: "visited" },
				history: ["product", "applicant"],
			},
		},
		{ do: "next", expect: { step: "vehicle", progress: 50 } },
		{ do: "fill", data: car },
		{ do: "next", expect: { step: "quote", progress: 75 } },
		{ do: "fill", data: acceptedQuote },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				statuses: { "driving-history": "skipped" },
			},
		},
	],
};

const namedDriverRemoved: QuoteWalkthrough = {
	id: "named-driver-removed",
	title:
		"Removing the named driver on the named driver step: the guard of the current step flips",
	steps: [
		{ do: "fill", data: { product: "auto" } },
		{ do: "next" },
		{ do: "fill", data: ada },
		{ do: "next" },
		{ do: "fill", data: { ...car, addNamedDriver: true } },
		{
			do: "next",
			expect: {
				step: "named-driver",
				progress: 60,
				visibleFields: ["addNamedDriver", "namedDriverName", "namedDriverAge"],
				navigation: {
					availableSteps: [
						"product",
						"applicant",
						"vehicle",
						"named-driver",
						"quote",
					],
				},
			},
		},
		{
			do: "fill",
			data: { namedDriverName: "Charles Babbage", namedDriverAge: 19 },
		},
		{
			do: "fill",
			data: { addNamedDriver: false },
			expect: {
				step: "named-driver",
				visibleFields: ["addNamedDriver"],
				// Hidden, not cleared.
				data: { namedDriverName: "Charles Babbage", namedDriverAge: 19 },
				// The wizard stays on a step its guard now rules out.
				statuses: { "named-driver": "active", "driving-history": "skipped" },
				progress: 60,
				isLastStep: false,
				navigation: {
					canGoNext: true,
					isLastStep: false,
					availableSteps: ["product", "applicant", "vehicle", "quote"],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "quote",
				errors: [],
				// 3 of 4: the step that was just left does not count any more.
				statuses: {
					vehicle: "completed",
					"named-driver": "skipped",
					"driving-history": "skipped",
				},
				progress: 75,
				history: ["product", "applicant", "vehicle", "named-driver", "quote"],
			},
		},
		{
			do: "previous",
			expect: {
				step: "vehicle",
				data: { addNamedDriver: false },
				history: ["product", "applicant", "vehicle"],
			},
		},
		{ do: "fill", data: { addNamedDriver: true } },
		{
			do: "next",
			expect: {
				step: "named-driver",
				// The driver is back with the answers that were typed before, and
				// being 19 opens the driving history: 3 of 6.
				data: { namedDriverName: "Charles Babbage", namedDriverAge: 19 },
				visibleFields: ["addNamedDriver", "namedDriverName", "namedDriverAge"],
				statuses: {
					"named-driver": "active",
					"driving-history": "pristine",
				},
				progress: 50,
			},
		},
		{ do: "next", expect: { step: "driving-history", progress: 67 } },
		{
			do: "reset",
			expect: {
				step: "product",
				completed: false,
				progress: 0,
				data: initialInsuranceQuoteData,
				statuses: {
					product: "active",
					applicant: "pristine",
					vehicle: "skipped",
					"named-driver": "skipped",
					"driving-history": "skipped",
					quote: "pristine",
				},
				history: ["product"],
				events: ["reset", "enter:product"],
				navigation: {
					canGoPrevious: false,
					availableSteps: ["product", "applicant", "quote"],
				},
			},
		},
	],
};

// FINDING-16. A jump over an enabled step leaves it "pristine", and the
// percentage of the finished wizard is counted with it.
const finishedBelowHundred: KnownIssue = {
	finding:
		"FINDING-16: a finished wizard reports less than 100% when an enabled step was never completed",
	observed: { progress: 50 },
};

const jumpToQuote: QuoteWalkthrough = {
	id: "jump-to-quote",
	title: "A jump from the applicant straight to the quote, and finishing there",
	steps: [
		{ do: "fill", data: { product: "auto" } },
		{ do: "next" },
		{
			// The applicant step is invalid: goTo does not leave it.
			do: "goTo",
			step: "quote",
			refused: true,
			expect: {
				step: "applicant",
				errors: ["fullName", "age"],
				statuses: { applicant: "error", quote: "pristine" },
			},
		},
		{ do: "fill", data: ada },
		{
			do: "goTo",
			step: "quote",
			expect: {
				step: "quote",
				errors: [],
				isLastStep: true,
				// The car step is enabled and was jumped over.
				statuses: {
					product: "completed",
					applicant: "visited",
					vehicle: "pristine",
					quote: "active",
				},
				progress: 25,
				history: ["product", "applicant", "quote"],
			},
		},
		{ do: "fill", data: acceptedQuote },
		{
			do: "next",
			expect: {
				step: "quote",
				completed: true,
				statuses: {
					product: "completed",
					applicant: "visited",
					vehicle: "pristine",
					quote: "completed",
				},
				progress: 100,
				events: ["complete"],
			},
			knownIssue: finishedBelowHundred,
		},
	],
};

const rulesUnavailable: QuoteWalkthrough = {
	id: "rules-unavailable",
	title:
		"A guard that throws: reported by the moves that pass it, refusing the move that needs it",
	options: { rulesUnavailable: true },
	steps: [
		{ do: "fill", data: { product: "life" } },
		{
			// No age yet: the rule is not consulted.
			do: "next",
			expect: {
				step: "applicant",
				banner: null,
				statuses: { health: "pristine", "medical-exam": "skipped" },
			},
		},
		{ do: "fill", data: { fullName: "Alan Turing", age: 55 } },
		{
			do: "next",
			expect: {
				// The move does not need the exam rule: it goes through. The
				// statuses are refreshed afterwards, and the guard that throws
				// there is reported and leaves its step as it was.
				step: "health",
				banner: RULES_UNAVAILABLE,
				errors: [],
				statuses: {
					applicant: "completed",
					health: "active",
					"medical-exam": "skipped",
				},
				progress: 50,
				events: ["leave:applicant", "enter:health", "error:Error"],
			},
		},
		{ do: "fill", data: { coverAmount: "250000" } },
		{
			do: "next",
			refused: true,
			expect: {
				// This move has to know whether the exam step is next.
				step: "health",
				completed: false,
				banner: RULES_UNAVAILABLE,
				errors: [],
				statuses: { health: "active", "medical-exam": "skipped" },
				progress: 50,
				history: ["product", "applicant", "health"],
				events: ["error:Error"],
			},
		},
		{
			do: "previous",
			expect: {
				step: "applicant",
				banner: RULES_UNAVAILABLE,
				statuses: { health: "visited" },
				history: ["product", "applicant"],
			},
		},
		{ do: "previous", expect: { step: "product" } },
		// Another product does not need the rule: the wizard works again.
		{ do: "fill", data: { product: "home" } },
		{
			do: "next",
			expect: {
				step: "applicant",
				banner: null,
				statuses: { health: "skipped", property: "pristine" },
				events: ["leave:product", "enter:applicant"],
			},
		},
		{
			do: "next",
			expect: {
				step: "property",
				banner: null,
				progress: 50,
				navigation: {
					availableSteps: ["product", "applicant", "property", "quote"],
				},
			},
		},
	],
};

// FINDING-17. `goNext()`, `submit()` and `goTo()` refuse a finished wizard;
// `goPrevious()` moves it.
const backOnFinishedWizard: KnownIssue = {
	finding:
		"FINDING-17: goPrevious() and goBack() move a completed wizard, which every other navigation refuses",
	observed: { result: "ok", step: "vehicle", banner: null },
};

const finishedQuote: QuoteWalkthrough = {
	id: "finished-quote",
	title: "A finished quote refuses every move, Back included",
	steps: [
		{ do: "fill", data: { product: "auto" } },
		{ do: "next" },
		{ do: "fill", data: ada },
		{ do: "next" },
		{ do: "fill", data: car },
		{ do: "next", expect: { step: "quote" } },
		{ do: "fill", data: acceptedQuote },
		{
			do: "next",
			expect: {
				step: "quote",
				completed: true,
				progress: 100,
				history: ["product", "applicant", "vehicle", "quote"],
				navigation: { canGoNext: false, isLastStep: true },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "quote",
				completed: true,
				banner: "Wizard is already completed",
				progress: 100,
			},
		},
		{
			do: "goTo",
			step: "product",
			options: { skipValidation: true, skipGuards: true },
			refused: true,
			expect: {
				step: "quote",
				completed: true,
				banner: "Wizard is already completed",
			},
		},
		{
			do: "previous",
			refused: true,
			expect: {
				step: "quote",
				completed: true,
				banner: "Wizard is already completed",
				progress: 100,
			},
			knownIssue: backOnFinishedWizard,
		},
		{
			// Starting over is always possible.
			do: "cancel",
			expect: {
				step: "product",
				completed: false,
				banner: null,
				progress: 0,
				data: initialInsuranceQuoteData,
				statuses: {
					product: "active",
					applicant: "pristine",
					vehicle: "skipped",
					quote: "pristine",
				},
				history: ["product"],
				events: ["cancel", "reset", "enter:product"],
				navigation: {
					canGoNext: true,
					canGoPrevious: false,
					isLastStep: false,
					availableSteps: ["product", "applicant", "quote"],
				},
			},
		},
	],
};

export const insuranceQuoteWalkthroughs: QuoteWalkthrough[] = [
	autoYoungDriver,
	autoNamedYoungDriver,
	homeWithClaims,
	lifeOverFifty,
	lifeSmoker,
	validationFailures,
	validationFailuresOtherProducts,
	answersChangedAfterBack,
	switchProduct,
	goToDisabledStep,
	namedDriverRemoved,
	rulesUnavailable,
	jumpToQuote,
	finishedQuote,
];
