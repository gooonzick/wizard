import type { KnownIssue, Walkthrough } from "../../../types";
import { BLOCKED_ERROR, DRAFT_KEY, QUOTA_ERROR } from "./draft-storage";
import {
	initialJobApplicationData,
	type JobApplicationData,
	type JobApplicationOptions,
} from "./types";

type JobApplicationWalkthrough = Walkthrough<
	JobApplicationData,
	JobApplicationOptions
>;

const personal = {
	fullName: "Ada Lovelace",
	email: "ada@example.com",
} satisfies Partial<JobApplicationData>;
const experience = {
	currentTitle: "Analyst",
	yearsOfExperience: 4,
} satisfies Partial<JobApplicationData>;
const resumeUrl = "https://example.com/ada-lovelace.pdf";

/** Everything the happy path types, as the wizard holds it at the end. */
const application: JobApplicationData = {
	...personal,
	phone: "+44 20 7946 0018",
	...experience,
	salaryExpectation: 85000,
	degree: "master",
	school: "University of London",
	primarySkill: "data",
	skillNotes: "Numerical methods.\nPunched cards.",
	resumeUrl,
	coverLetter: "",
	confirmAccuracy: true,
};

// FINDING-26. The plugin guide promises that a corrupt record "is cleared so
// it cannot re-fail on every mount". A record that is not JSON is reported
// and left where it is.
const corruptRecordKept: KnownIssue = {
	finding:
		"FINDING-26: the persistence plugin does not clear a record its adapter could not parse",
	observed: { "fixture.localKeys": [DRAFT_KEY] },
};

// FINDING-27. `restore()` validates the restored step and publishes what it
// finds. A reload therefore shows the errors of a step the user has only
// just arrived on, although the stored snapshot says `isValid: true` and
// holds no errors.
const restoreShowsErrors: KnownIssue = {
	finding:
		"FINDING-27: restore() validates the restored step and shows its errors",
	observed: {
		isValid: false,
		errors: ["currentTitle", "yearsOfExperience"],
	},
};

// FINDING-17. goNext(), goTo() and submit() refuse a completed wizard;
// goPrevious() walks back through it and leaves it "completed" on a step
// that is not the last one.
const backOnCompletedWizard: KnownIssue = {
	finding:
		"FINDING-17: goPrevious() and goBack() move a completed wizard, which every other navigation refuses",
	observed: { result: "ok", step: "documents" },
};

const happyPath: JobApplicationWalkthrough = {
	id: "happy-path",
	title: "Applies in one go; every step change is saved, the end clears it",
	steps: [
		{
			expect: {
				step: "personal",
				completed: false,
				isLastStep: false,
				progress: 0,
				banner: null,
				errors: [],
				visibleFields: ["fullName", "email", "phone"],
				// Nothing was stored, and building the wizard stores nothing.
				fixture: {
					restore: "skipped:empty",
					savedStep: null,
					localKeys: [],
					sessionKeys: [],
				},
				history: ["personal"],
			},
		},
		{ do: "fill", data: { ...personal, phone: "+44 20 7946 0018" } },
		{
			do: "next",
			expect: {
				step: "experience",
				progress: 17,
				// A step change is saved at once, whatever the debounce.
				fixture: {
					savedStep: "experience",
					savedVersion: 2,
					savedCompleted: false,
					localKeys: [DRAFT_KEY],
					sessionKeys: [],
				},
			},
		},
		{ do: "fill", data: { ...experience, salaryExpectation: 85000 } },
		{
			do: "next",
			expect: {
				step: "education",
				progress: 33,
				visibleFields: ["degree", "school"],
				fixture: { savedStep: "education" },
			},
		},
		{ do: "fill", data: { degree: "master", school: "University of London" } },
		{
			do: "next",
			expect: {
				step: "skills",
				progress: 50,
				fixture: { savedStep: "skills" },
			},
		},
		{
			do: "fill",
			data: {
				primarySkill: "data",
				skillNotes: "Numerical methods.\nPunched cards.",
			},
		},
		{
			do: "next",
			expect: {
				step: "documents",
				progress: 67,
				fixture: { savedStep: "documents" },
			},
		},
		{ do: "fill", data: { resumeUrl } },
		{
			do: "next",
			expect: {
				step: "review",
				progress: 83,
				isLastStep: true,
				statuses: {
					personal: "completed",
					experience: "completed",
					education: "completed",
					skills: "completed",
					documents: "completed",
					review: "active",
				},
				fixture: {
					savedStep: "review",
					// `beforeSave` took the salary out; the wizard still has it.
					savedData: {
						...application,
						salaryExpectation: null,
						confirmAccuracy: false,
					},
					submitted: [],
				},
				data: { salaryExpectation: 85000 },
			},
		},
		{ do: "fill", data: { confirmAccuracy: true } },
		{
			do: "next",
			expect: {
				step: "review",
				completed: true,
				progress: 100,
				banner: null,
				// Sent once, with the salary, and the draft is gone.
				fixture: {
					submitted: [application],
					savedStep: null,
					localKeys: [],
				},
				events: ["complete"],
			},
		},
		{
			// A reload after the end starts a new application.
			do: "remount",
			expect: {
				step: "personal",
				completed: false,
				progress: 0,
				data: initialJobApplicationData,
				fixture: { restore: "skipped:empty", submitted: [application] },
			},
		},
	],
};

