import {
	combineValidators,
	createValidator,
	requiredFields,
	type Validator,
} from "@wizardkit/core";
import type { FeedbackData } from "./types";

type FeedbackValidator = Validator<FeedbackData>;
type TextField =
	| "summary"
	| "stepsToReproduce"
	| "useCase"
	| "comment"
	| "email";

// ---------------------------------------------------------------------------
// Small reusable pieces
// ---------------------------------------------------------------------------

const hasText = (value: string): boolean => value.trim() !== "";

/**
 * Applies a validator only while the condition holds. This is how a
 * requirement comes to depend on another field: the email is required only
 * if a reply was requested.
 */
export function when(
	condition: (data: FeedbackData) => boolean,
	validator: FeedbackValidator,
): FeedbackValidator {
	return (data, ctx) =>
		condition(data) ? validator(data, ctx) : { valid: true };
}

/**
 * Runs a validator on the data with every text trimmed. `requiredFields`
 * accepts a string of blanks as a value; wrapped in this, it does not.
 */
export function trimmed(validator: FeedbackValidator): FeedbackValidator {
	return (data, ctx) => {
		const copy: Record<string, unknown> = { ...data };
		for (const [name, value] of Object.entries(copy)) {
			if (typeof value === "string") {
				copy[name] = value.trim();
			}
		}
		return validator(copy as FeedbackData, ctx);
	};
}

/**
 * A text of at least `length` characters. A field without text passes: saying
 * that it is required is the business of `requiredFields`, with its own
 * message. `combineValidators` keeps the last message for a key, so two rules
 * for one field must not fail together.
 */
export function atLeast(
	field: TextField,
	length: number,
	message: string,
): FeedbackValidator {
	return createValidator<FeedbackData>(
		(data) => !hasText(data[field]) || data[field].trim().length >= length,
		message,
		field,
	);
}

/** Something that looks like an email address. An empty field passes. */
export function emailFormat(
	field: TextField,
	message: string,
): FeedbackValidator {
	return createValidator<FeedbackData>(
		(data) =>
			data[field] === "" || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data[field]),
		message,
		field,
	);
}

// ---------------------------------------------------------------------------
// Conditions
// ---------------------------------------------------------------------------

export const isBug = (data: FeedbackData): boolean => data.topic === "bug";
export const isIdea = (data: FeedbackData): boolean => data.topic === "idea";
export const wantsReply = (data: FeedbackData): boolean => data.wantsReply;
/** A blocker is followed up in person, so it needs a way to reach the user. */
const isBlocker = (data: FeedbackData): boolean =>
	isBug(data) && data.severity === "blocker";

// ---------------------------------------------------------------------------
// One validator per step, composed from the pieces above
// ---------------------------------------------------------------------------

export const topicValidator: FeedbackValidator = requiredFields<FeedbackData>(
	"topic",
	"area",
	{
		// One field has a message of its own, the other uses the template.
		messages: { topic: "Choose what your feedback is about" },
		defaultMessage: "Choose the product {field}",
	},
);

export const detailsValidator: FeedbackValidator = combineValidators(
	trimmed(
		requiredFields<FeedbackData>("summary", {
			messages: { summary: "Sum up your feedback in a few words" },
		}),
	),
	atLeast("summary", 10, "Use at least 10 characters for the summary"),
	when(
		isBug,
		trimmed(
			requiredFields<FeedbackData>("stepsToReproduce", "severity", {
				messages: {
					stepsToReproduce: "Describe how to reproduce the bug",
					severity: "Choose how badly the bug affects you",
				},
			}),
		),
	),
	when(
		isIdea,
		trimmed(
			requiredFields<FeedbackData>("useCase", {
				messages: { useCase: "Tell us what you are trying to achieve" },
			}),
		),
	),
);

export const ratingValidator: FeedbackValidator = combineValidators(
	// No field name: the error belongs to the form as a whole and is reported
	// under the key "general".
	createValidator<FeedbackData>(
		(data) => data.rating !== null || hasText(data.comment),
		"Give a rating or write a comment",
	),
	createValidator<FeedbackData>(
		(data) =>
			data.rating === null ||
			(Number.isInteger(data.rating) && data.rating >= 1 && data.rating <= 5),
		"Rate from 1 to 5",
		"rating",
	),
	createValidator<FeedbackData>(
		(data) =>
			!(data.rating === 1 || data.rating === 2) || hasText(data.comment),
		"Tell us what went wrong",
		"comment",
	),
);

export const contactValidator: FeedbackValidator = combineValidators(
	// Depends on a field of another step, the severity chosen under "details".
	// It is about the two fields together, so it is a form-level error too.
	when(
		isBlocker,
		createValidator<FeedbackData>(
			wantsReply,
			"We need to reach you about a blocker: allow a reply",
		),
	),
	when(
		wantsReply,
		trimmed(
			requiredFields<FeedbackData>("email", {
				messages: { email: "Enter an email so we can reply" },
			}),
		),
	),
	when(wantsReply, emailFormat("email", "Enter a valid email address")),
);

/**
 * The review step sends the feedback, so it checks everything once more. A
 * step that was completed can have become invalid since: the topic was
 * changed, a jump skipped a step, the severity was raised to a blocker.
 */
export const reviewValidator: FeedbackValidator = combineValidators(
	topicValidator,
	detailsValidator,
	ratingValidator,
	contactValidator,
);
