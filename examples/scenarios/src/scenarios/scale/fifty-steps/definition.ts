import {
	createWizard,
	type StepBuilder,
	type WizardDefinition,
} from "@wizardkit/core";
import type { QuestionnaireContext } from "./assessment-service";
import { answerRequired, type ChunkLoader } from "./chunks";
import {
	MESSAGES,
	processesPersonalData,
	QUESTIONS,
	type Question,
} from "./questions";
import type { QuestionnaireData } from "./types";

function configure(
	step: StepBuilder<QuestionnaireData>,
	question: Question,
	chunks: ChunkLoader,
): void {
	step
		.title(`${question.number}. ${question.title}`)
		.description(question.section);

	if (question.personalDataOnly) {
		// Skipped, and never loaded, unless question 21 was answered "yes".
		step.enabled(processesPersonalData);
	}

	if (!question.lazy) {
		// The first question of a section ships with the main bundle.
		step.validate(answerRequired(question.id));
		return;
	}

	if (question.kind === "text") {
		// Cheap enough to stay eager. The chunk adds the format rule, and the
		// machine combines the two validators once the chunk has loaded.
		step.required(question.id, {
			messages: { [question.id]: MESSAGES.required },
		});
	}
	// Only validate / onEnter / onLeave / onSubmit can be lazy. The title, the
	// `enabled` guard and the transitions above stay on the step, so progress
	// and the step list never wait for a chunk.
	step.lazy(chunks.loaderOf(question.id));
}

/**
 * Fifty steps in a row, generated from the question bank. `sequence()` links
 * each step to its neighbours; 45 of them load their rules on first use.
 *
 * The four personal data questions carry an `enabled` guard. Navigation
 * skips a disabled step by following its `next`, so answering "no" to
 * question 21 leads from there straight to question 26.
 */
export function createQuestionnaireDefinition(
	chunks: ChunkLoader,
): WizardDefinition<QuestionnaireData> {
	return createWizard<QuestionnaireData>("fifty-steps")
		.sequence(
			QUESTIONS.map((question) => ({
				id: question.id,
				configure: (step) => configure(step, question, chunks),
			})),
		)
		.onComplete(async (data, ctx) => {
			await (ctx as QuestionnaireContext).assessments.submit(data);
		})
		.build();
}
