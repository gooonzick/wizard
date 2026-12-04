import { createGates } from "../../../gates";
import type { Gates, ScenarioFixture } from "../../../types";
import type { PaywallOptions, ReportData } from "./types";

/**
 * What one run of the report builder keeps outside the wizard: the gates of
 * its services and everything the plugins and services recorded.
 */
export interface PaywallFixture extends ScenarioFixture {
	/**
	 * `billing`: the licence check of the paywall (`beforeTransition`).
	 * `audit`: the write of the audit log (`afterTransition`).
	 */
	gates: Gates;
	/**
	 * Every plugin hook that ran, in call order, as `"<plugin>: <what>"`.
	 * `onInit` and `destroy` are kept apart: React StrictMode builds the wizard
	 * twice, so their number is not the same everywhere.
	 */
	log: string[];
	/** Every `onInit` and `destroy` call, in call order, as `"<plugin>.<hook>"`. */
	lifecycle: string[];
	/** The step the paywall found the wizard on in `onInit`. */
	startedOn: string | null;
	/** How often the layout step saved its draft (`onSubmit`). */
	draftsSaved: number;
	/** The reports the wizard handed over on completion. */
	delivered: ReportData[];
}

export function createPaywallFixture(
	options: PaywallOptions = {},
): PaywallFixture {
	const fixture: PaywallFixture = {
		gates: createGates(options.hold),
		log: [],
		lifecycle: [],
		startedOn: null,
		draftsSaved: 0,
		delivered: [],
		observe: () => ({
			log: [...fixture.log],
			// Who was initialised, in the order of the first call. How often is
			// left out: StrictMode calls twice.
			initialised: [
				...new Set(
					fixture.lifecycle
						.filter((call) => call.endsWith(".onInit"))
						.map((call) => call.slice(0, -".onInit".length)),
				),
			],
			// Who was destroyed at least once, sorted.
			destroyed: [
				...new Set(
					fixture.lifecycle
						.filter((call) => call.endsWith(".destroy"))
						.map((call) => call.slice(0, -".destroy".length)),
				),
			].sort(),
			lifecycle: [...fixture.lifecycle],
			startedOn: fixture.startedOn,
			draftsSaved: fixture.draftsSaved,
			delivered: fixture.delivered,
			waiting: fixture.gates.waiting(),
		}),
	};
	return fixture;
}

/** The backend of the report builder. */
export interface ReportServices {
	/** Asks the billing service whether the Pro licence is still valid. */
	verifyLicence: () => Promise<boolean>;
	saveDraft: () => void;
	deliver: (report: ReportData) => void;
}

/** In-memory services: instant and reliable unless the options say otherwise. */
export function createReportServices(
	options: PaywallOptions,
	fixture: PaywallFixture,
): ReportServices {
	return {
		async verifyLicence() {
			await fixture.gates.pass("billing");
			return !options.licenceExpired;
		},
		saveDraft() {
			fixture.draftsSaved += 1;
		},
		deliver(report) {
			fixture.delivered.push({ ...report });
		},
	};
}
