import type { WizardContext } from "@wizardkit/core";
import type { ScenarioFixture } from "../../../types";

/**
 * The answers, by question id. A survey is data, so its answers have no
 * static shape: text and choices are strings (`""` while unanswered), ratings
 * and numbers are numbers (`null` while unanswered).
 */
export type SurveyAnswers = Record<string, string | number | null>;

// ---------------------------------------------------------------------------
// The survey as it could be stored as JSON: no functions, only data.
// ---------------------------------------------------------------------------

/** A test on the answer to one question. */
export type Condition =
	| { question: string; equals: string }
	| { question: string; oneOf: string[] }
	| { question: string; atLeast: number };

/** "If the answer is …, skip to question … / finish the survey." */
export type SkipRule =
	| { when: Condition; goTo: string }
	| { when: Condition; finish: true };

export type SurveyQuestion = {
	/** Step id and key of the answer. */
	id: string;
	section: string;
	text: string;
	type: "choice" | "yes-no" | "rating" | "number" | "text" | "email";
	/** For `choice`. */
	options?: Array<{ value: string; label: string }>;
	/** For `number`: the accepted range. */
	min?: number;
	max?: number;
	/** An optional question may be left unanswered. Default: required. */
	optional?: boolean;
	/** Checked in order when the question is left; the first match wins. */
	skip?: SkipRule[];
};

export type SurveySection = {
	id: string;
	title: string;
	/** The section is asked only while this holds. Default: always. */
	showIf?: Condition;
};

export type SurveyConfig = {
	id: string;
	title: string;
	sections: SurveySection[];
	/** In the order they are asked. */
	questions: SurveyQuestion[];
};

// ---------------------------------------------------------------------------
// The scenario's services
// ---------------------------------------------------------------------------

/** Where a finished survey goes. */
export interface ResponseStore {
	submit: (response: SurveyAnswers) => void;
}

export type SurveyContext = WizardContext & { responses: ResponseStore };

export interface SurveyFixture extends ScenarioFixture {
	/** Every response that was sent: the answers to the questions asked. */
	responses: SurveyAnswers[];
}
