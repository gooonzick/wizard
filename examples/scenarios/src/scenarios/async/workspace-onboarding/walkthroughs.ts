import type { KnownIssue, Walkthrough, WalkthroughStep } from "../../../types";
import { DISCARD_ERROR } from "./services";
import {
	demoOnboardingData,
	initialOnboardingData,
	type OnboardingData,
	type OnboardingOptions,
	soloOnboardingData,
} from "./types";

type OnboardingWalkthrough = Walkthrough<OnboardingData, OnboardingOptions>;
type OnboardingStep = WalkthroughStep<OnboardingData>;

const acme: Partial<OnboardingData> = {
	workspaceName: "Acme Robotics",
	workspaceUrl: "acme-robotics",
};

/** Every status of a wizard that has just been started (or started over). */
const untouched = {
	workspace: "active",
	team: "pristine",
	invites: "pristine",
	integrations: "pristine",
	finish: "pristine",
} as const;

/** From the first step of the demo template to the last step, terms accepted. */
const demoToFinish: OnboardingStep[] = [
	{ do: "reset", to: "demo", expect: { step: "workspace" } },
	{ do: "next", expect: { step: "team" } },
	{ do: "next", expect: { step: "invites" } },
	{ do: "next", expect: { step: "integrations" } },
	{ do: "next", expect: { step: "finish", isLastStep: true } },
	{ do: "fill", data: { acceptTerms: true } },
];

// FINDING-3. A reset or a cancel supersedes the navigation that was in
// flight. The machine lets the abandoned call resolve; a binding must report
// it as a move that was not made, and reports `true`.
const supersededReportedAsMoved: KnownIssue = {
	finding:
		"FINDING-3: a binding's navigation resolves true after a reset superseded it",
	environments: ["dom"],
	observed: { result: "ok" },
};

// FINDING-17. goNext(), goTo() and submit() refuse to move a completed
// wizard; goPrevious() moves it.
const completedWizardGoesBack: KnownIssue = {
	finding:
		"FINDING-17: goPrevious() and goBack() move a completed wizard, which every other navigation refuses",
	observed: { result: "ok", step: "integrations", banner: null },
};

const teamWorkspace: OnboardingWalkthrough = {
	id: "team-workspace",
	title: "A small team creates its workspace",
	steps: [
		{
			expect: {
				step: "workspace",
				completed: false,
				isLastStep: false,
				progress: 0,
				statuses: untouched,
				visibleFields: ["workspaceName", "workspaceUrl"],
				fixture: { draftName: null, discardRequests: 0, created: [] },
			},
		},
		{ do: "fill", data: acme },
		{
			do: "next",
			expect: {
				step: "team",
				progress: 20,
				// Leaving a step saves the draft.
				fixture: { draftName: "Acme Robotics" },
				events: ["leave:workspace", "enter:team"],
			},
		},
		{ do: "fill", data: { teamSize: "small", plan: "team" } },
		{
			do: "next",
			expect: {
				step: "invites",
				progress: 40,
				statuses: { team: "completed", invites: "active" },
				visibleFields: ["inviteEmails", "inviteLater"],
			},
		},
		{
			do: "fill",
			data: { inviteEmails: "ada@acme.example\ngrace@acme.example" },
		},
		{ do: "next", expect: { step: "integrations", progress: 60 } },
		{ do: "fill", data: { connectChat: true, connectCalendar: true } },
		{
			do: "next",
			expect: {
				step: "finish",
				progress: 80,
				isLastStep: true,
				history: ["workspace", "team", "invites", "integrations", "finish"],
				navigation: { canGoNext: false, canGoPrevious: true },
			},
		},
		{ do: "fill", data: { acceptTerms: true } },
		{
			do: "next",
			expect: {
				step: "finish",
				completed: true,
				progress: 100,
				banner: null,
				statuses: {
					workspace: "completed",
					team: "completed",
					invites: "completed",
					integrations: "completed",
					finish: "completed",
				},
				// The workspace exists, its draft is gone, and nobody asked the
				// server to discard anything: completing is not cancelling.
				fixture: {
					created: ["Acme Robotics"],
					draftName: null,
					discardRequests: 0,
				},
				events: ["complete"],
			},
		},
	],
};

