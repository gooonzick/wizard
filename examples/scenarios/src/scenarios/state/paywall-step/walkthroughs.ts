import type { KnownIssue, Walkthrough } from "../../../types";
import {
	crmError,
	initialReportData,
	type PaywallOptions,
	type ReportData,
} from "./types";

type PaywallWalkthrough = Walkthrough<ReportData, PaywallOptions>;

const source: Partial<ReportData> = {
	reportName: "Weekly sales",
	dataset: "sales",
};

// What the plugins write into the log of the fixture.
const filledSource = [
	"audit-log: change reportName",
	"audit-log: change dataset",
];
/** A move every plugin let through. */
const moved = (move: string): string[] => [
	`usage-meter: attempt ${move}`,
	`audit-log: before ${move}`,
	`audit-log: after ${move}`,
];
/** A move into the paid step that the paywall let through. */
const admitted = (move: string): string[] => [
	`usage-meter: attempt ${move}`,
	`paywall: allow ${move}`,
	`audit-log: before ${move}`,
	`audit-log: after ${move}`,
];
/** A move the paywall vetoed: the audit log, registered after it, is not asked. */
const vetoed = (move: string, why = "free plan"): string[] => [
	`usage-meter: attempt ${move}`,
	`paywall: veto ${move} (${why})`,
];

// FINDING-2. A veto drops the move: `WizardMachine` resolves, and a binding
// promises `false` for a move that was not made. The bindings resolve `true`.
const vetoReportedAsMoved: KnownIssue = {
	finding:
		"FINDING-2: a binding's navigation resolves true after a plugin veto",
	environments: ["dom"],
	observed: { result: "ok" },
};

// FINDING-3. The same wrong `true`, for a move that a reset superseded.
const supersededReportedAsMoved: KnownIssue = {
	finding:
		"FINDING-3: a binding's navigation resolves true after a reset superseded it",
	environments: ["dom"],
	observed: { result: "ok" },
};

// FINDING-3 once more, for a move that was dropped because the data changed
// while a plugin was answering.
const droppedReportedAsMoved: KnownIssue = {
	finding:
		"FINDING-3: a binding's navigation resolves true after the move was dropped",
	environments: ["dom"],
	observed: { result: "ok" },
};

const freePlan: PaywallWalkthrough = {
	id: "free-plan",
	title: "On the free plan the report is built without the advanced options",
	steps: [
		{
			expect: {
				step: "source",
				completed: false,
				progress: 0,
				// The advanced step is off the path until "customise" is ticked.
				statuses: {
					source: "active",
					layout: "pristine",
					advanced: "skipped",
					delivery: "pristine",
					review: "pristine",
				},
				fixture: {
					initialised: ["usage-meter", "paywall", "audit-log"],
					// What the paywall read from the machine in onInit.
					startedOn: "source",
					log: [],
				},
			},
		},
		{ do: "fill", data: source },
		{
			do: "next",
			expect: {
				step: "layout",
				progress: 25,
				isLastStep: false,
				visibleFields: ["chart", "customise", "plan"],
				data: { chart: "table", customise: false, plan: "free" },
				fixture: {
					log: [...filledSource, ...moved("next source>layout")],
				},
			},
		},
		{ do: "fill", data: { chart: "bar" } },
		{
			do: "next",
			expect: {
				step: "delivery",
				progress: 50,
				statuses: { layout: "completed", advanced: "skipped" },
				visibleFields: ["recipient", "plan"],
				fixture: { draftsSaved: 1 },
				history: ["source", "layout", "delivery"],
				events: ["submit:layout", "leave:layout", "enter:delivery"],
			},
		},
		{ do: "fill", data: { recipient: "ada@example.com" } },
		{ do: "next", expect: { step: "review", progress: 75, isLastStep: true } },
		{ do: "fill", data: { confirmed: true } },
		{
			do: "next",
			expect: {
				step: "review",
				completed: true,
				progress: 100,
				banner: null,
				fixture: {
					delivered: [
						{
							...initialReportData,
							...source,
							chart: "bar",
							recipient: "ada@example.com",
							confirmed: true,
						},
					],
					log: [
						...filledSource,
						...moved("next source>layout"),
						"audit-log: change chart",
						...moved("next layout>delivery"),
						"audit-log: change recipient",
						...moved("next delivery>review"),
						"audit-log: change confirmed",
						// Completion is no transition: nobody is asked, everybody is told.
						"audit-log: complete Weekly sales",
					],
				},
				events: ["complete"],
			},
		},
	],
};

