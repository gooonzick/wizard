import type {
	Condition,
	SurveyAnswers,
	SurveyConfig,
	SurveyQuestion,
} from "./types";

// What a survey means, apart from any wizard: which questions a respondent
// is asked, given the answers so far. The wizard definition and the fields
// are both generated from the config with these functions.

/** Whether the answers satisfy a condition. Nothing matches no answer. */
function matches(condition: Condition, answers: SurveyAnswers): boolean {
	const answer = answers[condition.question];
	if (answer === undefined || answer === null || answer === "") {
		return false;
	}
	if ("equals" in condition) {
		return answer === condition.equals;
	}
	if ("oneOf" in condition) {
		return typeof answer === "string" && condition.oneOf.includes(answer);
	}
	return typeof answer === "number" && answer >= condition.atLeast;
}

/** The question after `question` in the config, or `null` after the last. */
function followingQuestion(
	config: SurveyConfig,
	question: SurveyQuestion,
): string | null {
	const index = config.questions.indexOf(question);
	return config.questions[index + 1]?.id ?? null;
}

/**
 * Where the survey goes when `question` has been answered: the target of its
 * first skip rule that matches, `null` for a finish rule, otherwise the next
 * question in the config.
 */
function afterAnswer(
	config: SurveyConfig,
	question: SurveyQuestion,
	answers: SurveyAnswers,
): string | null {
	for (const rule of question.skip ?? []) {
		if (matches(rule.when, answers)) {
			return "finish" in rule ? null : rule.goTo;
		}
	}
	return followingQuestion(config, question);
}

function sectionIsShown(
	config: SurveyConfig,
	question: SurveyQuestion,
	answers: SurveyAnswers,
): boolean {
	const section = config.sections.find(
		(candidate) => candidate.id === question.section,
	);
	return section?.showIf === undefined || matches(section.showIf, answers);
}

/**
 * The questions a respondent with these answers is asked, in order.
 *
 * A question of a hidden section is passed over, and so are its skip rules:
 * an answer nobody was asked for decides nothing. An unanswered question
 * matches no rule, so the route ahead of the respondent is the longest one
 * until an answer shortens it.
 */
function routeOf(config: SurveyConfig, answers: SurveyAnswers): string[] {
	const route: string[] = [];
	const seen = new Set<string>();
	let id: string | null = config.questions[0]?.id ?? null;
	while (id !== null && !seen.has(id)) {
		seen.add(id);
		const question = config.questions.find((candidate) => candidate.id === id);
		if (!question) {
			break;
		}
		if (sectionIsShown(config, question, answers)) {
			route.push(question.id);
			id = afterAnswer(config, question, answers);
		} else {
			id = followingQuestion(config, question);
		}
	}
	return route;
}

/** Whether the question is on the respondent's route. */
export function isAsked(
	config: SurveyConfig,
	question: SurveyQuestion,
	answers: SurveyAnswers,
): boolean {
	return routeOf(config, answers).includes(question.id);
}

/**
 * The step the wizard resolves after `question`: its skip rules while the
 * question is asked, the next question in the config while it is not.
 * `null` ends the survey.
 */
export function stepAfter(
	config: SurveyConfig,
	question: SurveyQuestion,
	answers: SurveyAnswers,
): string | null {
	return isAsked(config, question, answers)
		? afterAnswer(config, question, answers)
		: followingQuestion(config, question);
}

/** Every question unanswered. */
export function emptyAnswers(config: SurveyConfig): SurveyAnswers {
	const answers: SurveyAnswers = {};
	for (const question of config.questions) {
		answers[question.id] =
			question.type === "rating" || question.type === "number" ? null : "";
	}
	return answers;
}

/** The answers to the questions that were asked: what is worth storing. */
export function responseOf(
	config: SurveyConfig,
	answers: SurveyAnswers,
): SurveyAnswers {
	const response: SurveyAnswers = {};
	for (const id of routeOf(config, answers)) {
		response[id] = answers[id] ?? null;
	}
	return response;
}
