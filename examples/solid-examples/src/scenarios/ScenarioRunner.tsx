import type { WizardContext, WizardData } from "@wizardkit/core";
import {
	type AnyScenario,
	controlShowsValue,
	createRunnerController,
	type FieldSpec,
	fieldOptions,
	fromControlValue,
	GOTO_OPTIONS,
	type GoToOptionName,
	loadingAttributes,
	navigationAttributes,
	PRIMARY_LABELS,
	primaryAction,
	type ScenarioCreateOptions,
	type ScenarioFixture,
	TEST_IDS,
	toControlValue,
	visibleFields,
} from "@wizardkit/example-scenarios";
import { createWizard, type Wizard } from "@wizardkit/solid";
import { createEffect, createSignal, For, onCleanup, Show } from "solid-js";

export interface ScenarioRunnerProps {
	/** Read once per mount. Remount (a keyed `<Show>`) to run another one. */
	scenario: AnyScenario;
	/** Passed to `scenario.create()`. Read once per mount. */
	createOptions?: ScenarioCreateOptions;
	/**
	 * The fixture of a walkthrough run, passed to `scenario.create()`. Read
	 * once per mount. Without it the scenario builds its own.
	 */
	fixture?: ScenarioFixture;
}

/**
 * Renders any scenario of `@wizardkit/example-scenarios` from its field specs.
 *
 * The `data-testid` attributes follow the runner contract documented in
 * `examples/scenarios/README.md`: the same walkthroughs drive this component
 * and the runners of the React, Vue and Svelte example apps.
 */
