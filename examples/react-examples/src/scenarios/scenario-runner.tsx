import type { StepStatus, WizardData } from "@wizardkit/core";
import {
	type AnyScenario,
	createRunnerController,
	type FieldOption,
	type FieldSpec,
	fieldOptions,
	fromControlValue,
	GOTO_OPTIONS,
	type GoToOptionName,
	loadingAttributes,
	navigationAttributes,
	PRIMARY_LABELS,
	primaryAction,
	type RunnerController,
	type ScenarioCreateOptions,
	type ScenarioFixture,
	TEST_IDS,
	toControlValue,
	visibleFields,
} from "@wizardkit/example-scenarios";
import { useWizard } from "@wizardkit/react";
import { useId, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

export interface ScenarioRunnerProps {
	/** The scenario to render. Read once per mount. */
	scenario: AnyScenario;
	/** Passed to `scenario.create()`. Read once per mount. */
	createOptions?: ScenarioCreateOptions;
	/**
	 * The fixture of a walkthrough run, passed to `scenario.create()`. Read
	 * once per mount. Without it the scenario builds its own.
	 */
	fixture?: ScenarioFixture;
}

const STATUS_CLASSES: Record<StepStatus, string> = {
	pristine: "bg-gray-100 text-gray-600",
	active: "bg-blue-100 text-blue-700",
	visited: "bg-sky-100 text-sky-700",
	completed: "bg-green-100 text-green-700",
	error: "bg-red-100 text-red-700",
	skipped: "bg-gray-100 text-gray-400 line-through",
};

const CONTROL_CLASS =
	"mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm aria-invalid:border-red-500";

function ValidationError({
	field,
	message,
}: {
	field: string;
	message: string;
}) {
	return (
		<p
			data-testid={TEST_IDS.validationError}
			data-field={field}
			className="mt-1 text-sm text-red-600"
		>
			{message}
		</p>
	);
}

interface FieldControlProps {
	field: FieldSpec<WizardData>;
	/** What the control shows: `toControlValue(field, data)`. */
	value: string | boolean;
	/** What a select or a radio group offers: `fieldOptions(field, data)`. */
	options: FieldOption[];
	error: string | undefined;
	/** Receives what the control holds after the user changed it. */
	onWrite: (control: string | boolean) => void;
}

/**
 * One field of the current step: a label, the native control(s) of the
 * contract and the field's validation error. Controlled: it shows `value`
 * and reports changes, it keeps no copy of its own.
 */
function FieldControl({
	field,
	value,
	options,
	error,
	onWrite,
}: FieldControlProps) {
	const id = useId();
	const contract = {
		"data-testid": TEST_IDS.fieldInput,
		"data-field": field.name,
		"data-kind": field.kind,
		"aria-invalid": error !== undefined,
	};
	const errorMessage =
		error === undefined ? null : (
			<ValidationError field={field.name} message={error} />
		);

	switch (field.kind) {
		case "checkbox":
			return (
				<div>
					<label className="flex items-center gap-2 text-sm text-gray-900">
						<input
							{...contract}
							type="checkbox"
							checked={value === true}
							onChange={(event) => onWrite(event.target.checked)}
							className="accent-blue-600"
						/>
						<span>{field.label}</span>
					</label>
					{errorMessage}
				</div>
			);
		case "radio":
			return (
				<fieldset>
					<legend className="text-sm font-medium text-gray-700">
						{field.label}
					</legend>
					<div className="mt-1 space-y-2">
						{options.map((option) => (
							<label
								key={option.value}
								className={cn(
									"flex cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 text-sm transition",
									value === option.value
										? "border-blue-500 bg-blue-50"
										: "border-gray-200 hover:bg-gray-50",
								)}
							>
								<input
									{...contract}
									type="radio"
									name={field.name}
									value={option.value}
									checked={value === option.value}
									onChange={() => onWrite(option.value)}
									className="accent-blue-600"
								/>
								<span>{option.label}</span>
							</label>
						))}
					</div>
					{errorMessage}
				</fieldset>
			);
		case "select":
			return (
				<div>
					<label htmlFor={id} className="text-sm font-medium text-gray-700">
						{field.label}
					</label>
					<select
						{...contract}
						id={id}
						value={String(value)}
						onChange={(event) => onWrite(event.target.value)}
						className={CONTROL_CLASS}
					>
						<option value="">Select…</option>
						{options.map((option) => (
							<option key={option.value} value={option.value}>
								{option.label}
							</option>
						))}
					</select>
					{errorMessage}
				</div>
			);
		case "textarea":
			return (
				<div>
					<label htmlFor={id} className="text-sm font-medium text-gray-700">
						{field.label}
					</label>
					<textarea
						{...contract}
						id={id}
						rows={3}
						value={String(value)}
						onChange={(event) => onWrite(event.target.value)}
						className={CONTROL_CLASS}
					/>
					{errorMessage}
				</div>
			);
		default:
			return (
				<div>
					<label htmlFor={id} className="text-sm font-medium text-gray-700">
						{field.label}
					</label>
					<input
						{...contract}
						id={id}
						type={field.kind}
						// A number goes in as a number: React then leaves a half-typed
						// "1.0" alone, where the string "1" would overwrite it.
						value={
							field.kind === "number" && value !== ""
								? Number(value)
								: String(value)
						}
						onChange={(event) => onWrite(event.target.value)}
						className={CONTROL_CLASS}
					/>
					{errorMessage}
				</div>
			);
	}
}

/**
 * Renders any scenario of `@wizardkit/example-scenarios` through `useWizard`
 * and follows the `data-testid` contract of that package's README, so the
 * shared DOM driver can run every walkthrough against it.
 *
 * The wizard is built once per mount. Changing a prop does not rebuild it:
 * remount with a `key`.
 */
export function ScenarioRunner(props: ScenarioRunnerProps) {
	// One wizard per mount. The controller calls `scenario.create()` and keeps
	// what belongs to the runner and not to the wizard: the banner, the action
	// log, the scenario code that is still running. A ref-guarded call, not a
	// `useState` initializer or `useMemo`: StrictMode invokes those twice and
	// would build a second set of mock services.
	//
	// All three props are read here and never again, so a later prop change
	// cannot put another scenario's id and fields around this wizard.
	const controllerRef = useRef<RunnerController | null>(null);
	if (controllerRef.current === null) {
		controllerRef.current = createRunnerController(
			props.scenario,
			props.createOptions,
			props.fixture,
		);
	}
	const controller = controllerRef.current;
	const { scenario, instance } = controller;

	// An external store, like the wizard state itself: React renders both in
	// the same task, so nobody sees a settled action next to a stale step.
	const runner = useSyncExternalStore(
		controller.subscribe,
		controller.getSnapshot,
		controller.getSnapshot,
	);
	const [gotoOptions, setGotoOptions] = useState<
		Record<GoToOptionName, boolean>
	>({ skipValidation: false, skipGuards: false, skipLifecycle: false });

	const { state, validation, navigation, loading, actions } =
		useWizard<WizardData>({
			definition: instance.definition,
			initialData: instance.initialData,
			context: instance.context,
			plugins: instance.plugins,
			// Validation failures are shown next to the fields, everything else
			// in the banner.
			onError: controller.onError,
			// The dependent fields of the scenario, written with updateData.
			onDataChange: controller.onDataChange,
		});

	// The click handlers of the contract buttons. The controller logs every
	// action and checks what the binding answers: a boolean from navigation
	// and submit(), nothing from reset().
	const buttons = controller.buttons({
		goNext: navigation.goNext,
		goPrevious: navigation.goPrevious,
		goTo: navigation.goTo,
		submit: actions.submit,
		reset: actions.reset,
		cancel: actions.cancel,
		validate: actions.validate,
		validateAll: actions.validateAll,
		preloadStep: actions.preloadStep,
		updateData: actions.updateData,
	});

	const fields = visibleFields(scenario, state.currentStepId, state.data);
	const errors = validation.validationErrors ?? {};
	// Errors of the rendered fields are shown under their control; anything
	// else (a key that is not a field of this step) is listed separately.
	const fieldNames = new Set(fields.map((field) => field.name));
	const otherErrors = Object.entries(errors).filter(
		([key]) => !fieldNames.has(key),
	);
	// `progress.isLastStep` is the machine's synchronous flag.
	// `navigation.isLastStep` is derived asynchronously and shown below.
	const primary = primaryAction(state.progress);
	const isBusy =
		loading.isNavigating ||
		loading.isSubmitting ||
		loading.isValidating ||
		loading.isLoadingStep ||
		loading.isEntering ||
		runner.work.length > 0;

	return (
		<Card
			data-testid={TEST_IDS.root}
			data-scenario={scenario.id}
			data-step={state.currentStepId}
			data-completed={String(state.isCompleted)}
			data-valid={String(validation.isValid)}
			data-work={JSON.stringify(runner.work)}
			aria-busy={isBusy}
			className="gap-6 p-6"
		>
			<div
				data-testid={TEST_IDS.progress}
				data-percentage={state.progress.percentage}
				className="flex items-center justify-between gap-4"
			>
				<Progress value={state.progress.percentage} className="h-2" />
				<span className="whitespace-nowrap text-sm font-medium tabular-nums text-gray-700">
					Step {Math.max(state.progress.currentStepIndex, 0) + 1} /{" "}
					{state.progress.enabledSteps} · {state.progress.percentage}%
				</span>
			</div>

			<div className="grid grid-cols-1 gap-6 lg:grid-cols-[260px_1fr]">
				<div className="space-y-4">
					<ol className="space-y-1.5">
						{controller.steps.map(({ id: stepId, title }, index) => {
							// The raw status, no fallback: the machine gives every step
							// one, and a missing one must show up in the tests.
							const status = state.stepStatuses[stepId];
							const isCurrent = stepId === state.currentStepId;
							return (
								<li key={stepId} className="flex items-stretch gap-1.5">
									<button
										type="button"
										data-testid={TEST_IDS.step}
										data-step-id={stepId}
										data-status={status}
										aria-current={isCurrent ? "step" : undefined}
										onClick={() => buttons.step(stepId, gotoOptions)}
										className={cn(
											"flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm transition",
											isCurrent
												? "border-blue-500 bg-blue-50"
												: "border-gray-200 bg-white hover:bg-gray-50",
										)}
									>
										<span
											className={cn(
												"font-medium",
												status === "skipped"
													? "text-gray-400"
													: "text-gray-900",
											)}
										>
											{index + 1}. {title}
										</span>
										<span
											className={cn(
												"rounded-full px-2 py-0.5 text-xs",
												STATUS_CLASSES[status],
											)}
										>
											{status}
										</span>
									</button>
									<button
										type="button"
										data-testid={TEST_IDS.preload}
										data-step-id={stepId}
										title={`Preload "${title}"`}
										onClick={() => buttons.preload(stepId)}
										className="rounded-md border border-gray-200 bg-white px-2 text-xs text-gray-500 transition hover:bg-gray-50"
									>
										Preload
									</button>
								</li>
							);
						})}
					</ol>

					<fieldset className="rounded-md border border-gray-200 px-3 py-2">
						<legend className="px-1 text-xs font-medium text-gray-500">
							Jump options for a click on a step
						</legend>
						{GOTO_OPTIONS.map((option) => (
							<label
								key={option}
								className="flex items-center gap-2 py-0.5 text-xs text-gray-700"
							>
								<input
									type="checkbox"
									data-testid={TEST_IDS.gotoOption}
									data-option={option}
									data-checked={String(gotoOptions[option])}
									checked={gotoOptions[option]}
									onChange={(event) => {
										const checked = event.target.checked;
										setGotoOptions((previous) => ({
											...previous,
											[option]: checked,
										}));
									}}
									className="accent-blue-600"
								/>
								<code>{option}</code>
							</label>
						))}
					</fieldset>
				</div>

				<div>
					<h3 className="text-xl font-semibold text-gray-900">
						{state.currentStep.meta?.title ?? state.currentStepId}
					</h3>
					{state.currentStep.meta?.description && (
						<p className="mt-1 text-sm text-gray-600">
							{state.currentStep.meta.description}
						</p>
					)}

					{state.isCompleted && (
						<p className="mt-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700">
							The wizard is completed. Press Reset to start again.
						</p>
					)}

					<div className="mt-4 space-y-4">
						{fields.length === 0 && (
							<p className="text-sm italic text-gray-500">
								This step has no fields.
							</p>
						)}
						{fields.map((field) => (
							<FieldControl
								key={field.name}
								field={field}
								value={toControlValue(field, state.data, instance.context)}
								options={fieldOptions(field, state.data, instance.context)}
								error={errors[field.name]}
								onWrite={(control) =>
									actions.updateField(
										field.name,
										fromControlValue(field, control),
									)
								}
							/>
						))}
					</div>

					{otherErrors.map(([key, message]) => (
						<ValidationError key={key} field={key} message={message} />
					))}

					{runner.banner !== null && (
						<p
							data-testid={TEST_IDS.errorBanner}
							role="alert"
							className="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
						>
							{runner.banner}
						</p>
					)}

					{/* Contract buttons are never disabled: a click on a busy wizard
					    is answered by the binding, and the action log shows how. */}
					<div className="mt-6 flex flex-wrap items-center gap-3 border-t pt-6">
						<Button
							type="button"
							variant="outline"
							data-testid={TEST_IDS.previous}
							onClick={() => buttons.previous()}
						>
							Back
						</Button>
						<Button
							type="button"
							data-testid={TEST_IDS.primary}
							data-action={primary}
							onClick={() => buttons.primary(primary)}
							className={cn(
								primary === "submit" && "bg-green-600 hover:bg-green-700",
							)}
						>
							{PRIMARY_LABELS[primary]}
						</Button>
						{isBusy && <span className="text-sm text-gray-500">Working…</span>}

						<div className="flex-1" />

						<Button
							type="button"
							variant="outline"
							data-testid={TEST_IDS.reset}
							onClick={() => buttons.reset()}
							className="border-blue-300 text-blue-700 hover:bg-blue-50"
						>
							Reset
						</Button>
						{controller.resets.map((name) => (
							<Button
								key={name}
								type="button"
								variant="outline"
								data-testid={TEST_IDS.resetTo}
								data-preset={name}
								onClick={() => buttons.resetTo(name)}
								className="border-blue-300 text-blue-700 hover:bg-blue-50"
							>
								Reset to {name}
							</Button>
						))}
						<Button
							type="button"
							variant="outline"
							data-testid={TEST_IDS.cancel}
							onClick={() => buttons.cancel()}
							className="border-amber-300 text-amber-700 hover:bg-amber-50"
						>
							Cancel
						</Button>
					</div>

					<div className="mt-3 flex flex-wrap items-center gap-3">
						<Button
							type="button"
							variant="outline"
							data-testid={TEST_IDS.validate}
							onClick={() => buttons.validate()}
						>
							Validate
						</Button>
						{[false, true].map((updateStatuses) => (
							<Button
								key={String(updateStatuses)}
								type="button"
								variant="outline"
								data-testid={TEST_IDS.validateAll}
								data-update-statuses={String(updateStatuses)}
								onClick={() => buttons.validateAll(updateStatuses)}
							>
								{updateStatuses
									? "Validate all and mark the steps"
									: "Validate all"}
							</Button>
						))}
					</div>
					{runner.summary !== null && (
						<pre
							data-testid={TEST_IDS.validationSummary}
							className="mt-3 overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-gray-100 p-3 text-xs text-gray-700"
						>
							{JSON.stringify(runner.summary)}
						</pre>
					)}
				</div>
			</div>

			{/* What the binding derives, and what the buttons started. */}
			<div className="grid grid-cols-1 gap-4 text-xs text-gray-600 md:grid-cols-3">
				<dl {...loadingAttributes(loading)}>
					<dt className="mb-1 font-semibold text-gray-700">Loading</dt>
					{Object.entries(loading).map(([name, on]) => (
						<dd key={name} className={cn(on && "font-semibold text-blue-700")}>
							{name}: {String(on)}
						</dd>
					))}
				</dl>
				<dl {...navigationAttributes(navigation)}>
					<dt className="mb-1 font-semibold text-gray-700">Navigation</dt>
					<dd>canGoNext: {String(navigation.canGoNext)}</dd>
					<dd>canGoPrevious: {String(navigation.canGoPrevious)}</dd>
					<dd>isFirstStep: {String(navigation.isFirstStep)}</dd>
					<dd>isLastStep: {String(navigation.isLastStep)}</dd>
				</dl>
				<div>
					<h4 className="mb-1 font-semibold text-gray-700">Actions</h4>
					{runner.actions.length === 0 && <p>None yet.</p>}
					<ol>
						{runner.actions.map((action) => (
							<li
								key={action.id}
								data-testid={TEST_IDS.action}
								data-action-id={action.id}
								data-action-kind={action.kind}
								data-action-state={action.state}
								data-action-error={action.error}
							>
								{action.id}. {action.kind}: {action.state}
							</li>
						))}
					</ol>
				</div>
			</div>

			<div>
				<h4 className="mb-2 text-sm font-semibold text-gray-700">
					Wizard data
				</h4>
				<pre
					data-testid={TEST_IDS.data}
					className="overflow-x-auto whitespace-pre-wrap break-all rounded-md bg-gray-900 p-3 text-xs text-gray-100"
				>
					{JSON.stringify(state.data)}
				</pre>
			</div>
		</Card>
	);
}