const paywallBlocksNext: PaywallWalkthrough = {
	id: "paywall-blocks-next",
	title: "Next into the advanced options is vetoed until the plan is Pro",
	steps: [
		{ do: "fill", data: source },
		{ do: "next", expect: { step: "layout" } },
		{
			do: "fill",
			data: { customise: true },
			// The guard of the advanced step is evaluated again on navigation.
			expect: { isLastStep: false, statuses: { advanced: "skipped" } },
		},
		{
			do: "next",
			dropped: true,
			expect: {
				step: "layout",
				banner: null,
				errors: [],
				isValid: true,
				progress: 25,
				// Nothing is half done: the statuses and the history are untouched.
				statuses: { layout: "active", advanced: "skipped" },
				fixture: {
					// A veto guards the move, not what came before it: the step was
					// validated and its onSubmit has saved the draft.
					draftsSaved: 1,
					log: [
						...filledSource,
						...moved("next source>layout"),
						"audit-log: change customise",
						...vetoed("next layout>advanced"),
					],
				},
				history: ["source", "layout"],
				events: ["submit:layout"],
			},
			knownIssue: vetoReportedAsMoved,
		},
		{
			// Asking again changes nothing, and saves the draft once more.
			do: "next",
			dropped: true,
			expect: {
				step: "layout",
				banner: null,
				statuses: { layout: "active" },
				fixture: { draftsSaved: 2 },
			},
			knownIssue: vetoReportedAsMoved,
		},
		{ do: "fill", data: { plan: "pro" } },
		{
			do: "next",
			expect: {
				step: "advanced",
				// The advanced step joined the path: 2 of 5.
				progress: 40,
				statuses: { layout: "completed", advanced: "active" },
				visibleFields: ["schedule", "whiteLabel"],
				fixture: {
					draftsSaved: 3,
					log: [
						...filledSource,
						...moved("next source>layout"),
						"audit-log: change customise",
						...vetoed("next layout>advanced"),
						...vetoed("next layout>advanced"),
						"audit-log: change plan",
						...admitted("next layout>advanced"),
					],
				},
				history: ["source", "layout", "advanced"],
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "advanced",
				errors: { schedule: "Choose how often the report is sent" },
				statuses: { advanced: "error" },
			},
		},
		{ do: "fill", data: { schedule: "weekly", whiteLabel: true } },
		{ do: "next", expect: { step: "delivery", progress: 60 } },
		{ do: "fill", data: { recipient: "ada@example.com" } },
		{ do: "next", expect: { step: "review", progress: 80 } },
		{ do: "fill", data: { confirmed: true } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: {
					delivered: [
						{
							...initialReportData,
							...source,
							customise: true,
							plan: "pro",
							schedule: "weekly",
							whiteLabel: true,
							recipient: "ada@example.com",
							confirmed: true,
						},
					],
				},
			},
		},
	],
};

