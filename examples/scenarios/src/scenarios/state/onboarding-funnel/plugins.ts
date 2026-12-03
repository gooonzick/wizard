import {
	createAnalyticsPlugin,
	createLoggingPlugin,
	createPersistencePlugin,
	localStorageAdapter,
	type StorageLike,
	type WizardPlugin,
} from "@wizardkit/core";
import { type FunnelPage, type ManualClock, PROGRESS_KEY } from "./fixture";
import type { OnboardingData, OnboardingOptions } from "./types";

/**
 * The plugins of the funnel, in registration order:
 *
 * 1. the persistence plugin, when the funnel can be resumed. It comes first,
 *    so that a stored step is restored before the others look at the wizard
 *    (with `persistenceLast` it comes last: the others are then told of the
 *    restore with `onRestore`, and the analytics report follows it all the
 *    same);
 * 2. a recorder of our own, the smallest plugin there is: one hook. A plugin
 *    object can be initialised more than once (React StrictMode builds two
 *    managers from it), so whatever a plugin collects has to start afresh in
 *    `onInit`;
 * 3. the logging plugin, writing to a logger of ours instead of the console;
 * 4. the analytics plugin, with every callback wired and an injected clock.
 */
export function createFunnelPlugins(
	options: OnboardingOptions,
	page: FunnelPage,
	clock: ManualClock,
	storage: StorageLike,
): WizardPlugin<OnboardingData>[] {
	const analytics = createAnalyticsPlugin<OnboardingData>({
		now: clock.now,
		onStepView: (stepId) => {
			page.tracked.push(`view:${stepId}`);
		},
		onStepComplete: (stepId, durationMs) => {
			page.tracked.push(`step-complete:${stepId}:${durationMs}`);
		},
		onBacktrack: (fromStepId, toStepId) => {
			page.tracked.push(`backtrack:${fromStepId}>${toStepId}`);
		},
		onWizardComplete: (_data, totalDurationMs) => {
			page.tracked.push(`wizard-complete:${totalDurationMs}`);
		},
		onDropOff: (stepId, durationMs) => {
			page.dropOffs.push(`${stepId}:${durationMs}`);
		},
	});
	page.report = () => analytics.getReport();

	const logging = createLoggingPlugin<OnboardingData>({
		level: options.logLevel ?? "debug",
		logger: {
			debug: (message: string) => {
				page.log.push(`debug ${message}`);
			},
			log: (message: string) => {
				page.log.push(`log ${message}`);
			},
			warn: (message: string) => {
				page.log.push(`warn ${message}`);
			},
		},
	});

	const recorder: WizardPlugin<OnboardingData> = {
		name: "funnel-recorder",
		onInit: () => {
			page.restart();
		},
	};

	const plugins: WizardPlugin<OnboardingData>[] = [
		recorder,
		logging,
		analytics,
	];
	if (options.resume) {
		const persistence = createPersistencePlugin<OnboardingData>({
			adapter: localStorageAdapter<OnboardingData>(PROGRESS_KEY, { storage }),
			debounceMs: 0,
		});
		if (options.persistenceLast) {
			plugins.push(persistence);
		} else {
			plugins.unshift(persistence);
		}
	}
	return plugins;
}
