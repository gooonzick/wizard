import { defineScenario } from "../../../define-scenario";
import {
	createJobApplicationDefinition,
	type JobApplicationContext,
} from "./definition";
import { jobApplicationFields } from "./fields";
import {
	createJobApplicationFixture,
	type JobApplicationFixture,
} from "./fixture";
import { createDraftPersistence } from "./persistence";
import {
	initialJobApplicationData,
	type JobApplicationData,
	type JobApplicationOptions,
} from "./types";
import { jobApplicationWalkthroughs } from "./walkthroughs";

export const jobApplication = defineScenario<
	JobApplicationData,
	JobApplicationOptions,
	JobApplicationFixture
>({
	id: "job-application",
	group: "state",
	title: "Long job application",
	summary:
		"Six steps that survive a page reload: the persistence plugin keeps the draft in localStorage or sessionStorage and decides when a stored draft may come back.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"StepBuilder.required",
		"requiredFields",
		"createValidator",
		"combineValidators",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardContext",
		"createPersistencePlugin",
		"localStorageAdapter",
		"sessionStorageAdapter",
		"StorageLike",
		"PersistencePluginConfig.version",
		"PersistencePluginConfig.debounceMs",
		"PersistencePluginConfig.maxAgeMs",
		"PersistencePluginConfig.restoreOnInit",
		"PersistencePluginConfig.clearOnComplete",
		"PersistencePluginConfig.clearOnReset",
		"PersistencePluginConfig.flushOnUnload",
		"PersistencePluginConfig.beforeSave",
		"PersistencePluginConfig.onRestored",
		"PersistencePluginConfig.onRestoreSkipped",
		"PersistencePluginConfig.onRestoreError",
		"PersistencePluginConfig.onSaveError",
		"PersistenceSkipReason",
		"PersistencePlugin.ready",
		"PersistencePlugin.flush",
		"PersistencePlugin.clear",
	],
	createFixture: createJobApplicationFixture,
	create: (options = {}, fixture) => {
		// The app's Scenarios view passes no fixture: the reports go nowhere
		// and the draft is kept in the browser's own storage, so that it
		// survives a real reload.
		const run = fixture ?? createJobApplicationFixture(options);
		const storage = fixture ? fixture.storages[fixture.kind] : undefined;
		const context: JobApplicationContext = {
			applications: {
				async submit(application) {
					await run.gates.pass("submit");
					if ((options.latencyMs ?? 0) > 0) {
						await new Promise<void>((resolve) =>
							setTimeout(resolve, options.latencyMs),
						);
					}
					run.submitted.push({ ...application });
				},
			},
		};
		return {
			definition: createJobApplicationDefinition(),
			initialData: { ...initialJobApplicationData },
			context,
			plugins: [
				createDraftPersistence(
					options,
					{ page: run.openPage(), saveErrors: run.saveErrors },
					storage,
				),
			],
		};
	},
	fields: jobApplicationFields,
	walkthroughs: jobApplicationWalkthroughs,
	dedicatedTests: [
		{
			features: [
				"PersistencePluginConfig.flushOnUnload",
				"PersistenceSkipReason",
				"PersistencePlugin.ready",
				"PersistencePlugin.flush",
				"PersistencePlugin.clear",
			],
			file: "scenarios/tests/job-application.test.ts",
			why: "The generic runner cannot hide the page, hold the plugin object or build a machine facade without serialize() and restore().",
		},
		{
			features: [
				"createPersistencePlugin",
				"PersistencePluginConfig.debounceMs",
			],
			file: "scenarios/tests/job-application.test.ts",
			why: "A walkthrough reloads a page by unmounting, waiting and mounting. A wizard replaced in the same task, while a save is still held back, needs two machines built back to back.",
		},
		{
			features: [
				"createPersistencePlugin",
				"PersistencePluginConfig.debounceMs",
			],
			file: "react-examples/tests/job-application-remount.test.tsx",
			why: "The same replacement through a binding: a new key unmounts one runner and mounts the next in one commit, which no walkthrough step does.",
		},
	],
});
