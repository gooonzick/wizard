import type { WizardContext } from "@wizardkit/core";
import { createGates } from "../../../gates";
import type { Gates, ScenarioFixture } from "../../../types";
import type { Stage, VerificationData, VerificationOptions } from "./types";

const STAGE_NAMES: Record<Stage, string> = {
	personal: "personal details",
	"document-type": "document type and country",
	"document-details": "document details",
	selfie: "selfie and consent",
	submission: "application",
};

/** The service did not answer. Trying again helps. */
export class ServiceUnavailableError extends Error {
	constructor() {
		super("The verification service is not responding. Try again.");
		this.name = "ServiceUnavailableError";
	}
}

/** The service answered, and the answer is no. Trying again does not help. */
export class DocumentRejectedError extends Error {
	constructor() {
		super(
			"This document has been reported lost or stolen. Use another document.",
		);
		this.name = "DocumentRejectedError";
	}
}

/** The verification session is over: nothing more can be sent in it. */
export class SessionExpiredError extends Error {
	constructor() {
		super("Your verification session has expired. Start again.");
		this.name = "SessionExpiredError";
	}
}

/** The application names an applicant the service has no file for. */
export class UnknownApplicantError extends Error {
	constructor() {
		super(
			"The application names no applicant the service knows. Submit your personal details again.",
		);
		this.name = "UnknownApplicantError";
	}
}

/** The application names data that no check has seen. */
export class UnverifiedDataError extends Error {
	constructor(stage: Stage) {
		super(
			`The ${STAGE_NAMES[stage]} changed after the check, or were never checked. Submit that step again.`,
		);
		this.name = "UnverifiedDataError";
	}
}

const CHECKED_STAGES: Stage[] = [
	"personal",
	"document-type",
	"document-details",
	"selfie",
];

/** What the service remembers of a stage it has checked. */
function summarize(stage: Stage, data: VerificationData): string {
	switch (stage) {
		case "personal":
			return `${data.firstName} ${data.lastName}, born ${data.dateOfBirth}`;
		case "document-type":
			return `${data.documentType} issued in ${data.issuingCountry}`;
		case "document-details":
			return `${data.documentNumber}, valid until ${data.expiryDate}`;
		default:
			return data.selfieTaken && data.consent ? "selfie with consent" : "none";
	}
}

export interface VerificationClient {
	/**
	 * Has the service check the data of one step. Gives up with a
	 * `SessionExpiredError` as soon as `signal` is aborted.
	 *
	 * The check of the personal details opens the applicant's file and
	 * resolves the reference of that file, a new one for every check that is
	 * accepted. Every other check resolves nothing.
	 */
	check: (
		stage: Stage,
		data: VerificationData,
		signal: AbortSignal,
	) => Promise<string | undefined>;
	/**
	 * Files the application. Once it is on its way it cannot be called back,
	 * so it takes no signal.
	 */
	submit: (data: VerificationData) => Promise<void>;
	/**
	 * Ends the verification session: aborts the signal of the wizard context,
	 * and with it every check that is still waiting for an answer.
	 */
	endSession: () => void;
}

/**
 * What the wizard expects in its context. `signal` is the one the library
 * knows: once it is aborted, the wizard refuses every navigation.
 */
export type VerificationContext = WizardContext & {
	signal: AbortSignal;
	verification: VerificationClient;
};

/**
 * What one walkthrough run owns: the verification service. It outlives a
 * reload of the page, which a session of the client does not.
 */
export interface VerificationFixture extends ScenarioFixture {
	// Gates: `check:<stage>` for the check of a step, `submit` for the
	// application.
	gates: Gates;
	/** The stage of every check the service received, in order. */
	checks: Stage[];
	/** What the service last checked and accepted, by stage. */
	verified: Partial<Record<Stage, string>>;
	outagesLeft: Partial<Record<Stage, number>>;
	/** The reference of every applicant's file the service opened, in order. */
	applicants: string[];
	/** Every application that was filed. */
	applications: VerificationData[];
}

export function createVerificationFixture(
	options: VerificationOptions = {},
): VerificationFixture {
	const fixture: VerificationFixture = {
		gates: createGates(options.hold),
		checks: [],
		verified: {},
		outagesLeft: { ...options.outages },
		applicants: [],
		applications: [],
		observe: () => ({
			checks: fixture.checks,
			verified: fixture.verified,
			applicants: fixture.applicants,
			applications: fixture.applications,
			waiting: fixture.gates.waiting(),
		}),
	};
	return fixture;
}

/** Settles like `work`, unless `signal` is aborted first. */
function untilAborted<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
	if (signal.aborted) {
		return Promise.reject(new SessionExpiredError());
	}
	return new Promise<T>((resolve, reject) => {
		const giveUp = (): void => reject(new SessionExpiredError());
		signal.addEventListener("abort", giveUp, { once: true });
		work.then(resolve, reject).finally(() => {
			signal.removeEventListener("abort", giveUp);
		});
	});
}

/**
 * The client of one page: it talks to the service of the fixture and owns
 * the session, an `AbortController` whose signal goes into the wizard
 * context. In memory, instant and reliable unless the options or a held
 * gate say otherwise.
 */
export function createVerificationClient(
	options: VerificationOptions,
	fixture: VerificationFixture,
): { client: VerificationClient; signal: AbortSignal } {
	const { gates } = fixture;
	const session = new AbortController();
	const lost = new Set(options.lostDocuments ?? []);

	const outage = (stage: Stage): boolean => {
		const left = fixture.outagesLeft[stage] ?? 0;
		if (left > 0) {
			fixture.outagesLeft[stage] = left - 1;
		}
		return left > 0;
	};

	const client: VerificationClient = {
		async check(stage, data, signal) {
			fixture.checks.push(stage);
			const sequence = fixture.checks.length;
			await untilAborted(gates.pass(`check:${stage}`), signal);
			if (options.sessionEndsAtCheck === sequence) {
				client.endSession();
				throw new SessionExpiredError();
			}
			if (outage(stage)) {
				throw new ServiceUnavailableError();
			}
			if (stage === "document-details" && lost.has(data.documentNumber)) {
				throw new DocumentRejectedError();
			}
			fixture.verified[stage] = summarize(stage, data);
			if (stage !== "personal") {
				return undefined;
			}
			// A file per accepted check of the personal details: the service
			// does not know that two requests come from the same wizard.
			const applicantId = `applicant-${fixture.applicants.length + 1}`;
			fixture.applicants.push(applicantId);
			return applicantId;
		},
		async submit(data) {
			await gates.pass("submit");
			if (outage("submission")) {
				throw new ServiceUnavailableError();
			}
			for (const stage of CHECKED_STAGES) {
				if (fixture.verified[stage] !== summarize(stage, data)) {
					throw new UnverifiedDataError(stage);
				}
			}
			// The latest file is the applicant's: an older reference belongs
			// to a check that was made again.
			if (data.applicantId !== fixture.applicants.at(-1)) {
				throw new UnknownApplicantError();
			}
			fixture.applications.push({ ...data });
		},
		endSession: () => session.abort(),
	};

	return { client, signal: session.signal };
}