const soloWorkspace: OnboardingWalkthrough = {
	id: "solo-workspace",
	title: "A team of one has nobody to invite",
	steps: [
		{ do: "fill", data: acme },
		{ do: "next", expect: { step: "team" } },
		{
			// A function guard is re-evaluated when the wizard navigates.
			do: "fill",
			data: { teamSize: "solo", plan: "free" },
			expect: { statuses: { invites: "pristine" }, progress: 20 },
		},
		{
			do: "next",
			expect: {
				step: "integrations",
				statuses: { team: "completed", invites: "skipped" },
				// 2 of the 4 steps that are left.
				progress: 50,
				history: ["workspace", "team", "integrations"],
				navigation: {
					availableSteps: ["workspace", "team", "integrations", "finish"],
				},
			},
		},
		{
			do: "previous",
			expect: { step: "team", statuses: { invites: "skipped" } },
		},
		{ do: "fill", data: { teamSize: "small" } },
		{
			do: "next",
			expect: {
				step: "invites",
				statuses: { invites: "active", integrations: "visited" },
				progress: 40,
			},
		},
		{
			do: "fill",
			data: { inviteEmails: "ada@acme.example" },
		},
		{
			// Hidden, not cleared.
			do: "fill",
			data: { inviteLater: true },
			expect: {
				visibleFields: ["inviteLater"],
				data: { inviteEmails: "ada@acme.example" },
			},
		},
		{ do: "next", expect: { step: "integrations", progress: 60 } },
		{ do: "next", expect: { step: "finish" } },
		{ do: "fill", data: { acceptTerms: true } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: { created: ["Acme Robotics"] },
			},
		},
	],
};

const validationFailures: OnboardingWalkthrough = {
	id: "validation-failures",
	title: "Every step refuses invalid answers and names the fields",
	steps: [
		{
			do: "next",
			refused: true,
			expect: {
				step: "workspace",
				errors: {
					workspaceName: "Give your workspace a name",
					workspaceUrl: "Choose an address for your workspace",
				},
				statuses: { workspace: "error" },
				banner: null,
				// The step was not left: nothing was saved.
				fixture: { draftName: null },
			},
		},
		{
			do: "fill",
			data: { workspaceName: "Acme Robotics", workspaceUrl: "Acme Robotics!" },
		},
		{
			do: "next",
			refused: true,
			expect: {
				errors: { workspaceUrl: "Use lower-case letters, digits and hyphens" },
			},
		},
		{ do: "fill", data: { workspaceUrl: "acme-robotics" } },
		{ do: "next", expect: { step: "team", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "team",
				errors: {
					teamSize: "Tell us how many people will join",
					plan: "Choose a plan",
				},
			},
		},
		{ do: "fill", data: { teamSize: "large", plan: "free" } },
		{
			do: "next",
			refused: true,
			expect: { errors: { plan: "The Free plan covers up to 10 people" } },
		},
		{ do: "fill", data: { plan: "business" } },
		{ do: "next", expect: { step: "invites", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					inviteEmails:
						"Add at least one teammate, or choose to invite them later",
				},
				statuses: { invites: "error" },
			},
		},
		{ do: "fill", data: { inviteEmails: "ada@acme.example\ngrace" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "invites",
				errors: { inviteEmails: '"grace" is not an email address' },
			},
		},
		{ do: "fill", data: { inviteLater: true } },
		{ do: "next", expect: { step: "integrations", errors: [] } },
		{ do: "next", expect: { step: "finish" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "finish",
				completed: false,
				errors: { acceptTerms: "Accept the terms to create the workspace" },
				fixture: { created: [] },
			},
		},
		{ do: "fill", data: { acceptTerms: true } },
		{ do: "next", expect: { completed: true, errors: [], progress: 100 } },
	],
};