const reloadMidFlow: JobApplicationWalkthrough = {
	id: "reload-mid-flow",
	title:
		"A reload brings back the step, the data, the statuses and the way back",
	options: { debounceMs: 0 },
	steps: [
		{ do: "fill", data: personal },
		{
			do: "next",
			expect: {
				step: "experience",
				errors: [],
				isValid: true,
				fixture: { savedStep: "experience" },
			},
		},
		{
			// On a step the user has only just arrived on.
			do: "remount",
			expect: {
				step: "experience",
				completed: false,
				progress: 17,
				data: { ...initialJobApplicationData, ...personal },
				statuses: {
					personal: "completed",
					experience: "active",
					education: "pristine",
				},
				visibleFields: [
					"currentTitle",
					"yearsOfExperience",
					"salaryExpectation",
				],
				banner: null,
				// As before the reload: nobody pressed Next on this step.
				isValid: true,
				errors: [],
				fixture: { restore: "restored", savedStep: "experience" },
				history: ["personal", "experience"],
				visited: ["personal", "experience"],
			},
			knownIssue: restoreShowsErrors,
		},
		{
			// With a debounce of 0 a keystroke is saved in the next microtask.
			do: "fill",
			data: { currentTitle: "Analyst" },
			expect: {
				fixture: {
					savedStep: "experience",
					savedData: {
						...initialJobApplicationData,
						...personal,
						currentTitle: "Analyst",
					},
				},
			},
		},
		{ do: "fill", data: { yearsOfExperience: 4 } },
		{
			do: "fill",
			data: { salaryExpectation: 85000 },
			expect: {
				data: { salaryExpectation: 85000 },
				// `beforeSave`: on the device the field stays empty.
				fixture: {
					savedData: {
						...initialJobApplicationData,
						...personal,
						...experience,
					},
				},
			},
		},
		{
			do: "remount",
			expect: {
				step: "experience",
				data: { ...personal, ...experience, salaryExpectation: null },
				// The step is complete now, so its validation has nothing to say.
				errors: [],
				fixture: { restore: "restored" },
			},
		},
		{
			// The history came back with the draft: Back knows where to go.
			do: "previous",
			expect: {
				step: "personal",
				data: personal,
				statuses: { personal: "completed", experience: "visited" },
				fixture: { savedStep: "personal" },
				history: ["personal"],
			},
		},
		{ do: "next", expect: { step: "experience" } },
		{
			do: "next",
			expect: {
				step: "education",
				progress: 33,
				fixture: { savedStep: "education" },
			},
		},
		{
			do: "fill",
			data: { degree: "none" },
			expect: { visibleFields: ["degree"] },
		},
		{ do: "next", expect: { step: "skills", progress: 50 } },
		{
			do: "remount",
			expect: {
				step: "skills",
				progress: 50,
				statuses: {
					personal: "completed",
					experience: "completed",
					education: "completed",
					skills: "active",
					documents: "pristine",
				},
				data: { degree: "none", primarySkill: "" },
				fixture: { restore: "restored" },
				history: ["personal", "experience", "education", "skills"],
			},
		},
		{
			// A jump back from a restored step, then forward again.
			do: "goTo",
			step: "education",
			options: { skipValidation: true },
			expect: {
				step: "education",
				visibleFields: ["degree"],
				data: { degree: "none" },
				fixture: { savedStep: "education" },
			},
		},
	],
};

