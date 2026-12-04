import type { WizardContext } from "@wizardkit/core";
import { createGates } from "../../../gates";
import type { Gates, ScenarioFixture } from "../../../types";
import type { Region, ScreenerData, ScreenerOptions } from "./types";

/** What a region decided for this winter's heating allowance. */
interface RegionRules {
	/** Highest monthly income of a person living alone. */
	incomeLimit: number;
	/** Added to the limit for every further person in the home. */
	perExtraPerson: number;
	/** Whether the region also runs a hardship fund. */
	hardshipFund: boolean;
}

const RULES: Record<Region, RegionRules> = {
	north: { incomeLimit: 1800, perExtraPerson: 400, hardshipFund: false },
	south: { incomeLimit: 2200, perExtraPerson: 500, hardshipFund: true },
	islands: { incomeLimit: 2600, perExtraPerson: 600, hardshipFund: true },
};

const rulesOf = (region: string): RegionRules | undefined =>
	Object.hasOwn(RULES, region) ? RULES[region as Region] : undefined;

/**
 * The rules service. Both lookups take time in real life, and neither fails:
 * a region it does not know has no limit and no fund.
 */
export interface RuleBook {
	/**
	 * The highest monthly income a household of this size may have, or `null`
	 * when the region or the size is not known yet.
	 */
	incomeLimit: (
		region: string,
		householdSize: number | null,
	) => Promise<number | null>;
	/** Whether the region runs a hardship fund this winter. */
	hasHardshipFund: (region: string) => Promise<boolean>;
}

/** What the screener tells the applicant, and the office, at the end. */
export type Decision =
	| { eligible: false; reason: "not-resident" }
	| { eligible: false; reason: "income-above-limit"; limit: number }
	| { eligible: true; region: string; email: string; hardshipGrant: boolean };

export interface DecisionService {
	record: (decision: Decision) => Promise<void>;
}

/** What the screener expects to find in the wizard context. */
export type ScreenerContext = WizardContext & {
	rules: RuleBook;
	decisions: DecisionService;
};

export interface ScreenerFixture extends ScenarioFixture {
	// Gates: `limit:<region>` (the income limit), `fund:<region>` (the
	// hardship fund) and `record` (the decision service).
	gates: Gates;
	/** Every decision the service has stored. */
	decisions: Decision[];
}

export function createScreenerFixture(
	options: ScreenerOptions = {},
): ScreenerFixture {
	const fixture: ScreenerFixture = {
		gates: createGates(options.hold),
		decisions: [],
		observe: () => ({
			decisions: fixture.decisions,
			waiting: fixture.gates.waiting(),
		}),
	};
	return fixture;
}

export const RECORD_ERROR = "Your answers could not be saved. Try again.";

/** In-memory services: instant and reliable unless told otherwise. */
export function createScreenerContext(
	options: ScreenerOptions,
	fixture: ScreenerFixture,
): ScreenerContext {
	const { gates } = fixture;
	let recordFailuresLeft = options.failRecordTimes ?? 0;

	return {
		rules: {
			async incomeLimit(region, householdSize) {
				const rules = rulesOf(region);
				if (!rules || householdSize === null) {
					return null;
				}
				await gates.pass(`limit:${region}`);
				return rules.incomeLimit + rules.perExtraPerson * (householdSize - 1);
			},
			async hasHardshipFund(region) {
				const rules = rulesOf(region);
				if (!rules) {
					return false;
				}
				await gates.pass(`fund:${region}`);
				return rules.hardshipFund;
			},
		},
		decisions: {
			async record(decision) {
				await gates.pass("record");
				if (recordFailuresLeft > 0) {
					recordFailuresLeft -= 1;
					throw new Error(RECORD_ERROR);
				}
				fixture.decisions.push(decision);
			},
		},
	};
}

/** Whether a household's income is above the limit the rule book gave. */
export const isAboveLimit = (
	data: ScreenerData,
	limit: number | null,
): boolean =>
	limit !== null && data.monthlyIncome !== null && data.monthlyIncome > limit;
