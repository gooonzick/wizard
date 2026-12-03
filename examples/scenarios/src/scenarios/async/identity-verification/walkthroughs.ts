import type { KnownIssue, Walkthrough, WalkthroughStep } from "../../../types";
import {
	initialVerificationData,
	type VerificationData,
	type VerificationOptions,
} from "./types";
import {
	DocumentRejectedError,
	ServiceUnavailableError,
	SessionExpiredError,
	UnverifiedDataError,
} from "./verification-service";

type VerificationWalkthrough = Walkthrough<
	VerificationData,
	VerificationOptions
>;
type VerificationStep = WalkthroughStep<VerificationData>;

const UNAVAILABLE = new ServiceUnavailableError().message;
const REJECTED = new DocumentRejectedError().message;
const EXPIRED = new SessionExpiredError().message;
const PERSON_UNVERIFIED = new UnverifiedDataError("personal").message;

const person: Partial<VerificationData> = {
	firstName: "Ada",
	lastName: "Lovelace",
	dateOfBirth: "1990-12-10",
};
const documentKind: Partial<VerificationData> = {
	documentType: "passport",
	issuingCountry: "GB",
};
const documentDetails: Partial<VerificationData> = {
	documentNumber: "P12345678",
	expiryDate: "2031-05-31",
};
const proof: Partial<VerificationData> = { selfieTaken: true, consent: true };

// The reference of the first applicant's file the service opens in a run:
// what the check of the personal details answers with, and what `onSubmit`
// returns as a patch of the wizard data.
const FIRST_APPLICANT = "applicant-1";
const SECOND_APPLICANT = "applicant-2";

const application: VerificationData = {
	...initialVerificationData,
	...person,
	...documentKind,
	...documentDetails,
	...proof,
	applicantId: FIRST_APPLICANT,
};

// FINDING-3. A move whose data changed while it was being decided is
// dropped: `WizardMachine` resolves, and a binding promises `false` for a
// move that was not made. The bindings resolve `true`.
const droppedReportedAsMoved: KnownIssue = {
	finding:
		"FINDING-3: a binding's navigation resolves true after the move was dropped",
	environments: ["dom"],
	observed: { result: "ok" },
};

// What the service remembers of a step it has checked.
const PERSON_CHECKED = "Ada Lovelace, born 1990-12-10";
const KIND_CHECKED = "passport issued in GB";
const DETAILS_CHECKED = "P12345678, valid until 2031-05-31";
const PROOF_CHECKED = "selfie with consent";
const ALL_CHECKED = {
	personal: PERSON_CHECKED,
	"document-type": KIND_CHECKED,
	"document-details": DETAILS_CHECKED,
	selfie: PROOF_CHECKED,
};

/** To the document step, the personal details checked. */
const untilDocumentType: VerificationStep[] = [
	{ do: "fill", data: person },
	{ do: "next" },
];
/** To the details step, document number and expiry date typed. */
const untilDetailsAreTyped: VerificationStep[] = [
	...untilDocumentType,
	{ do: "fill", data: documentKind },
	{ do: "next" },
	{ do: "fill", data: documentDetails },
];
/** To the last step, both boxes ticked. */
const untilProofIsGiven: VerificationStep[] = [
	...untilDetailsAreTyped,
	{ do: "next" },
	{ do: "fill", data: proof },
];

