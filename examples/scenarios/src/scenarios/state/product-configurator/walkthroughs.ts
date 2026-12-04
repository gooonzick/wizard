import type { Walkthrough } from "../../../types";
import { initialLaptopData, type LaptopData } from "./types";

type LaptopWalkthrough = Walkthrough<LaptopData>;

const CONFIRM = "Confirm the configuration to place the order";

/** An Air with the small chip, as far as the delivery step. */
const airSpecs: Partial<LaptopData> = {
	chip: "m3",
	memory: "16gb",
	storage: "512gb",
};

const configureAndOrder: LaptopWalkthrough = {
	id: "configure-and-order",
	title: "Each step offers what fits the answers before it",
	steps: [
		{
			expect: {
				step: "model",
				progress: 0,
				summary: null,
				options: { model: ["air", "pro", "studio"] },
				// No trade-in, no trade-in step.
				statuses: { model: "active", "trade-in": "skipped" },
				fixture: { orders: [] },
			},
		},
		{ do: "fill", data: { model: "air" } },
		{
			do: "next",
			expect: {
				step: "specs",
				progress: 20,
				// The memory depends on the chip, and no chip is chosen yet.
				options: {
					chip: ["m3", "m3-plus"],
					memory: [],
					storage: ["256gb", "512gb"],
				},
			},
		},
		{
			do: "fill",
			data: { chip: "m3" },
			expect: { options: { memory: ["8gb", "16gb"] } },
		},
		{ do: "fill", data: { memory: "16gb", storage: "512gb" } },
		{
			do: "next",
			expect: {
				step: "accessories",
				progress: 40,
				options: { charger: ["35w", "70w"], sleeve: ["sleeve-13"] },
			},
		},
		{ do: "fill", data: { charger: "35w" } },
		{
			// The sleeve is optional, and the trade-in step is passed over.
			do: "next",
			expect: {
				step: "delivery",
				progress: 60,
				visibleFields: ["delivery"],
				history: ["model", "specs", "accessories", "delivery"],
			},
		},
		{
			do: "fill",
			data: { delivery: "pickup" },
			expect: {
				visibleFields: ["delivery", "store"],
				options: { store: ["berlin", "munich", "hamburg"] },
			},
		},
		{
			do: "next",
			refused: true,
			expect: { step: "delivery", errors: { store: "Choose a store" } },
		},
		{ do: "fill", data: { store: "hamburg" } },
		{
			do: "next",
			expect: { step: "review", isLastStep: true, progress: 80 },
		},
		{
			do: "validateAll",
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["review"],
					firstInvalidStepId: "review",
				},
				// A dry run: nothing is shown on the step.
				errors: [],
				isValid: true,
			},
		},
		{ do: "fill", data: { confirmed: true } },
		{
			do: "validateAll",
			expect: {
				summary: { valid: true, invalidStepIds: [], firstInvalidStepId: null },
			},
		},
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: {
					orders: [
						{
							...initialLaptopData,
							model: "air",
							chip: "m3",
							memory: "16gb",
							storage: "512gb",
							charger: "35w",
							delivery: "pickup",
							store: "hamburg",
							confirmed: true,
						},
					],
				},
			},
		},
	],
};

