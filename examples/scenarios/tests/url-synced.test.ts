import { type StepId, WizardMachine } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import type { ScenarioInstance } from "../src";
import { urlSynced } from "../src/scenarios/scale/url-synced";
import { MESSAGES } from "../src/scenarios/scale/url-synced/definition";
import type { UrlSyncedFixture } from "../src/scenarios/scale/url-synced/fixture";
import {
	createMemoryRouter,
	type MemoryRouter,
	stepOfPath,
	stepPath,
} from "../src/scenarios/scale/url-synced/router";
import {
	initialSignupData,
	type SignupData,
} from "../src/scenarios/scale/url-synced/types";

// Dedicated test of the "url-synced" scenario: the address bar drives the
// wizard. The walkthroughs cover the other direction (every step shows its
// URL). The generic runner has no address bar, so the browser's Back and
// Forward buttons and a deep link are played here, headless: a
// `WizardMachine` and the scenario's in-memory router.
//
// The two functions below are the application's half of the arrangement.
// The library has no part in it: an application listens to its router and
// calls `goPrevious()` / `goTo()`.

const ACCOUNT = stepPath("account");
const TEAM = stepPath("team");
const PLAN = stepPath("plan");
const BILLING = stepPath("billing");
const CONFIRM = stepPath("confirm");

const account = { workEmail: "grace@example.com", password: "cobol-1959" };
const team = { teamName: "Compilers", teamSize: "11-50" as const };
const billing = {
	cardholderName: "Grace Hopper",
	billingEmail: "accounts@example.com",
};

/** Lets everything the wizard and the listener started come to rest. */
const settled = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

/**
 * The browser's Back and Forward. Called with the path the history moved to.
 *
 * - Not a step of the wizard: the user left it.
 * - The step the wizard is on: nothing to do. This is also what the wizard's
 *   own `router.back()` looks like from here.
 * - The step before the current one in the wizard's history: `goPrevious()`,
 *   which does not validate, as the browser's Back must not be refused
 *   because the form the user is leaving is incomplete.
 * - Any other step: `goTo()`, which validates the step it leaves.
 *
 * A move the wizard refuses puts the address bar back where the wizard is.
 */
function followAddressBar(
	router: MemoryRouter,
	machine: WizardMachine<SignupData>,
): () => void {
	return router.listen((path) => {
		const step = stepOfPath(path);
		if (step === null || step === machine.snapshot.currentStepId) {
			return;
		}
		void machine
			.getPreviousStepId()
			.then((previous) =>
				previous === step ? machine.goPrevious() : machine.goTo(step),
			)
			.catch(() => {
				router.navigate(stepPath(machine.snapshot.currentStepId));
			});
	});
}

/**
 * Where a deep link may lead: the requested step when it is open and every
 * step before it is valid, otherwise the first invalid step.
 */