const verified: VerificationWalkthrough = {
	id: "verified",
	title: "Every step is checked, then the application is filed",
	steps: [
		{
			expect: {
				step: "personal",
				completed: false,
				isLastStep: false,
				progress: 0,
				statuses: {
					personal: "active",
					"document-type": "pristine",
					"document-details": "pristine",
					selfie: "pristine",
				},
				data: { applicantId: "" },
				fixture: {
					checks: [],
					verified: {},
					applicants: [],
					applications: [],
				},
				navigation: {
					canGoNext: true,
					canGoPrevious: false,
					isFirstStep: true,
				},
			},
		},
		{ do: "fill", data: person },
		{
			do: "next",
			expect: {
				step: "document-type",
				banner: null,
				progress: 25,
				statuses: { personal: "completed", "document-type": "active" },
				// What the check answered with is in the data on the next step:
				// `onSubmit` returned it as a patch.
				data: { applicantId: FIRST_APPLICANT },
				fixture: {
					checks: ["personal"],
					verified: { personal: PERSON_CHECKED },
					applicants: [FIRST_APPLICANT],
				},
				// Validated, submitted, left: in this order.
				events: ["submit:personal", "leave:personal", "enter:document-type"],
			},
		},
		{ do: "fill", data: documentKind },
		{
			do: "next",
			expect: {
				step: "document-details",
				progress: 50,
				fixture: { checks: ["personal", "document-type"] },
			},
		},
		{ do: "fill", data: documentDetails },
		{
			do: "next",
			expect: {
				step: "selfie",
				progress: 75,
				isLastStep: true,
				navigation: { canGoNext: false, isLastStep: true },
			},
		},
		{ do: "fill", data: proof },
		{
			do: "next",
			expect: {
				step: "selfie",
				completed: true,
				banner: null,
				progress: 100,
				statuses: {
					personal: "completed",
					"document-type": "completed",
					"document-details": "completed",
					selfie: "completed",
				},
				fixture: {
					checks: ["personal", "document-type", "document-details", "selfie"],
					verified: ALL_CHECKED,
					applications: [application],
				},
				// The last step is submitted like the others, then the wizard
				// completes.
				events: ["submit:selfie", "complete"],
			},
		},
	],
};

const invalidDataIsNotSent: VerificationWalkthrough = {
	id: "invalid-data-is-not-sent",
	title: "A step that does not validate is not sent to the service",
	steps: [
		{
			// Validating is not submitting: neither button asks the service.
			do: "validateAll",
			expect: {
				step: "personal",
				summary: {
					valid: false,
					invalidStepIds: [
						"personal",
						"document-type",
						"document-details",
						"selfie",
					],
					firstInvalidStepId: "personal",
				},
				errors: [],
				fixture: { checks: [] },
			},
		},
		{
			do: "validate",
			expect: {
				step: "personal",
				isValid: false,
				errors: ["firstName", "lastName", "dateOfBirth"],
				// validate() shows the errors and marks nothing.
				statuses: { personal: "active" },
				fixture: { checks: [] },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "personal",
				errors: {
					firstName: "Enter your first name",
					lastName: "Enter your last name",
					dateOfBirth: "Enter your date of birth",
				},
				isValid: false,
				statuses: { personal: "error" },
				banner: null,
				fixture: { checks: [] },
				events: ["error:WizardValidationError"],
			},
		},
		{ do: "fill", data: person },
		{ do: "next", expect: { step: "document-type", errors: [] } },
		{ do: "fill", data: { documentType: "id-card" } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: { issuingCountry: "Choose the country that issued it" },
				fixture: { checks: ["personal"] },
			},
		},
		{ do: "fill", data: { issuingCountry: "DE" } },
		{ do: "next", expect: { step: "document-details" } },
		{ do: "fill", data: { documentNumber: "l-22" } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "document-details",
				errors: {
					documentNumber:
						"Enter the 9 letters and digits of the document number",
					expiryDate: "Enter the date the document expires",
				},
				statuses: { "document-details": "error" },
				fixture: { checks: ["personal", "document-type"] },
			},
		},
		{
			do: "fill",
			data: { documentNumber: "L22AB4567", expiryDate: "2030-01-31" },
		},
		{ do: "next", expect: { step: "selfie", errors: [] } },
		{ do: "fill", data: { selfieTaken: true } },
		{
			do: "next",
			refused: true,
			expect: {
				step: "selfie",
				completed: false,
				errors: { consent: "We need your consent to verify your identity" },
				statuses: { selfie: "error" },
				fixture: {
					checks: ["personal", "document-type", "document-details"],
					applications: [],
				},
			},
		},
	],
};

