import type { Walkthrough } from "../../../types";
import { draftData, LOAD_ERROR, SAVE_ERROR } from "./draft-api";
import {
	initialListingData,
	type ListingData,
	type ServerDraftOptions,
} from "./types";

type ServerDraftWalkthrough = Walkthrough<ListingData, ServerDraftOptions>;

// The draft endpoint is not code of the definition, so the harness cannot
// see it working: a wizard whose draft is still on its way counts as idle.
// Every step that depends on the server therefore says what the server must
// have received or stored, with `expect.fixture`, and is polled until it has.

const basics = {
	title: "Sunny flat by the park",
	propertyType: "flat",
} satisfies Partial<ListingData>;
const details = {
	bedrooms: 2,
	monthlyRent: 1450,
} satisfies Partial<ListingData>;
const availability = {
	availableFrom: "2027-02-01",
	contactEmail: "ada@example.com",
} satisfies Partial<ListingData>;

const listing: ListingData = {
	...basics,
	...details,
	description: "Two bright rooms.\nFive minutes to the park.",
	...availability,
	acceptTerms: true,
};

const happyPath: ServerDraftWalkthrough = {
	id: "happy-path",
	title: "Every step change reaches the server; publishing deletes the draft",
	steps: [
		{
			expect: {
				step: "basics",
				completed: false,
				progress: 0,
				banner: null,
				data: initialListingData,
				// The server had nothing, and building the wizard sends nothing.
				fixture: { restore: "skipped:empty", serverStep: null, received: [] },
			},
		},
		{ do: "fill", data: basics },
		{
			do: "next",
			expect: {
				step: "details",
				progress: 25,
				fixture: { serverStep: "details", serverTitle: basics.title },
			},
		},
		{
			do: "fill",
			data: {
				...details,
				description: "Two bright rooms.\nFive minutes to the park.",
			},
		},
		{
			do: "next",
			expect: {
				step: "availability",
				progress: 50,
				fixture: { serverStep: "availability" },
			},
		},
		{ do: "fill", data: availability },
		{
			do: "next",
			expect: {
				step: "publish",
				progress: 75,
				isLastStep: true,
				fixture: {
					serverStep: "publish",
					serverData: { ...listing, acceptTerms: false },
					published: [],
				},
			},
		},
		{ do: "fill", data: { acceptTerms: true } },
		{
			do: "next",
			expect: {
				step: "publish",
				completed: true,
				progress: 100,
				banner: null,
				fixture: {
					published: [listing],
					serverStep: null,
					lastSaveError: null,
				},
				events: ["complete"],
			},
		},
		{
			do: "remount",
			expect: {
				step: "basics",
				completed: false,
				data: initialListingData,
				fixture: {
					restore: "skipped:empty",
					restoreHistory: ["skipped:empty", "skipped:empty"],
					published: [listing],
				},
			},
		},
	],
};

const draftArrivesLate: ServerDraftWalkthrough = {
	id: "draft-arrives-late",
	title:
		"The first step is on screen until the draft arrives, then it is applied",
	options: { serverDraft: true, hold: ["draft:load"], debounceMs: 0 },
	steps: [
		{
			// The wizard is usable and looks idle: its first step has been
			// entered (`isEntering` is off), and no flag of the library says
			// that a draft is on its way. A load of the persistence plugin is no
			// entry of a step: `plugin.ready` is what says when it has ended.
			expect: {
				step: "basics",
				data: initialListingData,
				progress: 0,
				banner: null,
				fixture: { restore: "pending", waiting: ["draft:load"] },
				isBusy: false,
				isEntering: false,
				loading: {
					isValidating: false,
					isSubmitting: false,
					isNavigating: false,
					isLoadingStep: false,
					isEntering: false,
				},
				history: ["basics"],
			},
		},
		{
			// A Next that validation refuses is no progress: the draft is still
			// welcome afterwards.
			do: "next",
			refused: true,
			expect: {
				step: "basics",
				errors: {
					title: "Give the listing a title",
					propertyType: "Choose what you are letting",
				},
				statuses: { basics: "error" },
				fixture: { restore: "pending", received: [] },
			},
		},
		{
			do: "release",
			gate: "draft:load",
			expect: {
				step: "details",
				progress: 25,
				data: draftData,
				errors: [],
				banner: null,
				statuses: {
					basics: "completed",
					details: "active",
					availability: "pristine",
				},
				visibleFields: ["bedrooms", "monthlyRent", "description"],
				// Applying a draft is not a change: nothing is sent back.
				fixture: { restore: "restored", received: [], waiting: [] },
				history: ["basics", "details"],
				visited: ["basics", "details"],
			},
		},
		{
			// The history came with the draft.
			do: "previous",
			expect: {
				step: "basics",
				data: basics,
				fixture: { serverStep: "basics", received: [`basics:${basics.title}`] },
				history: ["basics"],
			},
		},
		{
			do: "fill",
			data: { title: "Sunny flat with a balcony" },
			expect: { fixture: { serverTitle: "Sunny flat with a balcony" } },
		},
	],
};