const paywallBlocksBack: PaywallWalkthrough = {
	id: "paywall-blocks-back",
	title: "Back into the advanced options is vetoed after a downgrade",
	steps: [
		{ do: "fill", data: source },
		{ do: "next" },
		{ do: "fill", data: { customise: true, plan: "pro" } },
		{ do: "next", expect: { step: "advanced" } },
		{ do: "fill", data: { schedule: "daily" } },
		{
			do: "next",
			expect: {
				step: "delivery",
				progress: 60,
				history: ["source", "layout", "advanced", "delivery"],
			},
		},
		{ do: "fill", data: { plan: "free" } },
		{
			// Back follows the history, and the history leads to the paid step.
			do: "previous",
			dropped: true,
			expect: {
				step: "delivery",
				banner: null,
				progress: 60,
				statuses: { advanced: "completed", delivery: "active" },
				fixture: {
					log: [
						...filledSource,
						...moved("next source>layout"),
						"audit-log: change customise",
						"audit-log: change plan",
						...admitted("next layout>advanced"),
						"audit-log: change schedule",
						...moved("next advanced>delivery"),
						"audit-log: change plan",
						...vetoed("previous delivery>advanced"),
					],
				},
				// A vetoed Back pops nothing.
				history: ["source", "layout", "advanced", "delivery"],
				events: [],
			},
			knownIssue: vetoReportedAsMoved,
		},
		{
			// The step list still leads around the paid step.
			do: "goTo",
			step: "layout",
			options: { skipValidation: true },
			expect: {
				step: "layout",
				statuses: {
					layout: "completed",
					advanced: "completed",
					delivery: "visited",
				},
				history: ["source", "layout", "advanced", "delivery", "layout"],
			},
		},
		{
			do: "next",
			dropped: true,
			expect: { step: "layout", fixture: { draftsSaved: 2 } },
			knownIssue: vetoReportedAsMoved,
		},
		{ do: "fill", data: { customise: false } },
		{
			do: "next",
			expect: {
				step: "delivery",
				// The advanced step left the path, with everything it held: 2 of 4.
				statuses: { advanced: "skipped", delivery: "active" },
				progress: 50,
				data: { schedule: "daily" },
				history: [
					"source",
					"layout",
					"advanced",
					"delivery",
					"layout",
					"delivery",
				],
			},
		},
		{ do: "previous", expect: { step: "layout" } },
		{ do: "previous", expect: { step: "delivery" } },
		{
			// The paid step is still in the history, but it is disabled now: Back
			// passes over it, so there is nothing for the paywall to veto.
			do: "previous",
			expect: {
				step: "layout",
				banner: null,
				history: ["source", "layout"],
			},
		},
		{ do: "next", expect: { step: "delivery" } },
		{ do: "fill", data: { recipient: "ada@example.com" } },
		{ do: "next", expect: { step: "review" } },
		{ do: "fill", data: { confirmed: true } },
		{ do: "next", expect: { completed: true, progress: 100 } },
	],
};

const NOT_ENABLED = 'Step "advanced" is not enabled';
const notEnabledError = `audit-log: error transition@source ${NOT_ENABLED}`;

const paywallBlocksGoTo: PaywallWalkthrough = {
	id: "paywall-blocks-goto",
	title: "A jump to the advanced options is vetoed, whatever it skips",
	steps: [
		{ do: "fill", data: source },
		{
			// Not on the path yet: the guard says no before any plugin is asked
			// about the move. The refusal is an error, and that they do hear.
			do: "goTo",
			step: "advanced",
			refused: true,
			expect: {
				step: "source",
				banner: NOT_ENABLED,
				fixture: { log: [...filledSource, notEnabledError] },
				events: ["error:WizardNavigationError"],
			},
		},
		{
			// Skipping validation, guards and step hooks does not skip the
			// plugins: they are asked about every move.
			do: "goTo",
			step: "advanced",
			options: { skipValidation: true, skipGuards: true, skipLifecycle: true },
			dropped: true,
			expect: {
				step: "source",
				banner: null,
				statuses: { source: "active", advanced: "skipped" },
				fixture: {
					log: [
						...filledSource,
						notEnabledError,
						...vetoed("goTo source>advanced"),
					],
				},
				history: ["source"],
			},
			knownIssue: vetoReportedAsMoved,
		},
		{ do: "next", expect: { step: "layout" } },
		{ do: "fill", data: { customise: true } },
		{
			// On the path now, so the guard lets the jump through to the paywall.
			do: "goTo",
			step: "advanced",
			dropped: true,
			expect: {
				step: "layout",
				banner: null,
				statuses: { layout: "active" },
				// goTo() does not submit the step it leaves.
				fixture: { draftsSaved: 0 },
				history: ["source", "layout"],
			},
			knownIssue: vetoReportedAsMoved,
		},
		{
			// Around the paid step: nothing to veto.
			do: "goTo",
			step: "delivery",
			expect: {
				step: "delivery",
				statuses: { layout: "visited", advanced: "pristine" },
				history: ["source", "layout", "delivery"],
			},
		},
		{ do: "fill", data: { plan: "pro", recipient: "ada@example.com" } },
		{
			do: "goTo",
			step: "advanced",
			expect: {
				step: "advanced",
				statuses: { advanced: "active", delivery: "visited" },
				fixture: {
					log: [
						...filledSource,
						notEnabledError,
						...vetoed("goTo source>advanced"),
						...moved("next source>layout"),
						"audit-log: change customise",
						...vetoed("goTo layout>advanced"),
						...moved("goTo layout>delivery"),
						"audit-log: change plan",
						"audit-log: change recipient",
						...admitted("goTo delivery>advanced"),
					],
				},
				history: ["source", "layout", "delivery", "advanced"],
			},
		},
		{ do: "previous", expect: { step: "delivery" } },
	],
};

