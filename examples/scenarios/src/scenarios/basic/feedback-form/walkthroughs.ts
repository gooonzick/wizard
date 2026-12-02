import type { KnownIssue, Walkthrough } from "../../../types";
import { type FeedbackData, initialFeedbackData } from "./types";

type FeedbackWalkthrough = Walkthrough<FeedbackData>;

const bugDetails: Partial<FeedbackData> = {
	summary: "The app crashes on launch",
	stepsToReproduce: "1. Install the update\n2. Open the app",
	severity: "major",
};

const ideaDetails: Partial<FeedbackData> = {
	summary: "Export the report as a PDF",
	useCase: "I send the monthly report to people without an account.",
};

const bugReport: FeedbackWalkthrough = {
	id: "bug-report",
	title: "Reports a bug and asks for a reply",
	steps: [
		{
			expect: {
				step: "topic",
				completed: false,
				isLastStep: false,
				isValid: true,
				progress: 0,
				errors: [],
				banner: null,
				statuses: {
					topic: "active",
					details: "pristine",
					rating: "pristine",
					contact: "pristine",
					review: "pristine",
				},
				visibleFields: ["topic", "area"],
				data: initialFeedbackData,
				fixture: { sent: [] },
				history: ["topic"],
				events: ["enter:topic"],
			},
		},
		{ do: "fill", data: { topic: "bug", area: "mobile" } },
		{
			do: "next",
			expect: {
				step: "details",
				progress: 20,
				statuses: { topic: "completed", details: "active" },
				// A bug is asked for its steps and its severity, not for a use case.
				visibleFields: ["summary", "stepsToReproduce", "severity"],
				events: ["leave:topic", "enter:details"],
			},
		},
		{ do: "fill", data: bugDetails },
		{
			do: "next",
			expect: {
				step: "rating",
				progress: 40,
				visibleFields: ["rating", "comment"],
			},
		},
		{ do: "fill", data: { rating: 2, comment: "Unusable since the update" } },
		{
			do: "next",
			expect: {
				step: "contact",
				progress: 60,
				visibleFields: ["wantsReply"],
				data: { wantsReply: false },
			},
		},
		{
			do: "fill",
			data: { wantsReply: true },
			expect: { visibleFields: ["wantsReply", "email"], data: { email: "" } },
		},
		{ do: "fill", data: { email: "ada@example.com" } },
		{
			do: "next",
			expect: {
				step: "review",
				progress: 80,
				isLastStep: true,
				isValid: true,
				errors: [],
				visibleFields: [],
				history: ["topic", "details", "rating", "contact", "review"],
			},
		},
		{
			do: "next",
			expect: {
				step: "review",
				completed: true,
				progress: 100,
				banner: null,
				errors: [],
				statuses: {
					topic: "completed",
					details: "completed",
					rating: "completed",
					contact: "completed",
					review: "completed",
				},
				fixture: {
					sent: [
						{
							topic: "bug",
							area: "mobile",
							summary: "The app crashes on launch",
							stepsToReproduce: "1. Install the update\n2. Open the app",
							severity: "major",
							rating: 2,
							comment: "Unusable since the update",
							replyTo: "ada@example.com",
						},
					],
				},
				events: ["complete"],
			},
		},
	],
};

const ideaWithoutReply: FeedbackWalkthrough = {
	id: "idea-without-reply",
	title: "Suggests an idea, with a comment instead of a rating",
	steps: [
		{ do: "fill", data: { topic: "idea", area: "web" } },
		{
			do: "next",
			expect: {
				step: "details",
				visibleFields: ["summary", "useCase"],
			},
		},
		{ do: "fill", data: ideaDetails },
		{ do: "next", expect: { step: "rating" } },
		// No rating: the comment alone satisfies "a rating or a comment".
		{ do: "fill", data: { comment: "Would save me an hour a month." } },
		{ do: "next", expect: { step: "contact", errors: [] } },
		// No reply requested: nothing to fill in.
		{ do: "next", expect: { step: "review", isLastStep: true, progress: 80 } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: {
					sent: [
						{
							topic: "idea",
							area: "web",
							summary: "Export the report as a PDF",
							useCase:
								"I send the monthly report to people without an account.",
							rating: null,
							comment: "Would save me an hour a month.",
							replyTo: null,
						},
					],
				},
			},
		},
	],
};