const typingBeforeTheDraftArrives: ServerDraftWalkthrough = {
	id: "typing-before-the-draft-arrives",
	title: "Whoever types first wins: a late draft is dropped and overwritten",
	options: { serverDraft: true, hold: ["draft:load"], debounceMs: 0 },
	steps: [
		{
			do: "fill",
			data: { title: "Loft near the station" },
			expect: {
				step: "basics",
				data: { title: "Loft near the station" },
				// Held back while the load is in flight: a save must not replace
				// a draft that has not been read yet.
				fixture: {
					restore: "pending",
					received: [],
					serverTitle: draftData.title,
					serverStep: "details",
				},
			},
		},
		{
			do: "release",
			gate: "draft:load",
			expect: {
				// The wizard stays as the user made it…
				step: "basics",
				data: { ...initialListingData, title: "Loft near the station" },
				statuses: { basics: "active", details: "pristine" },
				banner: null,
				// …and the save that was held back replaces the stored draft.
				fixture: {
					restore: "skipped:stale",
					received: ["basics:Loft near the station"],
					serverStep: "basics",
					serverData: { ...initialListingData, title: "Loft near the station" },
				},
				history: ["basics"],
			},
		},
		{
			// It is gone for good.
			do: "remount",
			expect: {
				step: "basics",
				data: { ...initialListingData, title: "Loft near the station" },
				fixture: {
					restore: "restored",
					restoreHistory: ["skipped:stale", "restored"],
				},
			},
		},
	],
};

const failingSaves: ServerDraftWalkthrough = {
	id: "failing-saves",
	title: "A save that fails is reported, not retried, and holds nothing back",
	options: { failSaves: 2, debounceMs: 0 },
	steps: [
		{
			do: "fill",
			data: { title: basics.title },
			expect: {
				step: "basics",
				// Not an error of the wizard.
				banner: null,
				errors: [],
				fixture: {
					received: [`basics:${basics.title}`],
					lastSaveError: SAVE_ERROR,
					serverStep: null,
				},
			},
		},
		{
			// Nothing was sent again in the meantime, and a refused move sends
			// nothing either.
			do: "next",
			refused: true,
			expect: {
				errors: { propertyType: "Choose what you are letting" },
				fixture: { received: [`basics:${basics.title}`], serverStep: null },
			},
		},
		{
			// The next change is the retry, and it fails as well.
			do: "fill",
			data: { propertyType: "flat" },
			expect: {
				fixture: {
					received: [`basics:${basics.title}`, `basics:${basics.title}`],
					lastSaveError: SAVE_ERROR,
					serverStep: null,
				},
			},
		},
		{
			// The move goes through, and its save carries everything so far.
			do: "next",
			expect: {
				step: "details",
				banner: null,
				fixture: {
					received: [
						`basics:${basics.title}`,
						`basics:${basics.title}`,
						`details:${basics.title}`,
					],
					serverStep: "details",
					serverData: { ...initialListingData, ...basics },
				},
			},
		},
		{
			do: "remount",
			expect: {
				step: "details",
				data: basics,
				fixture: { restore: "restored" },
			},
		},
	],
};

