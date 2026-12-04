import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import type { StepId, ValidationSummary } from "@wizardkit/core";
import {
	type AnyScenario,
	getScenario,
	type ScenarioInstance,
} from "@wizardkit/example-scenarios";
import {
	expectQuietConsole,
	watchConsole,
} from "@wizardkit/example-scenarios/testing";
import { type UseWizardReturn, useWizard } from "@wizardkit/vue";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
	defineComponent,
	h,
	onMounted,
	type PropType,
	ref,
	toRaw,
	watch,
} from "vue";
import {
	createRouter,
	createWebHistory,
	type Router,
	RouterView,
	useRoute,
	useRouter,
} from "vue-router";
import type { UrlSyncedFixture } from "@wizardkit/example-scenarios/scenarios/scale/url-synced/fixture";
import {
	type StepRouter,
	stepOfPath,
	stepPath,
} from "@wizardkit/example-scenarios/scenarios/scale/url-synced/router";
import type { SignupData } from "@wizardkit/example-scenarios/scenarios/scale/url-synced/types";

// Dedicated test of the "url-synced" scenario in a real binding: `useWizard`
// in a Vue component, vue-router on the History API of jsdom. The headless
// twin is `examples/scenarios/tests/url-synced.test.ts`.
//
// The wizard drives the URL through the router of its context, as in the
// walkthroughs. Here the router is vue-router, and the URL drives the wizard
// too: the browser's Back and Forward, and a deep link.

const scenario = getScenario("url-synced") as AnyScenario;

const ACCOUNT = stepPath("account");
const TEAM = stepPath("team");
const PLAN = stepPath("plan");
const CONFIRM = stepPath("confirm");

const account = { workEmail: "grace@example.com", password: "cobol-1959" };
const team = { teamName: "Compilers", teamSize: "11-50" as const };

/**
 * vue-router as the `router` of the wizard context. Both methods return a
 * promise, so the step's `onEnter` (and with it the wizard's navigation)
 * waits until the address bar has changed.
 */
function stepRouterOf(router: Router): StepRouter {
	return {
		async navigate(path) {
			// A navigation that a guard refuses resolves with the failure.
			const failure = await router.push(path);
			if (failure) {
				throw failure;
			}
		},
		back: () =>
			new Promise<void>((resolve) => {
				const stop = router.afterEach(() => {
					stop();
					resolve();
				});
				router.back();
			}),
		current: () => router.currentRoute.value.path,
		// vue-router keeps the entry behind the current one in history.state.
		behind: () => {
			const behind = router.options.history.state.back;
			return typeof behind === "string" ? behind : null;
		},
	};
}

/**
 * Where a deep link may lead: the requested step when it is open and every
 * step before it is valid, otherwise the first invalid step.
 */
async function resolveDeepLink(
	validateAll: () => Promise<ValidationSummary>,
	requested: StepId | null,
): Promise<StepId> {
	const summary = await validateAll();
	const open = summary.steps.map((step) => step.stepId);
	const firstInvalid = summary.firstInvalidStepId;
	if (requested === null || !open.includes(requested)) {
		return firstInvalid ?? (open[open.length - 1] as StepId);
	}
	if (
		firstInvalid !== null &&
		open.indexOf(firstInvalid) < open.indexOf(requested)
	) {
		return firstInvalid;
	}
	return requested;
}

/** What the tests look at besides the page. Set by the mounted wizard. */
let wizard: UseWizardReturn<SignupData> | undefined;
let errors: string[] = [];

/** The wizard itself. Mounted once the address bar shows its first step. */
const SignupWizard = defineComponent({
	props: {
		requested: { type: String as PropType<StepId | null>, default: null },
		invitation: {
			type: Object as PropType<Partial<SignupData>>,
			default: () => ({}),
		},
	},
	setup(props) {
		const router = useRouter();
		const route = useRoute();
		const fixture: UrlSyncedFixture = { router: stepRouterOf(router) };
		const instance = scenario.create(
			undefined,
			fixture,
		) as unknown as ScenarioInstance<SignupData>;
		const { state, validation, navigation, loading, actions } = useWizard({
			definition: instance.definition,
			initialData: { ...instance.initialData, ...toRaw(props.invitation) },
			context: instance.context,
			// A failed validation is shown from `validationErrors`.
			onError: (error) => {
				if (error.name !== "WizardValidationError") {
					errors.push(error.message);
				}
			},
		});
		wizard = { state, validation, navigation, loading, actions };
		const opened = ref(false);

		// The address bar drives the wizard: the browser's Back and Forward.
		watch(
			() => route.path,
			async (path) => {
				const step = stepOfPath(path);
				// Not a step: the user is leaving. The wizard's own doing: while it
				// navigates, `currentStepId` still names the step it is leaving,
				// so the URL its hook has just set looks like somebody else's.
				if (
					step === null ||
					loading.isNavigating.value ||
					step === state.currentStepId.value
				) {
					return;
				}
				// The step before this one in the wizard's history: Back, which
				// does not validate. Anything else is a jump, which does.
				const moved =
					navigation.stepHistory.value.at(-2) === step
						? await navigation.goPrevious()
						: await navigation.goTo(step);
				if (!moved) {
					// Refused: the entry the browser moved to shows the step the
					// wizard stayed on.
					await router.replace(stepPath(state.currentStepId.value));
				}
			},
		);

		// A deep link: decide where it may lead and go there. The first step
		// is not being submitted, so it is not validated on the way out.
		onMounted(async () => {
			const target = await resolveDeepLink(
				actions.validateAll,
				props.requested,
			);
			if (target !== state.currentStepId.value) {
				await navigation.goTo(target, { skipValidation: true });
			}
			opened.value = true;
		});

		return () =>
			h("section", { "data-testid": "wizard", "data-opened": opened.value }, [
				h("output", { "data-testid": "step" }, state.currentStepId.value),
				h(
					"output",
					{ "data-testid": "errors" },
					JSON.stringify(validation.validationErrors.value ?? {}),
				),
			]);
	},
});