const reloadKeepsErrorStatus: JobApplicationWalkthrough = {
	id: "reload-keeps-error-status",
	title: "A step that was refused is still marked after a reload",
	options: { debounceMs: 0 },
	steps: [
		{
			do: "next",
			refused: true,
			expect: {
				step: "personal",
				errors: {
					fullName: "Enter your full name",
					email: "Enter your email address",
				},
				statuses: { personal: "error" },
				// A refused move is not a step change: nothing is saved.
				fixture: { savedStep: null, localKeys: [] },
			},
		},
		{
			// The next keystroke saves the state as it is, error mark included.
			do: "fill",
			data: { fullName: "Ada Lovelace" },
			expect: { fixture: { savedStep: "personal" } },
		},
		{
			do: "remount",
			expect: {
				step: "personal",
				data: { fullName: "Ada Lovelace", email: "" },
				statuses: { personal: "error", experience: "pristine" },
				fixture: { restore: "restored" },
				history: ["personal"],
			},
		},
		{ do: "fill", data: { email: "ada@example.com" } },
		{
			do: "next",
			expect: {
				step: "experience",
				statuses: { personal: "completed" },
				fixture: { savedStep: "experience" },
			},
		},
	],
};

const reloadFlushesTyping: JobApplicationWalkthrough = {
	id: "reload-flushes-typing",
	title: "A reload inside the debounce window does not lose what was typed",
	// An hour: no timer fires during the walkthrough, so what is stored after
	// typing was written by the unmount and by nothing else.
	options: { debounceMs: 3_600_000 },
	steps: [
		{
			do: "fill",
			data: { fullName: "Ada Lovelace" },
			expect: { step: "personal", fixture: { savedStep: null, localKeys: [] } },
		},
		{
			do: "remount",
			expect: {
				step: "personal",
				data: { fullName: "Ada Lovelace", email: "" },
				fixture: { restore: "restored", savedStep: "personal" },
			},
		},
		{ do: "fill", data: { email: "ada@example.com" } },
		{
			// A step change does not wait for the debounce.
			do: "next",
			expect: {
				step: "experience",
				fixture: {
					savedStep: "experience",
					savedData: { ...initialJobApplicationData, ...personal },
				},
			},
		},
		{
			do: "fill",
			data: { currentTitle: "Analyst" },
			expect: {
				fixture: { savedData: { ...initialJobApplicationData, ...personal } },
			},
		},
		{
			do: "remount",
			expect: {
				step: "experience",
				data: { ...personal, currentTitle: "Analyst" },
				fixture: {
					restore: "restored",
					savedData: {
						...initialJobApplicationData,
						...personal,
						currentTitle: "Analyst",
					},
				},
				history: ["personal", "experience"],
			},
		},
	],
};

const sessionStorage: JobApplicationWalkthrough = {
	id: "session-storage",
	title: "The same draft in sessionStorage",
	options: { storage: "session", debounceMs: 0 },
	steps: [
		{
			expect: {
				step: "personal",
				fixture: { restore: "skipped:empty", localKeys: [], sessionKeys: [] },
			},
		},
		{
			do: "fill",
			data: { fullName: "Ada Lovelace" },
			expect: {
				fixture: {
					savedStep: "personal",
					localKeys: [],
					sessionKeys: [DRAFT_KEY],
				},
			},
		},
		{ do: "fill", data: { email: "ada@example.com" } },
		{ do: "next", expect: { step: "experience" } },
		{
			do: "remount",
			expect: {
				step: "experience",
				data: personal,
				statuses: { personal: "completed", experience: "active" },
				fixture: {
					restore: "restored",
					savedStep: "experience",
					localKeys: [],
				},
				history: ["personal", "experience"],
			},
		},
		{
			do: "reset",
			expect: {
				step: "personal",
				data: initialJobApplicationData,
				fixture: { savedStep: null, sessionKeys: [] },
			},
		},
	],
};