const fastEdits: ServerDraftWalkthrough = {
	id: "fast-edits",
	title:
		"Edits faster than the server: one request at a time, the last one wins",
	options: { hold: ["draft:save"], debounceMs: 0 },
	steps: [
		{
			do: "fill",
			data: { title: "Sunny" },
			expect: {
				fixture: {
					received: ["basics:Sunny"],
					waiting: ["draft:save"],
					serverStep: null,
				},
			},
		},
		{ do: "fill", data: { title: "Sunny flat" } },
		{
			do: "fill",
			data: { title: "Sunny flat by the park" },
			expect: {
				data: { title: "Sunny flat by the park" },
				// Still the one request: the newer edits wait their turn.
				fixture: { received: ["basics:Sunny"], serverStep: null },
			},
		},
		{
			do: "release",
			gate: "draft:save",
			expect: {
				// One more request, with the newest state. "Sunny flat" was
				// never sent.
				fixture: {
					received: ["basics:Sunny", "basics:Sunny flat by the park"],
					serverTitle: "Sunny flat by the park",
					waiting: [],
					lastSaveError: null,
				},
			},
		},
	],
};

const reloadDuringSave: ServerDraftWalkthrough = {
	id: "reload-during-a-pending-save",
	title: "A reload while a save is on its way shows the draft from before it",
	options: { debounceMs: 0 },
	steps: [
		{
			do: "fill",
			data: { title: "Sunny flat" },
			expect: { fixture: { serverTitle: "Sunny flat" } },
		},
		{ do: "hold", gate: "draft:save" },
		{
			do: "fill",
			data: { title: "Sunny flat by the park" },
			expect: {
				fixture: {
					received: ["basics:Sunny flat", "basics:Sunny flat by the park"],
					serverTitle: "Sunny flat",
					waiting: ["draft:save"],
				},
			},
		},
		{
			// The new page asks the server, which has not heard of the edit.
			do: "remount",
			expect: {
				step: "basics",
				data: { title: "Sunny flat" },
				fixture: {
					restore: "restored",
					serverTitle: "Sunny flat",
					waiting: ["draft:save"],
				},
			},
		},
		{
			// The request of the old page arrives after all. The server is now
			// ahead of the page, and nothing tells the page.
			do: "release",
			gate: "draft:save",
			expect: {
				step: "basics",
				data: { title: "Sunny flat" },
				fixture: { serverTitle: "Sunny flat by the park", waiting: [] },
			},
		},
		{
			do: "remount",
			expect: {
				step: "basics",
				data: { title: "Sunny flat by the park" },
				fixture: {
					restore: "restored",
					restoreHistory: ["skipped:empty", "restored", "restored"],
				},
			},
		},
	],
};

const reloadWhileLoading: ServerDraftWalkthrough = {
	id: "reload-while-the-draft-is-loading",
	title: "A reload while the draft is loading: the old page's load is dropped",
	options: { serverDraft: true, hold: ["draft:load"] },
	steps: [
		{
			expect: {
				step: "basics",
				fixture: { restore: "pending", waiting: ["draft:load"] },
			},
		},
		{
			do: "remount",
			expect: {
				step: "basics",
				data: initialListingData,
				fixture: { restoreHistory: ["pending", "pending"] },
			},
		},
		{
			do: "release",
			gate: "draft:load",
			expect: {
				step: "details",
				data: draftData,
				// The answer to the old page was thrown away as "destroyed"; the
				// new page got its own.
				fixture: {
					restore: "restored",
					restoreHistory: ["skipped:destroyed", "restored"],
					received: [],
				},
				history: ["basics", "details"],
			},
		},
	],
};

const loadFails: ServerDraftWalkthrough = {
	id: "load-fails",
	title: "The draft cannot be loaded: a clean wizard, and the draft is kept",
	options: { serverDraft: true, failLoad: true, debounceMs: 0 },
	steps: [
		{
			expect: {
				step: "basics",
				data: initialListingData,
				// The failure is the plugin's business: no error of the wizard.
				banner: null,
				errors: [],
				// A request that failed says nothing about the draft: it stays.
				fixture: {
					restore: `failed:${LOAD_ERROR}`,
					serverStep: "details",
					serverTitle: draftData.title,
					received: [],
				},
			},
		},
		{
			// Until the user types: the wizard knows of no draft and saves over it.
			do: "fill",
			data: { title: "Loft near the station" },
			expect: {
				fixture: {
					serverStep: "basics",
					serverData: { ...initialListingData, title: "Loft near the station" },
				},
			},
		},
	],
};