/**
 * The route component of `/signup/:step`. It reads the address bar before
 * the wizard exists, because building the wizard enters its first step,
 * whose `onEnter` shows its own URL. The wizard starts on its first step
 * whatever the URL says, so the entry of a deep link becomes that step's:
 * the jump to the requested step is then an ordinary navigation, and Back
 * returns to the start of the wizard.
 */
function signupPage(invitation: Partial<SignupData>) {
	return defineComponent({
		setup() {
			const router = useRouter();
			const route = useRoute();
			const requested = stepOfPath(route.path);
			const ready = ref(false);
			onMounted(async () => {
				if (route.path !== ACCOUNT) {
					await router.replace(ACCOUNT);
				}
				ready.value = true;
			});
			return () =>
				ready.value ? h(SignupWizard, { requested, invitation }) : null;
		},
	});
}

let wrapper: VueWrapper | undefined;
let router: Router | undefined;

beforeEach(() => {
	watchConsole();
	wizard = undefined;
	errors = [];
	// Every test starts in a tab that shows the landing page.
	window.history.replaceState(null, "", "/");
});

afterEach(() => {
	try {
		wrapper?.unmount();
		wrapper = undefined;
		// The router listens to `popstate` on the window until it is told not to.
		router?.options.history.destroy();
		router = undefined;
	} finally {
		expectQuietConsole();
	}
});

const stepOnPage = (): string | undefined =>
	document.body.querySelector('[data-testid="step"]')?.textContent ?? undefined;

/** Polls until the page shows `step` and the address bar shows `path`. */
async function shows(step: StepId, path: string): Promise<void> {
	await vi.waitFor(() => {
		expect(stepOnPage()).toBe(step);
		expect(window.location.pathname).toBe(path);
		// The deep link, if any, has been followed.
		expect(
			document.body
				.querySelector('[data-testid="wizard"]')
				?.getAttribute("data-opened"),
		).toBe("true");
		expect(wizard?.loading.isNavigating.value).toBe(false);
	});
	await flushPromises();
}

/**
 * Opens `path` in the tab. Without `from` the tab starts there, as it does
 * for a typed address or a link opened in a new tab. With `from` the user
 * was on that page of the application and followed a link.
 */
async function open(
	path: string,
	invitation: Partial<SignupData> = {},
	from?: string,
): Promise<UseWizardReturn<SignupData>> {
	// A new document: the entry the tab is on now shows where it starts.
	window.history.replaceState(null, "", from ?? path);
	router = createRouter({
		history: createWebHistory(),
		routes: [
			{ path: "/", component: { render: () => h("p", "Landing page") } },
			{ path: "/signup/:step", component: signupPage(invitation) },
		],
	});
	wrapper = mount(defineComponent({ render: () => h(RouterView) }), {
		global: { plugins: [router] },
		attachTo: document.body,
	});
	await router.isReady();
	if (from !== undefined) {
		await router.push(path);
	}
	await vi.waitFor(() => expect(wizard).toBeDefined());
	return wizard as UseWizardReturn<SignupData>;
}

/** The entries vue-router keeps around the current one. */
const around = (): { back: unknown; forward: unknown } => ({
	back: window.history.state?.back ?? null,
	forward: window.history.state?.forward ?? null,
});

/** From the landing page to the plan step, nothing chosen there. */
async function toPlan(): Promise<UseWizardReturn<SignupData>> {
	const { navigation, actions } = await open(ACCOUNT, {}, "/");
	await shows("account", ACCOUNT);
	actions.updateData((data) => ({ ...data, ...account }));
	expect(await navigation.goNext()).toBe(true);
	await shows("team", TEAM);
	actions.updateData((data) => ({ ...data, ...team }));
	expect(await navigation.goNext()).toBe(true);
	await shows("plan", PLAN);
	return wizard as UseWizardReturn<SignupData>;
}