export function ScenarioRunner(props: ScenarioRunnerProps) {
	// A component body runs once in Solid, so this is one wizard per mount.
	// The props are read once as well: a later prop change must not put
	// another scenario's id and fields around this wizard.
	//
	// The controller calls `scenario.create()` and keeps what belongs to the
	// runner and not to the wizard: the banner, the action log and the scenario
	// code that is still running.
	const controller = createRunnerController(
		props.scenario,
		props.createOptions,
		props.fixture,
	);
	const { scenario, instance } = controller;

	// The controller replaces its snapshot on every change.
	const [runner, setRunner] = createSignal(controller.getSnapshot());
	onCleanup(controller.subscribe(() => setRunner(controller.getSnapshot())));
	const [gotoOptions, setGotoOptions] = createSignal<
		Record<GoToOptionName, boolean>
	>({ skipValidation: false, skipGuards: false, skipLifecycle: false });

	const wizard = createWizard<WizardData>({
		definition: instance.definition,
		initialData: instance.initialData,
		context: instance.context,
		plugins: instance.plugins,
		// Validation failures are shown next to the fields, everything else
		// (a refused move, a throwing hook or service) in the banner.
		onError: controller.onError,
		// The dependent fields of the scenario, written with updateData.
		onDataChange: controller.onDataChange,
	});

	// The click handlers of the contract buttons. The controller logs every
	// action and checks what the binding answers: a boolean from navigation
	// and submit(), nothing from reset().
	const buttons = controller.buttons({
		goNext: () => wizard.goNext(),
		goPrevious: () => wizard.goPrevious(),
		goTo: (stepId, options) => wizard.goTo(stepId, options),
		submit: () => wizard.actions.submit(),
		reset: (data) => wizard.actions.reset(data),
		cancel: () => wizard.actions.cancel(),
		validate: () => wizard.actions.validate(),
		validateAll: (options) => wizard.actions.validateAll(options),
		preloadStep: (stepId) => wizard.actions.preloadStep(stepId),
		updateData: (updater) => wizard.actions.updateData(updater),
	});

	const fields = () =>
		visibleFields(scenario, wizard.currentStepId, wizard.data);

	/** Validation errors that belong to no field of the current step. */
	const otherErrors = () =>
		Object.entries(wizard.validationErrors ?? {}).filter(
			([key]) => !fields().some((field) => field.name === key),
		);

	// `progress.isLastStep` is the machine's synchronous flag.
	// `wizard.isLastStep` is derived asynchronously and shown further down.
	const primary = () => primaryAction(wizard.progress);

	return (
		<section
			class="panel"
			data-testid={TEST_IDS.root}
			data-scenario={scenario.id}
			data-step={wizard.currentStepId}
			data-completed={String(wizard.isCompleted)}
			data-valid={String(wizard.isValid)}
			data-work={JSON.stringify(runner().work)}
		>
			<h2>{wizard.currentStep.meta?.title ?? wizard.currentStepId}</h2>
			<p class="description">{scenario.title}</p>

			<div
				class="progress"
				data-testid={TEST_IDS.progress}
				data-percentage={wizard.progress.percentage}
			>
				<span style={{ width: `${wizard.progress.percentage}%` }} />
			</div>

			{/* `data-status` is the raw status, no fallback: the machine gives
			    every step one, and a missing one must show up in the tests. */}
			<ol class="steps">
				<For each={controller.steps}>
					{({ id, title }) => (
						<li>
							<button
								type="button"
								data-testid={TEST_IDS.step}
								data-step-id={id}
								data-status={wizard.stepStatuses[id]}
								onClick={() => buttons.step(id, gotoOptions())}
							>
								{title}
								<small>{wizard.stepStatuses[id]}</small>
							</button>
							<button
								type="button"
								class="secondary"
								data-testid={TEST_IDS.preload}
								data-step-id={id}
								title={`Preload ${title}`}
								onClick={() => buttons.preload(id)}
							>
								Preload
							</button>
						</li>
					)}
				</For>
			</ol>

			<fieldset class="choices jump-options">
				<legend>When jumping to a step</legend>
				<For each={GOTO_OPTIONS}>
					{(option) => (
						<label>
							<input
								type="checkbox"
								data-testid={TEST_IDS.gotoOption}
								data-option={option}
								data-checked={String(gotoOptions()[option])}
								checked={gotoOptions()[option]}
								onChange={(event) => {
									const checked = event.currentTarget.checked;
									setGotoOptions((options) => ({
										...options,
										[option]: checked,
									}));
								}}
							/>
							{option}
						</label>
					)}
				</For>
			</fieldset>

			<Show when={wizard.isCompleted}>
				<p class="description">
					Completed — <code>onComplete</code> fired.
				</p>
			</Show>

			{/* Keyed by the field spec: a control stays mounted (and focused) while
			    its value changes and is replaced only when the step changes. */}
			<For each={fields()}>
				{(field) => (
					<Field field={field} wizard={wizard} context={instance.context} />
				)}
			</For>

			<For each={otherErrors()}>
				{([key, message]) => (
					<p
						class="error"
						data-testid={TEST_IDS.validationError}
						data-field={key}
					>
						{message}
					</p>
				)}
			</For>

			<Show when={runner().banner !== null}>
				<p class="error banner" role="alert" data-testid={TEST_IDS.errorBanner}>
					{runner().banner}
				</p>
			</Show>

			{/* Contract buttons are never disabled: a click on a busy wizard is
			    answered by the binding, which resolves `false`. */}
			<div class="controls">
				<button
					type="button"
					class="secondary"
					data-testid={TEST_IDS.previous}
					onClick={() => buttons.previous()}
				>
					Back
				</button>
				<button
					type="button"
					data-testid={TEST_IDS.primary}
					data-action={primary()}
					onClick={() => buttons.primary(primary())}
				>
					{PRIMARY_LABELS[primary()]}
				</button>

				<span class="spacer" />

				<button
					type="button"
					class="secondary"
					data-testid={TEST_IDS.reset}
					onClick={() => buttons.reset()}
				>
					Reset
				</button>
				<For each={controller.resets}>
					{(name) => (
						<button
							type="button"
							class="secondary"
							data-testid={TEST_IDS.resetTo}
							data-preset={name}
							onClick={() => buttons.resetTo(name)}
						>
							Reset to {name}
						</button>
					)}
				</For>
				<button
					type="button"
					class="secondary"
					data-testid={TEST_IDS.cancel}
					onClick={() => buttons.cancel()}
				>
					Cancel
				</button>
			</div>

			<div class="controls">
				<button
					type="button"
					class="secondary"
					data-testid={TEST_IDS.validate}
					onClick={() => buttons.validate()}
				>
					Validate
				</button>
				<For each={[false, true]}>
					{(updateStatuses) => (
						<button
							type="button"
							class="secondary"
							data-testid={TEST_IDS.validateAll}
							data-update-statuses={String(updateStatuses)}
							onClick={() => buttons.validateAll(updateStatuses)}
						>
							{updateStatuses
								? "Validate all and mark the steps"
								: "Validate all"}
						</button>
					)}
				</For>
			</div>
			<Show when={runner().summary}>
				{(summary) => (
					<pre class="data" data-testid={TEST_IDS.validationSummary}>
						{JSON.stringify(summary())}
					</pre>
				)}
			</Show>

			{/* What the binding derives, and what the buttons started. */}
			<p class="description" {...loadingAttributes(wizard.loading)}>
				validating: {String(wizard.isValidating)} · submitting:{" "}
				{String(wizard.isSubmitting)} · navigating:{" "}
				{String(wizard.isNavigating)} · loading a step:{" "}
				{String(wizard.isLoadingStep)} · entering: {String(wizard.isEntering)}
			</p>
			<p class="description" {...navigationAttributes(wizard.navigation)}>
				can go next: {String(wizard.canGoNext)} · can go back:{" "}
				{String(wizard.canGoPrevious)} · first step:{" "}
				{String(wizard.isFirstStep)} · last step: {String(wizard.isLastStep)}
			</p>
			<ol class="actions">
				<For each={runner().actions}>
					{(action) => (
						<li
							data-testid={TEST_IDS.action}
							data-action-id={action.id}
							data-action-kind={action.kind}
							data-action-state={action.state}
							data-action-error={action.error}
						>
							{action.kind}: {action.state}
						</li>
					)}
				</For>
			</ol>

			<pre class="data" data-testid={TEST_IDS.data}>
				{JSON.stringify(wizard.data)}
			</pre>
		</section>
	);
}