const reviewFindsUntouchedSteps: LaptopWalkthrough = {
	id: "review-finds-untouched-steps",
	title: "validateAll reports steps nobody has visited, and can mark them",
	steps: [
		{
			do: "validateAll",
			expect: {
				step: "model",
				summary: {
					valid: false,
					// Every step on the path, visited or not. The trade-in step is
					// disabled, so its empty serial number is nobody's problem.
					invalidStepIds: [
						"model",
						"specs",
						"accessories",
						"delivery",
						"review",
					],
					firstInvalidStepId: "model",
				},
				// A dry run changes nothing on screen.
				errors: [],
				isValid: true,
				progress: 0,
				statuses: {
					model: "active",
					specs: "pristine",
					accessories: "pristine",
					"trade-in": "skipped",
					delivery: "pristine",
					review: "pristine",
				},
			},
		},
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: { valid: false, firstInvalidStepId: "model" },
				statuses: {
					model: "error",
					specs: "error",
					accessories: "error",
					"trade-in": "skipped",
					delivery: "error",
					review: "error",
				},
				// The statuses are all it writes: the current step is marked, but
				// it has no messages and still counts as valid.
				errors: [],
				isValid: true,
				progress: 0,
			},
		},
		{ do: "fill", data: { model: "air" } },
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["specs", "accessories", "delivery", "review"],
					firstInvalidStepId: "specs",
				},
				// The run takes its own mark off the step it now finds valid,
				// and the step is what it was before: the one the user is on.
				// The others are still invalid and keep theirs.
				statuses: {
					model: "active",
					specs: "error",
					accessories: "error",
					"trade-in": "skipped",
					delivery: "error",
					review: "error",
				},
				// Still nothing but the statuses.
				errors: [],
				isValid: true,
				progress: 0,
			},
		},
		{
			// Nothing is left for validate() to take off.
			do: "validate",
			expect: { isValid: true, errors: [], statuses: { model: "active" } },
		},
		{
			// On to the first step that needs attention.
			do: "goTo",
			step: "specs",
			expect: {
				step: "specs",
				// Entering a step marked "error" makes it the active one.
				statuses: { model: "visited", specs: "active", accessories: "error" },
				options: { chip: ["m3", "m3-plus"] },
				history: ["model", "specs"],
			},
		},
		{ do: "fill", data: { chip: "m3-plus", memory: "32gb", storage: "256gb" } },
		{
			do: "next",
			expect: {
				step: "accessories",
				statuses: { specs: "completed", accessories: "active" },
				// The model step was left by a jump: visited, not completed.
				progress: 20,
			},
		},
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["accessories", "delivery", "review"],
					firstInvalidStepId: "accessories",
				},
				statuses: {
					model: "visited",
					specs: "completed",
					accessories: "error",
					delivery: "error",
					review: "error",
				},
			},
		},
	],
};

const newModelEmptiesFinishedSteps: LaptopWalkthrough = {
	id: "new-model-empties-finished-steps",
	title:
		"A new model clears finished steps, and the review sends the user back",
	steps: [
		{ do: "fill", data: { model: "air" } },
		{ do: "next" },
		{ do: "fill", data: airSpecs },
		{ do: "next" },
		{ do: "fill", data: { charger: "35w", sleeve: "sleeve-13" } },
		{ do: "next", expect: { step: "delivery" } },
		{ do: "fill", data: { delivery: "courier" } },
		{
			do: "next",
			expect: {
				step: "review",
				progress: 80,
				statuses: {
					model: "completed",
					specs: "completed",
					accessories: "completed",
					delivery: "completed",
					review: "active",
				},
			},
		},
		{
			// A jump validates the step it leaves, and the review is not
			// confirmed.
			do: "goTo",
			step: "model",
			refused: true,
			expect: {
				step: "review",
				errors: { confirmed: CONFIRM },
				statuses: { review: "error" },
			},
		},
		{
			do: "goTo",
			step: "model",
			options: { skipValidation: true },
			expect: {
				step: "model",
				errors: [],
				statuses: { model: "completed", review: "visited" },
			},
		},
		{
			do: "fill",
			data: { model: "studio" },
			expect: {
				// The chip went, and the memory and the charger with it. What was
				// chosen on the delivery step does not depend on the model.
				data: {
					chip: "",
					memory: "",
					storage: "",
					charger: "",
					sleeve: "",
					delivery: "courier",
				},
				// Their steps still look finished.
				statuses: { specs: "completed", accessories: "completed" },
				progress: 80,
			},
		},
		{
			// Back to the review over two steps that are empty now: a jump only
			// validates the step it leaves.
			do: "goTo",
			step: "review",
			expect: { step: "review", progress: 80, statuses: { review: "active" } },
		},
		{
			do: "validateAll",
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["specs", "accessories", "review"],
					firstInvalidStepId: "specs",
				},
				statuses: { specs: "completed", accessories: "completed" },
				progress: 80,
				errors: [],
			},
		},
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				statuses: {
					model: "completed",
					specs: "error",
					accessories: "error",
					delivery: "completed",
					review: "error",
				},
				// The progress follows the statuses: 2 of 5.
				progress: 40,
			},
		},
		{
			// The review validates the whole configuration, so Finish is refused
			// whether or not anybody pressed "Validate all".
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				errors: {
					chip: "Choose a chip",
					memory: "Choose the memory",
					storage: "Choose the storage",
					charger: "Choose a charger",
					confirmed: CONFIRM,
				},
				fixture: { orders: [] },
			},
		},
		{
			// To the first invalid step. A plain jump is refused for the same
			// reason as Finish…
			do: "goTo",
			step: "specs",
			refused: true,
			expect: {
				step: "review",
				errors: ["chip", "memory", "storage", "charger", "confirmed"],
			},
		},
		{
			// …so the jump away from an invalid review skips its validation.
			do: "goTo",
			step: "specs",
			options: { skipValidation: true },
			expect: {
				step: "specs",
				errors: [],
				statuses: { specs: "active", accessories: "error", review: "visited" },
				options: {
					chip: ["m3-max", "m3-ultra"],
					memory: [],
					storage: ["1tb", "2tb"],
				},
				data: { chip: "", storage: "" },
			},
		},
		{ do: "fill", data: { chip: "m3-ultra", memory: "128gb", storage: "2tb" } },
		{
			do: "next",
			expect: {
				step: "accessories",
				statuses: { specs: "completed", accessories: "active" },
				options: { charger: ["140w"], sleeve: ["sleeve-16"] },
			},
		},
		{ do: "fill", data: { charger: "140w" } },
		{
			do: "next",
			expect: {
				step: "delivery",
				statuses: { accessories: "completed", delivery: "completed" },
				progress: 80,
			},
		},
		{ do: "next", expect: { step: "review" } },
		{ do: "fill", data: { confirmed: true } },
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: { valid: true, invalidStepIds: [], firstInvalidStepId: null },
				statuses: { review: "active" },
			},
		},
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: {
					orders: [
						{
							...initialLaptopData,
							model: "studio",
							chip: "m3-ultra",
							memory: "128gb",
							storage: "2tb",
							charger: "140w",
							delivery: "courier",
							confirmed: true,
						},
					],
				},
			},
		},
	],
};

