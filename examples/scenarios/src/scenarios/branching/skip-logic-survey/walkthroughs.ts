import type { Walkthrough } from "../../../types";
import { MESSAGES } from "./definition";
import type { SurveyAnswers } from "./types";

type SurveyWalkthrough = Walkthrough<SurveyAnswers>;
type Steps = SurveyWalkthrough["steps"];

// The eighteen questions, in the order of the config:
//   about:    role, teamSize, usedRecently
//   usage:    frequency, favouriteFeature, satisfaction, improvement
//   team:     sharedBoards, isAdmin, seats          (teams only)
//   support:  contactedSupport, supportChannel, supportRating
//   lapsed:   leaveReason, comeBack                 (lapsed users only)
//   closing:  recommend, followUp, email
//
// "x of y" in the comments below: answered questions of the questions on the
// respondent's route, which is what `progress.percentage` is made of.

/** The route of somebody who has answered nothing yet: 13 questions. */
const unansweredRoute = [
	"role",
	"teamSize",
	"usedRecently",
	"frequency",
	"favouriteFeature",
	"satisfaction",
	"improvement",
	"contactedSupport",
	"supportChannel",
	"supportRating",
	"recommend",
	"followUp",
	"email",
];

/** The route of a lapsed user: 8 questions. */
const lapsedRoute = [
	"role",
	"teamSize",
	"usedRecently",
	"leaveReason",
	"comeBack",
	"recommend",
	"followUp",
	"email",
];

