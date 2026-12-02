// How the harness compares and prints values: the interpreter for the
// expectations of a walkthrough, `expectKnownMismatch` for a pinned bug.

/**
 * Structural equality for JSON-like values. A property that is `undefined`
 * equals a missing one, because the DOM driver reads data from a JSON dump.
 */
export function deepEqual(a: unknown, b: unknown): boolean {
	if (Object.is(a, b)) {
		return true;
	}
	if (Array.isArray(a) || Array.isArray(b)) {
		return (
			Array.isArray(a) &&
			Array.isArray(b) &&
			a.length === b.length &&
			a.every((item, index) => deepEqual(item, b[index]))
		);
	}
	if (isRecord(a) && isRecord(b)) {
		const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
		for (const key of keys) {
			if (!deepEqual(a[key], b[key])) {
				return false;
			}
		}
		return true;
	}
	return false;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null;
}

/** A value as a report prints it. */
export function format(value: unknown): string {
	return value === undefined ? "undefined" : JSON.stringify(value);
}