/** A record the plugin must not apply: the wizard starts clean and works. */
const refusedDraft = (
	outcome: string,
	stored: string[],
): JobApplicationWalkthrough["steps"] => [
	{
		expect: {
			step: "personal",
			completed: false,
			progress: 0,
			data: initialJobApplicationData,
			statuses: { personal: "active", education: "pristine" },
			// Nothing of it reaches the wizard's own error channel.
			banner: null,
			errors: [],
			fixture: { restore: outcome, savedStep: null, localKeys: stored },
			history: ["personal"],
		},
	},
	{ do: "fill", data: personal },
	{
		do: "next",
		expect: {
			step: "experience",
			fixture: {
				savedStep: "experience",
				savedVersion: 2,
				localKeys: [DRAFT_KEY],
			},
		},
	},
	{
		do: "remount",
		expect: {
			step: "experience",
			data: personal,
			fixture: { restore: "restored" },
		},
	},
];

const expiredDraft: JobApplicationWalkthrough = {
	id: "expired-draft",
	title: "A draft older than maxAgeMs is discarded and cleared",
	options: { seed: "expired" },
	steps: refusedDraft("skipped:expired", []),
};

const olderVersionDraft: JobApplicationWalkthrough = {
	id: "older-version-draft",
	title: "A draft of another version is discarded and cleared",
	options: { seed: "older-version" },
	steps: refusedDraft("skipped:version-mismatch", []),
};

const completedDraft: JobApplicationWalkthrough = {
	id: "completed-draft",
	title: "A finished application left in the storage is not brought back",
	options: { seed: "completed" },
	steps: refusedDraft("skipped:completed", []),
};

const unknownStepDraft: JobApplicationWalkthrough = {
	id: "unknown-step-draft",
	title: "A draft that stands on a step this release does not have",
	options: { seed: "unknown-step" },
	steps: refusedDraft(
		'failed:Serialized current step "references" does not exist',
		[],
	),
};

const foreignData: JobApplicationWalkthrough = {
	id: "foreign-data",
	title: "Something else under the wizard's key is not a draft",
	options: { seed: "foreign-data" },
	steps: refusedDraft(
		"failed:Persisted wizard snapshot envelope is malformed",
		[],
	),
};

const corruptDraft: JobApplicationWalkthrough = {
	id: "corrupt-draft",
	title: "A record that is not JSON is reported and cleared",
	options: { seed: "not-json" },
	steps: (() => {
		const [first, ...rest] = refusedDraft(
			`failed:Stored wizard snapshot at "${DRAFT_KEY}" is not valid JSON`,
			[],
		);
		return [{ ...first, knownIssue: corruptRecordKept }, ...rest];
	})(),
};

const ignoredDraft: JobApplicationWalkthrough = {
	id: "ignored-draft",
	title: "restoreOnInit: false leaves the stored draft alone until a change",
	options: { ignoreDraft: true, debounceMs: 0 },
	steps: [
		{ expect: { step: "personal", fixture: { restore: "skipped:disabled" } } },
		{ do: "fill", data: personal },
		{
			do: "next",
			expect: { step: "experience", fixture: { savedStep: "experience" } },
		},
		{
			do: "remount",
			expect: {
				step: "personal",
				data: initialJobApplicationData,
				statuses: { personal: "active", experience: "pristine" },
				// Not applied and not touched: building the wizard never saves.
				fixture: {
					restore: "skipped:disabled",
					savedStep: "experience",
					savedData: { ...initialJobApplicationData, ...personal },
				},
				history: ["personal"],
			},
		},
		{
			// The first change of the new wizard overwrites it.
			do: "fill",
			data: { fullName: "Grace Hopper" },
			expect: {
				fixture: {
					savedStep: "personal",
					savedData: { ...initialJobApplicationData, fullName: "Grace Hopper" },
				},
			},
		},
	],
};

