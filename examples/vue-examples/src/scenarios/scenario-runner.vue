<script setup lang="ts">
import type { StepId, StepStatus, WizardData } from "@wizardkit/core";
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
import { useWizard } from "@wizardkit/vue";
import {
	computed,
	type Directive,
	onScopeDispose,
	reactive,
	shallowRef,
	toRaw,
} from "vue";
import Button from "@/components/ui/button.vue";
import Card from "@/components/ui/card.vue";

// Generic renderer for any scenario of `@wizardkit/example-scenarios`. The
// elements marked with `data-testid` follow the runner contract documented in
// `examples/scenarios/README.md`; the scenario walkthroughs drive them.
const props = defineProps<{
	scenario: AnyScenario;
	createOptions?: ScenarioCreateOptions;
	/** The fixture of a walkthrough run. Without it the scenario builds its own. */
	fixture?: ScenarioFixture;
}>();

// Read once: the wizard is built once per mount, so a later prop change must
// not show another scenario's fields around the same wizard. To switch
// scenario or start over, remount the runner with a new `key`.
//
// The controller calls `scenario.create()` and keeps what belongs to the
// runner and not to the wizard: the banner, the action log and the scenario
// code that is still running.
//
// `toRaw`: a prop may arrive as a reactive proxy (it does from
// `mount(…, { props })`), and everything read through a proxy is a proxy
// again. The scenario must get the fixture itself: its storage hands the
// wizard plain objects, and a proxy cannot be cloned by `structuredClone`.
const controller = createRunnerController(
	toRaw(props.scenario),
	toRaw(props.createOptions),
	toRaw(props.fixture),
);
const mounted = controller.scenario;
const instance = controller.instance;

type Field = FieldSpec<WizardData>;
type ValueControl = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

// The controller's snapshot is replaced on every change.
const runner = shallowRef(controller.getSnapshot());
onScopeDispose(
	controller.subscribe(() => {
		runner.value = controller.getSnapshot();
	}),
);
// The options the step buttons pass to `goTo`.
const gotoOptions = reactive<Record<GoToOptionName, boolean>>({
	skipValidation: false,
	skipGuards: false,
	skipLifecycle: false,
});

const { state, validation, navigation, loading, actions } =
	useWizard<WizardData>({
		definition: instance.definition,
		initialData: instance.initialData,
		context: instance.context,
		plugins: instance.plugins,
		// Validation failures are shown from `validationErrors`; everything else
		// (a refused move, a throwing hook or service) goes to the banner.
		onError: controller.onError,
		// The dependent fields of the scenario, written with updateData.
		onDataChange: controller.onDataChange,
	});

// The click handlers of the contract buttons. The controller logs every
// action and checks what the binding answers: a boolean from navigation and
// submit(), nothing from reset().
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

const fields = computed(() =>
	visibleFields(mounted, state.currentStepId.value, state.data.value),
);
const errors = computed(() => validation.validationErrors.value ?? {});
// Errors whose key is not a field of this step (form-level messages): they
// have no control to sit next to, so they are listed under the form.
const otherErrors = computed(() => {
	const rendered = new Set(fields.value.map((field) => field.name));
	return Object.entries(errors.value).filter(([key]) => !rendered.has(key));
});
// `progress.isLastStep` is the machine's synchronous flag. Not
// `navigation.isLastStep`, which the binding recomputes asynchronously.
const primary = computed(() => primaryAction(state.progress.value));
const isBusy = computed(
	() =>
		loading.isNavigating.value ||
		loading.isSubmitting.value ||
		loading.isValidating.value ||
		loading.isLoadingStep.value ||
		loading.isEntering.value ||
		runner.value.work.length > 0,
);
// What the binding derives, for the two elements that show it.
const loadingFlags = computed(() => ({
	isValidating: loading.isValidating.value,
	isSubmitting: loading.isSubmitting.value,
	isNavigating: loading.isNavigating.value,
	isLoadingStep: loading.isLoadingStep.value,
	isEntering: loading.isEntering.value,
}));
const navigationFlags = computed(() => ({
	canGoNext: navigation.canGoNext.value,
	canGoPrevious: navigation.canGoPrevious.value,
	isFirstStep: navigation.isFirstStep.value,
	isLastStep: navigation.isLastStep.value,
	availableSteps: navigation.availableSteps.value,
}));

const stepTitle = (stepId: StepId): string =>
	instance.definition.steps[stepId]?.meta?.title ?? stepId;

// ---- field controls: they show the wizard data and only call updateField ----

