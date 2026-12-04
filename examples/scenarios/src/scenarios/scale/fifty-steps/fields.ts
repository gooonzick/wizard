import type { FieldSpec, Scenario } from "../../../types";
import { QUESTIONS, type Question } from "./questions";
import type { QuestionnaireData } from "./types";

function fieldOf(question: Question): FieldSpec<QuestionnaireData> {
	const base = { name: question.id, label: question.title };
	switch (question.kind) {
		case "yes-no":
			return { ...base, kind: "radio", options: question.options };
		case "choice":
			return { ...base, kind: "select", options: question.options };
		case "date":
			return { ...base, kind: "date" };
		default:
			return { ...base, kind: "text" };
	}
}

/** One field per step, generated from the same question bank as the wizard. */
export const fiftyStepsFields: Scenario<QuestionnaireData>["fields"] =
	Object.fromEntries(
		QUESTIONS.map((question) => [question.id, [fieldOf(question)]]),
	);