async function resolveDeepLink(
	machine: WizardMachine<SignupData>,
	requested: StepId | null,
): Promise<StepId> {
	// A dry run: nothing is shown and nothing is marked.
	const summary = await machine.validateAll();
	// The steps that are asked at all, in order. A skipped step is not among
	// them, so a link to it is not followed.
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

interface Tab {
	machine: WizardMachine<SignupData>;
	router: MemoryRouter;
	errors: Error[];
	/** The address bar: the path, and what Back and Forward return to. */
	bar: () => { path: string; back: string[]; forward: string[] };
}

/**
 * Opens the wizard in a tab whose address bar says `path`, with the data
 * the application has for this user (an invitation, a stored profile).
 */
async function open(
	path: string,
	data: Partial<SignupData> = {},
	history: string[] = [],
): Promise<Tab> {
	const router = createMemoryRouter(history[0] ?? path);
	for (const entry of [
		...history.slice(1),
		...(history.length ? [path] : []),
	]) {
		router.navigate(entry);
	}
	// The tab's router, handed to the scenario the way a walkthrough run does.
	const fixture: UrlSyncedFixture = { router };
	const instance = urlSynced.create(
		undefined,
		fixture,
	) as unknown as ScenarioInstance<SignupData>;

	// 1. Read the address bar before the wizard exists. Building the wizard
	//    enters its first step, whose onEnter shows its own URL.
	const requested = stepOfPath(router.current());
	// 2. The wizard starts on its first step whatever the URL says, so the
	//    entry of the deep link becomes that step's. The jump below is then
	//    an ordinary navigation, and Back returns to the start of the wizard.
	router.open(stepPath(instance.definition.initialStepId));

	const errors: Error[] = [];
	const machine = new WizardMachine<SignupData>(
		instance.definition,
		instance.context ?? {},
		{ ...initialSignupData, ...data },
		{ onError: (error) => errors.push(error) },
	);
	// 3. Decide where the link may lead, and go there. The first step is not
	//    being submitted, so it is not validated on the way out.
	const target = await resolveDeepLink(machine, requested);
	if (target !== machine.snapshot.currentStepId) {
		await machine.goTo(target, { skipValidation: true });
	}
	await settled();
	followAddressBar(router, machine);
	return {
		machine,
		router,
		errors,
		bar: () => ({
			path: router.current(),
			back: router.entries().slice(0, router.index()),
			forward: router.entries().slice(router.index() + 1),
		}),
	};
}

/** The wizard opened from the landing page and walked to the plan step. */
async function onPlan(): Promise<Tab> {
	const tab = await open(ACCOUNT, {}, ["/"]);
	const { machine } = tab;
	machine.updateData((data) => ({ ...data, ...account }));
	await machine.goNext();
	machine.updateData((data) => ({ ...data, ...team }));
	await machine.goNext();
	expect(machine.snapshot.currentStepId).toBe("plan");
	expect(tab.bar()).toEqual({
		path: PLAN,
		back: ["/", ACCOUNT, TEAM],
		forward: [],
	});
	return tab;
}

describe("url-synced: the browser's Back and Forward", () => {
	it("Back is the wizard's Back, and an incomplete step does not hold it", async () => {
		const { machine, router, bar, errors } = await onPlan();

		// No plan is chosen: the step is invalid, and Back must work anyway.
		router.back();
		await settled();

		expect(machine.snapshot.currentStepId).toBe("team");
		expect(machine.history).toEqual(["account", "team"]);
		expect(machine.snapshot.validationErrors).toBeUndefined();
		expect(machine.snapshot.stepStatuses).toMatchObject({
			team: "completed",
			plan: "visited",
		});
		// The wizard followed the address bar and did not touch it.
		expect(bar()).toEqual({
			path: TEAM,
			back: ["/", ACCOUNT],
			forward: [PLAN],
		});
		expect(errors).toEqual([]);
		await machine.destroy();
	});

	it("Forward returns to the step, through the validation of the one it leaves", async () => {
		const { machine, router, bar, errors } = await onPlan();
		router.back();
		await settled();

		router.forward();
		await settled();

		expect(machine.snapshot.currentStepId).toBe("plan");
		expect(machine.history).toEqual(["account", "team", "plan"]);
		expect(bar()).toEqual({
			path: PLAN,
			back: ["/", ACCOUNT, TEAM],
			forward: [],
		});
		expect(errors).toEqual([]);
		await machine.destroy();
	});

	it("Forward is refused while the step is invalid, and the address bar is put back", async () => {
		const { machine, router, bar } = await onPlan();
		router.back();
		await settled();
		machine.updateField("teamName", "");

		router.forward();
		await settled();

		expect(machine.snapshot.currentStepId).toBe("team");
		expect(machine.snapshot.validationErrors).toEqual({
			teamName: MESSAGES.teamName,
		});
		expect(machine.snapshot.stepStatuses.team).toBe("error");
		// A new entry for the step the wizard stayed on; the plan page is no
		// longer ahead.
		expect(bar()).toEqual({
			path: TEAM,
			back: ["/", ACCOUNT, TEAM, PLAN],
			forward: [],
		});
		await machine.destroy();
	});

	it("Forward to a step that the data has disabled meanwhile is refused", async () => {
		const { machine, router, bar, errors } = await onPlan();
		machine.updateField("plan", "pro");
		await machine.goNext();
		machine.updateData((data) => ({ ...data, ...billing }));
		await machine.goNext();
		expect(bar()).toEqual({
			path: CONFIRM,
			back: ["/", ACCOUNT, TEAM, PLAN, BILLING],
			forward: [],
		});

		router.back();
		await settled();
		router.back();
		await settled();
		expect(machine.snapshot.currentStepId).toBe("plan");
		// A free plan after all: the billing page is still ahead in the
		// browser, and its step is gone.
		machine.updateField("plan", "free");

		router.forward();
		await settled();

		expect(machine.snapshot.currentStepId).toBe("plan");
		expect(errors.map((error) => error.message)).toEqual([
			'Step "billing" is not enabled',
		]);
		expect(bar().path).toBe(PLAN);
		// The wizard's own Next knows the way.
		await machine.goNext();
		expect(machine.snapshot.currentStepId).toBe("confirm");
		expect(bar().path).toBe(CONFIRM);
		await machine.destroy();
	});

	it("Back past the first step leaves the wizard alone, and Forward finds it where it was", async () => {
		const { machine, router, bar, errors } = await onPlan();
		router.back();
		await settled();
		router.back();
		await settled();
		expect(machine.snapshot.currentStepId).toBe("account");

		// The landing page is no step: the application would unmount the
		// wizard here. The wizard itself does nothing.
		router.back();
		await settled();
		expect(bar().path).toBe("/");
		expect(machine.snapshot.currentStepId).toBe("account");

		router.forward();
		await settled();
		expect(bar()).toEqual({
			path: ACCOUNT,
			back: ["/"],
			forward: [TEAM, PLAN],
		});
		expect(machine.snapshot.currentStepId).toBe("account");
		expect(machine.snapshot.data).toMatchObject({ ...account, ...team });
		expect(errors).toEqual([]);
		await machine.destroy();
	});

	it("the wizard's own Back button moves the browser once, not twice", async () => {
		const { machine, bar, errors } = await onPlan();

		// goPrevious() → the team step's onEnter → router.back() → the
		// listener, which finds the wizard on that step already.
		await machine.goPrevious();
		await settled();

		expect(machine.snapshot.currentStepId).toBe("team");
		expect(machine.history).toEqual(["account", "team"]);
		expect(bar()).toEqual({
			path: TEAM,
			back: ["/", ACCOUNT],
			forward: [PLAN],
		});
		expect(errors).toEqual([]);
		await machine.destroy();
	});
});

describe("url-synced: a deep link", () => {
	it("opens on the requested step when every step before it is valid", async () => {
		// An invited user: the account and the team are known.
		const { machine, bar, errors } = await open(PLAN, { ...account, ...team });

		expect(machine.snapshot.currentStepId).toBe("plan");
		// One entry for the start of the wizard, one for the step.
		expect(bar()).toEqual({ path: PLAN, back: [ACCOUNT], forward: [] });
		// Nothing was validated on screen.
		expect(machine.snapshot.validationErrors).toBeUndefined();
		expect(machine.snapshot.isValid).toBe(true);
		expect(errors).toEqual([]);

		// The wizard got there in one jump: its Back returns to the first
		// step, and the step in between was never visited.
		expect(machine.history).toEqual(["account", "plan"]);
		expect(machine.snapshot.stepStatuses).toMatchObject({
			account: "visited",
			team: "pristine",
			plan: "active",
		});
		expect(machine.snapshot.progress.percentage).toBe(0);
		await machine.destroy();
	});

	it("is redirected to the first invalid step when an earlier step is not valid", async () => {
		const { machine, bar, errors } = await open(CONFIRM, account);

		expect(machine.snapshot.currentStepId).toBe("team");
		expect(bar()).toEqual({ path: TEAM, back: [ACCOUNT], forward: [] });
		// A redirect is not a failed submit: no errors are shown yet.
		expect(machine.snapshot.validationErrors).toBeUndefined();
		expect(errors).toEqual([]);
		await machine.destroy();
	});

	it("stays on the first step when nothing is filled in", async () => {
		const { machine, bar } = await open(BILLING);

		expect(machine.snapshot.currentStepId).toBe("account");
		// The deep link's entry is the first step's now.
		expect(bar()).toEqual({ path: ACCOUNT, back: [], forward: [] });
		expect(machine.history).toEqual(["account"]);
		await machine.destroy();
	});

	it("does not open a step that is skipped: a free plan has no billing page", async () => {
		const { machine, bar } = await open(BILLING, {
			...account,
			...team,
			plan: "free",
		});

		// Everything up to the plan is valid, the billing step is not asked:
		// the first step that still needs something is the last one.
		expect(machine.snapshot.currentStepId).toBe("confirm");
		expect(bar()).toEqual({ path: CONFIRM, back: [ACCOUNT], forward: [] });
		await machine.destroy();
	});

	it("opens the billing step of a paid plan", async () => {
		const { machine, bar } = await open(BILLING, {
			...account,
			...team,
			plan: "business",
		});

		expect(machine.snapshot.currentStepId).toBe("billing");
		expect(machine.snapshot.stepStatuses.billing).toBe("active");
		expect(bar().path).toBe(BILLING);
		await machine.destroy();
	});

	it("treats a path that is no step as a link to the start", async () => {
		const { machine, bar } = await open("/signup/pricing", {
			...account,
			...team,
		});

		// No step was asked for: the first one that needs something.
		expect(machine.snapshot.currentStepId).toBe("plan");
		expect(bar().path).toBe(PLAN);
		await machine.destroy();
	});

	it("keeps the page the user came from behind the wizard", async () => {
		// A link in an email, opened in a tab that showed the inbox.
		const { machine, router, bar } = await open(PLAN, { ...account, ...team }, [
			"/inbox",
		]);
		expect(bar()).toEqual({
			path: PLAN,
			back: ["/inbox", ACCOUNT],
			forward: [],
		});

		// Back, twice: the first step, then out of the wizard.
		router.back();
		await settled();
		expect(machine.snapshot.currentStepId).toBe("account");
		expect(machine.history).toEqual(["account"]);
		router.back();
		await settled();
		expect(bar().path).toBe("/inbox");
		expect(machine.snapshot.currentStepId).toBe("account");
		await machine.destroy();
	});
});
