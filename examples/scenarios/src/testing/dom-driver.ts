import type {
	StepStatus,
	ValidationSummary,
	WizardData,
} from "@wizardkit/core";
import {
	fromControlValue,
	GOTO_OPTIONS,
	LOADING_ATTRIBUTES,
	NAVIGATION_ATTRIBUTES,
	PRIMARY_LABELS,
	TEST_IDS,
	toControlValue,
	visibleFields,
} from "../runner-contract";
import type { RunnerActionKind, RunnerActionState } from "../runner-controller";
import type {
	ActionOutcome,
	AnyScenario,
	DriverAction,
	FieldSpec,
	FieldValue,
	LoadingFlags,
	NavigationFlags,
	ObservedState,
	RunnerId,
	WizardDriver,
} from "../types";
import { assertFieldValue } from "./field-values";

export interface DomDriverOptions {
	/**
	 * Which runner is rendered: `"react"`, `"react-strict"`, `"vue"`,
	 * `"svelte-runes"`, `"svelte-store"`, `"solid"`, or `"vanilla"` for the
	 * reference runner. A `knownIssue` marker can be limited to some of them,
	 * so the driver has to know. There is no default: a runner taken for
	 * another one would be held to the wrong markers.
	 */
	runner: Exclude<RunnerId, "machine">;
	/**
	 * Where to look for the runner's root element. Default: `document.body`.
	 * The runner must be attached to the document: Solid and React delegate
	 * events to it. Create the driver for a freshly mounted runner: the first
	 * time it sees the root, it expects that no button has been clicked yet.
	 */
	container?: ParentNode;
	/**
	 * Unmounts the runner. `dispose()` calls it, at the end of a run and
	 * before a `remount`. Without it the driver cannot run a walkthrough that
	 * remounts, and unmounting stays the test's job.
	 */
	unmount?: () => void | Promise<void>;
	/**
	 * Runs every asynchronous driver operation (a gesture, a wait for an
	 * action, a read, an idle wait). Use it to adapt the test environment
	 * while the driver talks to the UI. Default: runs the operation as is.
	 */
	wrap?: <R>(operation: () => Promise<R>) => Promise<R>;
	/** How long a gesture or an awaited action may take, in ms. Default 2000. */
	timeoutMs?: number;
	/** Pause between two polls, in ms. Default 5. */
	intervalMs?: number;
}

/** Thrown when the rendered runner does not follow the `data-testid` contract. */
export class RunnerContractError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "RunnerContractError";
	}
}

type Control = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** Every status the machine gives a step. From a record, so none is missed. */
const STEP_STATUSES: string[] = Object.keys({
	pristine: true,
	active: true,
	visited: true,
	completed: true,
	error: true,
	skipped: true,
} satisfies Record<StepStatus, true>);

const ACTION_KINDS: string[] = Object.keys({
	next: true,
	submit: true,
	previous: true,
	goTo: true,
	reset: true,
	cancel: true,
	validate: true,
	validateAll: true,
	preload: true,
} satisfies Record<RunnerActionKind, true>);

const ACTION_STATES: string[] = Object.keys({
	pending: true,
	ok: true,
	refused: true,
	error: true,
} satisfies Record<RunnerActionState, true>);

interface LoggedAction {
	id: number;
	kind: string;
	state: RunnerActionState;
	error: string | null;
}

/**
 * Another way to type the same number: "2.0" for 2, "2.50" for 2.5. A user
 * passes through such a text on the way to "2.05". `undefined` when there is
 * none worth typing (an exponent such as 1e21).
 */
function looseSpelling(value: number): string | undefined {
	const canonical = String(value);
	if (!/^-?\d+(\.\d+)?$/.test(canonical)) {
		return undefined;
	}
	return canonical.includes(".") ? `${canonical}0` : `${canonical}.0`;
}

/**
 * DOM driver: runs a walkthrough against a rendered `ScenarioRunner` using
 * nothing but the `data-testid` contract documented in the README, so the
 * same driver serves the React, Vue, Svelte and Solid runners.
 *
 * It uses no testing library and no fixed sleeps: every wait polls the DOM
 * until a condition holds or `timeoutMs` expires.
 */
