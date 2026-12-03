import type { StandardSchemaV1 } from "@standard-schema/spec";
import type {
	ValidationResult,
	WizardContext,
	WizardData,
} from "../types/base";
import type { Validator } from "../types/step";

type SchemaIssue = StandardSchemaV1.Issue;

type SchemaInput<Schema extends StandardSchemaV1> =
	StandardSchemaV1.InferInput<Schema> extends never
		? Record<string, unknown>
		: StandardSchemaV1.InferInput<Schema>;

/**
 * Options of {@link createStandardSchemaValidator}.
 */
export interface StandardSchemaValidatorOptions {
	/**
	 * The key an issue is filed under, in place of the default (the first
	 * segment of the issue's path, see {@link createStandardSchemaValidator}).
	 * Called for every issue. Return `undefined` (or `""`) to file the issue
	 * under `"general"`, with the form-level issues.
	 *
	 * A segment of `issue.path` is a property key or an object `{ key }`,
	 * depending on the schema library (Zod reports keys, Valibot objects):
	 * normalise it before you use it, for example
	 * `(issue) => issue.path?.map((s) => String(typeof s === "object" ? s.key : s)).join(".")`
	 * for a dotted path.
	 */
	mapIssueToField?: (issue: SchemaIssue) => string | undefined;
	/**
	 * The message shown for an issue. Default: `issue.message`, or
	 * `"Invalid value"` when the issue has none.
	 */
	formatMessage?: (issue: SchemaIssue) => string;
}

function extractFieldFromIssue(issue: SchemaIssue): string | undefined {
	if (!issue.path?.length) {
		return undefined;
	}

	const [first] = issue.path;
	if (typeof first === "object" && first !== null && "key" in first) {
		return String(first.key);
	}

	if (typeof first === "symbol") {
		return undefined;
	}

	return String(first);
}

const defaultIssueMessage = (issue: SchemaIssue): string =>
	issue.message ?? "Invalid value";

/** The separator of several messages under one key. */
const MESSAGE_SEPARATOR = "; ";

/**
 * Collects error messages per key, keeping every message: several messages
 * under one key are joined with `"; "` in the order they were added, and a
 * message that is already there for that key is not added twice.
 */
class ErrorMessages {
	private readonly byKey = new Map<string, string[]>();

	add(key: string, message: string): void {
		const messages = this.byKey.get(key);
		if (!messages) {
			this.byKey.set(key, [message]);
		} else if (!messages.includes(message)) {
			messages.push(message);
		}
	}

	/** The errors, one joined message per key; `undefined` when there is none. */
	toErrors(): Record<string, string> | undefined {
		if (this.byKey.size === 0) {
			return undefined;
		}
		const errors: Record<string, string> = {};
		for (const [key, messages] of this.byKey) {
			errors[key] = messages.join(MESSAGE_SEPARATOR);
		}
		return errors;
	}
}

/**
 * Creates a validator that combines multiple validators: valid when all of
 * them are. The validators run side by side, and the errors of the ones that
 * fail are merged.
 *
 * **Several messages under one key are all kept**: two validators that report
 * an error under the same key (two form-level rules made with
 * `createValidator(predicate, message)`, which both use `"general"`, or two
 * rules of one field) give one message, the messages joined with `"; "` in
 * the order of the validators. A message that is already there for the key
 * is not repeated.
 */
export function combineValidators<T>(
	...validators: Validator<T>[]
): Validator<T> {
	return async (data: T, ctx: WizardContext): Promise<ValidationResult> => {
		const results = await Promise.all(validators.map((v) => v(data, ctx)));

		const messages = new ErrorMessages();
		for (const result of results) {
			if (!result.valid && result.errors) {
				for (const [key, message] of Object.entries(result.errors)) {
					messages.add(key, message);
				}
			}
		}

		return {
			valid: results.every((r) => r.valid),
			errors: messages.toErrors(),
		};
	};
}

/**
 * Options for required fields validation
 */
export interface RequiredFieldsOptions<T> {
	/** Custom error messages per field */
	messages?: Partial<Record<keyof T, string>>;
	/**
	 * Default message template. Use {field} as placeholder; every occurrence
	 * is replaced by the field name.
	 */
	defaultMessage?: string;
}

/**
 * Creates a validator for required fields with customizable error messages
 */
export function requiredFields<T extends WizardData>(
	...args: Array<keyof T | RequiredFieldsOptions<T>>
): Validator<T> {
	// Extract options if last argument is an options object
	const lastArg = args[args.length - 1];
	const hasOptions =
		typeof lastArg === "object" && lastArg !== null && !Array.isArray(lastArg);
	const options: RequiredFieldsOptions<T> = hasOptions
		? (lastArg as RequiredFieldsOptions<T>)
		: {};
	const fields = (hasOptions ? args.slice(0, -1) : args) as Array<keyof T>;

	const defaultMessage = options.defaultMessage ?? "{field} is required";

	return (data: T): ValidationResult => {
		const errors: Record<string, string> = {};

		for (const field of fields) {
			const value = data[field];
			if (value === undefined || value === null || value === "") {
				const message =
					options.messages?.[field] ??
					defaultMessage.replaceAll("{field}", () => String(field));
				errors[String(field)] = message;
			}
		}

		return {
			valid: Object.keys(errors).length === 0,
			errors: Object.keys(errors).length > 0 ? errors : undefined,
		};
	};
}

/**
 * Creates a validator from a predicate function
 */
export function createValidator<T>(
	predicate: (data: T) => boolean,
	errorMessage: string,
	field?: string,
): Validator<T> {
	return (data: T): ValidationResult => {
		const valid = predicate(data);
		return {
			valid,
			errors: valid ? undefined : { [field || "general"]: errorMessage },
		};
	};
}

/**
 * Always valid validator (useful for steps without validation)
 */
export const alwaysValid: Validator<unknown> = () => ({ valid: true });

/**
 * Wraps a Standard Schema definition (Zod, Valibot, ArkType, ...) into a
 * Wizard validator.
 *
 * Where an issue goes:
 *
 * - **by default under the first segment of its path**: an issue of `email`
 *   under `"email"`, and an issue inside a nested object
 *   (`address.city`) under the top-level property (`"address"`). A segment
 *   that is an object `{ key }` (Valibot) counts by its `key`. An issue
 *   without a path (a refinement of the whole object) goes under
 *   `"general"`;
 * - `options.mapIssueToField` replaces that rule for every issue; when it
 *   returns `undefined` (or `""`) the issue goes under `"general"`.
 *
 * **Several issues under one key are all kept**: their messages are joined
 * with `"; "`, in the order the schema reported them (a message that is
 * already there for the key is not repeated). So two broken rules of one
 * field, two properties of one nested object and two form-level
 * refinements each give one message that names both.
 */
export function createStandardSchemaValidator<Schema extends StandardSchemaV1>(
	schema: Schema,
	options: StandardSchemaValidatorOptions = {},
): Validator<SchemaInput<Schema>> {
	return async (data): Promise<ValidationResult> => {
		const result = await schema["~standard"].validate(data);

		if (!result.issues) {
			return { valid: true };
		}

		const messages = new ErrorMessages();
		for (const issue of result.issues) {
			// A mapping the application gives decides alone: `undefined` from
			// it means "form-level", not "use the default".
			const field = options.mapIssueToField
				? options.mapIssueToField(issue)
				: extractFieldFromIssue(issue);
			const message =
				options.formatMessage?.(issue) ?? defaultIssueMessage(issue);
			messages.add(field || "general", message);
		}

		return {
			valid: false,
			errors: messages.toErrors(),
		};
	};
}
