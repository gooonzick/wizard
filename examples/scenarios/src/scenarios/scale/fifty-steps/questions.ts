import type { FieldOption } from "../../../types";
import type { QuestionId, QuestionnaireData } from "./types";

// The question bank of a vendor security questionnaire. A real one comes
// from a compliance tool as JSON; the wizard and its form fields are both
// generated from this list, one step per question.

export type QuestionKind = "yes-no" | "choice" | "text" | "date";

export interface Question {
	id: QuestionId;
	/** 1-based position in the questionnaire. */
	number: number;
	section: string;
	title: string;
	kind: QuestionKind;
	/** The choices of a `yes-no` or a `choice` question. */
	options: FieldOption[];
	/**
	 * The answer rules of the question live in a chunk of their own that is
	 * loaded when the step is first used. The first question of a section is
	 * part of the main bundle.
	 */
	lazy: boolean;
	/** Asked only when the vendor processes personal data (question 21). */
	personalDataOnly: boolean;
}

/** The answers are checked against this date, not against the clock. */
export const ASSESSMENT_DATE = "2026-12-01";

export const MESSAGES = {
	required: "Answer this question to continue",
	tooShort: "Give at least 10 characters of detail",
	inTheFuture: `The date cannot be after the assessment date (${ASSESSMENT_DATE})`,
} as const;

const YES_NO: FieldOption[] = [
	{ value: "yes", label: "Yes" },
	{ value: "no", label: "No" },
];

/** A question as it is written down: a title, and what kind of answer. */
type Entry = [title: string, answer: "yes-no" | "text" | "date" | string[]];

const SECTIONS: Array<{ title: string; questions: Entry[] }> = [
	{
		title: "Organisation",
		questions: [
			["Do you have a documented information security policy?", "yes-no"],
			["When was the policy last reviewed?", "date"],
			["Is a named person accountable for information security?", "yes-no"],
			["Who is your security contact (name and role)?", "text"],
			["Do all employees complete security awareness training?", "yes-no"],
			[
				"How often is the training repeated?",
				["on-joining", "yearly", "twice-a-year", "quarterly"],
			],
			["Do you run background checks on new hires?", "yes-no"],
			["Do you hold an ISO 27001 certificate?", "yes-no"],
			["Do you hold a SOC 2 Type II report?", "yes-no"],
			["Which sub-processors would handle our data?", "text"],
		],
	},
	{
		title: "Access control",
		questions: [
			["Is single sign-on available for our users?", "yes-no"],
			["Is multi-factor authentication enforced for staff?", "yes-no"],
			[
				"Which MFA method do staff use?",
				["authenticator-app", "hardware-key", "sms"],
			],
			["Are access rights reviewed on a schedule?", "yes-no"],
			[
				"How often are access rights reviewed?",
				["monthly", "quarterly", "yearly"],
			],
			["Is access removed on the day an employee leaves?", "yes-no"],
			["Are privileged accounts separate from everyday accounts?", "yes-no"],
			["Are administrative actions logged?", "yes-no"],
			[
				"How long are access logs kept?",
				["30-days", "90-days", "1-year", "longer"],
			],
			["Describe how access to production is approved.", "text"],
		],
	},
	{
		title: "Data protection",
		questions: [
			["Will you process personal data on our behalf?", "yes-no"],
			["Have you appointed a data protection officer?", "yes-no"],
			["Which categories of personal data will you process?", "text"],
			["Where is the personal data stored?", ["eu", "uk", "us", "elsewhere"]],
			["Can you delete a person's data within 30 days of a request?", "yes-no"],
			["Is customer data encrypted at rest?", "yes-no"],
			["Is customer data encrypted in transit?", "yes-no"],
			[
				"Who manages the encryption keys?",
				["provider-managed", "customer-managed", "hsm"],
			],
			["Are backups encrypted?", "yes-no"],
			["When did you last test restoring from a backup?", "date"],
		],
	},
	{
		title: "Operations",
		questions: [
			["Do you run a vulnerability scanning programme?", "yes-no"],
			[
				"How quickly are critical patches applied?",
				["24-hours", "7-days", "30-days"],
			],
			["Do you commission external penetration tests?", "yes-no"],
			["When was the last penetration test?", "date"],
			["Are changes to production peer reviewed?", "yes-no"],
			["Are development and production environments separated?", "yes-no"],
			["Do you keep an inventory of the assets that hold our data?", "yes-no"],
			["Is endpoint protection installed on all staff devices?", "yes-no"],
			[
				"What is your recovery time objective?",
				["1-hour", "4-hours", "24-hours", "longer"],
			],
			["Describe your change management process.", "text"],
		],
	},
	{
		title: "Incident response",
		questions: [
			["Do you have an incident response plan?", "yes-no"],
			["When was the plan last exercised?", "date"],
			["Is there a 24/7 on-call rota for security incidents?", "yes-no"],
			[
				"How soon would you notify us of a breach?",
				["24-hours", "48-hours", "72-hours"],
			],
			["Have you had a reportable breach in the last 24 months?", "yes-no"],
			["Do you carry cyber insurance?", "yes-no"],
			["Do you have a business continuity plan?", "yes-no"],
			["When was the continuity plan last tested?", "date"],
			["Who should we contact about an incident (name and email)?", "text"],
			["Who signs off this questionnaire (name and role)?", "text"],
		],
	},
];