export function createDomDriver(
	scenario: AnyScenario,
	options: DomDriverOptions,
): WizardDriver {
	const container = options.container ?? document.body;
	const wrap = options.wrap ?? ((operation) => operation());
	const timeoutMs = options.timeoutMs ?? 2000;
	const intervalMs = options.intervalMs ?? 5;

	const pause = (): Promise<void> =>
		new Promise((resolve) => setTimeout(resolve, intervalMs));

	/**
	 * Lets the current task end. The frameworks render in microtasks, and so
	 * does everything the wizard does once a promise has settled: at the start
	 * of the next task all of it has happened, and the page is in one piece.
	 */
	const nextTask = (): Promise<void> =>
		new Promise((resolve) => setTimeout(resolve, 0));

	/** Polls `attempt` until it returns without throwing. */
	const waitFor = async <R>(attempt: () => R): Promise<R> => {
		const deadline = Date.now() + timeoutMs;
		for (;;) {
			try {
				return attempt();
			} catch (error) {
				if (Date.now() >= deadline) {
					throw error;
				}
			}
			await pause();
		}
	};

	// ---- lookups (always from the live DOM: frameworks replace elements) ----

	// False until the driver has seen the root once. The driver is created for
	// a freshly mounted runner, so that first look must find no action logged.
	let sawRoot = false;
	// How many actions this driver started. The log must hold exactly these.
	let startedCount = 0;
	let disposed = false;
	// How each logged action ended, as first seen: a settled action stays so.
	const endings = new Map<number, RunnerActionState>();

	const root = (): HTMLElement => {
		const found = container.querySelectorAll<HTMLElement>(
			`[data-testid="${TEST_IDS.root}"]`,
		);
		const element = found[0];
		if (!element) {
			throw new RunnerContractError(
				`no [data-testid="${TEST_IDS.root}"] element is rendered`,
			);
		}
		if (found.length > 1) {
			throw new RunnerContractError(
				`${found.length} [data-testid="${TEST_IDS.root}"] elements are rendered; the driver needs exactly one (unmount the previous runner)`,
			);
		}
		if (element.getAttribute("data-scenario") !== scenario.id) {
			throw new RunnerContractError(
				`the runner renders scenario "${element.getAttribute("data-scenario")}", expected "${scenario.id}" in data-scenario`,
			);
		}
		if (!sawRoot) {
			const logged = element.querySelectorAll(
				`[data-testid="${TEST_IDS.action}"]`,
			).length;
			if (logged > 0) {
				throw new RunnerContractError(
					`a freshly mounted runner must have an empty action log, but ${logged} action(s) are logged (create the driver right after mounting the runner)`,
				);
			}
			const ticked = element.querySelector(
				`[data-testid="${TEST_IDS.gotoOption}"]:not([data-checked="false"])`,
			);
			if (ticked) {
				throw new RunnerContractError(
					`a freshly mounted runner must have every goTo option unticked, but "${ticked.getAttribute("data-option")}" has data-checked="${ticked.getAttribute("data-checked")}"`,
				);
			}
			sawRoot = true;
		}
		return element;
	};

	/** Every element with this test id inside the root, in DOM order. */
	const all = (testId: string): HTMLElement[] =>
		Array.from(
			root().querySelectorAll<HTMLElement>(`[data-testid="${testId}"]`),
		);

	/** The only element with this test id (and attribute value, if given). */
	const one = (testId: string, name?: string, value?: string): HTMLElement => {
		const found = all(testId).filter(
			(element) => name === undefined || element.getAttribute(name) === value,
		);
		if (found.length !== 1) {
			const selector =
				name === undefined
					? `[data-testid="${testId}"]`
					: `[data-testid="${testId}"][${name}="${value}"]`;
			throw new RunnerContractError(
				`expected exactly one ${selector}, found ${found.length}`,
			);
		}
		return found[0] as HTMLElement;
	};

	const describeElement = (element: HTMLElement): string =>
		`[data-testid="${element.getAttribute("data-testid")}"]`;

	const attribute = (element: HTMLElement, name: string): string => {
		const value = element.getAttribute(name);
		if (value === null) {
			throw new RunnerContractError(
				`${describeElement(element)} has no ${name} attribute`,
			);
		}
		return value;
	};

	/** An attribute that must read "true" or "false". */
	const flag = (element: HTMLElement, name: string): boolean => {
		const value = attribute(element, name);
		if (value !== "true" && value !== "false") {
			throw new RunnerContractError(
				`${describeElement(element)} has ${name}="${value}", expected "true" or "false"`,
			);
		}
		return value === "true";
	};

	/** An attribute or a text that must be JSON. */
	const json = (text: string, what: string): unknown => {
		try {
			return JSON.parse(text);
		} catch {
			throw new RunnerContractError(
				`${what} must be JSON, got: ${text.slice(0, 80)}`,
			);
		}
	};

	const stringList = (text: string, what: string): string[] => {
		const value = json(text, what);
		if (
			!Array.isArray(value) ||
			value.some((item) => typeof item !== "string")
		) {
			throw new RunnerContractError(
				`${what} must be a JSON array of strings, got: ${text.slice(0, 80)}`,
			);
		}
		return value as string[];
	};

	const controlsOf = (name: string): Control[] =>
		all(TEST_IDS.fieldInput).filter(
			(element): element is Control =>
				element.getAttribute("data-field") === name,
		);

	// ---- reading ----

	/**
	 * The option values a field declares, when they do not depend on anything.
	 * Options that are a function may read the context of the scenario
	 * instance, which only the runner has: the driver then takes the rendered
	 * ones for what the field offers.
	 */
	const declaredOptions = (
		spec: FieldSpec<WizardData>,
	): string[] | undefined =>
		(spec.kind === "select" || spec.kind === "radio") &&
		typeof spec.options !== "function"
			? spec.options.map((option) => option.value)
			: undefined;

	/** Option values as rendered: none empty, none twice. */
	const checkRendered = (
		spec: FieldSpec<WizardData>,
		values: string[],
	): string[] => {
		if (values.includes("") || new Set(values).size !== values.length) {
			throw new RunnerContractError(
				`${spec.kind} field "${spec.name}" must render options with distinct, non-empty values, but renders ${JSON.stringify(values)}`,
			);
		}
		return values;
	};

	/**
	 * Checks that a field is rendered with the controls the contract asks for.
	 * Returns what they show and, for a select or a radio group, the option
	 * values they offer.
	 */
	const readField = (
		spec: FieldSpec<WizardData>,
		controls: Control[],
	): { shown: FieldValue; offered?: string[] } => {
		for (const control of controls) {
			if (control.getAttribute("data-kind") !== spec.kind) {
				throw new RunnerContractError(
					`control of field "${spec.name}" has data-kind="${control.getAttribute("data-kind")}", expected "${spec.kind}"`,
				);
			}
		}
		const declared = declaredOptions(spec);
		if (spec.kind === "radio") {
			const values = controls.map((control) => control.value);
			if (declared && values.join("\n") !== declared.join("\n")) {
				throw new RunnerContractError(
					`radio field "${spec.name}" must render one control per option ${JSON.stringify(declared)}, in this order, but renders ${JSON.stringify(values)}`,
				);
			}
			const checked = controls.filter(
				(control) => (control as HTMLInputElement).checked,
			);
			if (checked.length > 1) {
				throw new RunnerContractError(
					`radio field "${spec.name}" has ${checked.length} controls checked`,
				);
			}
			return {
				shown: checked[0]?.value ?? "",
				offered: checkRendered(spec, values),
			};
		}
		if (controls.length !== 1) {
			throw new RunnerContractError(
				`field "${spec.name}" must render exactly one control, found ${controls.length}`,
			);
		}
		const first = controls[0] as Control;
		if (spec.kind === "checkbox") {
			return {
				shown: fromControlValue(spec, (first as HTMLInputElement).checked),
			};
		}
		if (spec.kind === "select") {
			const values = Array.from(
				(first as HTMLSelectElement).options,
				(option) => option.value,
			);
			const expected = declared ? ["", ...declared] : undefined;
			if (
				values[0] !== "" ||
				(expected && values.join("\n") !== expected.join("\n"))
			) {
				throw new RunnerContractError(
					`select field "${spec.name}" must offer the placeholder ${declared ? `and the options ${JSON.stringify(declared)}, in this order` : "first, then its options"}, but offers ${JSON.stringify(values)}`,
				);
			}
			return {
				shown: first.value,
				offered: checkRendered(spec, values.slice(1)),
			};
		}
		return { shown: fromControlValue(spec, first.value) };
	};

	const readData = (): WizardData => {
		const text = one(TEST_IDS.data).textContent ?? "";
		try {
			return JSON.parse(text) as WizardData;
		} catch {
			throw new RunnerContractError(
				`[data-testid="${TEST_IDS.data}"] must contain JSON.stringify(data), got: ${text.slice(0, 80)}`,
			);
		}
	};

	/**
	 * The action log: ids 1, 2, 3, … in order, one entry per started action.
	 * Checks its shape only; `readActions` also refuses a broken binding.
	 */
	const readLog = (): LoggedAction[] => {
		const actions = all(TEST_IDS.action).map((element, index) => {
			const id = attribute(element, "data-action-id");
			if (id !== String(index + 1)) {
				throw new RunnerContractError(
					`the action log must number its entries 1, 2, 3, … in order, but entry ${index + 1} has data-action-id="${id}"`,
				);
			}
			const kind = attribute(element, "data-action-kind");
			if (!ACTION_KINDS.includes(kind)) {
				throw new RunnerContractError(
					`action ${id} has data-action-kind="${kind}", expected one of ${JSON.stringify(ACTION_KINDS)}`,
				);
			}
			const state = attribute(element, "data-action-state");
			if (!ACTION_STATES.includes(state)) {
				throw new RunnerContractError(
					`action ${id} has data-action-state="${state}", expected one of ${JSON.stringify(ACTION_STATES)}`,
				);
			}
			return {
				id: index + 1,
				kind,
				state: state as RunnerActionState,
				error: element.getAttribute("data-action-error"),
			};
		});
		if (actions.length !== startedCount) {
			throw new RunnerContractError(
				`the action log has ${actions.length} entries, but the driver started ${startedCount} action(s): every click on a contract button adds exactly one entry`,
			);
		}
		for (const action of actions) {
			const ending = endings.get(action.id);
			if (ending !== undefined && ending !== action.state) {
				throw new RunnerContractError(
					`action ${action.id} (${action.kind}) had settled as "${ending}" and now reads "${action.state}": a settled action never changes`,
				);
			}
			if (action.state !== "pending") {
				endings.set(action.id, action.state);
			}
		}
		return actions;
	};

	/** An action in the "error" state is not an answer of the wizard. */
	const broken = (action: LoggedAction): RunnerContractError =>
		new RunnerContractError(
			`action ${action.id} (${action.kind}) broke the binding contract: ${action.error ?? "no data-action-error given"}`,
		);

	const readActions = (): LoggedAction[] => {
		const actions = readLog();
		const failed = actions.find((action) => action.state === "error");
		if (failed) {
			throw broken(failed);
		}
		return actions;
	};

	const readLoading = (): LoadingFlags => {
		const element = one(TEST_IDS.loading);
		return {
			isValidating: flag(element, LOADING_ATTRIBUTES.isValidating),
			isSubmitting: flag(element, LOADING_ATTRIBUTES.isSubmitting),
			isNavigating: flag(element, LOADING_ATTRIBUTES.isNavigating),
			isLoadingStep: flag(element, LOADING_ATTRIBUTES.isLoadingStep),
			isEntering: flag(element, LOADING_ATTRIBUTES.isEntering),
		};
	};

	const readNavigation = (): NavigationFlags => {
		const element = one(TEST_IDS.navigation);
		return {
			canGoNext: flag(element, NAVIGATION_ATTRIBUTES.canGoNext),
			canGoPrevious: flag(element, NAVIGATION_ATTRIBUTES.canGoPrevious),
			isFirstStep: flag(element, NAVIGATION_ATTRIBUTES.isFirstStep),
			isLastStep: flag(element, NAVIGATION_ATTRIBUTES.isLastStep),
			availableSteps: stringList(
				attribute(element, NAVIGATION_ATTRIBUTES.availableSteps),
				`${NAVIGATION_ATTRIBUTES.availableSteps} of [data-testid="${TEST_IDS.navigation}"]`,
			),
		};
	};

	const readSummary = (): ValidationSummary | null => {
		const found = all(TEST_IDS.validationSummary);
		if (found.length > 1) {
			throw new RunnerContractError(
				`expected at most one [data-testid="${TEST_IDS.validationSummary}"], found ${found.length}`,
			);
		}
		const element = found[0];
		if (!element) {
			return null;
		}
		const summary = json(
			element.textContent ?? "",
			`[data-testid="${TEST_IDS.validationSummary}"]`,
		) as Partial<ValidationSummary> | null;
		if (
			typeof summary !== "object" ||
			summary === null ||
			typeof summary.valid !== "boolean" ||
			!Array.isArray(summary.invalidStepIds)
		) {
			throw new RunnerContractError(
				`[data-testid="${TEST_IDS.validationSummary}"] must contain JSON.stringify(summary) of the last validateAll()`,
			);
		}
		return summary as ValidationSummary;
	};

	const read = (): ObservedState => {
		const rootElement = root();
		const step = attribute(rootElement, "data-step");
		const completed = flag(rootElement, "data-completed");
		const work = stringList(
			attribute(rootElement, "data-work"),
			`data-work of [data-testid="${TEST_IDS.root}"]`,
		);
		const data = readData();

		const errors: Record<string, string> = {};
		for (const element of all(TEST_IDS.validationError)) {
			const key = attribute(element, "data-field");
			if (Object.keys(errors).includes(key)) {
				throw new RunnerContractError(
					`the validation error of "${key}" is rendered more than once: every entry of validationErrors must be rendered exactly once`,
				);
			}
			errors[key] = (element.textContent ?? "").trim();
		}

		const statuses: Record<string, StepStatus> = {};
		for (const element of all(TEST_IDS.step)) {
			const stepId = attribute(element, "data-step-id");
			if (stepId in statuses) {
				throw new RunnerContractError(
					`step "${stepId}" has more than one [data-testid="${TEST_IDS.step}"] button: render exactly one per step of the definition`,
				);
			}
			// The raw `stepStatuses[id]`: the machine gives every step a status,
			// so a missing one is a defect a fallback would hide.
			const status = element.getAttribute("data-status");
			if (status === null || !STEP_STATUSES.includes(status)) {
				throw new RunnerContractError(
					`the button of step "${stepId}" has data-status=${JSON.stringify(status)}: it must be state.stepStatuses["${stepId}"], one of ${JSON.stringify(STEP_STATUSES)}, with no fallback`,
				);
			}
			statuses[stepId] = status as StepStatus;
		}
		if (!(step in statuses)) {
			throw new RunnerContractError(
				`the current step "${step}" has no [data-testid="${TEST_IDS.step}"] button`,
			);
		}
		const stepIds = Object.keys(statuses);
		const preloadable = all(TEST_IDS.preload).map((element) =>
			attribute(element, "data-step-id"),
		);
		if (preloadable.join("\n") !== stepIds.join("\n")) {
			throw new RunnerContractError(
				`expected one [data-testid="${TEST_IDS.preload}"] button per step ${JSON.stringify(stepIds)}, in this order, found ${JSON.stringify(preloadable)}`,
			);
		}

		// A goTo option is a real checkbox: what it shows is what `data-checked`
		// says the runner will pass to `goTo`.
		const optionCount = all(TEST_IDS.gotoOption).length;
		if (optionCount !== GOTO_OPTIONS.length) {
			throw new RunnerContractError(
				`expected ${GOTO_OPTIONS.length} [data-testid="${TEST_IDS.gotoOption}"] checkboxes, one per goTo option, found ${optionCount}`,
			);
		}
		for (const option of GOTO_OPTIONS) {
			const checkbox = one(TEST_IDS.gotoOption, "data-option", option);
			const committed = flag(checkbox, "data-checked");
			if ((checkbox as HTMLInputElement).checked !== committed) {
				throw new RunnerContractError(
					`the goTo option "${option}" is ${(checkbox as HTMLInputElement).checked ? "ticked" : "unticked"} but its data-checked is "${committed}": the checkbox must show the runner's state`,
				);
			}
		}

		const primary = one(TEST_IDS.primary);
		const action = attribute(primary, "data-action");
		if (action !== "next" && action !== "submit") {
			throw new RunnerContractError(
				`[data-testid="${TEST_IDS.primary}"] has data-action="${action}", expected "next" or "submit"`,
			);
		}
		const label = (primary.textContent ?? "").trim();
		if (label !== PRIMARY_LABELS[action]) {
			throw new RunnerContractError(
				`the primary button has data-action="${action}" and must read "${PRIMARY_LABELS[action]}", but reads "${label}"`,
			);
		}
		for (const testId of [
			TEST_IDS.previous,
			TEST_IDS.reset,
			TEST_IDS.cancel,
			TEST_IDS.validate,
		]) {
			one(testId);
		}
		one(TEST_IDS.validateAll, "data-update-statuses", "false");
		one(TEST_IDS.validateAll, "data-update-statuses", "true");
		const presets = all(TEST_IDS.resetTo).map((element) =>
			attribute(element, "data-preset"),
		);
		if (new Set(presets).size !== presets.length) {
			throw new RunnerContractError(
				`the [data-testid="${TEST_IDS.resetTo}"] buttons must have distinct data-preset values, found ${JSON.stringify(presets)}`,
			);
		}

		// The runner must render exactly the fields the scenario declares for
		// this step and data, in order, each showing the value the data holds.
		const expected = visibleFields(scenario, step, data);
		const rendered = all(TEST_IDS.fieldInput)
			.map((control) => attribute(control, "data-field"))
			// The controls of one field sit together: a radio group.
			.filter((name, index, names) => name !== names[index - 1]);
		const expectedNames = expected
			// A radio group whose options depend on something may have none at
			// the moment, and then it has no control to be found by.
			.filter(
				(field) =>
					field.kind !== "radio" ||
					declaredOptions(field) !== undefined ||
					controlsOf(field.name).length > 0,
			)
			.map((field) => field.name);
		if (rendered.join("\n") !== expectedNames.join("\n")) {
			throw new RunnerContractError(
				`step "${step}" must render the fields ${JSON.stringify(expectedNames)} in this order, but renders ${JSON.stringify(rendered)}`,
			);
		}
		const fields: Record<string, FieldValue> = {};
		const options: Record<string, string[]> = {};
		for (const spec of expected) {
			const { shown, offered } = readField(spec, controlsOf(spec.name));
			// What the control must show for the data: the value, or "nothing
			// chosen" for a choice the field does not offer.
			const value = data[spec.name];
			const stored = offered
				? offered.includes(String(value))
					? String(value)
					: ""
				: fromControlValue(spec, toControlValue(spec, data));
			if (shown !== stored) {
				throw new RunnerContractError(
					`the control of field "${spec.name}" shows ${JSON.stringify(shown)} but the wizard data holds ${JSON.stringify(value)}${stored === value ? "" : `, which it must show as ${JSON.stringify(stored)}`}`,
				);
			}
			fields[spec.name] = shown;
			if (offered) {
				options[spec.name] = offered;
			}
		}

		const banners = all(TEST_IDS.errorBanner);
		if (banners.length > 1) {
			throw new RunnerContractError(
				`expected at most one [data-testid="${TEST_IDS.errorBanner}"], found ${banners.length}`,
			);
		}
		const percentage = attribute(one(TEST_IDS.progress), "data-percentage");
		if (percentage.trim() === "" || !Number.isFinite(Number(percentage))) {
			throw new RunnerContractError(
				`[data-testid="${TEST_IDS.progress}"] has data-percentage="${percentage}", expected a number`,
			);
		}

		const loading = readLoading();
		const actions = readActions();
		return {
			step,
			completed,
			isLastStep: action === "submit",
			isValid: flag(rootElement, "data-valid"),
			errors,
			banner: banners[0] ? (banners[0].textContent ?? "").trim() : null,
			progress: Number(percentage),
			statuses,
			data,
			fields,
			options,
			isLoadingStep: loading.isLoadingStep,
			isEntering: loading.isEntering,
			summary: readSummary(),
			work,
			unsettled: actions
				.filter((logged) => logged.state === "pending")
				.map((logged) => logged.id),
			flags: Object.entries(loading)
				.filter(([, on]) => on)
				.map(([name]) => name),
			runner: { loading, navigation: readNavigation() },
		};
	};

	// ---- writing ----

	/**
	 * Sets a control's value the way a user's typing does: through the native
	 * setter (React tracks `value` on the element itself and would otherwise
	 * see no change), followed by bubbling `input` and `change` events.
	 */
	const setValue = (control: Control, value: string): void => {
		const view = control.ownerDocument.defaultView;
		if (!view) {
			throw new RunnerContractError("the runner is not attached to a window");
		}
		const prototype =
			control.tagName === "TEXTAREA"
				? view.HTMLTextAreaElement.prototype
				: control.tagName === "SELECT"
					? view.HTMLSelectElement.prototype
					: view.HTMLInputElement.prototype;
		const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
		if (!setter) {
			throw new RunnerContractError(
				`<${control.tagName.toLowerCase()}> is not a native form control`,
			);
		}
		setter.call(control, value);
		control.dispatchEvent(new view.Event("input", { bubbles: true }));
		control.dispatchEvent(new view.Event("change", { bubbles: true }));
	};

	/**
	 * Types another spelling of the number first ("2.0" for 2). The data then
	 * holds the number already, so the runner must leave that text alone: a
	 * runner that writes the canonical "2" back turns a "2.05" typed key by key
	 * into "25".
	 */
	const typeLooseNumber = async (
		name: string,
		value: number,
	): Promise<void> => {
		const spelling = looseSpelling(value);
		if (spelling === undefined) {
			return;
		}
		setValue(controlsOf(name)[0] as Control, spelling);
		await waitFor(() => {
			const stored = readData()[name];
			if (stored !== value) {
				throw new RunnerContractError(
					`"${spelling}" was typed into the number field "${name}" but the wizard data holds ${JSON.stringify(stored)}: the control's handler must call updateField("${name}", fromControlValue(field, control.value))`,
				);
			}
		});
		// The data dump and the control are rendered in one update, so a runner
		// that overwrites the text has done so by now.
		const shown = controlsOf(name)[0]?.value;
		if (shown !== spelling) {
			throw new RunnerContractError(
				`"${spelling}" was typed into the number field "${name}" and the runner replaced it with ${JSON.stringify(shown)}: a runner must not overwrite a control's text while it already means the data value (${JSON.stringify(value)})`,
			);
		}
	};

	const fillField = async (name: string, value: unknown): Promise<void> => {
		const step = attribute(root(), "data-step");
		const spec = (scenario.fields[step] ?? []).find(
			(field) => field.name === name,
		);
		if (!spec) {
			throw new Error(
				`field "${name}" is not listed in the scenario's fields for step "${step}"`,
			);
		}
		const isChoice = spec.kind === "select" || spec.kind === "radio";
		// Before anything is written: a control that cannot hold the value
		// would drop it, and the driver would wait for it in vain.
		if (!isChoice) {
			assertFieldValue(spec, value, []);
		}

		// The field may appear as a result of the previous one (visibleWhen),
		// and so may the option that is to be chosen.
		const controls = await waitFor(() => {
			const found = controlsOf(name);
			if (found.length === 0) {
				throw new RunnerContractError(
					`no [data-testid="${TEST_IDS.fieldInput}"][data-field="${name}"] is rendered on step "${step}"`,
				);
			}
			if (isChoice) {
				assertFieldValue(spec, value, readField(spec, found).offered ?? []);
			}
			return found;
		});
		const first = controls[0] as Control;

		if (spec.kind === "checkbox") {
			if ((first as HTMLInputElement).checked !== value) {
				first.click();
			}
		} else if (spec.kind === "radio") {
			const option = controls.find((control) => control.value === value);
			if (!option) {
				throw new RunnerContractError(
					`radio field "${name}" has no control with value="${String(value)}"`,
				);
			}
			if (!(option as HTMLInputElement).checked) {
				option.click();
			}
		} else {
			if (spec.kind === "number" && typeof value === "number") {
				await typeLooseNumber(name, value);
			}
			// Looked up again: the runner may have replaced the element.
			setValue(
				controlsOf(name)[0] as Control,
				value === null ? "" : String(value),
			);
		}

		// Wait until the runner has written the value into the wizard data and
		// rendered it: the next click must not race the framework's update.
		await waitFor(() => {
			const stored = readData()[name];
			if (stored !== value) {
				throw new RunnerContractError(
					`field "${name}" was set to ${JSON.stringify(value)} but the wizard data holds ${JSON.stringify(stored)}: the control's handler must call updateField("${name}", value)`,
				);
			}
		});
	};

	/**
	 * Clicks a contract button and waits until the runner has logged the
	 * action it started. Returns the id of that action.
	 */
	const click = async (
		find: () => HTMLElement,
		kind: (button: HTMLElement) => RunnerActionKind,
	): Promise<number> => {
		const button = await waitFor(find);
		const testId = button.getAttribute("data-testid");
		if ((button as HTMLButtonElement).disabled) {
			throw new RunnerContractError(
				`[data-testid="${testId}"] is disabled; contract buttons must stay enabled`,
			);
		}
		// Whatever the log holds now must be in order before one more is added.
		readLog();
		const expectedKind = kind(button);
		const id = startedCount + 1;
		button.click();
		startedCount = id;
		try {
			return await waitFor(() => {
				const logged = readLog()[id - 1] as LoggedAction;
				if (logged.kind !== expectedKind) {
					throw new RunnerContractError(
						`clicked [data-testid="${testId}"] and action ${id} was logged as "${logged.kind}", expected "${expectedKind}"`,
					);
				}
				return id;
			});
		} catch (error) {
			if (all(TEST_IDS.action).length < id) {
				startedCount = id - 1;
				throw new RunnerContractError(
					`clicked [data-testid="${testId}"] but no action was logged: every contract button adds a [data-testid="${TEST_IDS.action}"] entry when it is clicked`,
				);
			}
			throw error;
		}
	};

	/**
	 * Changes a runner-local control (a goTo option) and waits until the
	 * runner reflects the new state in `reflects`: only then does a click use
	 * it.
	 */
	const setLocalControl = async (
		find: () => HTMLElement,
		reflects: string,
		wanted: string,
		change: (element: HTMLElement) => void,
	): Promise<void> => {
		const element = await waitFor(find);
		if (element.getAttribute(reflects) === wanted) {
			return;
		}
		change(element);
		await waitFor(() => {
			// Looked up again: the framework may have replaced the element.
			const current = find();
			if (current.getAttribute(reflects) !== wanted) {
				throw new RunnerContractError(
					`[data-testid="${current.getAttribute("data-testid")}"] must reflect its state in ${reflects}: expected "${wanted}", got "${current.getAttribute(reflects)}"`,
				);
			}
		});
	};

	const start = async (action: DriverAction): Promise<number> => {
		switch (action.do) {
			case "fill":
				await waitFor(root);
				for (const [name, value] of Object.entries(action.data)) {
					await fillField(name, value);
				}
				return 0;
			case "next":
				return click(
					() => one(TEST_IDS.primary),
					// The button does what it shows at the moment of the click.
					(button) =>
						button.getAttribute("data-action") === "submit" ? "submit" : "next",
				);
			case "previous":
				return click(
					() => one(TEST_IDS.previous),
					() => "previous",
				);
			case "back":
				throw new Error(
					'"back" is a headless-only action (the runners have no goBack control): declare environments: ["machine"] on the walkthrough',
				);
			case "goTo": {
				for (const option of GOTO_OPTIONS) {
					await setLocalControl(
						() => one(TEST_IDS.gotoOption, "data-option", option),
						"data-checked",
						String(action.options?.[option] ?? false),
						(checkbox) => checkbox.click(),
					);
				}
				return click(
					() => one(TEST_IDS.step, "data-step-id", action.step),
					() => "goTo",
				);
			}
			case "reset": {
				const preset = action.to;
				return click(
					preset === undefined
						? () => one(TEST_IDS.reset)
						: () => one(TEST_IDS.resetTo, "data-preset", preset),
					() => "reset",
				);
			}
			case "cancel":
				return click(
					() => one(TEST_IDS.cancel),
					() => "cancel",
				);
			case "validate":
				return click(
					() => one(TEST_IDS.validate),
					() => "validate",
				);
			case "validateAll":
				return click(
					() =>
						one(
							TEST_IDS.validateAll,
							"data-update-statuses",
							String(action.updateStatuses ?? false),
						),
					() => "validateAll",
				);
			case "preload":
				return click(
					() => one(TEST_IDS.preload, "data-step-id", action.step),
					() => "preload",
				);
		}
	};

	const settle = async (handle: number): Promise<ActionOutcome> => {
		if (handle === 0) {
			// `fill` is done by the time `start` returns.
			return { ok: true };
		}
		const settled = await waitFor(() => {
			const logged = readLog()[handle - 1];
			if (!logged) {
				throw new RunnerContractError(`no action ${handle} is logged`);
			}
			if (logged.state === "pending") {
				throw new RunnerContractError(
					`action ${handle} (${logged.kind}) did not settle within ${timeoutMs} ms: its entry in the action log is still "pending". Start it with "pending" when the walkthrough means to go on while it runs.`,
				);
			}
			return logged;
		});
		if (settled.state === "error") {
			throw broken(settled);
		}
		if (settled.state === "ok") {
			return { ok: true };
		}
		let reason = "no reason shown";
		try {
			const state = read();
			reason =
				state.banner ??
				(Object.keys(state.errors).length > 0
					? `validation errors ${JSON.stringify(state.errors)}`
					: reason);
		} catch {
			// The reason is only for the report.
		}
		return { ok: false, reason };
	};

	return {
		environment: "dom",
		runner: options.runner,
		start: (action) => wrap(() => start(action)),
		settle: (handle) => wrap(() => settle(handle)),
		read: () =>
			wrap(async () => {
				// Never in the middle of a task: see `nextTask`.
				await nextTask();
				return read();
			}),
		idle: () => wrap(pause),
		dispose: async () => {
			if (!disposed) {
				disposed = true;
				await options.unmount?.();
			}
		},
	};
}