const resetAndCancel: JobApplicationWalkthrough = {
	id: "reset-and-cancel-clear-the-draft",
	title: "Reset and Cancel remove the stored draft",
	options: { debounceMs: 0 },
	steps: [
		{ do: "fill", data: personal },
		{
			do: "next",
			expect: { step: "experience", fixture: { localKeys: [DRAFT_KEY] } },
		},
		{ do: "fill", data: { currentTitle: "Analyst" } },
		{
			do: "reset",
			expect: {
				step: "personal",
				data: initialJobApplicationData,
				fixture: { savedStep: null, localKeys: [] },
				events: ["reset", "enter:personal"],
			},
		},
		{
			do: "remount",
			expect: {
				step: "personal",
				data: initialJobApplicationData,
				fixture: { restore: "skipped:empty", localKeys: [] },
			},
		},
		{ do: "fill", data: personal },
		{ do: "next" },
		{ do: "fill", data: experience },
		{
			do: "next",
			expect: { step: "education", fixture: { savedStep: "education" } },
		},
		{
			do: "cancel",
			expect: {
				step: "personal",
				data: initialJobApplicationData,
				progress: 0,
				fixture: { savedStep: null, localKeys: [] },
			},
		},
		{
			// After a cancel the next keystroke starts a new draft.
			do: "fill",
			data: { fullName: "Grace Hopper" },
			expect: {
				fixture: {
					savedStep: "personal",
					savedData: { ...initialJobApplicationData, fullName: "Grace Hopper" },
				},
			},
		},
		{
			do: "remount",
			expect: {
				step: "personal",
				data: { fullName: "Grace Hopper" },
				fixture: { restore: "restored" },
			},
		},
	],
};

/** From the first step to the review step, everything valid. */
const toReview: JobApplicationWalkthrough["steps"] = [
	{ do: "fill", data: personal },
	{ do: "next" },
	{ do: "fill", data: experience },
	{ do: "next" },
	{ do: "fill", data: { degree: "none" } },
	{ do: "next" },
	{ do: "fill", data: { primarySkill: "backend" } },
	{ do: "next" },
	{ do: "fill", data: { resumeUrl } },
	{ do: "next", expect: { step: "review", isLastStep: true } },
];

const sent: JobApplicationData = {
	...initialJobApplicationData,
	...personal,
	...experience,
	degree: "none",
	primarySkill: "backend",
	resumeUrl,
	confirmAccuracy: true,
};

const keptAfterCompletion: JobApplicationWalkthrough = {
	id: "kept-after-completion",
	title: "clearOnComplete: false keeps a finished application across a reload",
	options: { keepCompleted: true },
	steps: [
		...toReview,
		{ do: "fill", data: { confirmAccuracy: true } },
		{
			do: "next",
			expect: {
				completed: true,
				progress: 100,
				fixture: {
					submitted: [sent],
					savedStep: "review",
					savedCompleted: true,
					savedData: sent,
				},
			},
		},
		{
			do: "remount",
			expect: {
				step: "review",
				completed: true,
				progress: 100,
				data: sent,
				statuses: { personal: "completed", review: "completed" },
				errors: [],
				banner: null,
				// Restored, not sent again.
				fixture: { restore: "restored", submitted: [sent] },
				history: [
					"personal",
					"experience",
					"education",
					"skills",
					"documents",
					"review",
				],
			},
		},
		{
			// A finished wizard does not move, and says so.
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: true,
				banner: "Wizard is already completed",
				fixture: { submitted: [sent] },
			},
		},
		{
			do: "goTo",
			step: "personal",
			refused: true,
			expect: {
				step: "review",
				completed: true,
				banner: "Wizard is already completed",
			},
		},
		{
			do: "previous",
			refused: true,
			expect: { step: "review", completed: true },
			knownIssue: backOnCompletedWizard,
		},
		{
			// Reset is the way out, and it removes the kept record.
			do: "reset",
			expect: {
				step: "personal",
				completed: false,
				progress: 0,
				data: initialJobApplicationData,
				fixture: { savedStep: null, localKeys: [], submitted: [sent] },
			},
		},
		{
			do: "remount",
			expect: {
				step: "personal",
				completed: false,
				fixture: { restore: "skipped:empty" },
			},
		},
	],
};