const contract = (field: Field) => ({
	"data-testid": TEST_IDS.fieldInput,
	"data-field": field.name,
	"data-kind": field.kind,
});
const controlValue = (field: Field) =>
	toControlValue(field, state.data.value, instance.context);
// What a select or a radio group offers at the moment.
const options = (field: Field) =>
	fieldOptions(field, state.data.value, instance.context);
const textValue = (field: Field): string => String(controlValue(field));
const isChecked = (field: Field): boolean => controlValue(field) === true;

const write = (field: Field, control: string | boolean): void => {
	actions.updateField(field.name, fromControlValue(field, control));
};
const writeValue = (field: Field, event: Event): void => {
	write(field, (event.target as ValueControl).value);
};
const writeChecked = (field: Field, event: Event): void => {
	write(field, (event.target as HTMLInputElement).checked);
};

// Shows the wizard data in an `<input>`, in place of `:value`. Vue re-applies
// a `value` binding on every render, so it would write "1" over a half-typed
// "1.0" as soon as the data holds 1, and "1.05" typed key by key would end as
// "15". The text is left alone while it already means the data value.
const showValue = (input: HTMLInputElement, field: Field): void => {
	const data = state.data.value;
	if (!controlShowsValue(field, input.value, data, instance.context)) {
		input.value = String(toControlValue(field, data, instance.context));
	}
};
const vWizardValue: Directive<HTMLInputElement, Field> = {
	beforeMount: (input, binding) => showValue(input, binding.value),
	updated: (input, binding) => showValue(input, binding.value),
};

const setGotoOption = (option: GoToOptionName, event: Event): void => {
	gotoOptions[option] = (event.target as HTMLInputElement).checked;
};

// ---- presentation ----

const inputClass =
	"mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500";
const invalidClass = "border-red-500";

const statusClass: Record<StepStatus, string> = {
	pristine: "bg-gray-100 text-gray-600",
	active: "bg-blue-100 text-blue-700",
	visited: "bg-sky-50 text-sky-700",
	completed: "bg-green-100 text-green-700",
	error: "bg-red-100 text-red-700",
	skipped: "bg-gray-100 text-gray-400 line-through",
};
</script>

