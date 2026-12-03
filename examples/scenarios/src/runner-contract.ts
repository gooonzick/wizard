import {
	type StepId,
	type WizardContext,
	type WizardData,
	WizardValidationError,
} from "@wizardkit/core";
import type {
	AnyScenario,
	FieldOption,
	FieldSpec,
	FieldValue,
	LoadingFlags,
	NavigationFlags,
} from "./types";

/**
 * The `data-testid` contract between a `ScenarioRunner` and the DOM driver.
 * `README.md` documents every element; runners should use these constants
 * and helpers instead of retyping the strings and rules.
 */
export const TEST_IDS = {
	/** Root element of the runner. */
	root: "scenario-runner",
	/** One per form control of a rendered field. */
	fieldInput: "field-input",
	/** One per validation error. */
	validationError: "validation-error",
	/** Message of the last non-validation error; absent when there is none. */
	errorBanner: "error-banner",
	/** Primary button: Next / Finish. */
	primary: "primary",
	/** Back button: `goPrevious()`. */
	previous: "previous",
	/** One button per step of the definition: status + `goTo(step, options)`. */
	step: "step",
	/** One checkbox per `GoToOptions` flag. */
	gotoOption: "goto-option",
	reset: "reset",
	/** One button per entry of `ScenarioInstance.resets`: `reset(data)`. */
	resetTo: "reset-to",
	cancel: "cancel",
	/** `validate()`: the validation of the current step on its own. */
	validate: "validate",
	/** Two buttons: `validateAll()` with and without `updateStatuses`. */
	validateAll: "validate-all",
	/** JSON of the last `validateAll` result; absent before the first one. */
	validationSummary: "validation-summary",
	/** One button per step of the definition: `preloadStep(step)`. */
	preload: "preload",
	/** One per action a contract button started, oldest first. */
	action: "action",
	/** The binding's loading slice. */
	loading: "loading",
	/** The binding's navigation slice. */
	navigation: "navigation",
	progress: "progress",
	/** JSON dump of the wizard data. */
	data: "data",
} as const;

/** The attribute of the `loading` element that shows each flag. */
export const LOADING_ATTRIBUTES = {
	isValidating: "data-is-validating",
	isSubmitting: "data-is-submitting",
	isNavigating: "data-is-navigating",
	isLoadingStep: "data-is-loading-step",
	isEntering: "data-is-entering",
} as const satisfies Record<keyof LoadingFlags, string>;

/** The attribute of the `navigation` element that shows each property. */
export const NAVIGATION_ATTRIBUTES = {
	canGoNext: "data-can-go-next",
	canGoPrevious: "data-can-go-previous",
	isFirstStep: "data-is-first-step",
	isLastStep: "data-is-last-step",
	availableSteps: "data-available-steps",
} as const satisfies Record<keyof NavigationFlags, string>;

/**
 * The attributes of the `loading` element for the binding's loading slice.
 * Spread them onto the element.
 */
export function loadingAttributes(
	loading: LoadingFlags,
): Record<string, string> {
	return {
		"data-testid": TEST_IDS.loading,
		[LOADING_ATTRIBUTES.isValidating]: String(loading.isValidating),
		[LOADING_ATTRIBUTES.isSubmitting]: String(loading.isSubmitting),
		[LOADING_ATTRIBUTES.isNavigating]: String(loading.isNavigating),
		[LOADING_ATTRIBUTES.isLoadingStep]: String(loading.isLoadingStep),
		[LOADING_ATTRIBUTES.isEntering]: String(loading.isEntering),
	};
}

/**
 * The attributes of the `navigation` element for the binding's navigation
 * slice. Spread them onto the element.
 */
export function navigationAttributes(
	navigation: NavigationFlags,
): Record<string, string> {
	return {
		"data-testid": TEST_IDS.navigation,
		[NAVIGATION_ATTRIBUTES.canGoNext]: String(navigation.canGoNext),
		[NAVIGATION_ATTRIBUTES.canGoPrevious]: String(navigation.canGoPrevious),
		[NAVIGATION_ATTRIBUTES.isFirstStep]: String(navigation.isFirstStep),
		[NAVIGATION_ATTRIBUTES.isLastStep]: String(navigation.isLastStep),
		[NAVIGATION_ATTRIBUTES.availableSteps]: JSON.stringify(
			navigation.availableSteps,
		),
	};
}

