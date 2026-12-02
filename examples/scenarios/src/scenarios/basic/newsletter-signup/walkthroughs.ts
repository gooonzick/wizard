import type { Walkthrough } from "../../../types";
import type { NewsletterData } from "./types";

const happyPath: Walkthrough<NewsletterData> = {
	id: "happy-path",
	title: "Subscribes with valid data",
	steps: [
		{
			expect: {
				step: "email",
				completed: false,
				isLastStep: false,
				progress: 0,
				errors: [],
				banner: null,
				statuses: {
					email: "active",
					preferences: "pristine",
					confirm: "pristine",
				},
				visibleFields: ["email", "name"],
				data: { email: "", name: "", frequency: "", productNews: false },
				history: ["email"],
				events: ["enter:email"],
			},
		},
		{ do: "fill", data: { email: "ada@example.com", name: "Ada" } },
		{
			do: "next",
			expect: {
				step: "preferences",
				progress: 33,
				isLastStep: false,
				statuses: { email: "completed", preferences: "active" },
				visibleFields: ["frequency", "productNews"],
				events: ["leave:email", "enter:preferences"],
			},
		},
		{ do: "fill", data: { frequency: "weekly", productNews: true } },
		{
			do: "next",
			expect: {
				step: "confirm",
				progress: 67,
				isLastStep: true,
				visibleFields: [],
				history: ["email", "preferences", "confirm"],
			},
		},
		{
			do: "next",
			expect: {
				step: "confirm",
				completed: true,
				progress: 100,
				statuses: {
					email: "completed",
					preferences: "completed",
					confirm: "completed",
				},
				data: {
					email: "ada@example.com",
					name: "Ada",
					frequency: "weekly",
					productNews: true,
				},
				events: ["complete"],
			},
		},
		{
			// A finished wizard refuses further navigation.
			do: "next",
			refused: true,
			expect: { completed: true, banner: "Wizard is already completed" },
		},
	],
};

const requiredFieldsRefused: Walkthrough<NewsletterData> = {
	id: "required-fields-refused",
	title: "Refuses to move on while a required field is empty",
	steps: [
		{
			do: "next",
			refused: true,
			expect: {
				step: "email",
				errors: { email: "email is required" },
				statuses: { email: "error", preferences: "pristine" },
				progress: 0,
				banner: null,
				events: ["error:WizardValidationError"],
			},
		},
		{ do: "fill", data: { email: "ada@example.com" } },
		{
			do: "next",
			expect: {
				step: "preferences",
				errors: [],
				statuses: { email: "completed" },
			},
		},
		{
			// The checkbox alone does not satisfy the required radio group.
			do: "fill",
			data: { productNews: true },
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "preferences",
				errors: { frequency: "Choose how often to receive emails" },
				statuses: { preferences: "error" },
				progress: 33,
			},
		},
		{ do: "fill", data: { frequency: "monthly" } },
		{ do: "next", expect: { step: "confirm", errors: [], progress: 67 } },
	],
};

const backAndForth: Walkthrough<NewsletterData> = {
	id: "back-and-forth",
	title: "Going back and forth keeps the entered data",
	steps: [
		{
			// There is nothing before the first step.
			do: "previous",
			refused: true,
			expect: { step: "email", banner: "No previous step available" },
		},
		{ do: "fill", data: { email: "ada@example.com", name: "Ada" } },
		{ do: "next", expect: { step: "preferences", banner: null } },
		{ do: "fill", data: { frequency: "daily" } },
		{
			do: "previous",
			expect: {
				step: "email",
				// A completed step stays completed when the user returns to it.
				statuses: { email: "completed", preferences: "visited" },
				progress: 33,
				data: { email: "ada@example.com", name: "Ada", frequency: "daily" },
				history: ["email"],
				visited: ["email", "preferences"],
				events: ["leave:preferences", "enter:email"],
			},
		},
		{ do: "fill", data: { name: "Ada Lovelace" } },
		{
			do: "next",
			expect: {
				step: "preferences",
				statuses: { email: "completed", preferences: "active" },
				data: { name: "Ada Lovelace", frequency: "daily" },
			},
		},
		{ do: "next", expect: { step: "confirm", isLastStep: true } },
		{
			do: "previous",
			expect: {
				step: "preferences",
				isLastStep: false,
				statuses: { preferences: "completed", confirm: "visited" },
				progress: 67,
			},
		},
		{ do: "fill", data: { frequency: "monthly", productNews: true } },
		{ do: "next", expect: { step: "confirm" } },
		{
			do: "next",
			expect: {
				completed: true,
				data: {
					email: "ada@example.com",
					name: "Ada Lovelace",
					frequency: "monthly",
					productNews: true,
				},
			},
		},
	],
};