/** Far longer than the storage of `quota-exceeded` has room for. */
const longLetter = "I have compiled tables of Bernoulli numbers. ".repeat(40);
const shortLetter = "I would like to work on your engine.";

const quotaExceeded: JobApplicationWalkthrough = {
	id: "quota-exceeded",
	title: "A storage that is full: the wizard goes on, the draft falls behind",
	options: { quotaChars: 1200, debounceMs: 0 },
	steps: [
		{ do: "fill", data: personal },
		{ do: "next" },
		{ do: "fill", data: experience },
		{ do: "next" },
		{ do: "fill", data: { degree: "none" } },
		{ do: "next" },
		{ do: "fill", data: { primarySkill: "backend" } },
		{ do: "next" },
		{
			do: "fill",
			data: { resumeUrl },
			expect: {
				step: "documents",
				fixture: { savedStep: "documents", lastSaveError: null },
			},
		},
		{
			do: "fill",
			data: { coverLetter: longLetter },
			expect: {
				step: "documents",
				data: { coverLetter: longLetter },
				// A failed save is the plugin's business, not the wizard's.
				banner: null,
				errors: [],
				fixture: {
					lastSaveError: QUOTA_ERROR,
					// The storage refused the write as a whole.
					savedData: { ...sent, confirmAccuracy: false },
				},
			},
		},
		{
			// The plugin never holds a navigation back.
			do: "next",
			expect: {
				step: "review",
				banner: null,
				fixture: { lastSaveError: QUOTA_ERROR, savedStep: "documents" },
			},
		},
		{
			// What comes back is the last draft that fitted.
			do: "remount",
			expect: {
				step: "documents",
				data: { resumeUrl, coverLetter: "" },
				statuses: { skills: "completed", documents: "active" },
				fixture: { restore: "restored" },
			},
		},
		{
			do: "fill",
			data: { coverLetter: shortLetter },
			expect: {
				fixture: {
					savedData: {
						...sent,
						coverLetter: shortLetter,
						confirmAccuracy: false,
					},
				},
			},
		},
		{
			do: "next",
			expect: { step: "review", fixture: { savedStep: "review" } },
		},
	],
};

const storageBlocked: JobApplicationWalkthrough = {
	id: "storage-blocked",
	title: "A storage that throws on every access: a wizard without a draft",
	options: { storageBlocked: true, debounceMs: 0 },
	steps: [
		{
			expect: {
				step: "personal",
				banner: null,
				// The adapter reads a storage that throws as an empty one.
				fixture: { restore: "skipped:empty", lastSaveError: null },
			},
		},
		{
			do: "fill",
			data: { fullName: "Ada Lovelace" },
			expect: {
				banner: null,
				fixture: { lastSaveError: BLOCKED_ERROR, localKeys: [] },
			},
		},
		{ do: "fill", data: { email: "ada@example.com" } },
		{
			do: "next",
			expect: {
				step: "experience",
				banner: null,
				statuses: { personal: "completed" },
				fixture: { savedStep: null },
			},
		},
		{
			// Clearing a storage that throws is not an error either.
			do: "reset",
			expect: {
				step: "personal",
				banner: null,
				data: initialJobApplicationData,
			},
		},
		{
			do: "remount",
			expect: {
				step: "personal",
				data: initialJobApplicationData,
				fixture: { restore: "skipped:empty" },
			},
		},
	],
};

