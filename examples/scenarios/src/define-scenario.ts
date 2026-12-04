import type { WizardData } from "@wizardkit/core";
import type {
	AnyScenario,
	Scenario,
	ScenarioCreateOptions,
	ScenarioFixture,
} from "./types";

/**
 * Type-checks a scenario against its own data, option and fixture types
 * (`defineScenario<Data, Options, Fixture>`), then erases
 * them so scenarios with different data types fit in one registry.
 *
 * `Scenario<CheckoutData>` is not assignable to `Scenario<WizardData>`
 * (validators and guards take the data as a parameter), so the erasure needs
 * a cast. It is sound for every consumer in this package: runners and drivers
 * only pass a scenario's own data back to its own functions.
 */
export function defineScenario<
	T extends WizardData,
	O extends ScenarioCreateOptions = ScenarioCreateOptions,
	F extends ScenarioFixture = ScenarioFixture,
>(scenario: Scenario<T, O, F>): AnyScenario {
	return scenario as unknown as AnyScenario;
}