const jumpResetCancel: Walkthrough<NewsletterData> = {
	id: "jump-reset-cancel",
	title: "Jumps between steps, then resets and cancels",
	steps: [
		{ do: "fill", data: { email: "ada@example.com" } },
		{ do: "next" },
		{ do: "fill", data: { frequency: "weekly" } },
		{ do: "next", expect: { step: "confirm" } },
		{
			do: "goTo",
			step: "email",
			expect: {
				step: "email",
				statuses: {
					email: "completed",
					preferences: "completed",
					confirm: "visited",
				},
				progress: 67,
				history: ["email", "preferences", "confirm", "email"],
				events: ["leave:confirm", "enter:email"],
			},
		},
		{
			// Back follows the history, not the step order: the user came here
			// from the last step.
			do: "previous",
			expect: {
				step: "confirm",
				statuses: { email: "completed", confirm: "active" },
				history: ["email", "preferences", "confirm"],
			},
		},
		{ do: "goTo", step: "email", expect: { step: "email" } },
		{ do: "fill", data: { email: "" } },
		{
			// goTo validates the step it leaves, like Next does.
			do: "goTo",
			step: "preferences",
			refused: true,
			expect: {
				step: "email",
				errors: ["email"],
				statuses: { email: "error" },
				progress: 33,
			},
		},
		{
			do: "goTo",
			step: "preferences",
			options: { skipValidation: true },
			expect: {
				step: "preferences",
				errors: [],
				statuses: { email: "visited", preferences: "completed" },
				events: ["leave:email", "enter:preferences"],
			},
		},
		{
			do: "goTo",
			step: "confirm",
			options: { skipValidation: true, skipGuards: true, skipLifecycle: true },
			// skipLifecycle: no leave / enter events.
			expect: { step: "confirm", events: [] },
		},
		{
			// The options of the previous jump do not stick.
			do: "goTo",
			step: "preferences",
			expect: {
				step: "preferences",
				events: ["leave:confirm", "enter:preferences"],
			},
		},
		{
			do: "reset",
			expect: {
				step: "email",
				completed: false,
				progress: 0,
				errors: [],
				statuses: {
					email: "active",
					preferences: "pristine",
					confirm: "pristine",
				},
				data: { email: "", name: "", frequency: "", productNews: false },
				history: ["email"],
				visited: ["email"],
				events: ["reset", "enter:email"],
			},
		},
		{ do: "fill", data: { email: "grace@example.com" } },
		{ do: "next", expect: { step: "preferences" } },
		{
			do: "cancel",
			expect: {
				step: "email",
				progress: 0,
				data: { email: "" },
				statuses: { email: "active", preferences: "pristine" },
				events: ["cancel", "reset", "enter:email"],
			},
		},
	],
};

const backInHistory: Walkthrough<NewsletterData> = {
	id: "back-in-history",
	title: "Goes back several history entries at once",
	// goBack(n) has no control in the runners.
	environments: ["machine"],
	steps: [
		{ do: "fill", data: { email: "ada@example.com" } },
		{ do: "next" },
		{ do: "fill", data: { frequency: "weekly" } },
		{ do: "next", expect: { step: "confirm" } },
		{
			do: "back",
			steps: 2,
			expect: {
				step: "email",
				statuses: {
					email: "completed",
					preferences: "completed",
					confirm: "visited",
				},
				progress: 67,
				history: ["email"],
			},
		},
		{
			do: "back",
			steps: 1,
			refused: true,
			expect: {
				step: "email",
				banner: "Cannot go back 1 steps, only 0 steps in history",
			},
		},
	],
};

export const newsletterWalkthroughs: Walkthrough<NewsletterData>[] = [
	happyPath,
	requiredFieldsRefused,
	backAndForth,
	jumpResetCancel,
	backInHistory,
];