const outageOnAMiddleStep: VerificationWalkthrough = {
	id: "outage-on-a-middle-step",
	title:
		"The service fails twice on the details step; the third click gets through",
	options: { outages: { "document-details": 2 } },
	steps: [
		...untilDetailsAreTyped,
		{
			do: "next",
			refused: true,
			expect: {
				// The wizard stays, with everything the visitor typed.
				step: "document-details",
				completed: false,
				banner: UNAVAILABLE,
				data: documentDetails,
				// Not a validation failure: nothing is marked as an error.
				errors: [],
				isValid: true,
				statuses: {
					"document-type": "completed",
					"document-details": "active",
					selfie: "pristine",
				},
				progress: 50,
				fixture: {
					checks: ["personal", "document-type", "document-details"],
					verified: { personal: PERSON_CHECKED, "document-type": KIND_CHECKED },
				},
				// No "submit:document-details": the step was not submitted.
				events: ["error:ServiceUnavailableError"],
				isBusy: false,
				loading: { isNavigating: false, isSubmitting: false },
				navigation: { canGoNext: true, canGoPrevious: true },
			},
		},
		{
			// A failed submit does not lock the step: Back works, and the
			// message goes away with the next action.
			do: "previous",
			expect: {
				step: "document-type",
				banner: null,
				statuses: {
					"document-type": "completed",
					"document-details": "visited",
				},
				events: ["leave:document-details", "enter:document-type"],
			},
		},
		{
			// Forward again: the document step is submitted again, so its
			// onSubmit has to bear being repeated.
			do: "next",
			expect: {
				step: "document-details",
				data: documentDetails,
				statuses: { "document-details": "active" },
				fixture: {
					checks: [
						"personal",
						"document-type",
						"document-details",
						"document-type",
					],
				},
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "document-details",
				banner: UNAVAILABLE,
				events: ["error:ServiceUnavailableError"],
			},
		},
		{
			do: "next",
			expect: {
				step: "selfie",
				banner: null,
				statuses: { "document-details": "completed", selfie: "active" },
				progress: 75,
				fixture: {
					checks: [
						"personal",
						"document-type",
						"document-details",
						"document-type",
						"document-details",
						"document-details",
					],
					verified: {
						personal: PERSON_CHECKED,
						"document-type": KIND_CHECKED,
						"document-details": DETAILS_CHECKED,
					},
				},
				events: [
					"submit:document-details",
					"leave:document-details",
					"enter:selfie",
				],
			},
		},
	],
};

const outageOnTheLastStep: VerificationWalkthrough = {
	id: "outage-on-the-last-step",
	title:
		"The check of the last step fails: nothing is filed, the retry files once",
	options: { outages: { selfie: 1 }, hold: ["check:selfie"] },
	steps: [
		...untilProofIsGiven,
		{
			do: "next",
			pending: "finish",
			expect: {
				step: "selfie",
				completed: false,
				busy: ["finish", "onSubmit:selfie"],
				fixture: { waiting: ["check:selfie"], applications: [] },
				isBusy: true,
				// The last step is finished with submit(): this is the flag
				// that is on, and only here.
				loading: { isSubmitting: true, isNavigating: false },
			},
		},
		{ do: "release", gate: "check:selfie" },
		{
			do: "await",
			pending: "finish",
			refused: true,
			expect: {
				step: "selfie",
				completed: false,
				isLastStep: true,
				banner: UNAVAILABLE,
				errors: [],
				statuses: { selfie: "active" },
				progress: 75,
				// onComplete was not reached.
				fixture: {
					checks: ["personal", "document-type", "document-details", "selfie"],
					applications: [],
				},
				events: ["error:ServiceUnavailableError"],
				isBusy: false,
				loading: { isSubmitting: false },
			},
		},
		{
			// The last step can be left after the failure, like any other.
			do: "previous",
			expect: { step: "document-details", banner: null, isLastStep: false },
		},
		{ do: "next", expect: { step: "selfie", data: proof, isLastStep: true } },
		{
			do: "next",
			expect: {
				completed: true,
				banner: null,
				progress: 100,
				fixture: { applications: [application], verified: ALL_CHECKED },
				events: ["submit:selfie", "complete"],
			},
		},
	],
};

