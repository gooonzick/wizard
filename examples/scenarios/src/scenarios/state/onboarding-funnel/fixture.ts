import type { AnalyticsReport, StorageLike } from "@wizardkit/core";
import { createGates } from "../../../gates";
import type { Gates, ScenarioFixture } from "../../../types";
import type { OnboardingData, OnboardingOptions } from "./types";

/** A clock that only moves when a test says so. */
export interface ManualClock {
	now: () => number;
	advance: (ms: number) => void;
}

/**
 * What the plugins of one page load reported. A manager starts it afresh
 * when it is built (see the recorder plugin in `plugins.ts`), so it describes
 * the wizard that is on screen.
 */
export interface FunnelPage {
	/** Calls of the analytics callbacks, oldest first. */
	tracked: string[];
	/** Lines of the logging plugin, each with the logger method in front. */
	log: string[];
	/** `onDropOff` calls as `<step>:<ms>`. */
	dropOffs: string[];
	/** The analytics plugin's own report, set when the page is built. */
	report: () => AnalyticsReport | null;
	restart: () => void;
}

export interface OnboardingFixture extends ScenarioFixture {
	/**
	 * `finish` holds the account service. A gate named `elapse:<ms>` is the
	 * clock: releasing it lets that much time pass.
	 */
	gates: Gates;
	clock: ManualClock;
	/** One entry per page load (`create()`), oldest first. */
	pages: FunnelPage[];
	openPage: () => FunnelPage;
	/** Where the progress is kept when the funnel can be resumed. */
	storage: StorageLike;
	/** Every account the service marked as onboarded. */
	onboarded: OnboardingData[];
}

/** The key the progress is stored under when the funnel can be resumed. */
export const PROGRESS_KEY = "wizard:onboarding-funnel";

function savedStep(raw: string | undefined): string | null {
	if (raw === undefined) {
		return null;
	}
	const stored = JSON.parse(raw) as { state?: { currentStepId?: string } };
	return stored.state?.currentStepId ?? null;
}

const ELAPSE = /^elapse:(\d+)$/;
/** The logging plugin's line for `destroy`, at any level it is written at. */
const DESTROY_LINE = /\[wizard:logging] destroy$/;

export function createOnboardingFixture(
	options: OnboardingOptions = {},
): OnboardingFixture {
	const gates = createGates(options.hold);
	let time = 0;
	const clock: ManualClock = {
		now: () => time,
		advance: (ms) => {
			time += ms;
		},
	};
	const items = new Map<string, string>();

	const fixture: OnboardingFixture = {
		// The walkthrough actions know gates and nothing else a test could
		// turn, so the clock is one: `{ do: "release", gate: "elapse:4000" }`
		// lets four seconds pass. Every other name is an ordinary gate.
		gates: {
			...gates,
			release(name) {
				const elapsed = ELAPSE.exec(name);
				if (elapsed) {
					clock.advance(Number(elapsed[1]));
				} else {
					gates.release(name);
				}
			},
		},
		clock,
		pages: [],
		openPage() {
			const page: FunnelPage = {
				tracked: [],
				log: [],
				dropOffs: [],
				report: () => null,
				restart() {
					page.tracked = [];
					page.log = [];
					page.dropOffs = [];
				},
			};
			fixture.pages.push(page);
			return page;
		},
		storage: {
			getItem: (key) => items.get(key) ?? null,
			setItem: (key, value) => {
				items.set(key, value);
			},
			removeItem: (key) => {
				items.delete(key);
			},
		},
		onboarded: [],
		observe: () => {
			const page = fixture.pages.at(-1);
			const report = page?.report() ?? null;
			return {
				now: clock.now(),
				// The analytics report of the wizard on screen.
				currentStep: report?.currentStep ?? null,
				completed: report?.completed ?? null,
				startedAt: report?.startedAt ?? null,
				totalDuration: report?.totalDuration ?? null,
				stepTimings: report?.stepTimings ?? null,
				backtrackCount: report?.backtrackCount ?? null,
				backtracks:
					report?.backtrackHistory.map(
						(entry) => `${entry.from}>${entry.to}@${entry.at}`,
					) ?? null,
				// What the callbacks and the logger of that wizard received.
				tracked: page?.tracked ?? [],
				// Without the `destroy` line: under React StrictMode the one of
				// the first manager can arrive after the second was built.
				log: (page?.log ?? []).filter((line) => !DESTROY_LINE.test(line)),
				// A drop-off is reported when a page goes away, so every page of
				// the run counts.
				dropOffs: fixture.pages.flatMap((each) => each.dropOffs),
				onboarded: fixture.onboarded,
				// The step of the stored progress, `null` when nothing is stored.
				savedStep: savedStep(items.get(PROGRESS_KEY)),
			};
		},
	};
	return fixture;
}
