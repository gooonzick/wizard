import { createGates } from "../../../gates";
import type { Gates, ScenarioFixture } from "../../../types";
import type { FiftyStepsOptions, QuestionnaireData } from "./types";

export interface FiftyStepsFixture extends ScenarioFixture {
	/** One gate per chunk: `load:q02` holds the chunk of step `q02`. */
	gates: Gates;
	/** How often the chunk of each step was requested, by step id. */
	loads: Record<string, number>;
	/** How often each chunk still fails before it arrives, by step id. */
	failuresLeft: Record<string, number>;
	/** Who signed, recorded by the `onSubmit` in the chunk of the last step. */
	signedBy: string[];
	/** The questionnaires the assessment service accepted. */
	submitted: QuestionnaireData[];
}

export function createFiftyStepsFixture(
	options: FiftyStepsOptions = {},
): FiftyStepsFixture {
	const fixture: FiftyStepsFixture = {
		gates: createGates(options.hold),
		loads: {},
		failuresLeft: { ...options.failLoads },
		signedBy: [],
		submitted: [],
		observe: () => ({
			loads: { ...fixture.loads },
			signedBy: [...fixture.signedBy],
			submitted: fixture.submitted.length,
			waiting: fixture.gates.waiting(),
		}),
	};
	return fixture;
}
