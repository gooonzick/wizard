import type { ScenarioFixture } from "../../../types";

export type FeedbackData = {
	// topic
	topic: "" | "bug" | "idea" | "praise";
	area: "" | "web" | "mobile" | "api";
	// details: which of these are asked depends on the topic
	summary: string;
	stepsToReproduce: string;
	severity: "" | "minor" | "major" | "blocker";
	useCase: string;
	// rating
	rating: number | null;
	comment: string;
	// contact
	wantsReply: boolean;
	email: string;
};

export const initialFeedbackData: FeedbackData = {
	topic: "",
	area: "",
	summary: "",
	stepsToReproduce: "",
	severity: "",
	useCase: "",
	rating: null,
	comment: "",
	wantsReply: false,
	email: "",
};

/**
 * What the product team receives: only what the chosen topic asked for. A
 * field that was hidden keeps its value in the wizard data, so the answers of
 * a topic the user moved away from are left out here.
 */
export type FeedbackSubmission = {
	topic: FeedbackData["topic"];
	area: FeedbackData["area"];
	summary: string;
	stepsToReproduce?: string;
	severity?: FeedbackData["severity"];
	useCase?: string;
	rating: number | null;
	comment: string;
	/** `null` when no reply was requested. */
	replyTo: string | null;
};

export interface FeedbackFixture extends ScenarioFixture {
	/** Every submission the inbox received, oldest first. */
	sent: FeedbackSubmission[];
}
