import type { StepId, WizardContext } from "@wizardkit/core";
import type { ScenarioFixture } from "../../../types";
import type { TriageData, TriageOptions } from "./types";

/** How a troubleshooting session ended, as the support desk files it. */
export type TriageCase = {
	outcome: "resolved" | "replacement" | "ticket";
	/** The steps the answers lead through, from the first question to the outcome. */
	trail: StepId[];
	/** Only a ticket has someone to call back. */
	callback?: Pick<
		TriageData,
		"contactName" | "contactPhone" | "callbackTime" | "problemNotes"
	>;
};

/** The backend a session reports to when it ends. */
export interface SupportDesk {
	file: (report: TriageCase) => Promise<void>;
}

/** What the troubleshooter expects to find in the wizard context. */
export type TriageContext = WizardContext & { desk: SupportDesk };

/** What a walkthrough run keeps an eye on: the cases the desk has filed. */
export interface TriageFixture extends ScenarioFixture {
	cases: TriageCase[];
}

export function createTriageFixture(): TriageFixture {
	const fixture: TriageFixture = {
		cases: [],
		observe: () => ({ cases: fixture.cases }),
	};
	return fixture;
}

export const TICKET_ERROR =
	"The support desk could not open a ticket. Try again.";

/** In-memory support desk: instant and reliable unless told otherwise. */
export function createSupportDesk(
	options: TriageOptions,
	fixture: TriageFixture,
): SupportDesk {
	const { latencyMs = 0 } = options;
	let ticketFailuresLeft = options.failTicketTimes ?? 0;

	return {
		async file(report) {
			if (latencyMs > 0) {
				await new Promise<void>((resolve) => setTimeout(resolve, latencyMs));
			}
			if (report.outcome === "ticket" && ticketFailuresLeft > 0) {
				ticketFailuresLeft -= 1;
				throw new Error(TICKET_ERROR);
			}
			fixture.cases.push(report);
		},
	};
}
