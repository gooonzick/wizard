import type { WizardContext } from "@wizardkit/core";
import { createGates } from "../../../gates";
import type { Gates, ScenarioFixture } from "../../../types";
import {
	type LoanApplicationData,
	type LoanApplicationOptions,
	SECURED_FROM,
} from "./types";

export type Decision = "approved" | "review" | "declined";

/** What the bureau gets to see of an application. */
export type CreditApplication = {
	amount: number;
	termMonths: number;
	employment: LoanApplicationData["employment"];
	monthlyIncome: number;
	/** Self-employed only: years the business has been trading. */
	yearsTrading: number;
	/** Students only: somebody else stands in for the loan. */
	guaranteed: boolean;
	/** 0 when the loan needs no collateral. */
	collateralValue: number;
};

export type ScoredApplication = CreditApplication & { decision: Decision };

/** What the wizard sends when it is finished. */
export type SubmittedApplication = {
	amount: number;
	termMonths: number;
	employment: LoanApplicationData["employment"];
	/** `null` when the bureau was never asked about this application. */
	decision: Decision | null;
};

/** The credit bureau as the wizard sees it. */
export interface CreditBureau {
	/**
	 * Scores an application. An application the bureau has scored before is
	 * answered from memory, and a question that is still open is joined: one
	 * application costs one credit check, however often it is asked for.
	 *
	 * Throws at once while the bureau is known to be down.
	 */
	score: (application: CreditApplication) => Promise<Decision>;
	/** The decision the bureau has made on an application, if it has. */
	decisionFor: (application: CreditApplication) => Decision | undefined;
}

export interface ApplicationService {
	submit: (application: SubmittedApplication) => Promise<void>;
}

/** What the loan application expects to find in the wizard context. */
export type LoanContext = WizardContext & {
	bureau: CreditBureau;
	applications: ApplicationService;
};

export interface LoanFixture extends ScenarioFixture {
	// Gates: `scoring` (the bureau's answer), `bureau-recovery` (the bureau
	// comes back after an outage) and `submit` (the application is sent).
	gates: Gates;
	/** Every credit check the bureau made, in order. */
	scored: ScoredApplication[];
	submitted: SubmittedApplication[];
}

export const BUREAU_DOWN =
	"The credit bureau is not responding. Try again in a minute.";

const SCORING_GATE = "scoring";
const RECOVERY_GATE = "bureau-recovery";
const SUBMIT_GATE = "submit";

export function createLoanFixture(
	options: LoanApplicationOptions = {},
): LoanFixture {
	const held = [...(options.hold ?? [])];
	if (options.bureauDown) {
		held.push(RECOVERY_GATE);
	}
	const fixture: LoanFixture = {
		gates: createGates(held),
		scored: [],
		submitted: [],
		observe: () => ({
			scored: fixture.scored,
			submitted: fixture.submitted,
			waiting: fixture.gates.waiting(),
		}),
	};
	return fixture;
}

/** The income that counts for the chosen kind of employment. */
function monthlyIncome(data: LoanApplicationData): number {
	switch (data.employment) {
		case "employed":
			return data.monthlySalary ?? 0;
		case "self-employed":
			return data.monthlyProfit ?? 0;
		case "student":
			return data.monthlyAllowance ?? 0;
		default:
			return 0;
	}
}

/**
 * The application as the bureau scores it. Only what matters for the chosen
 * branch goes in: what the applicant typed on a branch they left is no part
 * of it.
 */
export function toCreditApplication(
	data: LoanApplicationData,
): CreditApplication {
	const amount = data.amount ?? 0;
	return {
		amount,
		termMonths: Number(data.termMonths),
		employment: data.employment,
		monthlyIncome: monthlyIncome(data),
		yearsTrading:
			data.employment === "self-employed" ? (data.yearsTrading ?? 0) : 0,
		guaranteed: data.employment === "student" && data.hasGuarantor,
		collateralValue: amount >= SECURED_FROM ? (data.collateralValue ?? 0) : 0,
	};
}

/**
 * The bureau's rules, simple enough to follow in a walkthrough:
 *
 * - the instalment (amount / term, no interest) may take at most 45% of the
 *   monthly income, otherwise the application is declined;
 * - up to 25% it is approved, unless something calls for a second look: a
 *   business younger than two years, a student without a guarantor, or
 *   collateral worth less than the loan. Those go to manual review, as does
 *   everything between 25% and 45%.
 */
function decide(application: CreditApplication): Decision {
	const { amount, termMonths, monthlyIncome: income } = application;
	if (termMonths <= 0 || income <= 0) {
		return "declined";
	}
	const instalment = amount / termMonths;
	if (instalment * 100 > income * 45) {
		return "declined";
	}
	const needsSecondLook =
		instalment * 100 > income * 25 ||
		(application.employment === "self-employed" &&
			application.yearsTrading < 2) ||
		(application.employment === "student" && !application.guaranteed) ||
		(amount >= SECURED_FROM && application.collateralValue < amount);
	return needsSecondLook ? "review" : "approved";
}

/** In-memory services: instant and reliable unless told otherwise. */
export function createLoanServices(
	options: LoanApplicationOptions,
	fixture: LoanFixture,
): LoanContext {
	const { gates } = fixture;
	const latency = async (): Promise<void> => {
		if ((options.latencyMs ?? 0) > 0) {
			await new Promise<void>((resolve) =>
				setTimeout(resolve, options.latencyMs),
			);
		}
	};

	// The client knows whether the bureau answers: while it is down it probes
	// the bureau and refuses every question without asking.
	let online = !options.bureauDown;
	if (!online) {
		void gates.pass(RECOVERY_GATE).then(() => {
			online = true;
		});
	}

	const questions = new Map<string, Promise<Decision>>();
	const decisions = new Map<string, Decision>();

	const ask = async (
		key: string,
		application: CreditApplication,
	): Promise<Decision> => {
		await gates.pass(SCORING_GATE);
		await latency();
		const decision = decide(application);
		decisions.set(key, decision);
		fixture.scored.push({ ...application, decision });
		return decision;
	};

	return {
		bureau: {
			score(application) {
				if (!online) {
					throw new Error(BUREAU_DOWN);
				}
				const key = JSON.stringify(application);
				let question = questions.get(key);
				if (!question) {
					question = ask(key, application);
					questions.set(key, question);
				}
				return question;
			},
			decisionFor: (application) => decisions.get(JSON.stringify(application)),
		},
		applications: {
			async submit(application) {
				await gates.pass(SUBMIT_GATE);
				fixture.submitted.push(application);
			},
		},
	};
}