/** One field of the current step: its label, control(s) and validation error. */
function Field(props: {
	field: FieldSpec<WizardData>;
	wizard: Wizard<WizardData>;
	/** The context of the scenario instance: options may depend on it. */
	context: WizardContext | undefined;
}) {
	// Both are fixed for the life of this component: `<For>` creates one
	// `Field` per field spec, so reading them outside JSX loses nothing.
	const field = props.field;
	const wizard = props.wizard;
	const context = props.context;

	const shown = () => toControlValue(field, wizard.data, context);
	// What a select or a radio group offers at the moment.
	const options = () => fieldOptions(field, wizard.data, context);
	const write = (control: string | boolean) =>
		wizard.actions.updateField(field.name, fromControlValue(field, control));
	const error = () => wizard.validationErrors?.[field.name];

	// Solid does not control inputs: `value={…}` is assigned when the expression
	// changes and never compared with what the element holds. These two refs do
	// the comparing, so a control shows the wizard data after every state change
	// (typing, reset(), cancel()). `createEffect` runs after rendering, when the
	// `<option>`s of a `<select>` exist and its value can be applied.
	const showValue = (
		control: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement,
	) =>
		createEffect(() => {
			// The whole data, not one property: the options of a select depend
			// on it, and a select loses its value when its options are replaced.
			const data = wizard.data;
			// Compare what the two mean, not the text: writing "1" over a typed
			// "1.0" or a half-typed "-" would fight the user in a number input.
			if (!controlShowsValue(field, control.value, data, context)) {
				control.value = String(toControlValue(field, data, context));
			}
		});
	const showChecked = (input: HTMLInputElement) =>
		createEffect(() => {
			input.checked =
				field.kind === "radio" ? shown() === input.value : shown() === true;
		});

	const validationError = (
		<Show when={error() !== undefined}>
			<p
				class="error"
				data-testid={TEST_IDS.validationError}
				data-field={field.name}
			>
				{error()}
			</p>
		</Show>
	);

	switch (field.kind) {
		case "checkbox":
			return (
				<div class="choices">
					<label>
						<input
							type="checkbox"
							data-testid={TEST_IDS.fieldInput}
							data-field={field.name}
							data-kind={field.kind}
							ref={showChecked}
							onChange={(event) => write(event.currentTarget.checked)}
						/>
						{field.label}
					</label>
					{validationError}
				</div>
			);
		case "radio":
			return (
				<fieldset class="choices">
					<legend>{field.label}</legend>
					<For each={options()}>
						{(option) => (
							<label>
								<input
									type="radio"
									name={field.name}
									value={option.value}
									data-testid={TEST_IDS.fieldInput}
									data-field={field.name}
									data-kind={field.kind}
									ref={showChecked}
									onChange={() => write(option.value)}
								/>
								{option.label}
							</label>
						)}
					</For>
					{validationError}
				</fieldset>
			);
		case "select":
			return (
				<label>
					<span>{field.label}</span>
					<select
						data-testid={TEST_IDS.fieldInput}
						data-field={field.name}
						data-kind={field.kind}
						ref={showValue}
						onChange={(event) => write(event.currentTarget.value)}
					>
						<option value="">Select…</option>
						<For each={options()}>
							{(option) => <option value={option.value}>{option.label}</option>}
						</For>
					</select>
					{validationError}
				</label>
			);
		case "textarea":
			return (
				<label>
					<span>{field.label}</span>
					<textarea
						data-testid={TEST_IDS.fieldInput}
						data-field={field.name}
						data-kind={field.kind}
						ref={showValue}
						onInput={(event) => write(event.currentTarget.value)}
					/>
					{validationError}
				</label>
			);
		default:
			return (
				<label>
					<span>{field.label}</span>
					<input
						type={field.kind}
						data-testid={TEST_IDS.fieldInput}
						data-field={field.name}
						data-kind={field.kind}
						ref={showValue}
						onInput={(event) => write(event.currentTarget.value)}
					/>
					{validationError}
				</label>
			);
	}
}
