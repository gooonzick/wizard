<script lang="ts">
	import type { WizardData } from "@wizardkit/core";
	import {
		type AnyScenario,
		createRunnerController,
		GOTO_OPTIONS,
		loadingAttributes,
		navigationAttributes,
		PRIMARY_LABELS,
		primaryAction,
		type ScenarioCreateOptions,
		type ScenarioFixture,
		TEST_IDS,
		visibleFields,
	} from "@wizardkit/example-scenarios";
	import { createWizardStore } from "@wizardkit/svelte";
	import { untrack } from "svelte";
	import ScenarioField from "./ScenarioField.svelte";
	import { createRunnerState, unplacedErrors } from "./scenario-runner.svelte";

	// Renders any scenario of the catalog with the STORE API of
	// `@wizardkit/svelte`. `ScenarioRunner.svelte` is the same runner on the
	// runes API. Both follow the `data-testid` contract of
	// `examples/scenarios/README.md`, which is what the walkthrough tests drive.

	interface Props {
		scenario: AnyScenario;
		createOptions?: ScenarioCreateOptions;
		/** The fixture of a walkthrough run. Without it the scenario builds its own. */
		fixture?: ScenarioFixture;
	}

	let { scenario, createOptions, fixture }: Props = $props();

	// One wizard per mount: the props are read once, on purpose, and nothing
	// below reads them again. A later prop change must not put another
	// scenario's id and fields around this wizard. To run another scenario or
	// to start over, remount the runner with `{#key}`.
	//
	// The controller calls `scenario.create()` and keeps what belongs to the
	// runner and not to the wizard: the banner, the action log and the scenario
	// code that is still running.
	const controller = untrack(() =>
		createRunnerController(scenario, createOptions, fixture),
	);
	const mounted = controller.scenario;
	const instance = controller.instance;
	const runner = createRunnerState(controller);
	// `$wizard` is the flat aggregate of the four slices. It must be declared at
	// the top level of <script> for the `$` auto-subscription to work.
	const wizard = createWizardStore<WizardData>({
		definition: instance.definition,
		initialData: instance.initialData,
		context: instance.context,
		plugins: instance.plugins,
		onError: controller.onError,
		// The dependent fields of the scenario, written with updateData.
		onDataChange: controller.onDataChange,
	});
	// The click handlers of the contract buttons. The controller logs every
	// action and checks what the binding answers: a boolean from navigation and
	// submit(), nothing from reset().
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

	const fields = $derived(
		visibleFields(mounted, $wizard.currentStepId, $wizard.data),
	);
	const otherErrors = $derived(unplacedErrors($wizard.validationErrors, fields));
	// `progress.isLastStep` is the synchronous flag of the machine snapshot.
	// `$wizard.isLastStep` is derived asynchronously and shown further down.
	const action = $derived(primaryAction($wizard.progress));
</script>

<section
	class="panel"
	data-testid={TEST_IDS.root}
	data-scenario={mounted.id}
	data-step={$wizard.currentStepId}
	data-completed={String($wizard.isCompleted)}
	data-valid={String($wizard.isValid)}
	data-work={JSON.stringify(runner.snapshot.work)}
