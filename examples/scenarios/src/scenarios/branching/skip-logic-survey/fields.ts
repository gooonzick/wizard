import type { FieldSpec, Scenario } from "../../../types";
import type { SurveyAnswers, SurveyConfig, SurveyQuestion } from "./types";

/** The control a question is answered with. */
function fieldFor(question: SurveyQuestion): FieldSpec<SurveyAnswers> {
	const base = { name: question.id, label: question.text };
	switch (question.type) {
		case "choice":
			return { ...base, kind: "select", options: question.options ?? [] };
		case "yes-no":
			return {
				...base,
				kind: "radio",
				options: [
					{ value: "yes", label: "Yes" },
					{ value: "no", label: "No" },
				],
			};
		case "rating":
		case "number":
			return { ...base, kind: "number" };
		case "email":
			return { ...base, kind: "email" };
		default:
			return { ...base, kind: "textarea" };
	}
}

/** One field per question, on the step of that question. */
export function createSurveyFields(
	config: SurveyConfig,
): Scenario<SurveyAnswers>["fields"] {
	const fields: Scenario<SurveyAnswers>["fields"] = {};
	for (const question of config.questions) {
		fields[question.id] = [fieldFor(question)];
	}
	return fields;
}