const reloadDuringSubmit: JobApplicationWalkthrough = {
	id: "reload-during-submit",
	title:
		"A reload while the application is being sent: it arrives, the draft stays",
	options: { hold: ["submit"] },
	steps: [
		...toReview,
		{ do: "fill", data: { confirmAccuracy: true } },
		{
			do: "next",
			pending: "sending",
			expect: {
				step: "review",
				completed: false,
				busy: ["sending", "onComplete"],
				fixture: { waiting: ["submit"], submitted: [] },
				isBusy: true,
				loading: { isSubmitting: true },
			},
		},
		{
			// The request is on its way and the page is gone: what submit()
			// would have resolved is never known.
			do: "remount",
			abandons: ["sending"],
			expect: {
				step: "review",
				completed: false,
				// The tick was typed inside the debounce window: saved on unmount.
				data: sent,
				fixture: {
					restore: "restored",
					savedStep: "review",
					submitted: [],
					waiting: ["submit"],
				},
			},
		},
		{
			// The service answers a page that no longer exists. Nothing tells the
			// new one, and nothing clears the draft.
			do: "release",
			gate: "submit",
			expect: {
				step: "review",
				completed: false,
				fixture: {
					submitted: [sent],
					savedStep: "review",
					savedCompleted: false,
				},
			},
		},
		{
			// So the user sends it again: making the request idempotent is the
			// application's job.
			do: "next",
			expect: {
				completed: true,
				fixture: { submitted: [sent, sent], savedStep: null, localKeys: [] },
			},
		},
	],
};

const validationFailures: JobApplicationWalkthrough = {
	id: "validation-failures",
	title: "Every step refuses invalid data and names the fields",
	steps: [
		{ do: "fill", data: { fullName: "Ada Lovelace", email: "ada@" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "personal",
				errors: { email: "Enter a valid email address" },
				statuses: { personal: "error" },
				banner: null,
			},
		},
		{ do: "fill", data: { email: "ada@example.com" } },
		{ do: "next", expect: { step: "experience", errors: [] } },
		{ do: "fill", data: { yearsOfExperience: -1 } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					currentTitle: "Enter your current job title",
					yearsOfExperience: "Enter your years of experience",
				},
			},
		},
		{ do: "fill", data: experience },
		{ do: "next", expect: { step: "education" } },
		{
			do: "next",
			refused: true,
			expect: { errors: { degree: "Choose your highest degree" } },
		},
		{ do: "fill", data: { degree: "bachelor" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "education",
				errors: { school: "Enter the school you graduated from" },
			},
		},
		{
			// Without a degree there is no school to name.
			do: "fill",
			data: { degree: "none" },
			expect: { visibleFields: ["degree"] },
		},
		{ do: "next", expect: { step: "skills", errors: [] } },
		{
			do: "next",
			refused: true,
			expect: { errors: { primarySkill: "Choose your strongest area" } },
		},
		{ do: "fill", data: { primarySkill: "design" } },
		{ do: "next", expect: { step: "documents" } },
		{
			do: "next",
			refused: true,
			expect: { errors: { resumeUrl: "Add a link to your résumé" } },
		},
		{ do: "fill", data: { resumeUrl: "http://example.com/cv.pdf" } },
		{
			do: "next",
			refused: true,
			expect: { errors: { resumeUrl: "The link must start with https://" } },
		},
		{ do: "fill", data: { resumeUrl } },
		{ do: "next", expect: { step: "review" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "review",
				completed: false,
				errors: { confirmAccuracy: "Confirm that the information is accurate" },
				fixture: { submitted: [] },
			},
		},
		{ do: "fill", data: { confirmAccuracy: true } },
		{ do: "next", expect: { completed: true, errors: [], progress: 100 } },
	],
};

export const jobApplicationWalkthroughs: JobApplicationWalkthrough[] = [
	happyPath,
	reloadMidFlow,
	reloadKeepsErrorStatus,
	reloadFlushesTyping,
	sessionStorage,
	expiredDraft,
	olderVersionDraft,
	completedDraft,
	unknownStepDraft,
	foreignData,
	corruptDraft,
	ignoredDraft,
	resetAndCancel,
	keptAfterCompletion,
	quotaExceeded,
	storageBlocked,
	reloadDuringSubmit,
	validationFailures,
];
