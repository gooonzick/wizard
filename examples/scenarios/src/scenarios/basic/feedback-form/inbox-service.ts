import type { WizardContext } from "@wizardkit/core";
import type {
	FeedbackData,
	FeedbackFixture,
	FeedbackSubmission,
} from "./types";

/** Where finished feedback goes. */
export interface FeedbackInbox {
	send: (submission: FeedbackSubmission) => void;
}

/** What the feedback form expects to find in the wizard context. */
export type FeedbackContext = WizardContext & { inbox: FeedbackInbox };

export function createFeedbackFixture(): FeedbackFixture {
	const fixture: FeedbackFixture = {
		sent: [],
		observe: () => ({ sent: fixture.sent }),
	};
	return fixture;
}

/** In-memory inbox: keeps what it received in the fixture. */
export function createFeedbackInbox(fixture: FeedbackFixture): FeedbackInbox {
	return {
		send(submission) {
			fixture.sent.push(submission);
		},
	};
}

/** The wizard data as the product team wants it. */
export function toSubmission(data: FeedbackData): FeedbackSubmission {
	const submission: FeedbackSubmission = {
		topic: data.topic,
		area: data.area,
		summary: data.summary.trim(),
		rating: data.rating,
		comment: data.comment.trim(),
		replyTo: data.wantsReply ? data.email.trim() : null,
	};
	if (data.topic === "bug") {
		submission.stepsToReproduce = data.stepsToReproduce.trim();
		submission.severity = data.severity;
	}
	if (data.topic === "idea") {
		submission.useCase = data.useCase.trim();
	}
	return submission;
}