/** The question that opens the personal data branch, and the ones in it. */
export const PERSONAL_DATA_QUESTION: QuestionId = "q21";
const PERSONAL_DATA_ONLY: readonly QuestionId[] = ["q22", "q23", "q24", "q25"];

export const questionId = (number: number): QuestionId =>
	`q${String(number).padStart(2, "0")}` as QuestionId;

export const QUESTIONS: readonly Question[] = SECTIONS.flatMap(
	(section, sectionIndex) =>
		section.questions.map(([title, answer], index): Question => {
			const number = sectionIndex * section.questions.length + index + 1;
			const id = questionId(number);
			return {
				id,
				number,
				section: section.title,
				title,
				kind: Array.isArray(answer) ? "choice" : answer,
				options: Array.isArray(answer)
					? answer.map((value) => ({ value, label: value.replace(/-/g, " ") }))
					: answer === "yes-no"
						? YES_NO
						: [],
				lazy: index > 0,
				personalDataOnly: PERSONAL_DATA_ONLY.includes(id),
			};
		}),
);

export const QUESTION_IDS: readonly QuestionId[] = QUESTIONS.map(
	(question) => question.id,
);

/** The ids of the questions whose rules are loaded on demand. */
export const LAZY_IDS: readonly QuestionId[] = QUESTIONS.filter(
	(question) => question.lazy,
).map((question) => question.id);

export const processesPersonalData = (data: QuestionnaireData): boolean =>
	data[PERSONAL_DATA_QUESTION] === "yes";

/** Whether the question is asked at all, given the answers so far. */
export const applies = (question: Question, data: QuestionnaireData): boolean =>
	!question.personalDataOnly || processesPersonalData(data);

/** An answer sheet with every question unanswered. */
export function blankAnswers(): QuestionnaireData {
	return Object.fromEntries(
		QUESTION_IDS.map((id) => [id, ""]),
	) as QuestionnaireData;
}

/** A complete, valid answer sheet of a vendor that handles personal data. */
export function completeAnswers(): QuestionnaireData {
	return Object.fromEntries(
		QUESTIONS.map((question) => {
			switch (question.kind) {
				case "yes-no":
					return [question.id, "yes"];
				case "choice":
					return [question.id, question.options[0]?.value ?? ""];
				case "date":
					return [question.id, "2026-06-15"];
				default:
					return [question.id, `Answer to question ${question.number}`];
			}
		}),
	) as QuestionnaireData;
}
