import type { ScenarioCreateOptions } from "../../../types";

type Digit = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9";

/** `q01` … `q50`: one question, one step, one answer. */
export type QuestionId =
	| `q0${Exclude<Digit, "0">}`
	| `q${"1" | "2" | "3" | "4"}${Digit}`
	| "q50";

/**
 * Every answer is a string: `"yes"` / `"no"`, the value of a choice, a date
 * as `YYYY-MM-DD` or free text. `""` means "not answered yet".
 */
export type QuestionnaireData = Record<QuestionId, string>;

export interface FiftyStepsOptions extends ScenarioCreateOptions {
	/**
	 * How often the chunk of a step fails to load before it arrives, by step
	 * id: `{ q02: 1 }`. Default: every chunk loads at the first attempt.
	 */
	failLoads?: Partial<Record<QuestionId, number>>;
}