/** The `GoToOptions` flags a runner exposes as `goto-option` checkboxes. */
export const GOTO_OPTIONS = [
	"skipValidation",
	"skipGuards",
	"skipLifecycle",
] as const;

export type GoToOptionName = (typeof GOTO_OPTIONS)[number];

/** Value of the primary button's `data-action` attribute. */
export type PrimaryAction = "next" | "submit";

/** The label of the primary button for each `data-action`. */
export const PRIMARY_LABELS = {
	next: "Next",
	submit: "Finish",
} as const satisfies Record<PrimaryAction, string>;

/**
 * What the primary button does. Uses the synchronous `progress.isLastStep`
 * of the machine snapshot, NOT the bindings' asynchronously recomputed
 * `navigation.isLastStep`: the headless driver decides the same way.
 */
export function primaryAction(progress: {
	isLastStep: boolean;
}): PrimaryAction {
	return progress.isLastStep ? "submit" : "next";
}

/** Fields rendered on `stepId` for the given data, in render order. */
export function visibleFields(
	scenario: AnyScenario,
	stepId: StepId,
	data: WizardData,
): FieldSpec<WizardData>[] {
	const fields = scenario.fields[stepId] ?? [];
	return fields.filter((field) => field.visibleWhen?.(data) ?? true);
}

/**
 * The options a `select` or `radio` offers, `[]` for any other kind of field.
 * `context` is the context of the scenario instance (`instance.context`):
 * options may depend on what a hook loaded into one of its services.
 */
export function fieldOptions(
	field: FieldSpec<WizardData>,
	data: WizardData,
	context: WizardContext = {},
): FieldOption[] {
	if (field.kind !== "select" && field.kind !== "radio") {
		return [];
	}
	return typeof field.options === "function"
		? field.options(data, context)
		: field.options;
}

/**
 * What the control of a field shows for the wizard data: the `checked` state
 * of a checkbox and the string `value` of every other control. `context` is
 * the context of the scenario instance, as for `fieldOptions`.
 *
 * A `select` or `radio` whose value is not among its current options shows
 * `""`: the placeholder of a select, no radio checked. The data keeps the
 * value; the control cannot show it.
 */
export function toControlValue(
	field: FieldSpec<WizardData>,
	data: WizardData,
	context: WizardContext = {},
): string | boolean {
	const value = data[field.name];
	if (field.kind === "checkbox") {
		return value === true;
	}
	const text = value === null || value === undefined ? "" : String(value);
	if (field.kind === "select" || field.kind === "radio") {
		return fieldOptions(field, data, context).some(
			(option) => option.value === text,
		)
			? text
			: "";
	}
	return text;
}

/**
 * The value to write with `updateField(field.name, …)` for what a control
 * holds: `checked` of a checkbox, the string `value` of anything else.
 */
export function fromControlValue(
	field: FieldSpec<WizardData>,
	control: string | boolean,
): FieldValue {
	if (field.kind === "checkbox") {
		return control === true;
	}
	const raw = String(control);
	if (field.kind === "number") {
		return raw === "" ? null : Number(raw);
	}
	return raw;
}

/**
 * Whether what a control holds already means what the data holds. While it
 * does, a runner must leave the control's text alone: a number input holds
 * "1.0" for the number 1 on the way to "1.05", and writing the canonical "1"
 * back would rewrite what the user is typing.
 *
 * Use it wherever a runner assigns a control's `value` itself (a ref, an
 * effect, a directive). `control` is `checked` for a checkbox and `value`
 * for anything else, as for `fromControlValue`.
 */
export function controlShowsValue(
	field: FieldSpec<WizardData>,
	control: string | boolean,
	data: WizardData,
	context: WizardContext = {},
): boolean {
	return (
		fromControlValue(field, control) ===
		fromControlValue(field, toControlValue(field, data, context))
	);
}

/**
 * Whether an error delivered to `onError` belongs in the error banner.
 * Validation failures do not: they are shown from `validationErrors`.
 */
export function isBannerError(error: unknown): boolean {
	return !(error instanceof WizardValidationError);
}