const praiseWithRating: FeedbackWalkthrough = {
	id: "praise-with-rating",
	title: "Praise needs a summary and a rating, nothing else",
	steps: [
		{ do: "fill", data: { topic: "praise", area: "api" } },
		{
			do: "next",
			expect: { step: "details", visibleFields: ["summary"] },
		},
		{ do: "fill", data: { summary: "The new webhooks are great" } },
		{ do: "next", expect: { step: "rating" } },
		// A high rating needs no comment.
		{ do: "fill", data: { rating: 5 } },
		{ do: "next", expect: { step: "contact" } },
		{ do: "next", expect: { step: "review" } },
		{
			do: "next",
			expect: {
				completed: true,
				fixture: {
					sent: [
						{
							topic: "praise",
							area: "api",
							summary: "The new webhooks are great",
							rating: 5,
							comment: "",
							replyTo: null,
						},
					],
				},
			},
		},
	],
};

const messagesAndFixes: FeedbackWalkthrough = {
	id: "messages-and-fixes",
	title: "Names every missing field, and forgets a message when it is fixed",
	steps: [
		{
			do: "next",
			refused: true,
			expect: {
				step: "topic",
				isValid: false,
				// One message of its own, one from the default template.
				errors: {
					topic: "Choose what your feedback is about",
					area: "Choose the product area",
				},
				statuses: { topic: "error", details: "pristine" },
				progress: 0,
				banner: null,
				events: ["error:WizardValidationError"],
			},
		},
		{
			// Typing does not validate: the errors are those of the last check.
			do: "fill",
			data: { topic: "bug" },
			expect: {
				isValid: false,
				errors: {
					topic: "Choose what your feedback is about",
					area: "Choose the product area",
				},
			},
		},
		{
			do: "validate",
			expect: {
				step: "topic",
				isValid: false,
				errors: { area: "Choose the product area" },
				// Still marked: only a check that passes clears the mark.
				statuses: { topic: "error" },
				banner: null,
				events: [],
			},
		},
		{ do: "fill", data: { area: "web" } },
		{
			do: "validate",
			expect: {
				step: "topic",
				isValid: true,
				errors: [],
				statuses: { topic: "active" },
			},
		},
		{ do: "next", expect: { step: "details", isValid: true, errors: [] } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "details",
				isValid: false,
				errors: {
					summary: "Sum up your feedback in a few words",
					stepsToReproduce: "Describe how to reproduce the bug",
					severity: "Choose how badly the bug affects you",
				},
				statuses: { topic: "completed", details: "error" },
				progress: 20,
			},
		},
		{
			// Too short: the second rule for the same field takes over.
			do: "fill",
			data: { summary: "Crash" },
		},
		{
			do: "validate",
			expect: {
				isValid: false,
				errors: {
					summary: "Use at least 10 characters for the summary",
					stepsToReproduce: "Describe how to reproduce the bug",
					severity: "Choose how badly the bug affects you",
				},
			},
		},
		{
			// Blanks are not an answer, however many there are.
			do: "fill",
			data: { summary: "            ", stepsToReproduce: "   " },
		},
		{
			do: "validate",
			expect: {
				isValid: false,
				errors: {
					summary: "Sum up your feedback in a few words",
					stepsToReproduce: "Describe how to reproduce the bug",
					severity: "Choose how badly the bug affects you",
				},
			},
		},
		{
			do: "fill",
			data: { summary: "The app crashes on launch", severity: "minor" },
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "details",
				errors: { stepsToReproduce: "Describe how to reproduce the bug" },
			},
		},
		{ do: "fill", data: { stepsToReproduce: "Open the app." } },
		{
			do: "next",
			expect: {
				step: "rating",
				isValid: true,
				errors: [],
				statuses: { details: "completed" },
				progress: 40,
			},
		},
	],
};