>
	<h2>{$wizard.currentStep.meta?.title ?? $wizard.currentStepId}</h2>
	<p class="description">{mounted.title} · {$wizard.progress.percentage}%</p>

	<div
		class="progress"
		data-testid={TEST_IDS.progress}
		data-percentage={$wizard.progress.percentage}
	>
		<span style="width: {$wizard.progress.percentage}%"></span>
	</div>

	<ol class="steps">
		{#each controller.steps as step (step.id)}
			<li>
				<button
					type="button"
					data-testid={TEST_IDS.step}
					data-step-id={step.id}
					data-status={$wizard.stepStatuses[step.id]}
					aria-current={step.id === $wizard.currentStepId ? "step" : undefined}
					onclick={() => buttons.step(step.id, runner.gotoOptions)}
				>
					{step.title}
					<small>{$wizard.stepStatuses[step.id]}</small>
				</button>
				<button
					type="button"
					class="secondary"
					data-testid={TEST_IDS.preload}
					data-step-id={step.id}
					title="Preload {step.title}"
					onclick={() => buttons.preload(step.id)}
				>
					Preload
				</button>
			</li>
		{/each}
	</ol>

	<fieldset class="inline">
		<legend>A click on a step jumps with</legend>
		{#each GOTO_OPTIONS as option (option)}
			<label class="choice">
				<input
					type="checkbox"
					data-testid={TEST_IDS.gotoOption}
					data-option={option}
					data-checked={String(runner.gotoOptions[option])}
					bind:checked={runner.gotoOptions[option]}
				/>
				{option}
			</label>
		{/each}
	</fieldset>

	{#each fields as field (field.name)}
		<ScenarioField
			{field}
			data={$wizard.data}
			context={instance.context}
			error={$wizard.validationErrors?.[field.name]}
			onwrite={(value) => wizard.actions.updateField(field.name, value)}
		/>
	{:else}
		<p class="description">This step has no fields.</p>
	{/each}

	{#each otherErrors as [key, message] (key)}
		<p class="error" data-testid={TEST_IDS.validationError} data-field={key}>
			{message}
		</p>
	{/each}

	{#if $wizard.isCompleted}
		<p class="notice">Completed. Reset to run the scenario again.</p>
	{/if}

	{#if runner.snapshot.banner !== null}
		<p class="banner" role="alert" data-testid={TEST_IDS.errorBanner}>
			{runner.snapshot.banner}
		</p>
	{/if}

	<!-- Never disabled: a refused click is reported, not prevented. -->
	<div class="controls">
		<button
			type="button"
			class="secondary"
			data-testid={TEST_IDS.previous}
			onclick={() => buttons.previous()}
		>
			Back
		</button>
		<button
			type="button"
			data-testid={TEST_IDS.primary}
			data-action={action}
			onclick={() => buttons.primary(action)}
		>
			{PRIMARY_LABELS[action]}
		</button>

		<span class="spacer"></span>

		<button
			type="button"
			class="secondary"
			data-testid={TEST_IDS.reset}
			onclick={() => buttons.reset()}
		>
			Reset
		</button>
		{#each controller.resets as name (name)}
			<button
				type="button"
				class="secondary"
				data-testid={TEST_IDS.resetTo}
				data-preset={name}
				onclick={() => buttons.resetTo(name)}
			>
				Reset to {name}
			</button>
		{/each}
		<button
			type="button"
			class="secondary"
			data-testid={TEST_IDS.cancel}
			onclick={() => buttons.cancel()}
		>
			Cancel
		</button>
	</div>

	<div class="controls">
		<button
			type="button"
			class="secondary"
			data-testid={TEST_IDS.validate}
			onclick={() => buttons.validate()}
		>
			Validate
		</button>
		{#each [false, true] as updateStatuses (updateStatuses)}
			<button
				type="button"
				class="secondary"
				data-testid={TEST_IDS.validateAll}
				data-update-statuses={String(updateStatuses)}
				onclick={() => buttons.validateAll(updateStatuses)}
			>
				{updateStatuses ? "Validate all and mark the steps" : "Validate all"}
			</button>
		{/each}
	</div>
	{#if runner.snapshot.summary !== null}
		<pre class="data" data-testid={TEST_IDS.validationSummary}>{JSON.stringify(runner.snapshot.summary)}</pre>
	{/if}

	<!-- What the binding derives, and what the buttons started. -->
	<p
		class="description"
		{...loadingAttributes({
			isValidating: $wizard.isValidating,
			isSubmitting: $wizard.isSubmitting,
			isNavigating: $wizard.isNavigating,
			isLoadingStep: $wizard.isLoadingStep,
			isEntering: $wizard.isEntering,
		})}
	>
		validating: {$wizard.isValidating} · submitting: {$wizard.isSubmitting} ·
		navigating: {$wizard.isNavigating} · loading a step: {$wizard.isLoadingStep} ·
		entering: {$wizard.isEntering}
	</p>
	<p
		class="description"
		{...navigationAttributes({
			canGoNext: $wizard.canGoNext,
			canGoPrevious: $wizard.canGoPrevious,
			isFirstStep: $wizard.isFirstStep,
			isLastStep: $wizard.isLastStep,
			availableSteps: $wizard.availableSteps,
		})}
	>
		can go next: {$wizard.canGoNext} · can go back: {$wizard.canGoPrevious} · first
		step: {$wizard.isFirstStep} · last step: {$wizard.isLastStep}
	</p>
	<ol class="actions">
		{#each runner.snapshot.actions as record (record.id)}
			<li
				data-testid={TEST_IDS.action}
				data-action-id={record.id}
				data-action-kind={record.kind}
				data-action-state={record.state}
				data-action-error={record.error}
			>
				{record.kind}: {record.state}
			</li>
		{/each}
	</ol>

	<pre class="data" data-testid={TEST_IDS.data}>{JSON.stringify($wizard.data)}</pre>
</section>
