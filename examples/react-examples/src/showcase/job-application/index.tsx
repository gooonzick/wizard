import { type StorageLike, WizardValidationError } from "@wizardkit/core";
import type {
	ApplicationService,
	JobApplicationContext,
} from "@wizardkit/example-scenarios/scenarios/state/job-application/definition";
import { createDraftPersistence } from "@wizardkit/example-scenarios/scenarios/state/job-application/persistence";
import {
	initialJobApplicationData,
	type JobApplicationData,
} from "@wizardkit/example-scenarios/scenarios/state/job-application/types";
import {
	useWizardActions,
	useWizardData,
	useWizardLoading,
	useWizardNavigation,
	WizardProvider,
} from "@wizardkit/react";
import { type FormEvent, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { NavigationBar } from "../shared/navigation-bar";
import { FailureBanner, StepHeading } from "../shared/step-layout";
import { Stepper } from "../shared/stepper";
import {
	STEP_HEADING,
	useNavigationFocus,
} from "../shared/use-navigation-focus";
import { DraftBar } from "./draft-bar";
import { createDraftTracker, type DraftTracker } from "./draft-tracker";
import { ResumePrompt } from "./resume-prompt";
import { APPLICATION_STEP_COMPONENTS, ApplicationDetails } from "./steps";
import {
	APPLICATION_STEPS,
	applicationDefinition,
	ErrorsShown,
} from "./wizard";

export interface JobApplicationShowcaseProps {
	/** Where the draft is kept. Default: the browser's `localStorage`. */
	storage?: StorageLike;
	/**
	 * The backend that receives the application. Default: a stand-in that
	 * takes a moment and accepts everything.
	 */
	applications?: ApplicationService;
	/** Reloads the page. Default: `window.location.reload()`. */
	reload?: () => void;
}

const demoApplications: ApplicationService = {
	submit: () => new Promise((resolve) => setTimeout(resolve, 800)),
};

/**
 * Persistence: a long application whose draft survives a reload.
 *
 * The persistence plugin does the saving and the restoring. What this
 * example adds is what the user sees of it: whether the draft is saved, a
 * question before a restored draft is continued, and a way to discard it.
 */
export function JobApplicationShowcase({
	storage,
	applications = demoApplications,
	reload = () => window.location.reload(),
}: JobApplicationShowcaseProps) {
	// Built once per mount: the provider reads `plugins` and `context` once,
	// and a plugin object belongs to one wizard.
	const [{ draft, plugins, context }] = useState(() => {
		const draft = createDraftTracker(() => storage ?? window.localStorage);
		const context: JobApplicationContext = { applications };
		return {
			draft,
			context,
			// The scenario's plugin: localStorage, a schema version, thirty days
			// of shelf life, and a `beforeSave` that keeps the salary off the
			// device. See `persistence.ts` in the scenario.
			plugins: [createDraftPersistence({}, draft.reports, draft.storage)],
		};
	});
	const [failure, setFailure] = useState<string | null>(null);

	return (
		<WizardProvider<JobApplicationData>
			definition={applicationDefinition}
			initialData={initialJobApplicationData}
			context={context}
			plugins={plugins}
			// The plugin saves a moment after a change: the indicator says so.
			onDataChange={draft.touch}
			onError={(error) => {
				// Validation failures arrive here as well. Their messages are in
				// `validationErrors` and already next to the fields.
				if (!(error instanceof WizardValidationError)) {
					setFailure(error.message);
				}
			}}
		>
			<Application
				draft={draft}
				failure={failure}
				onAction={() => setFailure(null)}
				onReload={reload}
			/>
		</WizardProvider>
	);
}

function Application({
	draft,
	failure,
	onAction,
	onReload,
}: {
	draft: DraftTracker;
	failure: string | null;
	/** Called when the user starts something new: the last failure is stale. */
	onAction: () => void;
	onReload: () => void;
}) {
	const { restored, status } = useSyncExternalStore(
		draft.subscribe,
		draft.getSnapshot,
	);
	const { currentStepId, currentStep, data, isCompleted, stepStatuses } =
		useWizardData<JobApplicationData>();
	const { goNext, goPrevious, isLastStep } = useWizardNavigation();
	const { submit, reset } = useWizardActions<JobApplicationData>();
	const { isNavigating, isSubmitting } = useWizardLoading();
	const busy = isNavigating || isSubmitting;

	// A restored draft is not continued before the user has said so.
	const [answeredResume, setAnsweredResume] = useState(false);
	// FINDING-27: see `ErrorsShown`.
	const [triedToLeave, setTriedToLeave] = useState(false);

	const container = useRef<HTMLDivElement>(null);
	const focusAfter = useNavigationFocus(container);

	const handleSubmit = async (event: FormEvent) => {
		event.preventDefault();
		if (busy) {
			return;
		}
		onAction();
		setTriedToLeave(true);
		// Both resolve a boolean and never reject.
		focusAfter(isLastStep ? await submit() : await goNext());
	};

	const handleBack = async () => {
		onAction();
		focusAfter(await goPrevious());
	};

	/** Back to an empty first step. The plugin clears the stored draft on reset. */
	const startOver = () => {
		onAction();
		setAnsweredResume(true);
		setTriedToLeave(false);
		reset();
		focusAfter(true);
	};

	if (isCompleted) {
		// FINDING-17: Back still moves a completed wizard and nothing moves it
		// forward again, so a sent application has no navigation at all.
		return (
			<Card ref={container} className="gap-4 p-6">
				<h2 {...STEP_HEADING} className="text-xl font-semibold outline-none">
					Application sent
				</h2>
				<p className="text-sm text-muted-foreground">
					Thank you, {data.fullName}. The draft on this device is gone: the
					plugin clears it when the wizard completes.
				</p>
				<ApplicationDetails data={data} />
				<div>
					<Button type="button" variant="outline" onClick={startOver}>
						Start a new application
					</Button>
				</div>
			</Card>
		);
	}

	if (restored && !answeredResume) {
		return (
			<Card ref={container} className="gap-4 p-6">
				<ResumePrompt
					stepNumber={
						APPLICATION_STEPS.findIndex((step) => step.id === currentStepId) + 1
					}
					stepCount={APPLICATION_STEPS.length}
					stepTitle={currentStep.meta?.title ?? currentStepId}
					onResume={() => {
						setAnsweredResume(true);
						focusAfter(true);
					}}
					onDiscard={startOver}
				/>
			</Card>
		);
	}

	const Step = APPLICATION_STEP_COMPONENTS[currentStepId];

	return (
		<Card ref={container} className="gap-6 p-6">
			<DraftBar
				status={status}
				disabled={busy}
				onReload={onReload}
				onDiscard={startOver}
			/>
			<Stepper
				label="Application steps"
				items={APPLICATION_STEPS.map((step) => ({
					...step,
					state:
						step.id === currentStepId
							? "current"
							: // The statuses are part of the draft: after a reload the
								// steps that were done are still done.
								stepStatuses[step.id] === "completed"
								? "done"
								: "upcoming",
				}))}
			/>
			<form
				aria-label="Job application"
				aria-busy={busy}
				noValidate
				onSubmit={handleSubmit}
				className="space-y-5"
			>
				<StepHeading title={currentStep.meta?.title ?? currentStepId} />
				<FailureBanner message={failure} />
				<ErrorsShown value={triedToLeave}>
					<Step />
				</ErrorsShown>
				<NavigationBar
					onBack={handleBack}
					submitLabel="Send application"
					submittingLabel="Sending…"
				/>
			</form>
		</Card>
	);
}