const licenceCheckDoubleClick: PaywallWalkthrough = {
	id: "licence-check-double-click",
	title: "While billing checks the licence every other click is refused",
	options: { licenceExpired: true, hold: ["billing"] },
	steps: [
		{ do: "fill", data: source },
		{ do: "next" },
		{ do: "fill", data: { customise: true, plan: "pro" } },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "layout",
				banner: null,
				// A plugin is not code of the definition: only the action is busy.
				busy: ["go"],
				fixture: { waiting: ["billing"], draftsSaved: 1 },
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			// The double click: refused at once, and nobody is told why.
			do: "next",
			refused: true,
			expect: {
				step: "layout",
				banner: null,
				errors: [],
				busy: ["go"],
				// Not validated and not submitted a second time.
				fixture: { draftsSaved: 1 },
			},
		},
		{
			do: "goTo",
			step: "source",
			options: { skipValidation: true },
			refused: true,
			expect: { step: "layout", banner: null, busy: ["go"] },
		},
		{
			do: "previous",
			refused: true,
			expect: { step: "layout", banner: null, busy: ["go"] },
		},
		{ do: "release", gate: "billing" },
		{
			// The veto arrives late and is as silent as an immediate one.
			do: "await",
			pending: "go",
			dropped: true,
			expect: {
				step: "layout",
				banner: null,
				statuses: { layout: "active", advanced: "skipped" },
				fixture: {
					log: [
						...filledSource,
						...moved("next source>layout"),
						"audit-log: change customise",
						"audit-log: change plan",
						...vetoed("next layout>advanced", "licence expired"),
					],
				},
				history: ["source", "layout"],
				isBusy: false,
				loading: { isNavigating: false },
			},
			knownIssue: vetoReportedAsMoved,
		},
		{
			// The wizard is free again, and the way around the paywall is open.
			do: "previous",
			expect: { step: "source", history: ["source"] },
		},
		{ do: "next", expect: { step: "layout" } },
		{ do: "fill", data: { customise: false } },
		{ do: "next", expect: { step: "delivery", banner: null } },
	],
};