const applicationFailsOnce: VerificationWalkthrough = {
	id: "application-fails-once",
	title:
		"Filing fails after the last check passed; the retry checks again and files once",
	options: { outages: { submission: 1 }, hold: ["submit"] },
	steps: [
		...untilProofIsGiven,
		{
			do: "next",
			pending: "finish",
			expect: {
				step: "selfie",
				completed: false,
				busy: ["finish", "onComplete"],
				fixture: { verified: ALL_CHECKED, waiting: ["submit"] },
				// The step is submitted; the wizard is not complete yet.
				events: ["submit:selfie"],
				isBusy: true,
				loading: { isSubmitting: true },
			},
		},
		{ do: "release", gate: "submit" },
		{
			do: "await",
			pending: "finish",
			refused: true,
			expect: {
				step: "selfie",
				completed: false,
				banner: UNAVAILABLE,
				statuses: { selfie: "active" },
				progress: 75,
				fixture: { applications: [] },
				events: ["submit:selfie", "error:ServiceUnavailableError"],
				loading: { isSubmitting: false },
			},
		},
		{
			// The retry starts at the step again: its onSubmit runs a second
			// time before onComplete does.
			do: "next",
			expect: {
				completed: true,
				banner: null,
				progress: 100,
				fixture: {
					checks: [
						"personal",
						"document-type",
						"document-details",
						"selfie",
						"selfie",
					],
					applications: [application],
				},
				events: ["submit:selfie", "complete"],
			},
		},
		{
			// A finished wizard files nothing more.
			do: "next",
			refused: true,
			expect: {
				completed: true,
				banner: "Wizard is already completed",
				fixture: { applications: [application] },
				events: ["error:WizardNavigationError"],
			},
		},
	],
};

const lostDocument: VerificationWalkthrough = {
	id: "lost-document",
	title:
		"The service rejects a document: the same click fails again, another document passes",
	options: { lostDocuments: ["P00000000"] },
	steps: [
		...untilDocumentType,
		{ do: "fill", data: documentKind },
		{ do: "next", expect: { step: "document-details" } },
		{
			do: "fill",
			data: { documentNumber: "P00000000", expiryDate: "2031-05-31" },
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "document-details",
				banner: REJECTED,
				errors: [],
				statuses: { "document-details": "active" },
				events: ["error:DocumentRejectedError"],
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				banner: REJECTED,
				fixture: {
					checks: [
						"personal",
						"document-type",
						"document-details",
						"document-details",
					],
				},
			},
		},
		{
			// Typing does not clear the message: only the next action does.
			do: "fill",
			data: { documentNumber: "P12345678" },
			expect: { banner: REJECTED, data: { documentNumber: "P12345678" } },
		},
		{
			do: "next",
			expect: {
				step: "selfie",
				banner: null,
				fixture: {
					verified: {
						personal: PERSON_CHECKED,
						"document-type": KIND_CHECKED,
						"document-details": DETAILS_CHECKED,
					},
				},
			},
		},
	],
};

const doubleClickDuringACheck: VerificationWalkthrough = {
	id: "double-click-during-a-check",
	title:
		"While a check is on its way a second click is refused, and an edit drops the move",
	options: { hold: ["check:personal"] },
	steps: [
		{ do: "fill", data: person },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "personal",
				busy: ["go", "onSubmit:personal"],
				fixture: { checks: ["personal"], waiting: ["check:personal"] },
				isBusy: true,
				// An onSubmit that runs inside goNext() is a navigation to the
				// binding: isSubmitting stays off on every step but the last.
				loading: { isNavigating: true, isSubmitting: false },
			},
		},
		{
			do: "next",
			refused: true,
			expect: {
				step: "personal",
				banner: null,
				busy: ["go", "onSubmit:personal"],
				// The service was asked once.
				fixture: { checks: ["personal"] },
			},
		},
		{
			// Nothing stops the visitor from typing meanwhile.
			do: "fill",
			data: { firstName: "Augusta" },
			expect: {
				step: "personal",
				data: { firstName: "Augusta" },
				busy: ["go", "onSubmit:personal"],
			},
		},
		{ do: "release", gate: "check:personal" },
		{
			// The service has checked "Ada", and the step holds a name it has
			// not seen: the wizard does not move on with it. The check that was
			// made stays made (`onSubmit` had run, and the service has opened a
			// file), and nobody is told anything. The reference that check
			// answered with is NOT written: a patch of a move that is dropped
			// is dropped with it.
			do: "await",
			pending: "go",
			dropped: true,
			expect: {
				step: "personal",
				banner: null,
				errors: [],
				data: { firstName: "Augusta", applicantId: "" },
				statuses: { personal: "active", "document-type": "pristine" },
				fixture: {
					checks: ["personal"],
					verified: { personal: PERSON_CHECKED },
					applicants: [FIRST_APPLICANT],
				},
				history: ["personal"],
				events: [],
				isBusy: false,
				loading: { isNavigating: false },
			},
			knownIssue: droppedReportedAsMoved,
		},
		{
			// The second click has the step checked again, with the name it
			// holds now. That check gets a reference of its own, and this time
			// the wizard keeps it: a new reference on every attempt does not
			// keep the wizard on its step, because the patch is the move's own
			// write and not a change of the data it was decided on.
			do: "next",
			expect: {
				step: "document-type",
				banner: null,
				data: { firstName: "Augusta", applicantId: SECOND_APPLICANT },
				statuses: { personal: "completed" },
				fixture: {
					checks: ["personal", "personal"],
					verified: { personal: "Augusta Lovelace, born 1990-12-10" },
					applicants: [FIRST_APPLICANT, SECOND_APPLICANT],
				},
			},
		},
	],
};