const ratingOrComment: FeedbackWalkthrough = {
	id: "rating-or-comment",
	title: "A form-level error: a rating or a comment, at least one of them",
	steps: [
		{ do: "fill", data: { topic: "praise", area: "web" } },
		{ do: "next" },
		{ do: "fill", data: { summary: "The search got better" } },
		{ do: "next", expect: { step: "rating" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "rating",
				isValid: false,
				// Not the name of a field: neither field alone is wrong.
				errors: { general: "Give a rating or write a comment" },
				visibleFields: ["rating", "comment"],
				statuses: { rating: "error" },
				banner: null,
			},
		},
		{ do: "fill", data: { rating: 9 } },
		{
			do: "validate",
			expect: { isValid: false, errors: { rating: "Rate from 1 to 5" } },
		},
		{ do: "fill", data: { rating: 2.5 } },
		{
			do: "validate",
			expect: { isValid: false, errors: { rating: "Rate from 1 to 5" } },
		},
		{ do: "fill", data: { rating: 1 } },
		{
			// A low rating has to be explained.
			do: "validate",
			expect: {
				isValid: false,
				errors: { comment: "Tell us what went wrong" },
			},
		},
		{ do: "fill", data: { comment: "It never finds anything." } },
		{
			do: "validate",
			expect: { isValid: true, errors: [], statuses: { rating: "active" } },
		},
		{
			// Both emptied again: blanks are no comment.
			do: "fill",
			data: { rating: null, comment: "   " },
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "rating",
				errors: { general: "Give a rating or write a comment" },
				statuses: { rating: "error" },
			},
		},
		{ do: "fill", data: { comment: "Love the new filters" } },
		{
			do: "next",
			expect: {
				step: "contact",
				isValid: true,
				errors: [],
				statuses: { rating: "completed" },
			},
		},
	],
};

const replyNeedsEmail: FeedbackWalkthrough = {
	id: "reply-needs-email",
	title: "The email is required only while a reply is requested",
	steps: [
		{ do: "fill", data: { topic: "praise", area: "mobile" } },
		{ do: "next" },
		{ do: "fill", data: { summary: "Offline mode saved my trip" } },
		{ do: "next" },
		{ do: "fill", data: { rating: 4 } },
		{
			do: "next",
			expect: {
				step: "contact",
				visibleFields: ["wantsReply"],
				data: { wantsReply: false, email: "" },
			},
		},
		{
			// No reply, no email: fine.
			do: "validate",
			expect: { isValid: true, errors: [] },
		},
		{
			// The requirement has changed, and nothing has checked it yet.
			do: "fill",
			data: { wantsReply: true },
			expect: {
				visibleFields: ["wantsReply", "email"],
				isValid: true,
				errors: [],
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "contact",
				isValid: false,
				errors: { email: "Enter an email so we can reply" },
				statuses: { contact: "error" },
			},
		},
		{ do: "fill", data: { email: "ada@example" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "contact",
				errors: { email: "Enter a valid email address" },
			},
		},
		{
			// The request is withdrawn. The field goes, its value stays in the
			// data, and its message stays on the page until the next check.
			do: "fill",
			data: { wantsReply: false },
			expect: {
				visibleFields: ["wantsReply"],
				data: { email: "ada@example" },
				isValid: false,
				errors: { email: "Enter a valid email address" },
			},
		},
		{
			do: "validate",
			expect: {
				isValid: true,
				errors: [],
				statuses: { contact: "active" },
			},
		},
		{ do: "next", expect: { step: "review", errors: [] } },
		{
			do: "next",
			expect: {
				completed: true,
				// The hidden email is still in the data and is not sent.
				data: { email: "ada@example", wantsReply: false },
				fixture: {
					sent: [
						{
							topic: "praise",
							area: "mobile",
							summary: "Offline mode saved my trip",
							rating: 4,
							comment: "",
							replyTo: null,
						},
					],
				},
			},
		},
	],
};

