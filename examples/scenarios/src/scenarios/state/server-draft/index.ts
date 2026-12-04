import { createPersistencePlugin } from "@wizardkit/core";
import { defineScenario } from "../../../define-scenario";
import { createListingDefinition, type ListingContext } from "./definition";
import { createServerDraftAdapter } from "./draft-api";
import { listingFields } from "./fields";
import { createServerDraftFixture, type ServerDraftFixture } from "./fixture";
import {
	initialListingData,
	type ListingData,
	type ServerDraftOptions,
} from "./types";
import { serverDraftWalkthroughs } from "./walkthroughs";

/** A server is not written to on every keystroke. */
const SAVE_DEBOUNCE_MS = 1000;

export const serverDraft = defineScenario<
	ListingData,
	ServerDraftOptions,
	ServerDraftFixture
>({
	id: "server-draft",
	group: "state",
	title: "Draft stored on a server",
	summary:
		"A rental listing whose draft lives behind an API: a custom asynchronous persistence adapter, a draft that arrives late, saves that fail, queue up or outlive the page.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"StepBuilder.required",
		"requiredFields",
		"createValidator",
		"combineValidators",
		"WizardMachine.goPrevious",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardMachine.serialize",
		"WizardMachine.restore",
		"WizardContext",
		"WizardRestoreError",
		"createPersistencePlugin",
		"WizardPersistenceAdapter",
		"PersistencePluginConfig.debounceMs",
		"PersistencePluginConfig.onRestored",
		"PersistencePluginConfig.onRestoreSkipped",
		"PersistencePluginConfig.onRestoreError",
		"PersistencePluginConfig.onSaveError",
		"PersistenceSkipReason",
	],
	createFixture: createServerDraftFixture,
	// The app's Scenarios view passes no fixture: the mock server then lives
	// as long as the wizard it was built for.
	create: (options = {}, fixture = createServerDraftFixture(options)) => {
		const page = fixture.openPage();
		const context: ListingContext = {
			listings: {
				async publish(listing) {
					await fixture.gates.pass("publish");
					fixture.published.push({ ...listing });
				},
			},
		};
		return {
			definition: createListingDefinition(),
			initialData: { ...initialListingData },
			context,
			plugins: [
				createPersistencePlugin<ListingData>({
					adapter: createServerDraftAdapter(fixture.server.api),
					debounceMs: options.debounceMs ?? SAVE_DEBOUNCE_MS,
					onRestored: () => {
						page.reports.push("restored");
					},
					onRestoreSkipped: (reason) => {
						page.reports.push(`skipped:${reason}`);
					},
					onRestoreError: (error) => {
						page.reports.push(`failed:${error.message}`);
					},
					onSaveError: (error) => {
						fixture.saveErrors.push(error.message);
					},
				}),
			],
		};
	},
	fields: listingFields,
	walkthroughs: serverDraftWalkthroughs,
	dedicatedTests: [
		{
			features: [
				"WizardMachine.serialize",
				"WizardMachine.restore",
				"WizardRestoreError",
			],
			file: "scenarios/tests/server-draft.test.ts",
			why: "The generic runner has no control that calls serialize() or restore() by hand.",
		},
	],
});