const referenceFromTheFirstCheck: VerificationWalkthrough = {
	id: "reference-from-the-first-check",
	title:
		"The reference the first check answers with is in the wizard data on the next step",
	options: { hold: ["check:personal"] },
	steps: [
		{ do: "fill", data: person },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "personal",
				// The request is on its way: nothing has been written yet.
				data: { applicantId: "" },
				busy: ["go", "onSubmit:personal"],
				fixture: { applicants: [], waiting: ["check:personal"] },
			},
		},
		{ do: "release", gate: "check:personal" },
		{
			// The patch is applied before the wizard leaves the step, and the
			// move goes on with it: the step that follows starts with the
			// reference in its data. Nothing was validated a second time.
			do: "await",
			pending: "go",
			expect: {
				step: "document-type",
				banner: null,
				errors: [],
				isValid: true,
				data: { ...person, applicantId: FIRST_APPLICANT },
				statuses: { personal: "completed", "document-type": "active" },
				fixture: { checks: ["personal"], applicants: [FIRST_APPLICANT] },
				events: ["submit:personal", "leave:personal", "enter:document-type"],
				isBusy: false,
				loading: { isNavigating: false },
			},
		},
		{
			// Back does not submit, and the reference stays.
			do: "previous",
			expect: { step: "personal", data: { applicantId: FIRST_APPLICANT } },
		},
		{ do: "hold", gate: "check:personal" },
		{
			do: "next",
			pending: "again",
			expect: {
				step: "personal",
				data: { applicantId: FIRST_APPLICANT },
				busy: ["again", "onSubmit:personal"],
			},
		},
		{ do: "release", gate: "check:personal" },
		{
			// Next submits the step again: a new file, and its reference
			// replaces the first one.
			do: "await",
			pending: "again",
			expect: {
				step: "document-type",
				data: { applicantId: SECOND_APPLICANT },
				fixture: {
					checks: ["personal", "personal"],
					applicants: [FIRST_APPLICANT, SECOND_APPLICANT],
				},
			},
		},
		{ do: "fill", data: documentKind },
		{ do: "next", expect: { step: "document-details" } },
		{ do: "fill", data: documentDetails },
		{ do: "next", expect: { step: "selfie" } },
		{ do: "fill", data: proof },
		{
			// The application names the reference the wizard holds.
			do: "next",
			expect: {
				completed: true,
				banner: null,
				fixture: {
					applications: [{ ...application, applicantId: SECOND_APPLICANT }],
				},
			},
		},
	],
};

const outageOnTheFirstCheck: VerificationWalkthrough = {
	id: "outage-on-the-first-check",
	title: "A first check that fails writes no reference; the retry does",
	options: { outages: { personal: 1 } },
	steps: [
		{ do: "fill", data: person },
		{
			// onSubmit rejected: it returned nothing, and nothing is applied.
			do: "next",
			refused: true,
			expect: {
				step: "personal",
				banner: UNAVAILABLE,
				errors: [],
				data: { ...person, applicantId: "" },
				statuses: { personal: "active", "document-type": "pristine" },
				fixture: { checks: ["personal"], applicants: [], verified: {} },
				events: ["error:ServiceUnavailableError"],
			},
		},
		{
			do: "next",
			expect: {
				step: "document-type",
				banner: null,
				data: { applicantId: FIRST_APPLICANT },
				fixture: {
					checks: ["personal", "personal"],
					applicants: [FIRST_APPLICANT],
				},
			},
		},
	],
};