const topicChangedAfterDetails: FeedbackWalkthrough = {
	id: "topic-changed-after-details",
	title: "A completed step becomes invalid when the topic is changed",
	steps: [
		{ do: "fill", data: { topic: "idea", area: "api" } },
		{ do: "next" },
		{ do: "fill", data: ideaDetails },
		{ do: "next" },
		{ do: "fill", data: { comment: "Needed for the audit." } },
		{ do: "next" },
		{
			do: "next",
			expect: {
				step: "review",
				progress: 80,
				statuses: {
					topic: "completed",
					details: "completed",
					rating: "completed",
					contact: "completed",
					review: "active",
				},
			},
		},
		{
			do: "goTo",
			step: "topic",
			expect: {
				step: "topic",
				statuses: { topic: "completed", review: "visited" },
				progress: 80,
				history: ["topic", "details", "rating", "contact", "review", "topic"],
			},
		},
		// An idea turns out to be a bug report.
		{ do: "fill", data: { topic: "bug" } },
		{
			do: "next",
			expect: {
				step: "details",
				// The step asks for other things now and has none of them, but
				// nobody has checked: it still counts as completed.
				visibleFields: ["summary", "stepsToReproduce", "severity"],
				statuses: { details: "completed" },
				isValid: true,
				errors: [],
				progress: 80,
				data: {
					summary: "Export the report as a PDF",
					stepsToReproduce: "",
					severity: "",
				},
			},
		},
		{
			do: "validate",
			expect: {
				step: "details",
				isValid: false,
				errors: {
					stepsToReproduce: "Describe how to reproduce the bug",
					severity: "Choose how badly the bug affects you",
				},
				// validate() reports and does not mark.
				statuses: { details: "completed" },
				progress: 80,
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "details",
				isValid: false,
				errors: ["stepsToReproduce", "severity"],
				// A refused move does mark, and the step no longer counts.
				statuses: { details: "error" },
				progress: 60,
			},
		},
		{
			do: "fill",
			data: { stepsToReproduce: "Export any report.", severity: "minor" },
		},
		{
			do: "next",
			expect: {
				step: "rating",
				statuses: { details: "completed", rating: "completed" },
				progress: 80,
				errors: [],
			},
		},
		{ do: "goTo", step: "review", expect: { step: "review" } },
		{
			do: "next",
			expect: {
				completed: true,
				// The use case is still in the data. A bug report does not carry it.
				data: {
					useCase: "I send the monthly report to people without an account.",
				},
				fixture: {
					sent: [
						{
							topic: "bug",
							area: "api",
							summary: "Export the report as a PDF",
							stepsToReproduce: "Export any report.",
							severity: "minor",
							rating: null,
							comment: "Needed for the audit.",
							replyTo: null,
						},
					],
				},
			},
		},
	],
};

const jumpToReview: FeedbackWalkthrough = {
	id: "jump-to-review",
	title: "Jumping over unfinished steps is caught by the review step",
	steps: [
		{ do: "fill", data: { topic: "bug", area: "web" } },
		{ do: "next", expect: { step: "details" } },
		{
			// goTo validates the step it leaves, like Next does.
			do: "goTo",
			step: "review",
			refused: true,
			expect: {
				step: "details",
				errors: {
					summary: "Sum up your feedback in a few words",
					stepsToReproduce: "Describe how to reproduce the bug",
					severity: "Choose how badly the bug affects you",
				},
				statuses: { details: "error", review: "pristine" },
			},
		},
		{
			do: "goTo",
			step: "review",
			options: { skipValidation: true },
			expect: {
				step: "review",
				isLastStep: true,
				// The errors of the step that was left are gone with it.
				isValid: true,
				errors: [],
				statuses: {
					topic: "completed",
					details: "visited",
					rating: "pristine",
					contact: "pristine",
					review: "active",
				},
				progress: 20,
				history: ["topic", "details", "review"],
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				isValid: false,
				// None of these is a field of the review step.
				errors: {
					summary: "Sum up your feedback in a few words",
					stepsToReproduce: "Describe how to reproduce the bug",
					severity: "Choose how badly the bug affects you",
					general: "Give a rating or write a comment",
				},
				visibleFields: [],
				statuses: { review: "error" },
				banner: null,
				fixture: { sent: [] },
				events: ["error:WizardValidationError"],
			},
		},
		{
			// Which steps are they about? A dry run over all of them tells.
			do: "validateAll",
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["details", "rating", "review"],
					firstInvalidStepId: "details",
				},
				statuses: { details: "visited", rating: "pristine", review: "error" },
				errors: ["summary", "stepsToReproduce", "severity", "general"],
			},
		},
		{
			do: "goTo",
			step: "details",
			options: { skipValidation: true },
			expect: {
				step: "details",
				isValid: true,
				errors: [],
				statuses: { details: "active", review: "visited" },
			},
		},
		{ do: "fill", data: bugDetails },
		{ do: "next", expect: { step: "rating", statuses: { rating: "active" } } },
		{ do: "fill", data: { rating: 3 } },
		{ do: "next", expect: { step: "contact" } },
		{
			do: "next",
			expect: {
				step: "review",
				statuses: { review: "active" },
				progress: 80,
				errors: [],
			},
		},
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
					sent: [
						{
							topic: "bug",
							area: "web",
							summary: "The app crashes on launch",
							stepsToReproduce: "1. Install the update\n2. Open the app",
							severity: "major",
							rating: 3,
							comment: "",
							replyTo: null,
						},
					],
				},
			},
		},
	],
};

