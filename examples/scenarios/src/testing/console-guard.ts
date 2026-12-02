type Level = "error" | "warn";

const LEVELS: Level[] = ["error", "warn"];

let originals: Record<Level, typeof console.error> | undefined;
let output: string[] = [];

/**
 * Starts recording `console.error` and `console.warn` instead of printing
 * them. Call it in `beforeEach` and `expectQuietConsole()` in `afterEach`.
 *
 * The frameworks report a broken runner there and nowhere else: React a
 * missing `act`, a bad prop or a broken hook, Vue its `[Vue warn]`s, Svelte
 * and Solid their development warnings. The bindings log an error nobody
 * handles. Without this pair such a test stays green.
 */
export function watchConsole(): void {
	output = [];
	if (originals) {
		// The previous test never reached `expectQuietConsole()`: keep watching.
		return;
	}
	originals = { error: console.error, warn: console.warn };
	for (const level of LEVELS) {
		console[level] = (...args: unknown[]): void => {
			output.push(`console.${level}: ${args.map(describe).join(" ")}`);
		};
	}
}

/**
 * Restores the console and throws when anything was written to
 * `console.error` or `console.warn` since `watchConsole()`. Call it after
 * the runner is unmounted, so that warnings of the unmount count too.
 */
export function expectQuietConsole(): void {
	if (originals) {
		for (const level of LEVELS) {
			console[level] = originals[level];
		}
		originals = undefined;
	}
	const written = output;
	output = [];
	if (written.length > 0) {
		throw new Error(
			[
				`expected nothing on console.error and console.warn, got ${written.length} call(s):`,
				...written.map((line) => `  ${line}`),
			].join("\n"),
		);
	}
}

function describe(value: unknown): string {
	return value instanceof Error
		? (value.stack ?? value.message)
		: String(value);
}
