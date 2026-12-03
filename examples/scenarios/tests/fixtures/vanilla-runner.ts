import {
	type NavigationOutcome,
	type WizardData,
	WizardMachine,
	type WizardState,
} from "@wizardkit/core";
import {
	type AnyScenario,
	controlShowsValue,
	createRunnerController,
	type FieldSpec,
	fieldOptions,
	fromControlValue,
	GOTO_OPTIONS,
	type GoToOptionName,
	type LoadingFlags,
	loadingAttributes,
	type NavigationFlags,
	navigationAttributes,
	PRIMARY_LABELS,
	primaryAction,
	type RunnerBinding,
	type ScenarioCreateOptions,
	type ScenarioFixture,
	TEST_IDS,
	toControlValue,
	visibleFields,
} from "../../src";

export interface VanillaRunnerOptions {
	/** Passed to `scenario.create()`. */
	createOptions?: ScenarioCreateOptions;
	/** The fixture of the walkthrough run, passed to `scenario.create()`. */
	fixture?: ScenarioFixture;
	/**
	 * `"sync"` re-renders inside the state change; `"deferred"` re-renders in
	 * a later task, the way a framework batches its updates. Default `"sync"`.
	 */
	render?: "sync" | "deferred";
	/**
	 * Replaces methods of the binding the buttons call. For tests of what the
	 * driver does with a binding that breaks its contract.
	 */
	patchBinding?: (binding: RunnerBinding) => Partial<RunnerBinding>;
}

type Attributes = Record<string, string | boolean | undefined>;

/**
 * Creates an element; `true` sets a bare attribute, `false` and `undefined`
 * omit it, as the frameworks do.
 */
function h<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	attributes: Attributes = {},
	...children: Array<Node | string>
): HTMLElementTagNameMap[K] {
	const element = document.createElement(tag);
	for (const [name, value] of Object.entries(attributes)) {
		if (value !== false && value !== undefined) {
			element.setAttribute(name, value === true ? "" : value);
		}
	}
	element.append(...children);
	return element;
}

/**
 * Reference implementation of the `data-testid` contract from the README: a
 * `ScenarioRunner` in plain DOM, re-rendered from scratch on every change.
 * The framework runners in the example apps render the same elements; this
 * one exists to test the DOM driver without them.
 *
 * It sits on `WizardMachine` and does itself what a binding does for a
 * runner: navigation that resolves a boolean, the loading flags and the
 * asynchronously derived navigation flags.
 *
 * It is a second implementation on purpose, not a copy of
 * `WizardStateManager`: the scenarios package depends on the core alone, and
 * a runner that shares no code with `@wizardkit/state` is what tells a bug
 * of the bindings from a bug of the core. It is the runner `"vanilla"`: a
 * `knownIssue` marker with `runners: ["bindings"]` leaves it out, and the
 * marked step must pass here.
 *
 * Where it deliberately differs from the manager:
 *
 * - Both compute the navigation flags "latest wins": every change of what
 *   they depend on starts a computation and an older result is dropped.
 *   This runner commits the three answers together; the manager commits
 *   what has answered a task after the first answer when another question
 *   is still waiting, so while a resolver is slow its `canGoPrevious` and
 *   `availableSteps` are fresher than these. A step that asserts the flags
 *   while a resolver or a guard is in flight asserts only what both show.
 *
 * Where it does the same as the manager, in its own code: `isNavigating` is
 * on for the whole of a `cancel()`, whatever settles meanwhile; a second
 * `cancel()` joins the one that is pending; a cancel that a `reset()`
 * superseded leaves the flags of the session after it alone; and the
 * navigation flags are computed again only when something they depend on
 * has changed (the data, the step, the statuses, the history), not for a
 * state change that is only a validation verdict. A resolver that fails is
 * therefore reported by this computation once per such change, and not once
 * more by a `goTo()` that validates the step before it leaves it.
 *
 * Where it does the same as the bindings: a navigation resolves `true` only
 * when the machine resolved `"done"`, and `false` for a move that was
 * vetoed, superseded or dropped for its data; on a completed wizard
 * `canGoNext` and `canGoPrevious` are `false`.
 */