const blockerNeedsReply: FeedbackWalkthrough = {
	id: "blocker-needs-reply",
	title: "Raising the severity makes the contact step invalid behind the user",
	steps: [
		{ do: "fill", data: { topic: "bug", area: "api" } },
		{ do: "next" },
		{ do: "fill", data: { ...bugDetails, severity: "minor" } },
		{ do: "next" },
		{ do: "fill", data: { rating: 3 } },
		{ do: "next" },
		{ do: "next", expect: { step: "review", progress: 80 } },
		{ do: "goTo", step: "details", expect: { step: "details" } },
		{ do: "fill", data: { severity: "blocker" } },
		{
			// The details are fine. What became invalid is two steps away.
			do: "goTo",
			step: "review",
			expect: {
				step: "review",
				statuses: { details: "completed", contact: "completed" },
				progress: 80,
				errors: [],
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				errors: {
					general: "We need to reach you about a blocker: allow a reply",
				},
				statuses: { contact: "completed", review: "error" },
				fixture: { sent: [] },
			},
		},
		{
			do: "goTo",
			step: "contact",
			options: { skipValidation: true },
			expect: {
				step: "contact",
				statuses: { contact: "completed", review: "visited" },
				isValid: true,
				errors: [],
				visibleFields: ["wantsReply"],
			},
		},
		{
			do: "validate",
			expect: {
				isValid: false,
				errors: {
					general: "We need to reach you about a blocker: allow a reply",
				},
				statuses: { contact: "completed" },
			},
		},
		{
			do: "fill",
			data: { wantsReply: true },
			expect: { visibleFields: ["wantsReply", "email"] },
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "contact",
				// One requirement is met and uncovers the next.
				errors: { email: "Enter an email so we can reply" },
				statuses: { contact: "error" },
				progress: 60,
			},
		},
		{ do: "fill", data: { email: "ada@example.com" } },
		{
			do: "next",
			expect: {
				step: "review",
				statuses: { contact: "completed", review: "active" },
				progress: 80,
			},
		},
		{
			do: "next",
			expect: {
				completed: true,
				fixture: {
					sent: [
						{
							topic: "bug",
							area: "api",
							summary: "The app crashes on launch",
							stepsToReproduce: "1. Install the update\n2. Open the app",
							severity: "blocker",
							rating: 3,
							comment: "",
							replyTo: "ada@example.com",
						},
					],
				},
			},
		},
	],
};

// FINDING-12. Two validators that report a form-level error both write the
// key "general", and `combineValidators` keeps the last one. The schema
// validator of the same module joins such messages with "; ".
const formLevelMessageLost: KnownIssue = {
	finding:
		"FINDING-12: combineValidators keeps only the last of two form-level errors",
	observed: {
		errors: {
			general: "We need to reach you about a blocker: allow a reply",
		},
	},
};