const teamAdmin: SurveyWalkthrough = {
	id: "team-admin",
	title: "A satisfied team admin: fifteen questions, three of them never asked",
	steps: [
		{
			expect: {
				step: "role",
				completed: false,
				isLastStep: false,
				progress: 0,
				// Nothing is answered: no team, no lapsed user.
				statuses: {
					role: "active",
					teamSize: "pristine",
					usedRecently: "pristine",
					frequency: "pristine",
					favouriteFeature: "pristine",
					satisfaction: "pristine",
					improvement: "pristine",
					sharedBoards: "skipped",
					isAdmin: "skipped",
					seats: "skipped",
					contactedSupport: "pristine",
					supportChannel: "pristine",
					supportRating: "pristine",
					leaveReason: "skipped",
					comeBack: "skipped",
					recommend: "pristine",
					followUp: "pristine",
					email: "pristine",
				},
				visibleFields: ["role"],
				options: { role: ["developer", "designer", "manager", "other"] },
				data: { role: "" },
				fixture: { responses: [] },
				history: ["role"],
				navigation: {
					isFirstStep: true,
					canGoNext: true,
					isLastStep: false,
					availableSteps: unansweredRoute,
				},
			},
		},
		{ do: "fill", data: { role: "developer" } },
		// 1 of 13.
		{ do: "next", expect: { step: "teamSize", progress: 8 } },
		{
			do: "fill",
			data: { teamSize: "small" },
			expect: {
				// The guards are asked when the wizard navigates…
				statuses: { sharedBoards: "skipped" },
				progress: 8,
				// …and by a binding after every change.
				navigation: {
					availableSteps: [
						"role",
						"teamSize",
						"usedRecently",
						"frequency",
						"favouriteFeature",
						"satisfaction",
						"improvement",
						"sharedBoards",
						"isAdmin",
						"seats",
						"contactedSupport",
						"supportChannel",
						"supportRating",
						"recommend",
						"followUp",
						"email",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "usedRecently",
				// The team section opened: 2 of 16.
				progress: 13,
				statuses: {
					sharedBoards: "pristine",
					isAdmin: "pristine",
					seats: "pristine",
					leaveReason: "skipped",
				},
				visibleFields: ["usedRecently"],
				options: { usedRecently: ["yes", "no"] },
			},
		},
		{ do: "fill", data: { usedRecently: "yes" } },
		{ do: "next", expect: { step: "frequency", progress: 19 } },
		{ do: "fill", data: { frequency: "daily" } },
		{ do: "next", expect: { step: "favouriteFeature", progress: 25 } },
		{ do: "fill", data: { favouriteFeature: "timeline" } },
		{
			do: "next",
			expect: {
				step: "satisfaction",
				progress: 31,
				statuses: { improvement: "pristine" },
			},
		},
		{ do: "fill", data: { satisfaction: 5 } },
		{
			do: "next",
			expect: {
				// Satisfied: "What should we improve?" is not asked. 6 of 15.
				step: "sharedBoards",
				progress: 40,
				statuses: {
					satisfaction: "completed",
					improvement: "skipped",
					sharedBoards: "active",
				},
				history: [
					"role",
					"teamSize",
					"usedRecently",
					"frequency",
					"favouriteFeature",
					"satisfaction",
					"sharedBoards",
				],
			},
		},
		{ do: "fill", data: { sharedBoards: "yes" } },
		{ do: "next", expect: { step: "isAdmin", progress: 47 } },
		{ do: "fill", data: { isAdmin: "yes" } },
		{ do: "next", expect: { step: "seats", progress: 53 } },
		{ do: "fill", data: { seats: 12 } },
		{ do: "next", expect: { step: "contactedSupport", progress: 60 } },
		{ do: "fill", data: { contactedSupport: "yes" } },
		{ do: "next", expect: { step: "supportChannel", progress: 67 } },
		{ do: "fill", data: { supportChannel: "chat" } },
		{ do: "next", expect: { step: "supportRating", progress: 73 } },
		{ do: "fill", data: { supportRating: 4 } },
		{
			do: "next",
			expect: {
				// The "lapsed" section is passed over.
				step: "recommend",
				progress: 80,
				isLastStep: false,
				statuses: { leaveReason: "skipped", comeBack: "skipped" },
			},
		},
		{ do: "fill", data: { recommend: 9 } },
		{ do: "next", expect: { step: "followUp", progress: 87 } },
		{ do: "fill", data: { followUp: "yes" } },
		{
			do: "next",
			expect: {
				step: "email",
				progress: 93,
				isLastStep: true,
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{ do: "fill", data: { email: "ada@example.com" } },
		{
			do: "next",
			expect: {
				step: "email",
				completed: true,
				progress: 100,
				banner: null,
				statuses: {
					role: "completed",
					teamSize: "completed",
					usedRecently: "completed",
					frequency: "completed",
					favouriteFeature: "completed",
					satisfaction: "completed",
					improvement: "skipped",
					sharedBoards: "completed",
					isAdmin: "completed",
					seats: "completed",
					contactedSupport: "completed",
					supportChannel: "completed",
					supportRating: "completed",
					leaveReason: "skipped",
					comeBack: "skipped",
					recommend: "completed",
					followUp: "completed",
					email: "completed",
				},
				// The visited path, question by question.
				history: [
					"role",
					"teamSize",
					"usedRecently",
					"frequency",
					"favouriteFeature",
					"satisfaction",
					"sharedBoards",
					"isAdmin",
					"seats",
					"contactedSupport",
					"supportChannel",
					"supportRating",
					"recommend",
					"followUp",
					"email",
				],
				events: ["complete"],
				fixture: {
					responses: [
						{
							role: "developer",
							teamSize: "small",
							usedRecently: "yes",
							frequency: "daily",
							favouriteFeature: "timeline",
							satisfaction: 5,
							sharedBoards: "yes",
							isAdmin: "yes",
							seats: 12,
							contactedSupport: "yes",
							supportChannel: "chat",
							supportRating: 4,
							recommend: 9,
							followUp: "yes",
							email: "ada@example.com",
						},
					],
				},
			},
		},
	],
};

const soloUser: SurveyWalkthrough = {
	id: "solo-user-no-follow-up",
	title:
		"A solo user: no team section, no support questions, and the survey ends at the follow-up question",
	steps: [
		{ do: "fill", data: { role: "designer" } },
		{ do: "next", expect: { step: "teamSize", progress: 8 } },
		{ do: "fill", data: { teamSize: "solo" } },
		{
			do: "next",
			expect: {
				step: "usedRecently",
				// 2 of 13: the team section stays closed.
				progress: 15,
				statuses: { sharedBoards: "skipped", isAdmin: "skipped" },
			},
		},
		{ do: "fill", data: { usedRecently: "yes" } },
		{ do: "next", expect: { step: "frequency", progress: 23 } },
		{ do: "fill", data: { frequency: "weekly" } },
		{ do: "next", expect: { step: "favouriteFeature", progress: 31 } },
		{ do: "fill", data: { favouriteFeature: "boards" } },
		{ do: "next", expect: { step: "satisfaction", progress: 38 } },
		{ do: "fill", data: { satisfaction: 2 } },
		{
			do: "next",
			expect: {
				// Not satisfied: asked what to improve.
				step: "improvement",
				progress: 46,
				statuses: { improvement: "active" },
			},
		},
		{ do: "fill", data: { improvement: "Search is slow.\nReports too." } },
		{
			do: "next",
			expect: {
				// The whole team section is passed over.
				step: "contactedSupport",
				progress: 54,
				statuses: {
					sharedBoards: "skipped",
					isAdmin: "skipped",
					seats: "skipped",
				},
				history: [
					"role",
					"teamSize",
					"usedRecently",
					"frequency",
					"favouriteFeature",
					"satisfaction",
					"improvement",
					"contactedSupport",
				],
			},
		},
		{
			do: "fill",
			data: { contactedSupport: "no" },
			expect: {
				statuses: { supportChannel: "pristine", supportRating: "pristine" },
				progress: 54,
				navigation: {
					availableSteps: [
						"role",
						"teamSize",
						"usedRecently",
						"frequency",
						"favouriteFeature",
						"satisfaction",
						"improvement",
						"contactedSupport",
						"recommend",
						"followUp",
						"email",
					],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "recommend",
				// 8 of 11.
				progress: 73,
				statuses: { supportChannel: "skipped", supportRating: "skipped" },
			},
		},
		{ do: "fill", data: { recommend: 6 } },
		{
			do: "next",
			expect: {
				step: "followUp",
				progress: 82,
				// The email question is still ahead.
				isLastStep: false,
				statuses: { email: "pristine" },
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{
			do: "fill",
			data: { followUp: "no" },
			expect: {
				// A finish rule: this question is the last one now, and the
				// button finishes the survey.
				isLastStep: true,
				statuses: { email: "pristine" },
				progress: 82,
				navigation: { isLastStep: true, canGoNext: false },
			},
		},
		{
			do: "fill",
			data: { followUp: "yes" },
			expect: {
				isLastStep: false,
				progress: 82,
				navigation: { isLastStep: false, canGoNext: true },
			},
		},
		{ do: "fill", data: { followUp: "no" }, expect: { isLastStep: true } },
		{
			do: "next",
			expect: {
				step: "followUp",
				completed: true,
				// Ten questions were asked and ten were answered. Completing asks
				// the guards again: the answer that ended the survey closed the
				// email question, which the last navigation had left open.
				progress: 100,
				statuses: { followUp: "completed", email: "skipped" },
				navigation: {
					availableSteps: [
						"role",
						"teamSize",
						"usedRecently",
						"frequency",
						"favouriteFeature",
						"satisfaction",
						"improvement",
						"contactedSupport",
						"recommend",
						"followUp",
					],
				},
				events: ["complete"],
				history: [
					"role",
					"teamSize",
					"usedRecently",
					"frequency",
					"favouriteFeature",
					"satisfaction",
					"improvement",
					"contactedSupport",
					"recommend",
					"followUp",
				],
				fixture: {
					responses: [
						{
							role: "designer",
							teamSize: "solo",
							usedRecently: "yes",
							frequency: "weekly",
							favouriteFeature: "boards",
							satisfaction: 2,
							improvement: "Search is slow.\nReports too.",
							contactedSupport: "no",
							recommend: 6,
							followUp: "no",
						},
					],
				},
			},
		},
	],
};

const lapsedUser: SurveyWalkthrough = {
	id: "lapsed-user",
	title:
		"A lapsed user skips ten questions and gets the section nobody else sees",
	steps: [
		{ do: "fill", data: { role: "manager" } },
		{ do: "next" },
		{ do: "fill", data: { teamSize: "large" } },
		{ do: "next", expect: { step: "usedRecently", progress: 13 } },
		{
			do: "fill",
			data: { usedRecently: "no" },
			expect: {
				statuses: { frequency: "pristine", leaveReason: "skipped" },
				progress: 13,
				isLastStep: false,
				navigation: { availableSteps: lapsedRoute },
			},
		},
		{
			do: "next",
			expect: {
				// "If the answer is no, skip to: Why did you stop?"
				step: "leaveReason",
				// 3 of 8.
				progress: 38,
				statuses: {
					usedRecently: "completed",
					frequency: "skipped",
					favouriteFeature: "skipped",
					satisfaction: "skipped",
					improvement: "skipped",
					sharedBoards: "skipped",
					isAdmin: "skipped",
					seats: "skipped",
					contactedSupport: "skipped",
					supportChannel: "skipped",
					supportRating: "skipped",
					leaveReason: "active",
					comeBack: "pristine",
					recommend: "pristine",
				},
				visibleFields: ["leaveReason"],
				history: ["role", "teamSize", "usedRecently", "leaveReason"],
				events: ["leave:usedRecently", "enter:leaveReason"],
			},
		},
		{
			// A question that is not asked cannot be jumped to either.
			do: "goTo",
			step: "frequency",
			options: { skipValidation: true },
			refused: true,
			expect: {
				step: "leaveReason",
				banner: 'Step "frequency" is not enabled',
				errors: [],
				history: ["role", "teamSize", "usedRecently", "leaveReason"],
			},
		},
		{ do: "fill", data: { leaveReason: "price" } },
		{
			do: "next",
			expect: { step: "comeBack", progress: 50, banner: null },
		},
		{
			// An optional question: left unanswered.
			do: "next",
			expect: {
				step: "recommend",
				progress: 63,
				errors: [],
				statuses: { comeBack: "completed" },
			},
		},
		{ do: "fill", data: { recommend: 3 } },
		{ do: "next", expect: { step: "followUp", progress: 75 } },
		{ do: "fill", data: { followUp: "yes" } },
		{ do: "next", expect: { step: "email", progress: 88, isLastStep: true } },
		{ do: "fill", data: { email: "grace@example.com" } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				history: lapsedRoute,
				visited: lapsedRoute,
				fixture: {
					responses: [
						{
							role: "manager",
							teamSize: "large",
							usedRecently: "no",
							leaveReason: "price",
							comeBack: "",
							recommend: 3,
							followUp: "yes",
							email: "grace@example.com",
						},
					],
				},
			},
		},
	],
};

const earlyFinish: SurveyWalkthrough = {
	id: "early-finish",
	title: "A lapsed user with no need for the product: four questions",
	steps: [
		{ do: "fill", data: { role: "other" } },
		{ do: "next" },
		{ do: "fill", data: { teamSize: "solo" } },
		{ do: "next" },
		{ do: "fill", data: { usedRecently: "no" } },
		{
			do: "next",
			expect: {
				step: "leaveReason",
				progress: 38,
				isLastStep: false,
				navigation: { isLastStep: false, availableSteps: lapsedRoute },
			},
		},
		{
			do: "fill",
			data: { leaveReason: "switched" },
			expect: { isLastStep: false },
		},
		{
			do: "fill",
			data: { leaveReason: "no-need" },
			expect: {
				// The early-finish rule: nothing is asked after this answer.
				isLastStep: true,
				statuses: { comeBack: "pristine", recommend: "pristine" },
				progress: 38,
				navigation: {
					isLastStep: true,
					canGoNext: false,
					availableSteps: ["role", "teamSize", "usedRecently", "leaveReason"],
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "leaveReason",
				completed: true,
				// Four questions were asked and four were answered. The answer
				// that ended the survey closed the four questions after it, and
				// completing asked the guards about it.
				progress: 100,
				statuses: {
					role: "completed",
					teamSize: "completed",
					usedRecently: "completed",
					leaveReason: "completed",
					comeBack: "skipped",
					recommend: "skipped",
					followUp: "skipped",
					email: "skipped",
				},
				navigation: {
					availableSteps: ["role", "teamSize", "usedRecently", "leaveReason"],
				},
				history: ["role", "teamSize", "usedRecently", "leaveReason"],
				events: ["complete"],
				fixture: {
					responses: [
						{
							role: "other",
							teamSize: "solo",
							usedRecently: "no",
							leaveReason: "no-need",
						},
					],
				},
			},
		},
	],
};

/** A satisfied team admin, up to the first support question. */
const adminToSupport: Steps = [
	{ do: "fill", data: { role: "developer" } },
	{ do: "next" },
	{ do: "fill", data: { teamSize: "small" } },
	{ do: "next" },
	{ do: "fill", data: { usedRecently: "yes" } },
	{ do: "next" },
	{ do: "fill", data: { frequency: "daily" } },
	{ do: "next" },
	{ do: "fill", data: { favouriteFeature: "timeline" } },
	{ do: "next" },
	{ do: "fill", data: { satisfaction: 5 } },
	{ do: "next" },
	{ do: "fill", data: { sharedBoards: "yes" } },
	{ do: "next" },
	{ do: "fill", data: { isAdmin: "yes" } },
	{ do: "next" },
	{ do: "fill", data: { seats: 12 } },
	{ do: "next", expect: { step: "contactedSupport", progress: 60 } },
];

const answerChanged: SurveyWalkthrough = {
	id: "answer-changed-mid-survey",
	title:
		"Changing an early answer in the middle of the survey replaces the rest of the route, and back again",
	steps: [
		...adminToSupport,
		{
			// goTo validates the question it leaves.
			do: "goTo",
			step: "usedRecently",
			refused: true,
			expect: {
				step: "contactedSupport",
				errors: { contactedSupport: MESSAGES.choice },
				statuses: { contactedSupport: "error" },
				banner: null,
			},
		},
		{
			do: "goTo",
			step: "usedRecently",
			options: { skipValidation: true },
			expect: {
				step: "usedRecently",
				errors: [],
				statuses: { usedRecently: "completed", contactedSupport: "visited" },
				progress: 60,
				data: { usedRecently: "yes" },
				history: [
					"role",
					"teamSize",
					"usedRecently",
					"frequency",
					"favouriteFeature",
					"satisfaction",
					"sharedBoards",
					"isAdmin",
					"seats",
					"contactedSupport",
					"usedRecently",
				],
			},
		},
		{
			do: "fill",
			data: { usedRecently: "no" },
			expect: {
				// Six answered questions are about to leave the route.
				statuses: { frequency: "completed", leaveReason: "skipped" },
				progress: 60,
				navigation: { availableSteps: lapsedRoute },
			},
		},
		{
			do: "next",
			expect: {
				step: "leaveReason",
				// 3 of 8: what was answered on the other route does not count.
				progress: 38,
				statuses: {
					frequency: "skipped",
					favouriteFeature: "skipped",
					satisfaction: "skipped",
					sharedBoards: "skipped",
					isAdmin: "skipped",
					seats: "skipped",
					contactedSupport: "skipped",
					supportChannel: "skipped",
					leaveReason: "active",
					comeBack: "pristine",
				},
				// The answers themselves are kept.
				data: { frequency: "daily", satisfaction: 5, seats: 12 },
				history: [
					"role",
					"teamSize",
					"usedRecently",
					"frequency",
					"favouriteFeature",
					"satisfaction",
					"sharedBoards",
					"isAdmin",
					"seats",
					"contactedSupport",
					"usedRecently",
					"leaveReason",
				],
			},
		},
		{
			do: "previous",
			expect: {
				step: "usedRecently",
				statuses: { leaveReason: "visited" },
			},
		},
		{
			// The seven entries before this one are questions that are not asked
			// any more. Back passes over them and lands on the nearest entry
			// that is: the first visit of this very question. The wizard does
			// not move, the history does.
			do: "previous",
			expect: {
				step: "usedRecently",
				banner: null,
				history: ["role", "teamSize", "usedRecently"],
				events: ["leave:usedRecently", "enter:usedRecently"],
				navigation: { canGoPrevious: true, isFirstStep: false },
			},
		},
		{
			do: "previous",
			expect: { step: "teamSize", history: ["role", "teamSize"] },
		},
		{ do: "next", expect: { step: "usedRecently" } },
		// And back to the first answer.
		{ do: "fill", data: { usedRecently: "yes" } },
		{
			do: "next",
			expect: {
				step: "frequency",
				// A question that returns to the route starts over as "pristine",
				// whatever it was before: 3 of 15.
				statuses: {
					frequency: "active",
					favouriteFeature: "pristine",
					satisfaction: "pristine",
					improvement: "skipped",
					sharedBoards: "pristine",
					seats: "pristine",
					contactedSupport: "pristine",
					leaveReason: "skipped",
					comeBack: "skipped",
				},
				progress: 20,
				// With the answer it had.
				data: { frequency: "daily" },
			},
		},
		{ do: "next", expect: { step: "favouriteFeature", progress: 27 } },
		{ do: "next", expect: { step: "satisfaction", progress: 33 } },
		{ do: "next", expect: { step: "sharedBoards", progress: 40 } },
		{ do: "next", expect: { step: "isAdmin", progress: 47 } },
		{ do: "fill", data: { isAdmin: "no" } },
		{
			do: "next",
			expect: {
				// Not the admin: the seats question is not asked. 8 of 14.
				step: "contactedSupport",
				statuses: { seats: "skipped" },
				progress: 57,
				data: { seats: 12 },
			},
		},
		{ do: "fill", data: { contactedSupport: "no" } },
		{ do: "next", expect: { step: "recommend", progress: 75 } },
		{ do: "fill", data: { recommend: 8 } },
		{ do: "next", expect: { step: "followUp", progress: 83 } },
		{ do: "fill", data: { followUp: "yes" } },
		{ do: "next", expect: { step: "email", progress: 92 } },
		{ do: "fill", data: { email: "ada@example.com" } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				// Every question the respondent ever saw.
				visited: [
					"role",
					"teamSize",
					"usedRecently",
					"frequency",
					"favouriteFeature",
					"satisfaction",
					"sharedBoards",
					"isAdmin",
					"seats",
					"contactedSupport",
					"leaveReason",
					"recommend",
					"followUp",
					"email",
				],
				// The answer to a question that fell off the route is not sent.
				data: { seats: 12 },
				fixture: {
					responses: [
						{
							role: "developer",
							teamSize: "small",
							usedRecently: "yes",
							frequency: "daily",
							favouriteFeature: "timeline",
							satisfaction: 5,
							sharedBoards: "yes",
							isAdmin: "no",
							contactedSupport: "no",
							recommend: 8,
							followUp: "yes",
							email: "ada@example.com",
						},
					],
				},
			},
		},
	],
};

const validateEverything: SurveyWalkthrough = {
	id: "validate-all",
	title:
		"validateAll checks the questions on the route, and leads back to the first unanswered one",
	steps: [
		{ expect: { step: "role", summary: null } },
		{
			do: "validateAll",
			expect: {
				step: "role",
				summary: {
					valid: false,
					// The 13 questions on the route of an empty survey.
					invalidStepIds: unansweredRoute,
					firstInvalidStepId: "role",
				},
				// A dry run: nothing is shown and nothing is marked.
				errors: [],
				statuses: { role: "active", teamSize: "pristine" },
			},
		},
		{ do: "fill", data: { role: "manager" } },
		{ do: "next" },
		{ do: "fill", data: { teamSize: "solo" } },
		{ do: "next" },
		{ do: "fill", data: { usedRecently: "yes" } },
		{ do: "next", expect: { step: "frequency", progress: 23 } },
		{
			// A jump over nine unanswered questions.
			do: "goTo",
			step: "recommend",
			options: { skipValidation: true },
			expect: {
				step: "recommend",
				statuses: { frequency: "visited", recommend: "active" },
				progress: 23,
				history: ["role", "teamSize", "usedRecently", "frequency", "recommend"],
			},
		},
		{ do: "fill", data: { recommend: 10 } },
		{ do: "next", expect: { step: "followUp", progress: 31 } },
		{ do: "fill", data: { followUp: "no" }, expect: { isLastStep: true } },
		{
			// Before finishing: is anything on the route unanswered?
			do: "validateAll",
			expect: {
				step: "followUp",
				summary: {
					valid: false,
					// Neither the team section nor the email question: they are
					// not on this respondent's route.
					invalidStepIds: [
						"frequency",
						"favouriteFeature",
						"satisfaction",
						"improvement",
						"contactedSupport",
						"supportChannel",
						"supportRating",
					],
					firstInvalidStepId: "frequency",
				},
				errors: [],
				statuses: { frequency: "visited", favouriteFeature: "pristine" },
			},
		},
		{
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: { valid: false, firstInvalidStepId: "frequency" },
				statuses: {
					frequency: "error",
					favouriteFeature: "error",
					satisfaction: "error",
					improvement: "error",
					contactedSupport: "error",
					supportChannel: "error",
					supportRating: "error",
					recommend: "completed",
					followUp: "active",
				},
				// The question the respondent is on is fine.
				errors: [],
				progress: 31,
			},
		},
		{
			do: "goTo",
			step: "frequency",
			options: { skipValidation: true },
			expect: {
				step: "frequency",
				statuses: { frequency: "active", followUp: "visited" },
				errors: [],
			},
		},
		{ do: "fill", data: { frequency: "monthly" } },
		{
			do: "next",
			expect: {
				step: "favouriteFeature",
				statuses: { frequency: "completed", favouriteFeature: "active" },
			},
		},
		{ do: "fill", data: { favouriteFeature: "reports" } },
		{ do: "next", expect: { step: "satisfaction" } },
		{ do: "fill", data: { satisfaction: 4 } },
		{
			// A second run on the way. Somebody this satisfied is not asked
			// what to improve: the run does not validate that question any
			// more and takes its own mark off it. It asked the guard, so the
			// question is "skipped" at once, before the wizard navigates.
			do: "validateAll",
			updateStatuses: true,
			expect: {
				step: "satisfaction",
				summary: {
					valid: false,
					invalidStepIds: [
						"contactedSupport",
						"supportChannel",
						"supportRating",
					],
					firstInvalidStepId: "contactedSupport",
				},
				statuses: {
					frequency: "completed",
					favouriteFeature: "completed",
					// Entering the question had taken its mark off already.
					satisfaction: "active",
					improvement: "skipped",
					contactedSupport: "error",
					supportChannel: "error",
					supportRating: "error",
				},
				errors: [],
			},
		},
		{
			do: "next",
			expect: {
				step: "contactedSupport",
				statuses: {
					improvement: "skipped",
					contactedSupport: "active",
					supportChannel: "error",
				},
			},
		},
		{ do: "fill", data: { contactedSupport: "no" } },
		{
			// No contact with support: the two questions about it are off the
			// route, and nothing on the route is left unanswered.
			do: "validateAll",
			updateStatuses: true,
			expect: {
				summary: { valid: true, invalidStepIds: [], firstInvalidStepId: null },
				statuses: {
					contactedSupport: "active",
					supportChannel: "skipped",
					supportRating: "skipped",
					recommend: "completed",
					followUp: "visited",
				},
			},
		},
		{
			do: "next",
			expect: {
				step: "recommend",
				statuses: {
					supportChannel: "skipped",
					supportRating: "skipped",
					recommend: "completed",
				},
				data: { recommend: 10 },
			},
		},
		{
			do: "next",
			expect: {
				step: "followUp",
				isLastStep: true,
				// 8 of 9: the email question was closed by the answer before the
				// wizard last navigated.
				statuses: { followUp: "active", email: "skipped" },
				progress: 89,
				data: { followUp: "no" },
			},
		},
		{
			do: "validateAll",
			expect: {
				summary: { valid: true, invalidStepIds: [], firstInvalidStepId: null },
			},
		},
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: {
					responses: [
						{
							role: "manager",
							teamSize: "solo",
							usedRecently: "yes",
							frequency: "monthly",
							favouriteFeature: "reports",
							satisfaction: 4,
							contactedSupport: "no",
							recommend: 10,
							followUp: "no",
						},
					],
				},
			},
		},
	],
};

const validationFailures: SurveyWalkthrough = {
	id: "validation-failures",
	title: "Every kind of question refuses an answer it cannot take",
	steps: [
		{
			do: "next",
			refused: true,
			expect: {
				step: "role",
				errors: { role: MESSAGES.choice },
				statuses: { role: "error" },
				banner: null,
				progress: 0,
			},
		},
		{ do: "fill", data: { role: "developer" } },
		{ do: "next", expect: { step: "teamSize", errors: [] } },
		{ do: "fill", data: { teamSize: "large" } },
		{ do: "next" },
		{
			do: "next",
			refused: true,
			expect: {
				step: "usedRecently",
				errors: { usedRecently: MESSAGES.choice },
			},
		},
		{ do: "fill", data: { usedRecently: "yes" } },
		{ do: "next" },
		{ do: "fill", data: { frequency: "weekly" } },
		{ do: "next" },
		{ do: "fill", data: { favouriteFeature: "automations" } },
		{ do: "next", expect: { step: "satisfaction" } },
		{
			do: "next",
			refused: true,
			expect: { errors: { satisfaction: MESSAGES.rating } },
		},
		{ do: "fill", data: { satisfaction: 7 } },
		{ do: "next", refused: true, expect: { errors: ["satisfaction"] } },
		{ do: "fill", data: { satisfaction: 2.5 } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "satisfaction",
				errors: ["satisfaction"],
				statuses: { satisfaction: "error" },
			},
		},
		{ do: "fill", data: { satisfaction: 3 } },
		{ do: "next", expect: { step: "improvement", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: { errors: { improvement: MESSAGES.text } },
		},
		{ do: "fill", data: { improvement: "   " } },
		{ do: "next", refused: true, expect: { errors: ["improvement"] } },
		{ do: "fill", data: { improvement: "Offline mode" } },
		{ do: "next", expect: { step: "sharedBoards" } },
		{ do: "fill", data: { sharedBoards: "no" } },
		{ do: "next" },
		{ do: "fill", data: { isAdmin: "yes" } },
		{ do: "next", expect: { step: "seats" } },
		{ do: "fill", data: { seats: 1 } },
		{
			do: "next",
			refused: true,
			expect: { errors: { seats: "Enter a number from 2 to 500" } },
		},
		{ do: "fill", data: { seats: 600 } },
		{ do: "next", refused: true, expect: { errors: ["seats"] } },
		{ do: "fill", data: { seats: 25 } },
		{ do: "next", expect: { step: "contactedSupport" } },
		{ do: "fill", data: { contactedSupport: "no" } },
		{ do: "next", expect: { step: "recommend" } },
		{
			do: "next",
			refused: true,
			expect: { errors: { recommend: "Enter a number from 0 to 10" } },
		},
		{ do: "fill", data: { recommend: 11 } },
		{ do: "next", refused: true, expect: { errors: ["recommend"] } },
		{
			// Zero is an answer, not an empty field.
			do: "fill",
			data: { recommend: 0 },
		},
		{ do: "next", expect: { step: "followUp", errors: [] } },
		{ do: "fill", data: { followUp: "yes" } },
		{ do: "next", expect: { step: "email" } },
		{ do: "fill", data: { email: "ada" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "email",
				completed: false,
				errors: { email: MESSAGES.email },
				statuses: { email: "error" },
				fixture: { responses: [] },
			},
		},
		{ do: "fill", data: { email: "ada@example.com" } },
		{
			do: "next",
			expect: { completed: true, errors: [], progress: 100 },
		},
	],
};

export const skipLogicSurveyWalkthroughs: SurveyWalkthrough[] = [
	teamAdmin,
	soloUser,
	lapsedUser,
	earlyFinish,
	answerChanged,
	validateEverything,
	validationFailures,
];