const editWhileTheApplicationIsFiled: VerificationWalkthrough = {
	id: "edit-while-the-application-is-filed",
	title:
		"An edit while the application is being filed does not take the completion back",
	options: { hold: ["submit"] },
	steps: [
		...untilProofIsGiven,
		{
			do: "next",
			pending: "finish",
			expect: {
				step: "selfie",
				completed: false,
				busy: ["finish", "onComplete"],
				fixture: { waiting: ["submit"], applications: [] },
				isBusy: true,
				loading: { isSubmitting: true },
			},
		},
		{
			// The application is with the service. The visitor unticks a box:
			// nothing stops them.
			do: "fill",
			data: { consent: false },
			expect: {
				step: "selfie",
				completed: false,
				data: { consent: false },
				busy: ["finish", "onComplete"],
			},
		},
		{ do: "release", gate: "submit" },
		{
			// The handler was called with what was validated, and it has
			// answered: the wizard is completed. Dropping the submit here would
			// leave an application filed and a wizard that files it again on
			// the next click. What was filed is what was validated; the edit
			// stays in the wizard's data, which is the application's to write.
			do: "await",
			pending: "finish",
			expect: {
				step: "selfie",
				completed: true,
				banner: null,
				progress: 100,
				statuses: { selfie: "completed" },
				data: { consent: false },
				fixture: { applications: [application] },
				events: ["complete"],
				isBusy: false,
				loading: { isSubmitting: false },
			},
		},
		{
			// A finished wizard files nothing more.
			do: "next",
			refused: true,
			expect: {
				completed: true,
				banner: "Wizard is already completed",
				fixture: { applications: [application] },
			},
		},
	],
};

const reloadDuringACheck: VerificationWalkthrough = {
	id: "reload-during-a-check",
	title: "The page is reloaded while a check is on its way",
	options: { hold: ["check:personal"] },
	steps: [
		{ do: "fill", data: person },
		{
			do: "next",
			pending: "go",
			expect: {
				step: "personal",
				busy: ["go", "onSubmit:personal"],
				fixture: { checks: ["personal"], waiting: ["check:personal"] },
			},
		},
		{
			// A new wizard. The request of the old page is still with the
			// service, and nobody will hear what it answered.
			do: "remount",
			abandons: ["go"],
			expect: {
				step: "personal",
				data: initialVerificationData,
				banner: null,
				fixture: {
					checks: ["personal"],
					verified: {},
					waiting: ["check:personal"],
				},
			},
		},
		{
			// It is answered for a page that no longer exists. The wizard on
			// screen does not move and shows nothing.
			do: "release",
			gate: "check:personal",
			expect: {
				step: "personal",
				banner: null,
				data: initialVerificationData,
				statuses: { personal: "active", "document-type": "pristine" },
				fixture: { verified: { personal: PERSON_CHECKED }, waiting: [] },
			},
		},
		{ do: "fill", data: person },
		{
			do: "next",
			expect: {
				step: "document-type",
				banner: null,
				fixture: { checks: ["personal", "personal"] },
			},
		},
	],
};

const stepListSkipsTheChecks: VerificationWalkthrough = {
	id: "step-list-skips-the-checks",
	title:
		"Jumping through the step list submits nothing, and the service notices",
	steps: [
		{ do: "fill", data: person },
		{
			// goTo validates the step it leaves and does not submit it.
			do: "goTo",
			step: "document-type",
			expect: {
				step: "document-type",
				banner: null,
				statuses: { personal: "visited", "document-type": "active" },
				progress: 0,
				fixture: { checks: [] },
				events: ["leave:personal", "enter:document-type"],
			},
		},
		{ do: "fill", data: documentKind },
		{
			// Over the details step, which is empty and has no guard.
			do: "goTo",
			step: "selfie",
			expect: {
				step: "selfie",
				isLastStep: true,
				statuses: {
					"document-type": "visited",
					"document-details": "pristine",
					selfie: "active",
				},
				fixture: { checks: [] },
				history: ["personal", "document-type", "selfie"],
			},
		},
		{ do: "fill", data: proof },
		{
			// The last step is checked, and then the application is refused:
			// onComplete rejects, the wizard is not completed.
			do: "next",
			refused: true,
			expect: {
				step: "selfie",
				completed: false,
				banner: PERSON_UNVERIFIED,
				statuses: { selfie: "active" },
				fixture: { checks: ["selfie"], applications: [] },
				events: ["submit:selfie", "error:UnverifiedDataError"],
			},
		},
		{
			// Back follows the path that was taken: not to the details step.
			do: "previous",
			expect: { step: "document-type", banner: null },
		},
		{ do: "previous", expect: { step: "personal" } },
		// The way forward with Next submits every step.
		{ do: "next", expect: { step: "document-type" } },
		{ do: "next", expect: { step: "document-details" } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: ["documentNumber", "expiryDate"],
				fixture: { checks: ["selfie", "personal", "document-type"] },
			},
		},
		{ do: "fill", data: documentDetails },
		{ do: "next", expect: { step: "selfie", data: proof } },
		{
			do: "next",
			expect: {
				completed: true,
				banner: null,
				progress: 100,
				statuses: {
					personal: "completed",
					"document-type": "completed",
					"document-details": "completed",
					selfie: "completed",
				},
				fixture: {
					checks: [
						"selfie",
						"personal",
						"document-type",
						"document-details",
						"selfie",
					],
					applications: [application],
				},
			},
		},
	],
};