const twoFormLevelErrors: FeedbackWalkthrough = {
	id: "two-form-level-errors",
	title: "Two form-level errors at once: both must reach the user",
	steps: [
		{ do: "fill", data: { topic: "bug", area: "mobile" } },
		{ do: "next" },
		{ do: "fill", data: { ...bugDetails, severity: "blocker" } },
		{
			// Straight to the review: no rating, no comment, no way to reply.
			// goTo has validated the details, but only Next completes a step.
			do: "goTo",
			step: "review",
			expect: {
				step: "review",
				statuses: { details: "visited", rating: "pristine" },
				progress: 20,
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				isValid: false,
				errors: {
					general:
						"Give a rating or write a comment; We need to reach you about a blocker: allow a reply",
				},
				statuses: { review: "error" },
				fixture: { sent: [] },
			},
			knownIssue: formLevelMessageLost,
		},
		{
			// Step by step nothing is lost: each step reports its own.
			do: "validateAll",
			expect: {
				summary: {
					valid: false,
					invalidStepIds: ["rating", "contact", "review"],
					firstInvalidStepId: "rating",
				},
			},
		},
		{
			do: "goTo",
			step: "contact",
			options: { skipValidation: true },
			expect: { step: "contact", errors: [], visibleFields: ["wantsReply"] },
		},
		{
			do: "validate",
			expect: {
				isValid: false,
				errors: {
					general: "We need to reach you about a blocker: allow a reply",
				},
			},
		},
		{ do: "fill", data: { wantsReply: true } },
		{ do: "fill", data: { email: "ada@example.com" } },
		{ do: "goTo", step: "review", expect: { step: "review", errors: [] } },
		{
			// The user fixed what the form asked for, and is refused again with
			// the message that was withheld the first time.
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				errors: { general: "Give a rating or write a comment" },
			},
		},
		{
			do: "goTo",
			step: "rating",
			options: { skipValidation: true },
			expect: { step: "rating", statuses: { rating: "active" } },
		},
		{ do: "fill", data: { rating: 1, comment: "I cannot open the app." } },
		{ do: "goTo", step: "review", expect: { step: "review" } },
		{
			do: "next",
			expect: {
				completed: true,
				fixture: {
					sent: [
						{
							topic: "bug",
							area: "mobile",
							summary: "The app crashes on launch",
							stepsToReproduce: "1. Install the update\n2. Open the app",
							severity: "blocker",
							rating: 1,
							comment: "I cannot open the app.",
							replyTo: "ada@example.com",
						},
					],
				},
			},
		},
	],
};

const resetAndCancel: FeedbackWalkthrough = {
	id: "reset-and-cancel",
	title: "Reset and cancel take the errors with them",
	steps: [
		{
			do: "next",
			refused: true,
			expect: { step: "topic", isValid: false, errors: ["topic", "area"] },
		},
		{
			do: "reset",
			expect: {
				step: "topic",
				isValid: true,
				errors: [],
				statuses: { topic: "active" },
				data: initialFeedbackData,
				events: ["reset", "enter:topic"],
			},
		},
		{ do: "fill", data: { topic: "idea", area: "web" } },
		{ do: "next", expect: { step: "details" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "details",
				isValid: false,
				errors: {
					summary: "Sum up your feedback in a few words",
					useCase: "Tell us what you are trying to achieve",
				},
				statuses: { details: "error" },
			},
		},
		{
			do: "cancel",
			expect: {
				step: "topic",
				isValid: true,
				errors: [],
				progress: 0,
				statuses: { topic: "active", details: "pristine" },
				data: initialFeedbackData,
				fixture: { sent: [] },
				events: ["cancel", "reset", "enter:topic"],
			},
		},
		{
			// Nothing is left of the first attempt.
			do: "next",
			refused: true,
			expect: {
				step: "topic",
				errors: {
					topic: "Choose what your feedback is about",
					area: "Choose the product area",
				},
			},
		},
	],
};

export const feedbackWalkthroughs: FeedbackWalkthrough[] = [
	bugReport,
	ideaWithoutReply,
	praiseWithRating,
	messagesAndFixes,
	ratingOrComment,
	replyNeedsEmail,
	topicChangedAfterDetails,
	jumpToReview,
	blockerNeedsReply,
	twoFormLevelErrors,
	resetAndCancel,
];
