import type {
	Gates,
	ScenarioCreateOptions,
	ScenarioFixture,
} from "../../../types";

export type OnboardingData = {
	// workspace
	workspaceName: string;
	/** The address of the workspace: `<workspaceUrl>.example.app`. */
	workspaceUrl: string;
	// team
	teamSize: "" | "solo" | "small" | "large";
	plan: "" | "free" | "team" | "business";
	// invites (skipped for a team of one)
	/** One address per line. */
	inviteEmails: string;
	inviteLater: boolean;
	// integrations
	connectChat: boolean;
	connectCode: boolean;
	connectCalendar: boolean;
	// finish
	acceptTerms: boolean;
};

export const initialOnboardingData: OnboardingData = {
	workspaceName: "",
	workspaceUrl: "",
	teamSize: "",
	plan: "",
	inviteEmails: "",
	inviteLater: false,
	connectChat: false,
	connectCode: false,
	connectCalendar: false,
	acceptTerms: false,
};

/**
 * "Fill in a sample workspace": everything but the terms, which nobody can
 * accept for the user.
 */
export const demoOnboardingData: OnboardingData = {
	workspaceName: "Acme Robotics",
	workspaceUrl: "acme-robotics",
	teamSize: "small",
	plan: "team",
	inviteEmails: "ada@acme.example\ngrace@acme.example",
	inviteLater: false,
	connectChat: true,
	connectCode: true,
	connectCalendar: false,
	acceptTerms: false,
};

/** "Just me": a team of one on the free plan, which has nobody to invite. */
export const soloOnboardingData: OnboardingData = {
	...initialOnboardingData,
	teamSize: "solo",
	plan: "free",
};

export interface OnboardingOptions extends ScenarioCreateOptions {
	/** The server refuses to discard the draft: the cancel handler rejects. */
	failDiscard?: boolean;
}

export interface OnboardingFixture extends ScenarioFixture {
	// Gates: `save` (the draft is saved when a step is left), `discard` (the
	// cancel handler) and `create` (onComplete).
	gates: Gates;
	/** The draft the server holds, `null` when it holds none. */
	draft: OnboardingData | null;
	/** How often the cancel handler asked the server to discard the draft. */
	discardRequests: number;
	/** The workspaces the server created. */
	created: OnboardingData[];
}