const downgradeDuringLicenceCheck: PaywallWalkthrough = {
	id: "downgrade-during-licence-check",
	title: "A plan that changes while billing answers is read again",
	options: { hold: ["billing"] },
	steps: [
		{ do: "fill", data: source },
		{ do: "next" },
		{ do: "fill", data: { customise: true, plan: "pro" } },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "layout",
				busy: ["go"],
				fixture: { waiting: ["billing"] },
			},
		},
		{
			// Typing is not blocked by a navigation in flight.
			do: "fill",
			data: { plan: "free" },
			expect: { step: "layout", data: { plan: "free" }, busy: ["go"] },
		},
		{ do: "release", gate: "billing" },
		{
			// The licence is fine, but the event still says "pro": the paywall
			// asks the machine what the plan is now, and says no. The wizard
			// would have dropped the move anyway, because the data changed
			// while billing was answering; the veto is what the log shows, and
			// the audit log, registered after the paywall, is not asked.
			do: "await",
			pending: "go",
			dropped: true,
			expect: {
				step: "layout",
				banner: null,
				statuses: { layout: "active", advanced: "skipped" },
				fixture: {
					log: [
						...filledSource,
						...moved("next source>layout"),
						"audit-log: change customise",
						"audit-log: change plan",
						"usage-meter: attempt next layout>advanced",
						// The downgrade, while billing was still answering.
						"audit-log: change plan",
						"paywall: veto next layout>advanced (plan changed)",
					],
				},
			},
			knownIssue: vetoReportedAsMoved,
		},
		{ do: "fill", data: { plan: "pro" } },
		{ do: "next", expect: { step: "advanced", banner: null } },
	],
};

const untickDuringLicenceCheck: PaywallWalkthrough = {
	id: "untick-during-licence-check",
	title: "Unticking the option while billing answers drops the move",
	options: { hold: ["billing"] },
	steps: [
		{ do: "fill", data: source },
		{ do: "next" },
		{ do: "fill", data: { customise: true, plan: "pro" } },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "layout",
				busy: ["go"],
				fixture: { waiting: ["billing"] },
			},
		},
		{
			// The guard of the advanced step is false from here on.
			do: "fill",
			data: { customise: false },
			expect: { step: "layout", data: { customise: false }, busy: ["go"] },
		},
		{ do: "release", gate: "billing" },
		{
			// The target was resolved, and its guard asked, before the plugins
			// were. The answers changed while billing was thinking, so the move
			// that was decided on them is not made: the wizard does not land on
			// a step that is off the path by now. The paywall has said yes; the
			// audit log, registered after it, is not asked about a move that is
			// not going to happen.
			do: "await",
			pending: "go",
			dropped: true,
			expect: {
				step: "layout",
				banner: null,
				data: { customise: false },
				statuses: { source: "completed", layout: "active" },
				progress: 25,
				history: ["source", "layout"],
				isBusy: false,
				loading: { isNavigating: false },
				navigation: {
					availableSteps: ["source", "layout", "delivery", "review"],
				},
				fixture: {
					log: [
						...filledSource,
						...moved("next source>layout"),
						"audit-log: change customise",
						"audit-log: change plan",
						"usage-meter: attempt next layout>advanced",
						// The option is unticked while billing is still answering.
						"audit-log: change customise",
						"paywall: allow next layout>advanced",
					],
				},
			},
			knownIssue: droppedReportedAsMoved,
		},
		{
			// The second click is decided on the answers as they are: the
			// advanced step is off the path.
			do: "next",
			expect: {
				step: "delivery",
				banner: null,
				statuses: {
					layout: "completed",
					advanced: "skipped",
					delivery: "active",
				},
				progress: 50,
				history: ["source", "layout", "delivery"],
			},
		},
	],
};

const resetDuringLicenceCheck: PaywallWalkthrough = {
	id: "reset-during-licence-check",
	title: "A reset while billing answers leaves the wizard on its first step",
	options: { hold: ["billing"] },
	steps: [
		{ do: "fill", data: source },
		{ do: "next" },
		{ do: "fill", data: { customise: true, plan: "pro" } },
		{
			do: "next",
			pending: "go",
			expect: { step: "layout", busy: ["go"], isBusy: true },
		},
		{
			do: "reset",
			expect: {
				step: "source",
				banner: null,
				data: initialReportData,
				busy: ["go"],
				loading: { isNavigating: false },
				events: ["reset", "enter:source"],
			},
		},
		{ do: "release", gate: "billing" },
		{
			// Billing says yes to a move nobody wants any more.
			do: "await",
			pending: "go",
			dropped: true,
			expect: {
				step: "source",
				completed: false,
				banner: null,
				data: initialReportData,
				statuses: { source: "active", layout: "pristine", advanced: "skipped" },
				history: ["source"],
				isBusy: false,
			},
			knownIssue: supersededReportedAsMoved,
		},
		{ do: "fill", data: source },
		{ do: "next", expect: { step: "layout", banner: null } },
	],
};

