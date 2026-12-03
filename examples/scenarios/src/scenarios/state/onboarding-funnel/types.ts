import type { ScenarioCreateOptions } from "../../../types";

export type OnboardingData = {
	// welcome
	displayName: string;
	// role
	role: "" | "developer" | "designer" | "manager";
	// goals
	goal: "" | "ship-faster" | "fewer-bugs" | "smoother-handoffs";
	weeklyDigest: boolean;
	// developer-setup
	repositoryHost: "" | "github" | "gitlab" | "bitbucket";
	// designer-setup
	designTool: "" | "figma" | "sketch" | "penpot";
	// manager-setup
	teamSize: number | null;
	// invite
	inviteEmail: string;
};

export const initialOnboardingData: OnboardingData = {
	displayName: "",
	role: "",
	goal: "",
	weeklyDigest: true,
	repositoryHost: "",
	designTool: "",
	teamSize: null,
	inviteEmail: "",
};

export interface OnboardingOptions extends ScenarioCreateOptions {
	/** Level of the logging plugin. Default `"debug"`: every hook is logged. */
	logLevel?: "debug" | "info" | "warn";
	/**
	 * The funnel can be resumed: a persistence plugin keeps the progress in
	 * the fixture's storage and restores it after a reload.
	 */
	resume?: boolean;
	/**
	 * With `resume`: register the persistence plugin after the others
	 * instead of before them, so that the analytics plugin is initialised on
	 * the initial step and learns of the restore afterwards.
	 */
	persistenceLast?: boolean;
}
