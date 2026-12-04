import type { StepId } from "./types/base";

/**
 * Base error class for wizard-related errors
 */
export class WizardError extends Error {
	/**
	 * @param options.cause Optional underlying failure, stored as the native
	 *   (non-enumerable) `Error.cause`.
	 */
	constructor(message: string, options?: { cause?: unknown }) {
		super(message, options);
		this.name = "WizardError";
		// Maintains proper stack trace for where error was thrown (V8 engines)
		const ErrorCtor = Error as typeof Error & {
			captureStackTrace?: (
				target: object,
				constructorOpt?: NewableFunction,
			) => void;
		};
		if (ErrorCtor.captureStackTrace) {
			ErrorCtor.captureStackTrace(this, this.constructor);
		}
	}
}

/**
 * Error thrown when validation fails
 */
export class WizardValidationError extends WizardError {
	constructor(public readonly errors: Record<string, string>) {
		super("Validation failed");
		this.name = "WizardValidationError";
	}
}

/**
 * Error thrown when navigation fails
 */
export class WizardNavigationError extends WizardError {
	constructor(
		message: string,
		public readonly stepId?: StepId,
		public readonly reason?: "disabled" | "not-found" | "busy" | "circular",
	) {
		super(message);
		this.name = "WizardNavigationError";
	}
}

/**
 * Error thrown when wizard configuration is invalid
 */
export class WizardConfigurationError extends WizardError {
	constructor(message: string) {
		super(message);
		this.name = "WizardConfigurationError";
	}
}

/**
 * Error thrown when serialized wizard state cannot be restored
 */
export class WizardRestoreError extends WizardError {
	/**
	 * @param options.cause Optional underlying failure (e.g. the
	 *   `DataCloneError` of data that cannot be cloned).
	 */
	constructor(message: string, options?: { cause?: unknown }) {
		super(message, options);
		this.name = "WizardRestoreError";
	}
}

/**
 * Error thrown when operation is aborted
 */
export class WizardAbortError extends WizardError {
	constructor(message = "Operation was aborted") {
		super(message);
		this.name = "WizardAbortError";
	}
}

/**
 * Error a destroyed wizard rejects with. After `WizardMachine.destroy()` the
 * commands (`goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep`, `submit`,
 * `cancel`) reject with this error without running any user code, and
 * without reporting it to `onError`.
 */
export class WizardDestroyedError extends WizardError {
	constructor(message = "The wizard has been destroyed") {
		super(message);
		this.name = "WizardDestroyedError";
	}
}

/**
 * Error thrown when a lazy step's `load()` rejects or resolves to something
 * that is not a step implementation object (WIZ-013). The original failure is
 * available as the native `cause`, and its message is appended to this
 * error's message: `Failed to load step "<id>": <cause message>`.
 */
export class WizardStepLoadError extends WizardError {
	constructor(
		public readonly stepId: StepId,
		options?: { cause?: unknown },
	) {
		const base = `Failed to load step "${stepId}"`;
		const cause = options?.cause;
		super(cause === undefined ? base : `${base}: ${messageOf(cause)}`, options);
		this.name = "WizardStepLoadError";
	}
}

/**
 * The message of the `Error` made of a thrown value that cannot be turned
 * into a string (see `toError`).
 */
const UNPRINTABLE_THROWN_VALUE = "A value that is not an Error was thrown";

/**
 * Makes an `Error` of a thrown value. An `Error` is returned as it is; any
 * other value becomes `new Error(String(value))`. A value that cannot be
 * turned into a string (`Object.create(null)`, an object whose `toString`
 * throws) or cannot even be looked at (a revoked `Proxy`, on which
 * `instanceof` throws) becomes an `Error` with a fixed message and the value
 * as its `cause`, so that reporting a failure never fails itself. Internal:
 * not exported from the package.
 */
export function toError(value: unknown): Error {
	try {
		if (value instanceof Error) {
			return value;
		}
		return new Error(String(value));
	} catch {
		return new Error(UNPRINTABLE_THROWN_VALUE, { cause: value });
	}
}

/**
 * The message of the `Error` made of an `Error` whose `message` cannot be
 * read (see `messageOf`).
 */
const UNREADABLE_MESSAGE = "An error whose message cannot be read was thrown";

/**
 * The message of a thrown value, as `toError(value).message`, without letting
 * it throw: an `Error` whose `message` is a getter that throws (or a proxy
 * whose `get` trap does) gives a fixed text, and a `message` that is not a
 * string is described (`describeValue`). Internal: not exported from the
 * package.
 */
export function messageOf(value: unknown): string {
	let message: unknown;
	try {
		message = toError(value).message;
	} catch {
		return UNREADABLE_MESSAGE;
	}
	return typeof message === "string" ? message : describeValue(message);
}

/**
 * `value instanceof type` for a thrown value, which may be anything: `false`
 * where the check itself throws (a revoked `Proxy`, a proxy whose
 * `getPrototypeOf` trap throws). Internal: not exported from the package.
 */
export function isInstanceOf<C>(
	value: unknown,
	type: abstract new (...args: never[]) => C,
): value is C {
	try {
		return value instanceof type;
	} catch {
		return false;
	}
}

/**
 * Describes an untrusted value for a message, without letting it throw
 * (see `toError`): `String(value)`, or a fixed text.
 */
export function describeValue(value: unknown): string {
	try {
		return String(value);
	} catch {
		return "<unprintable value>";
	}
}