const slowAuditLog: PaywallWalkthrough = {
	id: "slow-audit-log",
	title: "A slow afterTransition keeps the wizard busy after it has moved",
	steps: [
		{ do: "fill", data: source },
		{ do: "hold", gate: "audit" },
		{
			do: "next",
			pending: "go",
			expect: {
				// The move is done and shown…
				step: "layout",
				statuses: { source: "completed", layout: "active" },
				progress: 25,
				// …and the navigation is still waiting for the audit log.
				busy: ["go"],
				fixture: { waiting: ["audit"] },
				isBusy: true,
				loading: { isNavigating: true },
			},
		},
		{
			// So the next click is refused, on a wizard that looks ready.
			do: "next",
			refused: true,
			expect: {
				step: "layout",
				banner: null,
				busy: ["go"],
				fixture: { draftsSaved: 0 },
			},
		},
		{
			do: "fill",
			data: { chart: "line" },
			expect: { data: { chart: "line" }, busy: ["go"] },
		},
		{ do: "release", gate: "audit" },
		{
			do: "await",
			pending: "go",
			expect: {
				step: "layout",
				fixture: {
					log: [
						...filledSource,
						"usage-meter: attempt next source>layout",
						"audit-log: before next source>layout",
						"audit-log: change chart",
						"audit-log: after next source>layout",
					],
				},
				isBusy: false,
				loading: { isNavigating: false },
			},
		},
		{ do: "next", expect: { step: "delivery", fixture: { draftsSaved: 1 } } },
	],
};

const pluginsHearErrorsAndResets: PaywallWalkthrough = {
	id: "plugins-hear-errors-and-resets",
	title: "Every refusal, reset and cancel reaches the plugins once",
	steps: [
		{
			do: "next",
			refused: true,
			expect: {
				step: "source",
				errors: {
					reportName: "Give the report a name",
					dataset: "Choose a data set",
				},
				statuses: { source: "error" },
				banner: null,
				// Refused before the plugins were asked about a move.
				fixture: {
					log: ["audit-log: error validation@source Validation failed"],
				},
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				fixture: {
					log: [
						"audit-log: error validation@source Validation failed",
						"audit-log: error validation@source Validation failed",
					],
				},
				errors: ["reportName", "dataset"],
			},
		},
		{
			do: "reset",
			expect: {
				step: "source",
				errors: [],
				statuses: { source: "active" },
				fixture: {
					log: [
						"audit-log: error validation@source Validation failed",
						"audit-log: error validation@source Validation failed",
						"audit-log: reset",
					],
				},
			},
		},
		{ do: "fill", data: source },
		{ do: "next", expect: { step: "layout" } },
		{
			// cancel() resets too, so the plugins hear onReset.
			do: "cancel",
			expect: {
				step: "source",
				data: initialReportData,
				fixture: {
					log: [
						"audit-log: error validation@source Validation failed",
						"audit-log: error validation@source Validation failed",
						"audit-log: reset",
						...filledSource,
						...moved("next source>layout"),
						"audit-log: reset",
					],
				},
				events: ["cancel", "reset", "enter:source"],
			},
		},
	],
};