const newModelKeepsWhatFits: LaptopWalkthrough = {
	id: "new-model-keeps-what-fits",
	title: "A choice the new model also offers is kept",
	steps: [
		{ do: "fill", data: { model: "air" } },
		{ do: "next" },
		{ do: "fill", data: { chip: "m3-plus", memory: "16gb", storage: "512gb" } },
		{ do: "next" },
		{ do: "fill", data: { charger: "70w", sleeve: "sleeve-13" } },
		{ do: "next", expect: { step: "delivery" } },
		{
			do: "goTo",
			step: "model",
			options: { skipValidation: true },
			expect: { step: "model" },
		},
		{
			do: "fill",
			data: { model: "pro" },
			expect: {
				// The Pro comes with this chip and this storage too. Only the
				// sleeve is the wrong size.
				data: {
					chip: "m3-plus",
					memory: "16gb",
					storage: "512gb",
					charger: "70w",
					sleeve: "",
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "specs",
				options: {
					chip: ["m3-plus", "m3-max"],
					memory: ["16gb", "32gb"],
					storage: ["512gb", "1tb"],
				},
				data: { chip: "m3-plus", memory: "16gb", storage: "512gb" },
			},
		},
		{
			do: "fill",
			data: { chip: "m3-max" },
			expect: {
				// The second link of the chain on its own: the chip takes the
				// memory and the charger with it, the storage stays.
				data: { memory: "", storage: "512gb", charger: "" },
				options: { memory: ["32gb", "64gb"] },
				statuses: { accessories: "completed" },
			},
		},
		{
			do: "next",
			refused: true,
			expect: { step: "specs", errors: { memory: "Choose the memory" } },
		},
		{ do: "fill", data: { memory: "64gb" } },
		{
			do: "next",
			expect: {
				step: "accessories",
				options: { charger: ["140w"], sleeve: ["sleeve-14"] },
				data: { charger: "", sleeve: "" },
			},
		},
		{
			do: "next",
			refused: true,
			expect: { errors: { charger: "Choose a charger" } },
		},
		{ do: "fill", data: { charger: "140w", sleeve: "sleeve-14" } },
		{ do: "next", expect: { step: "delivery", errors: [] } },
	],
};

const tradeInJoinsTheReview: LaptopWalkthrough = {
	id: "trade-in-joins-the-review",
	title:
		"validateAll asks the guards itself: a step is counted while it is enabled",
	steps: [
		{
			do: "fill",
			data: { model: "pro", tradeIn: true },
			// A function guard is evaluated again when the wizard navigates.
			expect: { statuses: { "trade-in": "skipped" } },
		},
		{
			do: "validateAll",
			expect: {
				summary: {
					valid: false,
					// The trade-in step is in, although its status still says
					// "skipped": validateAll evaluates the guard with the data as
					// it is.
					invalidStepIds: [
						"specs",
						"accessories",
						"trade-in",
						"delivery",
						"review",
					],
					firstInvalidStepId: "specs",
				},
				statuses: { "trade-in": "skipped" },
			},
		},
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				statuses: {
					// Valid, so it is left alone.
					model: "active",
					specs: "error",
					accessories: "error",
					"trade-in": "error",
					delivery: "error",
					review: "error",
				},
				progress: 0,
			},
		},
		{ do: "fill", data: { tradeIn: false } },
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: {
					invalidStepIds: ["specs", "accessories", "delivery", "review"],
				},
				// Not validated any more: the run takes the mark of the run
				// before off. It asked the guard itself and knows that the step
				// is off the path, so the step is "skipped" at once, without a
				// navigation, and does not count: 0 of 5.
				statuses: {
					model: "active",
					specs: "error",
					accessories: "error",
					"trade-in": "skipped",
					delivery: "error",
					review: "error",
				},
				progress: 0,
				navigation: {
					availableSteps: [
						"model",
						"specs",
						"accessories",
						"delivery",
						"review",
					],
				},
			},
		},
		{ do: "fill", data: { tradeIn: true } },
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: {
					invalidStepIds: [
						"specs",
						"accessories",
						"trade-in",
						"delivery",
						"review",
					],
				},
				// On the path again and still without a serial number.
				statuses: { "trade-in": "error" },
			},
		},
		{ do: "fill", data: { tradeIn: false } },
		{
			do: "next",
			expect: {
				step: "specs",
				// The navigation asks the guards, as ever: the mark goes with it.
				statuses: { model: "completed", "trade-in": "skipped" },
				progress: 20,
			},
		},
		{ do: "previous", expect: { step: "model" } },
		{ do: "fill", data: { tradeIn: true } },
		{
			do: "next",
			expect: {
				step: "specs",
				// On the path now: 1 of 6.
				statuses: { "trade-in": "pristine" },
				progress: 17,
			},
		},
		{ do: "fill", data: { chip: "m3-max", memory: "32gb", storage: "1tb" } },
		{ do: "next", expect: { step: "accessories" } },
		{ do: "fill", data: { charger: "140w" } },
		{
			do: "next",
			expect: { step: "trade-in", visibleFields: ["tradeInSerial"] },
		},
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					tradeInSerial: "Enter the serial number of the device you trade in",
				},
			},
		},
		{ do: "fill", data: { tradeInSerial: "C02XK0AAJGH5" } },
		{ do: "next", expect: { step: "delivery" } },
		{ do: "fill", data: { delivery: "courier" } },
		{ do: "next", expect: { step: "review", progress: 83 } },
		{
			do: "validateAll",
			expect: {
				summary: { invalidStepIds: ["review"], firstInvalidStepId: "review" },
			},
		},
		{
			do: "goTo",
			step: "model",
			options: { skipValidation: true },
			expect: { step: "model" },
		},
		{ do: "fill", data: { tradeIn: false } },
		{
			do: "goTo",
			step: "review",
			expect: {
				step: "review",
				// Off the path again, finished or not: 4 of 5.
				statuses: { "trade-in": "skipped" },
				progress: 80,
				// What was typed there is kept.
				data: { tradeInSerial: "C02XK0AAJGH5" },
			},
		},
		{ do: "fill", data: { confirmed: true } },
		{
			do: "validateAll",
			expect: {
				summary: { valid: true, invalidStepIds: [], firstInvalidStepId: null },
			},
		},
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				statuses: { "trade-in": "skipped" },
			},
		},
	],
};