export function mountVanillaRunner(
	container: HTMLElement,
	scenario: AnyScenario,
	options: VanillaRunnerOptions = {},
): { unmount: () => Promise<void> } {
	const controller = createRunnerController(
		scenario,
		options.createOptions,
		options.fixture,
	);
	const instance = controller.instance;
	const context = instance.context ?? {};

	// Runner-local state.
	const gotoOptions: Record<GoToOptionName, boolean> = {
		skipValidation: false,
		skipGuards: false,
		skipLifecycle: false,
	};

	// False while the machine is being constructed (it can emit from inside
	// its constructor, before `machine` is assigned) and after unmount.
	let mounted = false;
	let renderQueued = false;
	const update = (): void => {
		if (!mounted) {
			return;
		}
		if (options.render !== "deferred") {
			render();
		} else if (!renderQueued) {
			renderQueued = true;
			setTimeout(() => {
				renderQueued = false;
				render();
			}, 0);
		}
	};

	const machine = new WizardMachine<WizardData>(
		instance.definition,
		context,
		instance.initialData,
		{
			onStateChange: (state) => {
				if (navigationInputsChanged(state)) {
					recomputeNavigation();
				}
				update();
			},
			onError: controller.onError,
			onDataChange: controller.onDataChange,
		},
		instance.plugins,
	);

	// ---- what a binding adds to the machine ----

	// The three flags a binding raises around its own calls. reset() and
	// cancel() force them off and forget the calls that were in flight.
	const inFlight = { isValidating: 0, isSubmitting: 0, isNavigating: 0 };
	let epoch = 0;
	/** The machine's cancel() this runner is waiting for, to tell a join. */
	let pendingCancel: Promise<void> | null = null;
	const track = async <R>(
		flagName: keyof typeof inFlight,
		operation: () => Promise<R>,
	): Promise<R> => {
		const startedIn = epoch;
		inFlight[flagName] += 1;
		update();
		try {
			return await operation();
		} finally {
			if (startedIn === epoch) {
				inFlight[flagName] -= 1;
				update();
			}
		}
	};
	const forceIdle = (): void => {
		epoch += 1;
		inFlight.isValidating = 0;
		inFlight.isSubmitting = 0;
		inFlight.isNavigating = 0;
		update();
	};
	const loading = (): LoadingFlags => ({
		isValidating: inFlight.isValidating > 0,
		isSubmitting: inFlight.isSubmitting > 0,
		isNavigating: inFlight.isNavigating > 0,
		isLoadingStep: machine.snapshot.isLoadingStep,
		isEntering: machine.snapshot.isEntering,
	});

	// Derived from the machine after every state change, asynchronously.
	let navigation: NavigationFlags = {
		canGoNext: !machine.snapshot.progress.isLastStep,
		canGoPrevious: false,
		isFirstStep: true,
		isLastStep: machine.snapshot.progress.isLastStep,
		availableSteps: [],
	};
	// What the flags depend on, as of the last computation that was started.
	let navigationInputs: {
		data: WizardData;
		stepId: string;
		statuses: unknown;
		canGoBack: boolean;
		path: string;
	} | null = null;
	function navigationInputsChanged(state: WizardState<WizardData>): boolean {
		if (!mounted) {
			return true;
		}
		const next = {
			data: state.data,
			stepId: state.currentStepId,
			statuses: state.stepStatuses,
			canGoBack: state.canGoBack,
			path: JSON.stringify([machine.history, machine.visited]),
		};
		const previous = navigationInputs;
		navigationInputs = next;
		return (
			previous === null ||
			previous.data !== next.data ||
			previous.stepId !== next.stepId ||
			previous.statuses !== next.statuses ||
			previous.canGoBack !== next.canGoBack ||
			previous.path !== next.path
		);
	}
	let navigationRun = 0;
	function recomputeNavigation(): void {
		if (!mounted) {
			// Called from inside the machine's constructor: nothing to ask yet.
			return;
		}
		navigationRun += 1;
		const run = navigationRun;
		void Promise.all([
			machine.getNextStepId(),
			machine.getPreviousStepId(),
			machine.getAvailableSteps(),
		]).then(
			([next, previous, availableSteps]) => {
				if (run !== navigationRun) {
					return;
				}
				// Every move is refused on a completed wizard.
				const completed = machine.snapshot.isCompleted;
				navigation = {
					canGoNext: next !== null && !completed,
					canGoPrevious: previous !== null && !completed,
					isFirstStep:
						machine.snapshot.currentStepId ===
						instance.definition.initialStepId,
					isLastStep: next === null,
					availableSteps,
				};
				update();
			},
			(error: unknown) => {
				controller.onError(
					error instanceof Error ? error : new Error(String(error)),
				);
			},
		);
	}

	/** Navigation resolves whether the wizard moved and never rejects. */
	const moved = (operation: Promise<NavigationOutcome>): Promise<boolean> =>
		operation.then(
			(outcome) => outcome === "done",
			() => false,
		);
	const binding: RunnerBinding = {
		goNext: () => moved(track("isNavigating", () => machine.goNext())),
		goPrevious: () => moved(track("isNavigating", () => machine.goPrevious())),
		goTo: (stepId, jumpOptions) =>
			moved(track("isNavigating", () => machine.goTo(stepId, jumpOptions))),
		submit: () => moved(track("isSubmitting", () => machine.submit())),
		reset: (data) => {
			forceIdle();
			machine.reset(data);
		},
		cancel: async () => {
			let cancelling: Promise<void> | undefined;
			if (pendingCancel) {
				// The machine hands back the promise of its pending cancel to a
				// call that joins it: that cancel holds the flag already.
				cancelling = machine.cancel();
				if (cancelling === pendingCancel) {
					return cancelling;
				}
			}
			epoch += 1;
			const startedIn = epoch;
			inFlight.isValidating = 0;
			inFlight.isSubmitting = 0;
			inFlight.isNavigating = 1;
			update();
			cancelling ??= machine.cancel();
			pendingCancel = cancelling;
			try {
				await cancelling;
			} finally {
				if (pendingCancel === cancelling) {
					pendingCancel = null;
				}
				// After a reset during the cancel the flags belong to the new
				// session: a cancel that was superseded leaves them alone.
				if (startedIn === epoch) {
					forceIdle();
				}
			}
		},
		validate: () =>
			track("isValidating", async () => {
				await machine.validate();
			}),
		validateAll: (validateOptions) =>
			track("isValidating", () => machine.validateAll(validateOptions)),
		preloadStep: (stepId) => machine.preloadStep(stepId).catch(() => {}),
		updateData: (updater) => machine.updateData(updater),
	};
	const buttons = controller.buttons({
		...binding,
		...options.patchBinding?.(binding),
	});

	/** What the user typed into the field's `<input>`, if one is rendered. */
	const typedText = (name: string): string | undefined =>
		Array.from(
			container.querySelectorAll<HTMLInputElement>(
				`input[data-testid="${TEST_IDS.fieldInput}"]`,
			),
		).find((input) => input.getAttribute("data-field") === name)?.value;

	const fieldControls = (field: FieldSpec<WizardData>): HTMLElement => {
		const data = machine.snapshot.data;
		const value = toControlValue(field, data, context);
		const write = (control: string | boolean): void =>
			machine.updateField(field.name, fromControlValue(field, control));
		const contract = {
			"data-testid": TEST_IDS.fieldInput,
			"data-field": field.name,
			"data-kind": field.kind,
		};

		switch (field.kind) {
			case "checkbox": {
				const input = h("input", { ...contract, type: "checkbox" });
				input.checked = value === true;
				input.addEventListener("change", () => write(input.checked));
				return h("label", {}, input, field.label);
			}
			case "radio": {
				const group = h("fieldset", {}, h("legend", {}, field.label));
				for (const option of fieldOptions(field, data, context)) {
					const input = h("input", {
						...contract,
						type: "radio",
						name: field.name,
						value: option.value,
					});
					input.checked = value === option.value;
					input.addEventListener("change", () => write(option.value));
					group.append(h("label", {}, input, option.label));
				}
				return group;
			}
			case "select": {
				const select = h(
					"select",
					contract,
					h("option", { value: "" }, "Select…"),
					...fieldOptions(field, data, context).map((option) =>
						h("option", { value: option.value }, option.label),
					),
				);
				select.value = String(value);
				select.addEventListener("change", () => write(select.value));
				return h("label", {}, field.label, select);
			}
			case "textarea": {
				const textarea = h("textarea", contract);
				textarea.value = String(value);
				textarea.addEventListener("input", () => write(textarea.value));
				return h("label", {}, field.label, textarea);
			}
			default: {
				const input = h("input", { ...contract, type: field.kind });
				// Everything is rendered from scratch, so the text of the previous
				// input is carried over while it means the stored value: a
				// half-typed "1.0" must not snap back to "1".
				const typed = typedText(field.name);
				input.value =
					typed !== undefined && controlShowsValue(field, typed, data, context)
						? typed
						: String(value);
				input.addEventListener("input", () => write(input.value));
				return h("label", {}, field.label, input);
			}
		}
	};

	const button = (
		attributes: Attributes,
		label: string,
		onClick: () => void,
	): HTMLButtonElement => {
		const element = h("button", { type: "button", ...attributes }, label);
		element.addEventListener("click", onClick);
		return element;
	};

	function render(): void {
		if (!mounted) {
			return;
		}
		const snapshot = machine.snapshot;
		const runner = controller.getSnapshot();
		const step = snapshot.currentStepId;
		const action = primaryAction(snapshot.progress);

		const steps = controller.steps.map(({ id, title }) =>
			h(
				"li",
				{},
				button(
					{
						"data-testid": TEST_IDS.step,
						"data-step-id": id,
						// The raw status, no fallback: a step without one is a defect
						// the driver reports.
						"data-status": snapshot.stepStatuses[id],
					},
					title,
					() => buttons.step(id, gotoOptions),
				),
				button(
					{ "data-testid": TEST_IDS.preload, "data-step-id": id },
					"Preload",
					() => buttons.preload(id),
				),
			),
		);

		const jumpOptions = GOTO_OPTIONS.map((option) => {
			const checkbox = h("input", {
				type: "checkbox",
				"data-testid": TEST_IDS.gotoOption,
				"data-option": option,
				"data-checked": String(gotoOptions[option]),
			});
			checkbox.checked = gotoOptions[option];
			checkbox.addEventListener("change", () => {
				gotoOptions[option] = checkbox.checked;
				update();
			});
			return h("label", {}, checkbox, option);
		});

		const errors = Object.entries(snapshot.validationErrors ?? {}).map(
			([field, message]) =>
				h(
					"p",
					{ "data-testid": TEST_IDS.validationError, "data-field": field },
					message,
				),
		);

		container.replaceChildren(
			h(
				"section",
				{
					"data-testid": TEST_IDS.root,
					"data-scenario": scenario.id,
					"data-step": step,
					"data-completed": String(snapshot.isCompleted),
					"data-valid": String(snapshot.isValid),
					"data-work": JSON.stringify(runner.work),
				},
				h("h2", {}, scenario.title),
				h(
					"div",
					{
						"data-testid": TEST_IDS.progress,
						"data-percentage": String(snapshot.progress.percentage),
					},
					`${snapshot.progress.percentage}%`,
				),
				h("div", loadingAttributes(loading())),
				h("div", navigationAttributes(navigation)),
				h("ol", {}, ...steps),
				h("fieldset", {}, h("legend", {}, "Jump options"), ...jumpOptions),
				h(
					"form",
					{},
					...visibleFields(scenario, step, snapshot.data).map(fieldControls),
				),
				...errors,
				...(runner.banner === null
					? []
					: [
							h(
								"p",
								{ "data-testid": TEST_IDS.errorBanner, role: "alert" },
								runner.banner,
							),
						]),
				h(
					"div",
					{},
					button({ "data-testid": TEST_IDS.previous }, "Back", () =>
						buttons.previous(),
					),
					button(
						{ "data-testid": TEST_IDS.primary, "data-action": action },
						PRIMARY_LABELS[action],
						() => buttons.primary(action),
					),
					button({ "data-testid": TEST_IDS.reset }, "Reset", () =>
						buttons.reset(),
					),
					...controller.resets.map((name) =>
						button(
							{ "data-testid": TEST_IDS.resetTo, "data-preset": name },
							`Reset to ${name}`,
							() => buttons.resetTo(name),
						),
					),
					button({ "data-testid": TEST_IDS.cancel }, "Cancel", () =>
						buttons.cancel(),
					),
					button({ "data-testid": TEST_IDS.validate }, "Validate", () =>
						buttons.validate(),
					),
					...[false, true].map((updateStatuses) =>
						button(
							{
								"data-testid": TEST_IDS.validateAll,
								"data-update-statuses": String(updateStatuses),
							},
							updateStatuses ? "Validate all and mark" : "Validate all",
							() => buttons.validateAll(updateStatuses),
						),
					),
				),
				...(runner.summary === null
					? []
					: [
							h(
								"pre",
								{ "data-testid": TEST_IDS.validationSummary },
								JSON.stringify(runner.summary),
							),
						]),
				h(
					"ol",
					{},
					...runner.actions.map((record) =>
						h(
							"li",
							{
								"data-testid": TEST_IDS.action,
								"data-action-id": String(record.id),
								"data-action-kind": record.kind,
								"data-action-state": record.state,
								"data-action-error": record.error,
							},
							`${record.kind}: ${record.state}`,
						),
					),
				),
				h(
					"pre",
					{ "data-testid": TEST_IDS.data },
					JSON.stringify(snapshot.data),
				),
			),
		);
	}

	const unsubscribe = controller.subscribe(update);
	mounted = true;
	recomputeNavigation();
	render();

	return {
		unmount: async () => {
			mounted = false;
			unsubscribe();
			container.replaceChildren();
			await machine.destroy();
		},
	};
}