const cancelDiscardsDraft: OnboardingWalkthrough = {
	id: "cancel-discards-draft",
	title: "Cancel waits for the server to discard the draft, then starts over",
	options: { hold: ["discard"] },
	steps: [
		{ do: "fill", data: acme },
		{ do: "next", expect: { step: "team" } },
		{ do: "fill", data: { teamSize: "small", plan: "team" } },
		{
			do: "next",
			expect: { step: "invites", fixture: { draftName: "Acme Robotics" } },
		},
		{
			// The cancel handler is running: nothing has changed yet.
			do: "cancel",
			pending: "leaving",
			expect: {
				step: "invites",
				progress: 40,
				data: { workspaceName: "Acme Robotics", plan: "team" },
				busy: ["leaving", "onCancel"],
				fixture: { discardRequests: 1, draftName: "Acme Robotics" },
				events: [],
				// cancel() owns the wizard while its handler runs: the machine is
				// busy…
				isBusy: true,
				// …and a binding shows it.
				loading: { isNavigating: true, isSubmitting: false },
			},
		},
		{ do: "release", gate: "discard" },
		{
			do: "await",
			pending: "leaving",
			expect: {
				step: "workspace",
				completed: false,
				banner: null,
				errors: [],
				progress: 0,
				data: initialOnboardingData,
				statuses: untouched,
				history: ["workspace"],
				visited: ["workspace"],
				fixture: { draftName: null, discardRequests: 1, created: [] },
				// The handler of the definition, then the event, then the reset.
				events: ["cancel", "reset", "enter:workspace"],
				isBusy: false,
				loading: { isNavigating: false },
				navigation: { canGoPrevious: false, isFirstStep: true },
			},
		},
		// A cancelled wizard is a new wizard.
		{
			do: "fill",
			data: { workspaceName: "Second try", workspaceUrl: "second" },
		},
		{
			do: "next",
			expect: { step: "team", fixture: { draftName: "Second try" } },
		},
	],
};

const cancelFails: OnboardingWalkthrough = {
	id: "cancel-fails",
	title: "The server refuses to discard the draft: the wizard is reset anyway",
	options: { failDiscard: true, hold: ["discard"] },
	steps: [
		{ do: "fill", data: acme },
		{ do: "next", expect: { step: "team" } },
		{ do: "fill", data: { teamSize: "small" } },
		{
			do: "cancel",
			pending: "leaving",
			expect: {
				step: "team",
				busy: ["leaving", "onCancel"],
				fixture: { discardRequests: 1 },
			},
		},
		{ do: "release", gate: "discard" },
		{
			// cancel() rejects, after it has reset the wizard and reported the
			// error. What the user typed is gone; the draft is not.
			do: "await",
			pending: "leaving",
			refused: true,
			expect: {
				step: "workspace",
				completed: false,
				banner: DISCARD_ERROR,
				errors: [],
				progress: 0,
				data: initialOnboardingData,
				statuses: untouched,
				history: ["workspace"],
				fixture: { draftName: "Acme Robotics", discardRequests: 1 },
				// No "cancel": the cancel event of a binding is not fired when the
				// handler of the definition threw.
				events: ["reset", "enter:workspace", "error:Error"],
				loading: { isNavigating: false },
			},
		},
		{
			// The next click clears the banner, and the wizard works as before.
			do: "next",
			refused: true,
			expect: {
				step: "workspace",
				banner: null,
				errors: ["workspaceName", "workspaceUrl"],
			},
		},
		{ do: "release", gate: "discard" },
		{
			// A second attempt fails the same way, without a gate in its way.
			do: "cancel",
			refused: true,
			expect: {
				step: "workspace",
				banner: DISCARD_ERROR,
				errors: [],
				statuses: untouched,
				fixture: { draftName: "Acme Robotics", discardRequests: 2 },
			},
		},
	],
};

