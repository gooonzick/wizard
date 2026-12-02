import type { SurveyConfig } from "./types";

/**
 * A customer survey of a project planning tool. Eighteen questions in six
 * sections; no respondent is asked all of them:
 *
 * - somebody who has not used the product lately skips to the "lapsed"
 *   section (a skip rule on `usedRecently`), which nobody else sees
 *   (`showIf` on the section);
 * - the "team" section is asked only of people who work in a team;
 * - a satisfied user is not asked what to improve, and somebody who never
 *   wrote to support is not asked about it (skip rules);
 * - the survey ends early for a lapsed user who simply has no need for the
 *   product, and for everybody who does not want to be contacted (finish
 *   rules).
 */
export const feedbackSurvey: SurveyConfig = {
	id: "skip-logic-survey",
	title: "Planner customer survey",
	sections: [
		{ id: "about", title: "About you" },
		{ id: "usage", title: "How you use Planner" },
		{
			id: "team",
			title: "Your team",
			showIf: { question: "teamSize", oneOf: ["small", "large"] },
		},
		{ id: "support", title: "Support" },
		{
			id: "lapsed",
			title: "Why you left",
			showIf: { question: "usedRecently", equals: "no" },
		},
		{ id: "closing", title: "One last thing" },
	],
	questions: [
		{
			id: "role",
			section: "about",
			text: "What describes your work best?",
			type: "choice",
			options: [
				{ value: "developer", label: "Development" },
				{ value: "designer", label: "Design" },
				{ value: "manager", label: "Management" },
				{ value: "other", label: "Something else" },
			],
		},
		{
			id: "teamSize",
			section: "about",
			text: "How many people do you plan with?",
			type: "choice",
			options: [
				{ value: "solo", label: "Just me" },
				{ value: "small", label: "2 to 10" },
				{ value: "large", label: "More than 10" },
			],
		},
		{
			id: "usedRecently",
			section: "about",
			text: "Have you used Planner in the last 30 days?",
			type: "yes-no",
			skip: [
				{
					when: { question: "usedRecently", equals: "no" },
					goTo: "leaveReason",
				},
			],
		},
		{
			id: "frequency",
			section: "usage",
			text: "How often do you open Planner?",
			type: "choice",
			options: [
				{ value: "daily", label: "Every day" },
				{ value: "weekly", label: "Every week" },
				{ value: "monthly", label: "Less often" },
			],
		},
		{
			id: "favouriteFeature",
			section: "usage",
			text: "Which part do you use most?",
			type: "choice",
			options: [
				{ value: "boards", label: "Boards" },
				{ value: "timeline", label: "Timeline" },
				{ value: "reports", label: "Reports" },
				{ value: "automations", label: "Automations" },
			],
		},
		{
			id: "satisfaction",
			section: "usage",
			text: "How satisfied are you with Planner?",
			type: "rating",
			skip: [
				{
					when: { question: "satisfaction", atLeast: 4 },
					goTo: "sharedBoards",
				},
			],
		},
		{
			id: "improvement",
			section: "usage",
			text: "What should we improve first?",
			type: "text",
		},
		{
			id: "sharedBoards",
			section: "team",
			text: "Does your team share its boards?",
			type: "yes-no",
		},
		{
			id: "isAdmin",
			section: "team",
			text: "Do you manage your team's workspace?",
			type: "yes-no",
			skip: [
				{
					when: { question: "isAdmin", equals: "no" },
					goTo: "contactedSupport",
				},
			],
		},
		{
			id: "seats",
			section: "team",
			text: "How many seats does the workspace have?",
			type: "number",
			min: 2,
			max: 500,
		},
		{
			id: "contactedSupport",
			section: "support",
			text: "Have you ever written to our support?",
			type: "yes-no",
			skip: [
				{
					when: { question: "contactedSupport", equals: "no" },
					goTo: "recommend",
				},
			],
		},
		{
			id: "supportChannel",
			section: "support",
			text: "How did you reach us?",
			type: "choice",
			options: [
				{ value: "chat", label: "Chat" },
				{ value: "email", label: "Email" },
				{ value: "phone", label: "Phone" },
			],
		},
		{
			id: "supportRating",
			section: "support",
			text: "How well did we help?",
			type: "rating",
		},
		{
			id: "leaveReason",
			section: "lapsed",
			text: "Why did you stop using Planner?",
			type: "choice",
			options: [
				{ value: "price", label: "It costs too much" },
				{ value: "missing-feature", label: "Something is missing" },
				{ value: "switched", label: "I use another tool" },
				{ value: "no-need", label: "I have nothing to plan any more" },
			],
			skip: [
				{
					when: { question: "leaveReason", equals: "no-need" },
					finish: true,
				},
			],
		},
		{
			id: "comeBack",
			section: "lapsed",
			text: "What would bring you back?",
			type: "text",
			optional: true,
		},
		{
			id: "recommend",
			section: "closing",
			text: "How likely are you to recommend Planner, from 0 to 10?",
			type: "number",
			min: 0,
			max: 10,
		},
		{
			id: "followUp",
			section: "closing",
			text: "May we write to you about your answers?",
			type: "yes-no",
			skip: [{ when: { question: "followUp", equals: "no" }, finish: true }],
		},
		{
			id: "email",
			section: "closing",
			text: "Where can we reach you?",
			type: "email",
		},
	],
};