const savedConfigurationIsOutdated: LaptopWalkthrough = {
	id: "saved-configuration-is-outdated",
	title: "A saved configuration holds a chip that is no longer on offer",
	steps: [
		{
			do: "reset",
			to: "last-year",
			expect: {
				step: "model",
				// Taken as it is: reset(data) is no data change, so nothing looked
				// at whether the chip still exists.
				data: { model: "air", chip: "m2", memory: "8gb", charger: "35w" },
			},
		},
		{
			do: "validateAll",
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["specs", "accessories", "review"],
					firstInvalidStepId: "specs",
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "specs",
				// The select shows its placeholder for a value it has no option
				// for; the data keeps the value. Nothing is offered for the
				// memory of a chip that does not exist.
				options: {
					chip: ["m3", "m3-plus"],
					memory: [],
					storage: ["256gb", "512gb"],
				},
				data: { chip: "m2", memory: "8gb", storage: "256gb" },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "specs",
				errors: {
					chip: "This model does not come with that chip",
					memory: "This chip does not take that much memory",
				},
			},
		},
		{
			do: "fill",
			data: { chip: "m3" },
			expect: {
				// The memory and the charger of last year fit the new chip: kept.
				data: { chip: "m3", memory: "8gb", charger: "35w" },
				options: { memory: ["8gb", "16gb"] },
			},
		},
		{
			do: "validateAll",
			expect: {
				summary: { invalidStepIds: ["review"], firstInvalidStepId: "review" },
			},
		},
		{ do: "next", expect: { step: "accessories", errors: [] } },
		{ do: "next", expect: { step: "delivery" } },
		{ do: "next", expect: { step: "review" } },
		{ do: "fill", data: { confirmed: true } },
		{ do: "next", expect: { completed: true, progress: 100 } },
	],
};