const resetAndCancel: ServerDraftWalkthrough = {
	id: "reset-and-cancel-delete-the-draft",
	title: "Reset and Cancel delete the draft, and a new one follows in order",
	options: { debounceMs: 0 },
	steps: [
		{ do: "fill", data: { title: basics.title } },
		{ do: "fill", data: { propertyType: "flat" } },
		{
			do: "next",
			expect: { step: "details", fixture: { serverStep: "details" } },
		},
		{
			do: "reset",
			expect: {
				step: "basics",
				data: initialListingData,
				fixture: { serverStep: null },
			},
		},
		{
			do: "fill",
			data: { title: "Loft near the station" },
			expect: { fixture: { serverTitle: "Loft near the station" } },
		},
		// The server is slow to delete, and the user is quick to start over.
		{ do: "hold", gate: "draft:delete" },
		{
			do: "cancel",
			expect: {
				step: "basics",
				data: initialListingData,
				// The wizard is back at the start although the server still has
				// the old draft.
				fixture: {
					serverTitle: "Loft near the station",
					waiting: ["draft:delete"],
				},
			},
		},
		{
			do: "fill",
			data: { title: "Room with a view" },
			expect: {
				data: { title: "Room with a view" },
				// The save waits behind the delete.
				fixture: {
					serverTitle: "Loft near the station",
					waiting: ["draft:delete"],
				},
			},
		},
		{
			do: "release",
			gate: "draft:delete",
			expect: {
				// Deleted first, then saved: the new draft is not lost to the
				// delete of the old one.
				fixture: {
					serverTitle: "Room with a view",
					serverStep: "basics",
					waiting: [],
				},
			},
		},
		{
			do: "remount",
			expect: {
				step: "basics",
				data: { ...initialListingData, title: "Room with a view" },
				fixture: { restore: "restored" },
			},
		},
	],
};

const validationFailures: ServerDraftWalkthrough = {
	id: "validation-failures",
	title: "Every step refuses invalid data and names the fields",
	steps: [
		{
			do: "next",
			refused: true,
			expect: {
				step: "basics",
				errors: {
					title: "Give the listing a title",
					propertyType: "Choose what you are letting",
				},
				statuses: { basics: "error" },
				banner: null,
			},
		},
		{ do: "fill", data: basics },
		{ do: "next", expect: { step: "details", errors: [] } },
		{ do: "fill", data: { bedrooms: 0, monthlyRent: 0 } },
		{
			do: "next",
			refused: true,
			expect: { errors: { monthlyRent: "Enter the monthly rent" } },
		},
		{ do: "fill", data: { bedrooms: null, monthlyRent: 1450 } },
		{
			do: "next",
			refused: true,
			expect: { errors: { bedrooms: "Enter the number of bedrooms" } },
		},
		{ do: "fill", data: { bedrooms: 2 } },
		{ do: "next", expect: { step: "availability" } },
		{ do: "fill", data: { contactEmail: "ada@" } },
		{
			do: "next",
			refused: true,
			expect: {
				errors: {
					availableFrom: "Choose the first day the place is free",
					contactEmail: "Enter a valid email address",
				},
			},
		},
		{ do: "fill", data: availability },
		{ do: "next", expect: { step: "publish", isLastStep: true } },
		{
			do: "next",
			refused: true,
			expect: {
				completed: false,
				errors: { acceptTerms: "Accept the listing terms to publish" },
				fixture: { published: [] },
			},
		},
		{ do: "fill", data: { acceptTerms: true } },
		{ do: "next", expect: { completed: true, progress: 100, errors: [] } },
	],
};

export const serverDraftWalkthroughs: ServerDraftWalkthrough[] = [
	happyPath,
	draftArrivesLate,
	typingBeforeTheDraftArrives,
	failingSaves,
	fastEdits,
	reloadDuringSave,
	reloadWhileLoading,
	loadFails,
	resetAndCancel,
	validationFailures,
];
