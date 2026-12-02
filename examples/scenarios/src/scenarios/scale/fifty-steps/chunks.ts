import {
	combineValidators,
	createValidator,
	type LazyStepImplementation,
	requiredFields,
	type StepLoader,
	type Validator,
} from "@wizardkit/core";
import type { FiftyStepsFixture } from "./fixture";
import {
	ASSESSMENT_DATE,
	MESSAGES,
	QUESTIONS,
	type Question,
} from "./questions";
import type { FiftyStepsOptions, QuestionId, QuestionnaireData } from "./types";

// What an application would keep in one file per step and load with
// `() => import("./steps/q02")`. Here the "network" is the fixture: it counts
// every request, holds it at a gate and can make it fail.

type Implementation = LazyStepImplementation<QuestionnaireData>;

/** "An answer is required": the whole rule of a yes/no or a choice question. */
export function answerRequired(id: QuestionId): Validator<QuestionnaireData> {
	return requiredFields<QuestionnaireData>(id, {
		messages: { [id]: MESSAGES.required },
	});
}

/**
 * The rules a chunk adds. A free-text step keeps its "required" check on the
 * eager skeleton (`.required()` in the definition), so its chunk only brings
 * the format rule and lets an empty answer pass: the two are combined when
 * the chunk has loaded.
 */
function rulesOf(question: Question): Validator<QuestionnaireData> {
	const { id } = question;
	switch (question.kind) {
		case "text":
			return createValidator(
				(data) => data[id] === "" || data[id].trim().length >= 10,
				MESSAGES.tooShort,
				id,
			);
		case "date":
			return combineValidators(
				answerRequired(id),
				createValidator(
					(data) => data[id] === "" || data[id] <= ASSESSMENT_DATE,
					MESSAGES.inTheFuture,
					id,
				),
			);
		default:
			return answerRequired(id);
	}
}

export interface ChunkLoader {
	/** The loader of one step: pass it to `StepBuilder.lazy()`. */
	loaderOf: (id: QuestionId) => StepLoader<QuestionnaireData>;
}

/** The mock of `import()`: one chunk per lazy question. */
export function createChunkLoader(
	options: FiftyStepsOptions,
	fixture: FiftyStepsFixture,
): ChunkLoader {
	const lastId = QUESTIONS[QUESTIONS.length - 1]?.id;

	const implementationOf = (question: Question): Implementation => {
		const implementation: Implementation = { validate: rulesOf(question) };
		if (question.id === lastId) {
			// The last step is lazy too: pressing Finish runs a loaded hook.
			implementation.onSubmit = (data) => {
				fixture.signedBy.push(data[question.id]);
			};
		}
		return implementation;
	};

	return {
		loaderOf: (id) => async () => {
			fixture.loads[id] = (fixture.loads[id] ?? 0) + 1;
			await fixture.gates.pass(`load:${id}`);
			if ((options.latencyMs ?? 0) > 0) {
				await new Promise<void>((resolve) =>
					setTimeout(resolve, options.latencyMs),
				);
			}
			if ((fixture.failuresLeft[id] ?? 0) > 0) {
				fixture.failuresLeft[id] = (fixture.failuresLeft[id] ?? 1) - 1;
				throw new Error(chunkError(id));
			}
			const question = QUESTIONS.find((candidate) => candidate.id === id);
			if (!question) {
				throw new Error(`There is no chunk for step "${id}"`);
			}
			const implementation = implementationOf(question);
			// Both shapes a dynamic import can have: a module with a default
			// export for the even questions, named exports for the odd ones.
			return question.number % 2 === 0
				? { default: implementation }
				: implementation;
		},
	};
}

/** What the browser says when a chunk cannot be fetched. */
export const chunkError = (id: QuestionId): string =>
	`Failed to fetch dynamically imported module: /assets/${id}.js`;

/** What the wizard reports when the chunk of a step did not arrive. */
export const loadError = (id: QuestionId): string =>
	`Failed to load step "${id}": ${chunkError(id)}`;