<template>
	<section
		:data-testid="TEST_IDS.root"
		:data-scenario="mounted.id"
		:data-step="state.currentStepId.value"
		:data-completed="String(state.isCompleted.value)"
		:data-valid="String(validation.isValid.value)"
		:data-work="JSON.stringify(runner.work)"
		:aria-busy="isBusy"
		class="lg:grid-cols-[1fr_320px] grid gap-6 items-start"
	>
		<Card class="p-8">
			<div class="flex items-baseline justify-between gap-4 mb-2">
				<h3 class="text-xl font-semibold text-gray-900">
					{{ stepTitle(state.currentStepId.value) }}
				</h3>
				<span class="text-sm text-gray-500 whitespace-nowrap tabular-nums">
					{{ isBusy ? "Working…" : `${state.progress.value.percentage}%` }}
				</span>
			</div>

			<div
				:data-testid="TEST_IDS.progress"
				:data-percentage="state.progress.value.percentage"
				class="h-2 bg-gray-200 rounded-full overflow-hidden mb-6"
				role="progressbar"
				aria-valuemin="0"
				aria-valuemax="100"
				:aria-valuenow="state.progress.value.percentage"
			>
				<div
					class="h-full bg-blue-500 transition-all"
					:style="{ width: `${state.progress.value.percentage}%` }"
				/>
			</div>

			<p
				v-if="state.isCompleted.value"
				class="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700"
			>
				Wizard completed. Reset to start over.
			</p>

			<p
				v-if="runner.banner !== null"
				:data-testid="TEST_IDS.errorBanner"
				role="alert"
				class="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
			>{{ runner.banner }}</p>

			<form class="space-y-4" novalidate @submit.prevent>
				<p v-if="fields.length === 0" class="text-sm text-gray-500 italic">
					This step has no fields.
				</p>

				<div v-for="field in fields" :key="field.name">
					<label
						v-if="field.kind === 'checkbox'"
						class="flex items-center gap-2 text-sm text-gray-700"
					>
						<input
							type="checkbox"
							v-bind="contract(field)"
							:checked="isChecked(field)"
							class="accent-blue-600"
							@change="writeChecked(field, $event)"
						/>
						<span>{{ field.label }}</span>
					</label>

					<fieldset v-else-if="field.kind === 'radio'" class="space-y-2">
						<legend class="text-sm font-medium text-gray-700">
							{{ field.label }}
						</legend>
						<label
							v-for="option in options(field)"
							:key="option.value"
							:class="[
								'flex items-center gap-3 rounded-lg border px-3 py-2 text-sm cursor-pointer transition',
								textValue(field) === option.value
									? 'border-blue-500 bg-blue-50'
									: 'border-gray-200 hover:bg-gray-50',
							]"
						>
							<input
								type="radio"
								v-bind="contract(field)"
								:name="field.name"
								:value="option.value"
								:checked="textValue(field) === option.value"
								class="accent-blue-600"
								@change="write(field, option.value)"
							/>
							<span>{{ option.label }}</span>
						</label>
					</fieldset>

					<label v-else class="block">
						<span class="text-sm font-medium text-gray-700">
							{{ field.label }}
						</span>
						<select
							v-if="field.kind === 'select'"
							v-bind="contract(field)"
							:value="textValue(field)"
							:class="[inputClass, errors[field.name] && invalidClass]"
							@change="writeValue(field, $event)"
						>
							<option value="">Select…</option>
							<option
								v-for="option in options(field)"
								:key="option.value"
								:value="option.value"
							>
								{{ option.label }}
							</option>
						</select>
						<textarea
							v-else-if="field.kind === 'textarea'"
							v-bind="contract(field)"
							:value="textValue(field)"
							rows="3"
							:class="[inputClass, errors[field.name] && invalidClass]"
							@input="writeValue(field, $event)"
						/>
						<input
							v-else
							v-wizard-value="field"
							:type="field.kind"
							v-bind="contract(field)"
							:class="[inputClass, errors[field.name] && invalidClass]"
							@input="writeValue(field, $event)"
						/>
					</label>

					<p
						v-if="errors[field.name]"
						:data-testid="TEST_IDS.validationError"
						:data-field="field.name"
						class="mt-1 text-sm text-red-600"
					>{{ errors[field.name] }}</p>
				</div>

				<p
					v-for="[key, message] in otherErrors"
					:key="key"
					:data-testid="TEST_IDS.validationError"
					:data-field="key"
					class="text-sm text-red-600"
				>{{ message }}</p>
			</form>

			<!-- Contract buttons are never disabled: a refused action reports why. -->
			<div class="flex flex-wrap gap-3 mt-8 pt-6 border-t">
				<Button
					type="button"
					variant="outline"
					:data-testid="TEST_IDS.previous"
					@click="buttons.previous()"
				>
					Back
				</Button>
				<Button
					type="button"
					:data-testid="TEST_IDS.primary"
					:data-action="primary"
					:class="primary === 'submit' ? 'bg-green-600 hover:bg-green-700' : ''"
					@click="buttons.primary(primary)"
				>
					{{ PRIMARY_LABELS[primary] }}
				</Button>

				<div class="flex-1" />

				<Button
					type="button"
					variant="outline"
					class="text-blue-700 border-blue-300 hover:bg-blue-50"
					:data-testid="TEST_IDS.reset"
					@click="buttons.reset()"
				>
					Reset
				</Button>
				<Button
					v-for="name in controller.resets"
					:key="name"
					type="button"
					variant="outline"
					class="text-blue-700 border-blue-300 hover:bg-blue-50"
					:data-testid="TEST_IDS.resetTo"
					:data-preset="name"
					@click="buttons.resetTo(name)"
				>
					Reset to {{ name }}
				</Button>
				<Button
					type="button"
					variant="outline"
					class="text-amber-700 border-amber-300 hover:bg-amber-50"
					:data-testid="TEST_IDS.cancel"
					@click="buttons.cancel()"
				>
					Cancel
				</Button>
			</div>

			<div class="flex flex-wrap gap-3 mt-3">
				<Button
					type="button"
					variant="outline"
					:data-testid="TEST_IDS.validate"
					@click="buttons.validate()"
				>
					Validate
				</Button>
				<Button
					v-for="updateStatuses in [false, true]"
					:key="String(updateStatuses)"
					type="button"
					variant="outline"
					:data-testid="TEST_IDS.validateAll"
					:data-update-statuses="String(updateStatuses)"
					@click="buttons.validateAll(updateStatuses)"
				>
					{{ updateStatuses ? "Validate all and mark the steps" : "Validate all" }}
				</Button>
			</div>
			<pre
				v-if="runner.summary !== null"
				:data-testid="TEST_IDS.validationSummary"
				class="mt-3 rounded-md bg-gray-50 p-3 text-xs text-gray-700 whitespace-pre-wrap break-all"
			>{{ JSON.stringify(runner.summary) }}</pre>
		</Card>

		<Card class="p-6 space-y-6">
			<div>
				<h3 class="font-semibold text-sm mb-3">Steps</h3>
				<ol class="space-y-1">
					<li
						v-for="({ id: stepId }, index) in controller.steps"
						:key="stepId"
						class="flex items-stretch gap-1"
					>
						<button
							type="button"
							:data-testid="TEST_IDS.step"
							:data-step-id="stepId"
							:data-status="state.stepStatuses.value[stepId]"
							:aria-current="
								stepId === state.currentStepId.value ? 'step' : undefined
							"
							:class="[
								'flex min-w-0 flex-1 items-center justify-between gap-2 rounded-md px-2 py-1.5 text-left text-sm transition hover:bg-gray-50',
								stepId === state.currentStepId.value
									? 'font-semibold text-blue-600'
									: 'text-gray-700',
							]"
							@click="buttons.step(stepId, gotoOptions)"
						>
							<span>{{ index + 1 }}. {{ stepTitle(stepId) }}</span>
							<span
								:class="[
									'rounded-full px-2 py-0.5 text-xs font-medium',
									statusClass[state.stepStatuses.value[stepId]],
								]"
							>
								{{ state.stepStatuses.value[stepId] }}
							</span>
						</button>
						<button
							type="button"
							:data-testid="TEST_IDS.preload"
							:data-step-id="stepId"
							:title="`Preload ${stepTitle(stepId)}`"
							class="rounded-md px-2 text-xs text-gray-500 transition hover:bg-gray-50"
							@click="buttons.preload(stepId)"
						>
							Preload
						</button>
					</li>
				</ol>
			</div>

			<div class="border-t pt-4 space-y-2" role="group" aria-label="Jump options">
				<h3 class="font-semibold text-sm">Jump options</h3>
				<p class="text-xs text-gray-500">
					Passed to <code>goTo()</code> when a step above is clicked.
				</p>
				<label
					v-for="option in GOTO_OPTIONS"
					:key="option"
					class="flex items-center gap-2 text-sm text-gray-700"
				>
					<input
						type="checkbox"
						:data-testid="TEST_IDS.gotoOption"
						:data-option="option"
						:data-checked="String(gotoOptions[option])"
						:checked="gotoOptions[option]"
						class="accent-blue-600"
						@change="setGotoOption(option, $event)"
					/>
					<code>{{ option }}</code>
				</label>
			</div>

			<!-- What the binding derives, and what the buttons started. -->
			<div class="border-t pt-4 grid grid-cols-2 gap-4 text-xs text-gray-600">
				<dl v-bind="loadingAttributes(loadingFlags)">
					<dt class="font-semibold text-gray-700 mb-1">Loading</dt>
					<dd v-for="(on, name) in loadingFlags" :key="name">
						{{ name }}: {{ on }}
					</dd>
				</dl>
				<dl v-bind="navigationAttributes(navigationFlags)">
					<dt class="font-semibold text-gray-700 mb-1">Navigation</dt>
					<dd>canGoNext: {{ navigationFlags.canGoNext }}</dd>
					<dd>canGoPrevious: {{ navigationFlags.canGoPrevious }}</dd>
					<dd>isFirstStep: {{ navigationFlags.isFirstStep }}</dd>
					<dd>isLastStep: {{ navigationFlags.isLastStep }}</dd>
				</dl>
			</div>

			<div class="border-t pt-4 text-xs text-gray-600">
				<h3 class="font-semibold text-sm text-gray-900 mb-2">Actions</h3>
				<p v-if="runner.actions.length === 0">None yet.</p>
				<ol>
					<li
						v-for="action in runner.actions"
						:key="action.id"
						:data-testid="TEST_IDS.action"
						:data-action-id="action.id"
						:data-action-kind="action.kind"
						:data-action-state="action.state"
						:data-action-error="action.error"
					>
						{{ action.id }}. {{ action.kind }}: {{ action.state }}
					</li>
				</ol>
			</div>

			<div class="border-t pt-4">
				<h3 class="font-semibold text-sm mb-2">Data</h3>
				<pre
					:data-testid="TEST_IDS.data"
					class="rounded-md bg-gray-50 p-3 text-xs text-gray-700 whitespace-pre-wrap break-all"
				>{{ JSON.stringify(state.data.value) }}</pre>
			</div>
		</Card>
	</section>
</template>