const pickupStoreFollowsModel: LaptopWalkthrough = {
	id: "pickup-store-follows-model",
	title:
		"The store is cleared when the model is not in stock there, or nothing is picked up",
	steps: [
		{ do: "fill", data: { model: "air" } },
		{ do: "next" },
		{ do: "fill", data: airSpecs },
		{ do: "next" },
		{ do: "fill", data: { charger: "35w" } },
		{ do: "next", expect: { step: "delivery" } },
		{ do: "fill", data: { delivery: "pickup" } },
		{ do: "fill", data: { store: "hamburg" } },
		{ do: "next", expect: { step: "review" } },
		{
			do: "goTo",
			step: "model",
			options: { skipValidation: true },
			expect: { step: "model" },
		},
		{
			do: "fill",
			data: { model: "studio" },
			// Only Berlin has the Studio.
			expect: { data: { delivery: "pickup", store: "", chip: "" } },
		},
		{
			do: "validateAll",
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["specs", "accessories", "delivery", "review"],
					firstInvalidStepId: "specs",
				},
			},
		},
		{
			do: "goTo",
			step: "delivery",
			expect: {
				step: "delivery",
				visibleFields: ["delivery", "store"],
				options: { store: ["berlin"] },
				data: { store: "" },
			},
		},
		{
			do: "next",
			refused: true,
			expect: { errors: { store: "Choose a store" } },
		},
		{ do: "fill", data: { store: "berlin" } },
		{
			do: "fill",
			data: { delivery: "courier" },
			expect: {
				visibleFields: ["delivery"],
				// Hiding a field does not clear it: the cascading reset does.
				data: { store: "" },
			},
		},
		{
			do: "fill",
			data: { delivery: "pickup" },
			expect: {
				visibleFields: ["delivery", "store"],
				options: { store: ["berlin"] },
				data: { store: "" },
			},
		},
	],
};

export const laptopWalkthroughs: LaptopWalkthrough[] = [
	configureAndOrder,
	reviewFindsUntouchedSteps,
	newModelEmptiesFinishedSteps,
	newModelKeepsWhatFits,
	tradeInJoinsTheReview,
	savedConfigurationIsOutdated,
	pickupStoreFollowsModel,
];