const resetAndTemplates: OnboardingWalkthrough = {
	id: "reset-and-templates",
	title: "reset() starts over; reset(data) starts over from a template",
	steps: [
		{ do: "fill", data: { workspaceName: "Acme Robotics" } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: { workspaceUrl: "Choose an address for your workspace" },
				isValid: false,
				statuses: { workspace: "error" },
			},
		},
		{
			// Nothing of the failed attempt is left.
			do: "reset",
			expect: {
				step: "workspace",
				data: initialOnboardingData,
				errors: [],
				isValid: true,
				banner: null,
				progress: 0,
				statuses: untouched,
				history: ["workspace"],
				visited: ["workspace"],
				events: ["reset", "enter:workspace"],
			},
		},
		{
			do: "reset",
			to: "demo",
			expect: {
				step: "workspace",
				data: demoOnboardingData,
				progress: 0,
				statuses: untouched,
				history: ["workspace"],
				events: ["reset", "enter:workspace"],
			},
		},
		// The template is valid as it is.
		{ do: "next", expect: { step: "team", data: { plan: "team" } } },
		{ do: "next", expect: { step: "invites" } },
		{
			do: "fill",
			data: { inviteLater: true },
			expect: { visibleFields: ["inviteLater"] },
		},
		{
			do: "next",
			expect: {
				step: "integrations",
				progress: 60,
				history: ["workspace", "team", "invites", "integrations"],
				visited: ["workspace", "team", "invites", "integrations"],
				fixture: { draftName: "Acme Robotics" },
			},
		},
		{
			// reset() now returns to the template, not to the empty form.
			do: "reset",
			expect: {
				step: "workspace",
				data: demoOnboardingData,
				progress: 0,
				statuses: untouched,
				history: ["workspace"],
				visited: ["workspace"],
				// reset() is not cancel(): the draft stays on the server.
				fixture: { draftName: "Acme Robotics", discardRequests: 0 },
				navigation: { canGoPrevious: false, isFirstStep: true },
			},
		},
		{ do: "next", expect: { step: "team" } },
		{ do: "fill", data: { plan: "business" } },
		{
			// So does cancel().
			do: "cancel",
			expect: {
				step: "workspace",
				data: demoOnboardingData,
				statuses: untouched,
				fixture: { draftName: null, discardRequests: 1 },
				events: ["cancel", "reset", "enter:workspace"],
			},
		},
		{
			// Another template, and the guard of the invites step is evaluated
			// against it: a team of one skips the step from the start.
			do: "reset",
			to: "solo",
			expect: {
				step: "workspace",
				data: soloOnboardingData,
				progress: 0,
				statuses: { ...untouched, invites: "skipped" },
				history: ["workspace"],
				navigation: {
					availableSteps: ["workspace", "team", "integrations", "finish"],
				},
			},
		},
		{ do: "fill", data: acme },
		{ do: "next", expect: { step: "team", progress: 25 } },
		{
			do: "next",
			expect: {
				step: "integrations",
				progress: 50,
				history: ["workspace", "team", "integrations"],
			},
		},
		{
			do: "reset",
			expect: {
				step: "workspace",
				data: soloOnboardingData,
				progress: 0,
				statuses: { ...untouched, invites: "skipped" },
				history: ["workspace"],
			},
		},
		{
			// Back to a template with a team: the step is open again.
			do: "reset",
			to: "demo",
			expect: {
				step: "workspace",
				data: demoOnboardingData,
				statuses: untouched,
				navigation: {
					availableSteps: [
						"workspace",
						"team",
						"invites",
						"integrations",
						"finish",
					],
				},
			},
		},
	],
};

const afterCompletion: OnboardingWalkthrough = {
	id: "after-completion",
	title: "A finished wizard refuses to move, and cancel starts a new one",
	steps: [
		...demoToFinish,
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: { created: ["Acme Robotics"], draftName: null },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "finish",
				completed: true,
				banner: "Wizard is already completed",
				fixture: { created: ["Acme Robotics"] },
			},
		},
		{
			do: "goTo",
			step: "team",
			refused: true,
			expect: {
				step: "finish",
				completed: true,
				banner: "Wizard is already completed",
			},
		},
		{
			// Back is a move like the other three: a finished wizard stays where
			// it finished.
			do: "previous",
			refused: true,
			expect: {
				step: "finish",
				completed: true,
				banner: "Wizard is already completed",
			},
			knownIssue: completedWizardGoesBack,
		},
		{
			// The cancel handler runs for a finished wizard too. The workspace
			// that was created stays; the wizard starts over from the template.
			do: "cancel",
			expect: {
				step: "workspace",
				completed: false,
				banner: null,
				progress: 0,
				data: demoOnboardingData,
				statuses: untouched,
				history: ["workspace"],
				fixture: { created: ["Acme Robotics"], discardRequests: 1 },
				events: ["cancel", "reset", "enter:workspace"],
			},
		},
		{ do: "next", expect: { step: "team" } },
		{ do: "next", expect: { step: "invites" } },
		{ do: "next", expect: { step: "integrations" } },
		{ do: "next", expect: { step: "finish" } },
		{ do: "fill", data: { acceptTerms: true } },
		{
			do: "next",
			expect: {
				completed: true,
				fixture: { created: ["Acme Robotics", "Acme Robotics"] },
			},
		},
		{
			// reset() un-completes as well, without asking the server anything.
			do: "reset",
			expect: {
				step: "workspace",
				completed: false,
				progress: 0,
				statuses: untouched,
				fixture: { discardRequests: 1 },
			},
		},
	],
};

