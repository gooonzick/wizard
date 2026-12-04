import type { WizardContext } from "@wizardkit/core";
import { createGates } from "../../../gates";
import type {
	OnboardingData,
	OnboardingFixture,
	OnboardingOptions,
} from "./types";

export const DISCARD_ERROR =
	"The draft could not be discarded. It is still on the server.";

/** The backend the onboarding talks to. */
export interface WorkspaceService {
	/** Keeps the answers given so far, so the user can continue elsewhere. */
	saveDraft: (data: OnboardingData) => Promise<void>;
	/** Forgets the draft. Rejects when the server refuses. */
	discardDraft: () => Promise<void>;
	/** Creates the workspace. The server drops the draft itself. */
	create: (data: OnboardingData) => Promise<void>;
}

/** What the onboarding expects to find in the wizard context. */
export type OnboardingContext = WizardContext & {
	workspaces: WorkspaceService;
};

export function createOnboardingFixture(
	options: OnboardingOptions = {},
): OnboardingFixture {
	const fixture: OnboardingFixture = {
		gates: createGates(options.hold),
		draft: null,
		discardRequests: 0,
		created: [],
		observe: () => ({
			draftName: fixture.draft?.workspaceName ?? null,
			discardRequests: fixture.discardRequests,
			created: fixture.created.map((workspace) => workspace.workspaceName),
		}),
	};
	return fixture;
}

/**
 * In-memory server: instant and reliable unless a walkthrough holds one of
 * its gates or asks for a failure. Its state lives in the fixture, where a
 * walkthrough can look at it.
 */
export function createWorkspaceService(
	options: OnboardingOptions,
	fixture: OnboardingFixture,
): WorkspaceService {
	const { gates } = fixture;
	return {
		async saveDraft(data) {
			await gates.pass("save");
			fixture.draft = { ...data };
		},
		async discardDraft() {
			fixture.discardRequests += 1;
			await gates.pass("discard");
			if (options.failDiscard) {
				throw new Error(DISCARD_ERROR);
			}
			fixture.draft = null;
		},
		async create(data) {
			await gates.pass("create");
			fixture.created.push({ ...data });
			fixture.draft = null;
		},
	};
}