const sessionExpires: VerificationWalkthrough = {
	id: "session-expires",
	title:
		"The session ends: the wizard refuses everything, silently, until the page is reloaded",
	options: { sessionEndsAtCheck: 2 },
	steps: [
		...untilDocumentType,
		{ do: "fill", data: documentKind },
		{
			// The check that finds the session over says so.
			do: "next",
			refused: true,
			expect: {
				step: "document-type",
				banner: EXPIRED,
				statuses: { "document-type": "active" },
				fixture: { checks: ["personal", "document-type"] },
				events: ["error:SessionExpiredError"],
			},
		},
		{
			// From here on the signal of the context is aborted. The wizard
			// refuses, asks no hook and reports nothing: no error, no banner.
			do: "next",
			refused: true,
			expect: {
				step: "document-type",
				banner: null,
				fixture: { checks: ["personal", "document-type"] },
				events: [],
				isBusy: false,
				loading: { isNavigating: false, isSubmitting: false },
			},
		},
		{
			do: "previous",
			refused: true,
			expect: { step: "document-type", banner: null, events: [] },
		},
		{
			do: "goTo",
			step: "personal",
			options: { skipValidation: true },
			refused: true,
			expect: { step: "document-type", banner: null, events: [] },
		},
		{
			do: "validate",
			refused: true,
			expect: {
				step: "document-type",
				banner: null,
				isValid: true,
				errors: [],
				loading: { isValidating: false },
			},
		},
		{
			// "Validate all" is refused in the same way, and leaves no summary.
			do: "validateAll",
			refused: true,
			expect: {
				step: "document-type",
				banner: null,
				summary: null,
				loading: { isValidating: false },
			},
		},
		{
			// The form itself is alive.
			do: "fill",
			data: { issuingCountry: "DE" },
			expect: { data: { issuingCountry: "DE" } },
		},
		{
			// So is reset(). It does not bring the wizard back to life: the
			// context, and the signal in it, are those the wizard was built with.
			do: "reset",
			expect: {
				step: "personal",
				data: initialVerificationData,
				banner: null,
				statuses: { personal: "active", "document-type": "pristine" },
				events: ["reset", "enter:personal"],
			},
		},
		{ do: "fill", data: person },
		{
			do: "next",
			refused: true,
			expect: {
				step: "personal",
				banner: null,
				fixture: { checks: ["personal", "document-type"] },
			},
		},
		{
			// A reload builds a new wizard with a new session.
			do: "remount",
			expect: {
				step: "personal",
				data: initialVerificationData,
				banner: null,
			},
		},
		{ do: "fill", data: person },
		{
			do: "next",
			expect: {
				step: "document-type",
				banner: null,
				fixture: { checks: ["personal", "document-type", "personal"] },
			},
		},
	],
};

export const verificationWalkthroughs: VerificationWalkthrough[] = [
	verified,
	invalidDataIsNotSent,
	outageOnAMiddleStep,
	outageOnTheLastStep,
	applicationFailsOnce,
	lostDocument,
	doubleClickDuringACheck,
	referenceFromTheFirstCheck,
	outageOnTheFirstCheck,
	editWhileTheApplicationIsFiled,
	reloadDuringACheck,
	stepListSkipsTheChecks,
	sessionExpires,
];