const cancelOnTheLastStep: OnboardingWalkthrough = {
	id: "cancel-on-the-last-step",
	title: "Cancelling a wizard that is ready to finish creates nothing",
	steps: [
		...demoToFinish,
		{
			do: "cancel",
			expect: {
				step: "workspace",
				completed: false,
				progress: 0,
				data: demoOnboardingData,
				fixture: { created: [], discardRequests: 1, draftName: null },
				// No "complete".
				events: ["cancel", "reset", "enter:workspace"],
			},
		},
	],
};

const resetDuringSave: OnboardingWalkthrough = {
	id: "reset-during-save",
	title: "A reset while the draft is being saved drops the navigation",
	options: { hold: ["save"] },
	steps: [
		{ do: "fill", data: acme },
		{
			do: "next",
			pending: "moving",
			expect: {
				step: "workspace",
				busy: ["moving", "onLeave:workspace"],
				fixture: { draftName: null },
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			do: "reset",
			expect: {
				step: "workspace",
				data: initialOnboardingData,
				banner: null,
				// The save is still on its way. The wizard does not wait for it:
				// the reset has freed the machine, and a binding shows no flag.
				busy: ["moving", "onLeave:workspace"],
				isBusy: false,
				loading: { isNavigating: false },
				events: ["reset", "enter:workspace"],
			},
		},
		{ do: "release", gate: "save" },
		{
			do: "await",
			pending: "moving",
			dropped: true,
			expect: {
				step: "workspace",
				completed: false,
				banner: null,
				errors: [],
				progress: 0,
				data: initialOnboardingData,
				statuses: untouched,
				history: ["workspace"],
				// The step was never left for the wizard, and the server has a
				// draft of the session that was thrown away.
				events: ["reset", "enter:workspace"],
				fixture: { draftName: "Acme Robotics" },
				isBusy: false,
			},
			knownIssue: supersededReportedAsMoved,
		},
		{
			do: "fill",
			data: { workspaceName: "Second try", workspaceUrl: "second" },
		},
		{
			do: "next",
			expect: { step: "team", fixture: { draftName: "Second try" } },
		},
	],
};

const cancelDuringCreate: OnboardingWalkthrough = {
	id: "cancel-during-create",
	title: "A cancel while the workspace is being created: no completion",
	options: { hold: ["create", "discard"] },
	steps: [
		...demoToFinish,
		{
			do: "next",
			pending: "creating",
			expect: {
				step: "finish",
				completed: false,
				busy: ["creating", "onComplete"],
				isBusy: true,
				loading: { isSubmitting: true, isNavigating: false },
			},
		},
		{
			do: "cancel",
			pending: "leaving",
			expect: {
				step: "finish",
				completed: false,
				busy: ["creating", "leaving", "onCancel", "onComplete"],
				fixture: { created: [], discardRequests: 1 },
				loading: { isNavigating: true },
			},
		},
		{ do: "release", gate: "create" },
		{
			// The server created the workspace. For the wizard the completion
			// was superseded: not completed, and no "complete" event.
			do: "await",
			pending: "creating",
			dropped: true,
			expect: {
				step: "finish",
				completed: false,
				banner: null,
				busy: ["leaving", "onCancel"],
				fixture: { created: ["Acme Robotics"] },
				events: [],
			},
			knownIssue: supersededReportedAsMoved,
		},
		{ do: "release", gate: "discard" },
		{
			do: "await",
			pending: "leaving",
			expect: {
				step: "workspace",
				completed: false,
				banner: null,
				progress: 0,
				data: demoOnboardingData,
				statuses: untouched,
				fixture: { created: ["Acme Robotics"], discardRequests: 1 },
				events: ["cancel", "reset", "enter:workspace"],
				loading: { isNavigating: false, isSubmitting: false },
			},
		},
	],
};

const finishWhileCancelling: OnboardingWalkthrough = {
	id: "finish-while-cancelling",
	title: "Finish pressed while the wizard is being cancelled creates nothing",
	options: { hold: ["discard"] },
	steps: [
		...demoToFinish,
		{
			do: "cancel",
			pending: "leaving",
			expect: {
				step: "finish",
				busy: ["leaving", "onCancel"],
				fixture: { discardRequests: 1, created: [] },
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			// The user has cancelled; the server is discarding the draft. A
			// wizard in that state must not create the workspace: the cancel
			// owns it, and Finish is refused as busy. Like every busy refusal it
			// validates nothing and reports nothing.
			do: "next",
			refused: true,
			expect: {
				step: "finish",
				completed: false,
				banner: null,
				errors: [],
				statuses: { finish: "active" },
				busy: ["leaving", "onCancel"],
				fixture: { created: [], discardRequests: 1 },
				events: [],
				isBusy: true,
				loading: { isNavigating: true, isSubmitting: false },
			},
		},
		{
			// So is every other move.
			do: "previous",
			refused: true,
			expect: {
				step: "finish",
				banner: null,
				busy: ["leaving", "onCancel"],
				events: [],
				loading: { isNavigating: true },
			},
		},
		{
			do: "goTo",
			step: "team",
			refused: true,
			expect: {
				step: "finish",
				banner: null,
				busy: ["leaving", "onCancel"],
				events: [],
				loading: { isNavigating: true },
			},
		},
		{ do: "release", gate: "discard" },
		{
			do: "await",
			pending: "leaving",
			expect: {
				step: "workspace",
				completed: false,
				progress: 0,
				data: demoOnboardingData,
				statuses: untouched,
				fixture: { discardRequests: 1, created: [] },
				events: ["cancel", "reset", "enter:workspace"],
				isBusy: false,
				loading: { isNavigating: false },
			},
		},
		// The cancel is over: the wizard moves again.
		{ do: "next", expect: { step: "team" } },
	],
};

const cancelTwice: OnboardingWalkthrough = {
	id: "cancel-twice",
	title: "A second click on Cancel does not discard the draft a second time",
	options: { hold: ["discard"] },
	steps: [
		{ do: "fill", data: acme },
		{ do: "next", expect: { step: "team" } },
		{
			do: "cancel",
			pending: "first",
			expect: {
				step: "team",
				busy: ["first", "onCancel"],
				fixture: { discardRequests: 1 },
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			// The second click joins the cancel that is under way: one request
			// to the server, one handler running.
			do: "cancel",
			pending: "second",
			expect: {
				step: "team",
				busy: ["first", "second", "onCancel"],
				fixture: { discardRequests: 1 },
				events: [],
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{ do: "release", gate: "discard" },
		{
			// Both clicks end with the one cancel: one "cancel", one "reset".
			do: "await",
			pending: "first",
			expect: {
				step: "workspace",
				data: initialOnboardingData,
				busy: [],
				fixture: { discardRequests: 1 },
				events: ["cancel", "reset", "enter:workspace"],
				isBusy: false,
				loading: { isNavigating: false },
			},
		},
		{
			do: "await",
			pending: "second",
			expect: {
				step: "workspace",
				banner: null,
				data: initialOnboardingData,
				statuses: untouched,
				fixture: { draftName: null, discardRequests: 1 },
				isBusy: false,
				loading: { isNavigating: false },
			},
		},
		{
			// A click after the cancel has ended is a new cancel.
			do: "cancel",
			expect: {
				step: "workspace",
				fixture: { discardRequests: 2 },
				events: ["cancel", "reset", "enter:workspace"],
			},
		},
	],
};

const busyWhileCancelling: OnboardingWalkthrough = {
	id: "busy-while-cancelling",
	title: "The wizard stays busy for as long as the cancel handler runs",
	options: { hold: ["discard"] },
	steps: [
		{
			do: "cancel",
			pending: "leaving",
			expect: {
				step: "workspace",
				busy: ["leaving", "onCancel"],
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			// Refused as busy, so the empty step is not even validated. The
			// cancel is still running, and the flag is still on.
			do: "next",
			refused: true,
			expect: {
				step: "workspace",
				banner: null,
				errors: [],
				statuses: untouched,
				busy: ["leaving", "onCancel"],
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			// A validation is not a move: it runs, and its end does not turn
			// the cancel's flag off either.
			do: "validate",
			expect: {
				step: "workspace",
				errors: ["workspaceName", "workspaceUrl"],
				busy: ["leaving", "onCancel"],
				isBusy: true,
				loading: { isNavigating: true, isValidating: false },
			},
		},
		{ do: "release", gate: "discard" },
		{
			do: "await",
			pending: "leaving",
			expect: {
				step: "workspace",
				errors: [],
				isValid: true,
				statuses: untouched,
				isBusy: false,
				loading: { isNavigating: false },
			},
		},
	],
};

const resetWhileCancelling: OnboardingWalkthrough = {
	id: "reset-while-cancelling",
	title: "A reset calls off a cancel that is under way",
	options: { hold: ["discard"] },
	steps: [
		{ do: "fill", data: acme },
		{ do: "next", expect: { step: "team" } },
		{
			do: "cancel",
			pending: "leaving",
			expect: {
				step: "team",
				busy: ["leaving", "onCancel"],
				fixture: { discardRequests: 1 },
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			// The reset takes the wizard over from the cancel: it is free at
			// once, while the discard request is still on its way.
			do: "reset",
			expect: {
				step: "workspace",
				data: initialOnboardingData,
				statuses: untouched,
				busy: ["leaving", "onCancel"],
				fixture: { draftName: "Acme Robotics" },
				events: ["reset", "enter:workspace"],
				isBusy: false,
				loading: { isNavigating: false },
			},
		},
		{
			do: "fill",
			data: { workspaceName: "Second try", workspaceUrl: "second" },
			expect: {
				data: { workspaceName: "Second try" },
				busy: ["leaving", "onCancel"],
			},
		},
		{ do: "hold", gate: "save" },
		{
			// The new session moves: its draft is being saved while the discard
			// request of the cancel is still on its way.
			do: "next",
			pending: "moving",
			expect: {
				step: "workspace",
				busy: ["leaving", "moving", "onCancel", "onLeave:workspace"],
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{ do: "release", gate: "discard" },
		{
			// The cancel that was called off ends without a trace in the wizard:
			// no second reset, no "cancel" event, and what was typed after the
			// reset is still there. It does not end the navigation of the new
			// session either: that one still owns the wizard and its flag.
			// The request of the cancel had been sent, though, and the server
			// did what it was asked: the draft of the old session is gone. The
			// wizard can call off its own part of a cancel, not the request.
			do: "await",
			pending: "leaving",
			expect: {
				step: "workspace",
				banner: null,
				data: { workspaceName: "Second try", workspaceUrl: "second" },
				busy: ["moving", "onLeave:workspace"],
				fixture: { draftName: null, discardRequests: 1 },
				events: [],
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{ do: "release", gate: "save" },
		{
			do: "await",
			pending: "moving",
			expect: {
				step: "team",
				banner: null,
				data: { workspaceName: "Second try", workspaceUrl: "second" },
				statuses: { workspace: "completed", team: "active" },
				history: ["workspace", "team"],
				fixture: { draftName: "Second try", discardRequests: 1 },
				events: ["leave:workspace", "enter:team"],
				isBusy: false,
				loading: { isNavigating: false },
			},
		},
	],
};

export const onboardingWalkthroughs: OnboardingWalkthrough[] = [
	teamWorkspace,
	soloWorkspace,
	validationFailures,
	cancelDiscardsDraft,
	cancelFails,
	resetAndTemplates,
	afterCompletion,
	cancelOnTheLastStep,
	resetDuringSave,
	cancelDuringCreate,
	finishWhileCancelling,
	cancelTwice,
	busyWhileCancelling,
	resetWhileCancelling,
];
