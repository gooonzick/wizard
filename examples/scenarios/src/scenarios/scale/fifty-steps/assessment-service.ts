import type { WizardContext } from "@wizardkit/core";
import type { FiftyStepsFixture } from "./fixture";
import { applies, QUESTIONS } from "./questions";
import type { QuestionnaireData } from "./types";

/** The backend that receives a finished questionnaire. */
export interface AssessmentService {
	submit: (answers: QuestionnaireData) => Promise<void>;
}

/** What the questionnaire expects to find in the wizard context. */
export type QuestionnaireContext = WizardContext & {
	assessments: AssessmentService;
};

export const incompleteError = (unanswered: number): string =>
	`The questionnaire is incomplete: ${unanswered} ${
		unanswered === 1 ? "question is" : "questions are"
	} unanswered`;

/**
 * In-memory assessment service. Like a real one it does not trust the
 * client: a wizard lets the user jump to the last step, so the service
 * counts the unanswered questions itself and refuses an incomplete sheet.
 */
export function createAssessmentService(
	fixture: FiftyStepsFixture,
): AssessmentService {
	return {
		async submit(answers) {
			const unanswered = QUESTIONS.filter(
				(question) => applies(question, answers) && answers[question.id] === "",
			).length;
			if (unanswered > 0) {
				throw new Error(incompleteError(unanswered));
			}
			fixture.submitted.push({ ...answers });
		},
	};
}
