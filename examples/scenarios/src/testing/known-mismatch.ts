import { deepEqual, format } from "./compare";

/** What a dedicated test knows about a library bug it pins. */
export interface KnownMismatch<V> {
	/** What the library should produce: what the docs or the contract say. */
	expected: V;
	/**
	 * What it produces today, exactly, as recorded in the findings log. A
	 * JSON-like value: it is compared structurally.
	 */
	observed: V;
	/** What it produced in this run. */
	actual: unknown;
}

const FINDING = /^FINDING-\d+(: \S.*)?$/;

/**
 * Pins a library bug that no walkthrough can show, in an ordinary test.
 *
 * The test sets the situation up and checks that set-up with plain
 * assertions, which fail like any other. Then it hands the one value the bug
 * gets wrong to this function, with the value it should be and the exact
 * wrong value that was recorded:
 *
 *     expectKnownMismatch("FINDING-19: clearHistory() forgets which steps a function guard disables", {
 *       expected: { guarantor: "skipped", enabledSteps: 4 },
 *       observed: { guarantor: "pristine", enabledSteps: 5 },
 *       actual: {
 *         guarantor: machine.getStepStatus("guarantor"),
 *         enabledSteps: machine.snapshot.progress.enabledSteps,
 *       },
 *     });
 *
 * It passes only while `actual` is the recorded wrong value. Once the
 * library produces the expected value it throws and says what to change;
 * any third value throws too, so a broken set-up, a thrown error or a bug
 * that has changed its face cannot pass for the pinned one. This is the
 * contract of a `knownIssue` marker on a walkthrough step.
 */
export function expectKnownMismatch<V>(
	finding: string,
	{ expected, observed, actual }: KnownMismatch<V>,
): void {
	if (!FINDING.test(finding)) {
		throw new Error(
			`expectKnownMismatch: "${finding}" does not name a finding of the log ("FINDING-<n>" or "FINDING-<n>: …")`,
		);
	}
	if (deepEqual(expected, observed)) {
		throw new Error(
			`${finding}: the expected value and the recorded wrong value are both ${format(expected)}: this pins nothing`,
		);
	}
	if (deepEqual(actual, observed)) {
		return;
	}
	if (deepEqual(actual, expected)) {
		throw new Error(
			`${finding} no longer reproduces: got the expected ${format(expected)} where the recorded wrong value was ${format(observed)}. The bug is fixed: replace this expectKnownMismatch() with a plain assertion of the expected value, and update the entry and the "Pinned by" column of the finding in docs/superpowers/plans/2026-12-02-example-scenarios-findings.md.`,
		);
	}
	throw new Error(
		`${finding}: got ${format(actual)}, which is neither the expected ${format(expected)} nor the recorded wrong value ${format(observed)}. The bug shows in another way than the findings log records, or the set-up of this test is broken: run the reproduction of the finding again before changing "observed".`,
	);
}