const reloadDestroysThePlugins: PaywallWalkthrough = {
	id: "reload-destroys-the-plugins",
	title: "A reload destroys the plugins of the old wizard and starts new ones",
	steps: [
		{ do: "fill", data: source },
		{ do: "next", expect: { step: "layout" } },
		{
			do: "remount",
			expect: {
				// Nothing is persisted: the new wizard starts over.
				step: "source",
				data: initialReportData,
				fixture: {
					// Every binding destroys the wizard when its runner goes.
					destroyed: ["audit-log", "paywall", "usage-meter"],
					startedOn: "source",
					// The teardown is no transition, no reset and no data change:
					// the log holds what the old wizard did and nothing else.
					log: [...filledSource, ...moved("next source>layout")],
				},
			},
		},
		{ do: "fill", data: source },
		{ do: "next" },
		{ do: "fill", data: { customise: true } },
		{
			// The plugins of the new wizard are at work.
			do: "next",
			dropped: true,
			expect: {
				step: "layout",
				banner: null,
				fixture: {
					log: [
						...filledSource,
						...moved("next source>layout"),
						...filledSource,
						...moved("next source>layout"),
						"audit-log: change customise",
						...vetoed("next layout>advanced"),
					],
				},
			},
			knownIssue: vetoReportedAsMoved,
		},
	],
};

const crmFailsOnInit: PaywallWalkthrough = {
	id: "crm-fails-on-init",
	title: "A plugin that fails in onInit is reported and the wizard works",
	options: { crmFailsIn: "onInit" },
	steps: [
		{
			expect: {
				step: "source",
				banner: crmError("onInit"),
				statuses: { source: "active" },
				// The plugins registered after the broken one were initialised.
				fixture: {
					initialised: ["usage-meter", "crm-sync", "paywall", "audit-log"],
					startedOn: "source",
				},
			},
		},
		{ do: "fill", data: source },
		{ do: "next", expect: { step: "layout", banner: null } },
		{ do: "fill", data: { customise: true } },
		{
			// The paywall is in place.
			do: "next",
			dropped: true,
			expect: { step: "layout", banner: null },
			knownIssue: vetoReportedAsMoved,
		},
	],
};

const crmFailsBeforeTransition: PaywallWalkthrough = {
	id: "crm-fails-before-transition",
	title: "A plugin that fails in beforeTransition stops every move",
	options: { crmFailsIn: "beforeTransition" },
	steps: [
		{ do: "fill", data: source },
		{
			// Not isolated, unlike every other hook: the move is refused.
			do: "next",
			refused: true,
			expect: {
				step: "source",
				banner: crmError("beforeTransition"),
				errors: [],
				statuses: { source: "active", layout: "pristine" },
				progress: 0,
				fixture: {
					// The plugins after the broken one were not asked.
					log: [
						...filledSource,
						"usage-meter: attempt next source>layout",
						`audit-log: error transition@source ${crmError("beforeTransition")}`,
					],
				},
				history: ["source"],
				events: ["error:Error"],
			},
		},
		{
			do: "goTo",
			step: "delivery",
			options: { skipValidation: true, skipGuards: true, skipLifecycle: true },
			refused: true,
			expect: { step: "source", banner: crmError("beforeTransition") },
		},
		{
			// What needs no transition still works.
			do: "reset",
			expect: { step: "source", banner: null, data: initialReportData },
		},
	],
};

const crmFailsAfterTransition: PaywallWalkthrough = {
	id: "crm-fails-after-transition",
	title: "A plugin that fails in afterTransition does not undo the move",
	options: { crmFailsIn: "afterTransition" },
	steps: [
		{ do: "fill", data: source },
		{
			do: "next",
			expect: {
				step: "layout",
				banner: crmError("afterTransition"),
				statuses: { source: "completed", layout: "active" },
				progress: 25,
				fixture: {
					log: [
						...filledSource,
						"usage-meter: attempt next source>layout",
						"audit-log: before next source>layout",
						// Reported with the step the wizard is on by now…
						`audit-log: error transition@layout ${crmError("afterTransition")}`,
						// …and the plugins after the broken one still get their turn.
						"audit-log: after next source>layout",
					],
				},
				events: ["leave:source", "enter:layout", "error:Error"],
			},
		},
		{
			do: "next",
			expect: { step: "delivery", banner: crmError("afterTransition") },
		},
	],
};

