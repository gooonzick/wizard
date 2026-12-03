/**
 * Base utility types for WizardKit
 */

export type SyncOrAsync<T> = T | Promise<T>;

export type StepId = string;

export type ValidationResult = {
	valid: boolean;
	errors?: Record<string, string>;
};

/**
 * Per-step entry inside a {@link ValidationSummary}.
 */
export interface StepValidationSummary {
	stepId: StepId;
	valid: boolean;
	errors?: Record<string, string>;
}

/**
 * Aggregate result of validating every enabled step (returned by
 * `WizardMachine.validateAll`).
 */
export interface ValidationSummary {
	valid: boolean;
	steps: StepValidationSummary[];
	firstInvalidStepId: StepId | null;
	invalidStepIds: StepId[];
}

/**
 * Base constraint for wizard data types: an object type with string keys.
 *
 * Declare the data with a **type alias**: TypeScript gives an object type
 * alias an implicit index signature, so it satisfies this constraint as it
 * is. An **interface** gets no implicit index signature and is refused
 * (TS2344, "Index signature for type 'string' is missing") unless it
 * extends `Record<string, unknown>`.
 *
 * @example
 * // A type alias works as it is.
 * type MyFormData = {
 *   name: string;
 *   email: string;
 * };
 *
 * // An interface has to extend Record<string, unknown>.
 * interface MyOtherFormData extends Record<string, unknown> {
 *   name: string;
 *   email: string;
 * }
 */
export type WizardData = { [key: string]: unknown };

/**
 * Extensible context used by all strategies
 * Can be extended with API clients, router, logger, feature flags, etc.
 */
export interface WizardContext {
	/** Enable debug logging */
	debug?: boolean;
	/** AbortSignal for cancellation support */
	signal?: AbortSignal;
	/** Additional context properties */
	[key: string]: unknown;
}
