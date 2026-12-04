import {
	createStep,
	createValidator,
	createWizard,
	requiredFields,
	type Validator,
	type WizardDefinition,
} from "@wizardkit/core";
import { isAsked, responseOf, stepAfter } from "./survey-engine";
import type {
	SurveyAnswers,
	SurveyConfig,
	SurveyContext,
	SurveyQuestion,
} from "./types";

export const MESSAGES = {
	choice: "Choose an answer",
	text: "Please answer this question",
	rating: "Choose a rating from 1 to 5",
	email: "Enter a valid email address",
	number: (min: number, max: number) => `Enter a number from ${min} to ${max}`,
};

const isNumberBetween = (value: unknown, min: number, max: number): boolean =>
	typeof value === "number" && value >= min && value <= max;

/** What the answer to a question must look like, from its type. */
function validatorFor(
	question: SurveyQuestion,
): Validator<SurveyAnswers> | undefined {
	const { id } = question;
	switch (question.type) {
		case "choice":
		case "yes-no":
			return requiredFields<SurveyAnswers>(id, {
				messages: { [id]: MESSAGES.choice },
			});
		case "text":
			return question.optional
				? undefined
				: createValidator<SurveyAnswers>(
						(answers) => String(answers[id] ?? "").trim() !== "",
						MESSAGES.text,
						id,
					);
		case "rating":
			return createValidator<SurveyAnswers>(
				(answers) =>
					isNumberBetween(answers[id], 1, 5) && Number.isInteger(answers[id]),
				MESSAGES.rating,
				id,
			);
		case "number": {
			const min = question.min ?? 0;
			const max = question.max ?? Number.MAX_SAFE_INTEGER;
			return createValidator<SurveyAnswers>(
				(answers) => isNumberBetween(answers[id], min, max),
				MESSAGES.number(min, max),
				id,
			);
		}
		case "email":
			return createValidator<SurveyAnswers>(
				(answers) => /^\S+@\S+\.\S+$/.test(String(answers[id] ?? "")),
				MESSAGES.email,
				id,
			);
	}
}

/**
 * Builds the wizard of a survey: one step per question, in the order of the
 * config, added with `createStep()` and `addStep()`.
 *
 * - `enabled`: the question is on the respondent's route. That is what marks
 *   the questions a skip rule jumps over, and the ones of a hidden section,
 *   as "skipped", so that the progress counts the questions that are asked.
 * - `next`: the following question, or a resolver for a question with skip
 *   rules. A finish rule resolves to no step at all, which makes the
 *   question the last one: `progress.isLastStep` is true as soon as the
 *   answer is given, and the primary button finishes the survey.
 * - `validate`: from the type of the question.
 *
 * Every guard and resolver is synchronous, so `isLastStep` is exact here.
 */
export function createSurveyDefinition(
	config: SurveyConfig,
): WizardDefinition<SurveyAnswers> {
	const wizard = createWizard<SurveyAnswers>(config.id);

	for (const [index, question] of config.questions.entries()) {
		const section = config.sections.find(
			(candidate) => candidate.id === question.section,
		);
		const step = createStep<SurveyAnswers>(question.id)
			.title(question.text)
			.meta({ section: section?.title ?? question.section })
			.enabled((answers) => isAsked(config, question, answers));

		if (question.skip && question.skip.length > 0) {
			step.nextResolver((answers) => stepAfter(config, question, answers));
		} else {
			const following = config.questions[index + 1];
			if (following) {
				step.next(following.id);
			}
		}

		const validator = validatorFor(question);
		if (validator) {
			step.validate(validator);
		}

		wizard.addStep(step.build());
	}

	return wizard
		.onComplete((answers, ctx) => {
			// Only what the respondent was asked: an answer to a question that
			// later fell off the route stays in the wizard data, not in the
			// response.
			(ctx as SurveyContext).responses.submit(responseOf(config, answers));
		})
		.build();
}