describe("url-synced with vue-router: the wizard drives the URL", () => {
	it("pushes one entry per step, and its Back is the browser's Back", async () => {
		const { navigation } = await toPlan();
		expect(around()).toEqual({ back: TEAM, forward: null });

		expect(await navigation.goPrevious()).toBe(true);
		await shows("team", TEAM);

		// One step back in the history, not a new entry: Forward is the plan.
		expect(around()).toEqual({ back: ACCOUNT, forward: PLAN });
		expect(navigation.stepHistory.value).toEqual(["account", "team"]);
		expect(errors).toEqual([]);
	});

	it("leaves the address bar alone when a move is refused", async () => {
		const { navigation, validation } = await toPlan();

		// No plan chosen.
		expect(await navigation.goNext()).toBe(false);
		await shows("plan", PLAN);

		expect(validation.validationErrors.value).toEqual({
			plan: "Choose a plan",
		});
		expect(around()).toEqual({ back: TEAM, forward: null });
	});
});

describe("url-synced with vue-router: the browser's Back and Forward", () => {
	it("Back is the wizard's Back, and an incomplete step does not hold it", async () => {
		const { navigation, validation, state } = await toPlan();

		window.history.back();
		await shows("team", TEAM);

		expect(navigation.stepHistory.value).toEqual(["account", "team"]);
		expect(validation.validationErrors.value).toBeUndefined();
		expect(state.stepStatuses.value).toMatchObject({
			team: "completed",
			plan: "visited",
		});
		// The wizard followed the address bar and did not touch it.
		expect(around()).toEqual({ back: ACCOUNT, forward: PLAN });
		expect(errors).toEqual([]);
	});

	it("Forward returns to the step, through the validation of the one it leaves", async () => {
		const { navigation } = await toPlan();
		window.history.back();
		await shows("team", TEAM);

		window.history.forward();
		await shows("plan", PLAN);

		expect(navigation.stepHistory.value).toEqual(["account", "team", "plan"]);
		expect(around()).toEqual({ back: TEAM, forward: null });
		expect(errors).toEqual([]);
	});

	it("Forward is refused while the step is invalid, and the address bar is put back", async () => {
		const { actions, validation, state } = await toPlan();
		window.history.back();
		await shows("team", TEAM);
		actions.updateField("teamName", "");

		window.history.forward();
		await vi.waitFor(() =>
			expect(validation.validationErrors.value).toEqual({
				teamName: "Name your team",
			}),
		);
		await shows("team", TEAM);

		expect(state.stepStatuses.value.team).toBe("error");
		expect(errors).toEqual([]);
	});

	it("Back past the first step unmounts the wizard, and Forward starts a new one", async () => {
		const { navigation } = await toPlan();
		expect(await navigation.goPrevious()).toBe(true);
		await shows("team", TEAM);
		expect(await navigation.goPrevious()).toBe(true);
		await shows("account", ACCOUNT);
		const first = wizard;

		window.history.back();
		await vi.waitFor(() => {
			expect(window.location.pathname).toBe("/");
			expect(stepOnPage()).toBeUndefined();
		});
		expect(document.body.textContent).toContain("Landing page");

		window.history.forward();
		await shows("account", ACCOUNT);

		// Another wizard, with nothing filled in: the route component was
		// destroyed with the page.
		expect(wizard).not.toBe(first);
		expect(wizard?.state.data.value.workEmail).toBe("");
		expect(errors).toEqual([]);
	});
});

describe("url-synced with vue-router: a deep link", () => {
	it("opens on the requested step when every step before it is valid", async () => {
		// An invited user: the account and the team are known.
		const { state, validation, navigation } = await open(PLAN, {
			...account,
			...team,
		});
		await shows("plan", PLAN);

		// One entry for the start of the wizard, one for the step.
		expect(around()).toEqual({ back: ACCOUNT, forward: null });
		expect(validation.validationErrors.value).toBeUndefined();
		expect(navigation.stepHistory.value).toEqual(["account", "plan"]);
		expect(state.stepStatuses.value).toMatchObject({
			account: "visited",
			team: "pristine",
			plan: "active",
		});
		expect(errors).toEqual([]);

		// Back returns to the start of the wizard.
		window.history.back();
		await shows("account", ACCOUNT);
	});

	it("is redirected to the first invalid step when an earlier step is not valid", async () => {
		const { validation } = await open(CONFIRM, account);
		await shows("team", TEAM);

		expect(around()).toEqual({ back: ACCOUNT, forward: null });
		// A redirect is not a failed submit: no errors are shown yet.
		expect(validation.validationErrors.value).toBeUndefined();
		expect(errors).toEqual([]);
	});

	it("stays on the first step when nothing is filled in", async () => {
		const { navigation } = await open(PLAN);
		await shows("account", ACCOUNT);

		expect(around()).toEqual({ back: null, forward: null });
		expect(navigation.stepHistory.value).toEqual(["account"]);
		expect(errors).toEqual([]);
	});

	it("does not open a step that is skipped: a free plan has no billing page", async () => {
		await open(stepPath("billing"), { ...account, ...team, plan: "free" });
		await shows("confirm", CONFIRM);

		expect(around()).toEqual({ back: ACCOUNT, forward: null });
		expect(errors).toEqual([]);
	});
});
