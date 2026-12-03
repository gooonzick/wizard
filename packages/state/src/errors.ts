/**
 * Makes an `Error` of a value that was thrown or rejected. An `Error` is
 * returned as it is; any other value becomes `new Error(String(value))`. A
 * value that cannot be turned into a string (`Object.create(null)`, an object
 * whose `toString` throws) becomes an `Error` with a fixed message and the
 * value as its `cause`, so that reporting a failure never fails itself (the
 * same rule as in `@wizardkit/core`). The bindings use it for the errors they
 * report themselves.
 */
export function toError(value: unknown): Error {
	if (value instanceof Error) {
		return value;
	}
	try {
		return new Error(String(value));
	} catch {
		return new Error("A value that is not an Error was thrown", {
			cause: value,
		});
	}
}