const crmFailsOnDataChange: PaywallWalkthrough = {
	id: "crm-fails-on-data-change",
	title: "A plugin that fails in onDataChange does not lose the change",
	options: { crmFailsIn: "onDataChange" },
	steps: [
		{
			do: "fill",
			data: { reportName: "Weekly sales" },
			expect: {
				step: "source",
				data: { reportName: "Weekly sales" },
				banner: crmError("onDataChange"),
				fixture: {
					// A notification reaches every plugin before the failure of
					// one of them is reported: the log hears of the change first.
					log: [
						"audit-log: change reportName",
						`audit-log: error data@source ${crmError("onDataChange")}`,
					],
				},
				events: ["error:Error"],
			},
		},
		{
			do: "next",
			refused: true,
			expect: { banner: null, errors: { dataset: "Choose a data set" } },
		},
		{
			do: "fill",
			data: { dataset: "traffic" },
			expect: {
				data: { dataset: "traffic" },
				banner: crmError("onDataChange"),
			},
		},
		{ do: "next", expect: { step: "layout", banner: null } },
	],
};

const crmFailsOnReset: PaywallWalkthrough = {
	id: "crm-fails-on-reset",
	title: "A plugin that fails in onReset does not stop a reset or a cancel",
	options: { crmFailsIn: "onReset" },
	steps: [
		{ do: "fill", data: source },
		{ do: "next", expect: { step: "layout", banner: null } },
		{
			do: "reset",
			expect: {
				step: "source",
				data: initialReportData,
				banner: crmError("onReset"),
				fixture: {
					log: [
						...filledSource,
						...moved("next source>layout"),
						"audit-log: reset",
						`audit-log: error lifecycle@source ${crmError("onReset")}`,
					],
				},
			},
		},
		{ do: "fill", data: source },
		{ do: "next", expect: { step: "layout", banner: null } },
		{
			// Not a failing cancel handler: cancel() goes through.
			do: "cancel",
			expect: {
				step: "source",
				data: initialReportData,
				banner: crmError("onReset"),
			},
		},
	],
};

const crmFailsOnComplete: PaywallWalkthrough = {
	id: "crm-fails-on-complete",
	title: "A plugin that fails in onComplete does not undo the completion",
	options: { crmFailsIn: "onComplete" },
	steps: [
		{ do: "fill", data: source },
		{ do: "next" },
		{ do: "next", expect: { step: "delivery" } },
		{ do: "fill", data: { recipient: "ada@example.com" } },
		{ do: "next", expect: { step: "review", banner: null } },
		{ do: "fill", data: { confirmed: true } },
		{
			do: "next",
			expect: {
				step: "review",
				completed: true,
				progress: 100,
				banner: crmError("onComplete"),
				fixture: {
					delivered: [
						{
							...initialReportData,
							...source,
							recipient: "ada@example.com",
							confirmed: true,
						},
					],
					log: [
						...filledSource,
						...moved("next source>layout"),
						...moved("next layout>delivery"),
						"audit-log: change recipient",
						...moved("next delivery>review"),
						"audit-log: change confirmed",
						// The plugins after the broken one are told all the same. Its
						// error reaches them a moment later: onError is dispatched
						// plugin by plugin, asynchronously.
						"audit-log: complete Weekly sales",
						`audit-log: error lifecycle@review ${crmError("onComplete")}`,
					],
				},
				events: ["error:Error", "complete"],
			},
		},
	],
};

export const paywallWalkthroughs: PaywallWalkthrough[] = [
	freePlan,
	paywallBlocksNext,
	paywallBlocksBack,
	paywallBlocksGoTo,
	licenceCheckDoubleClick,
	downgradeDuringLicenceCheck,
	untickDuringLicenceCheck,
	resetDuringLicenceCheck,
	slowAuditLog,
	pluginsHearErrorsAndResets,
	reloadDestroysThePlugins,
	crmFailsOnInit,
	crmFailsBeforeTransition,
	crmFailsAfterTransition,
	crmFailsOnDataChange,
	crmFailsOnReset,
	crmFailsOnComplete,
];
