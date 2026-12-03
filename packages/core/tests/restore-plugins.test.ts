import { describe, expect, it, vi } from "vitest";
import { createWizard } from "../src/builders/create-wizard";
import { WizardMachine } from "../src/machine/wizard-machine";
import { createAnalyticsPlugin } from "../src/plugins/analytics";
import { createLoggingPlugin } from "../src/plugins/logging";
import {
	createPersistencePlugin,
	type PersistedWizardSnapshot,
	type WizardPersistenceAdapter,
} from "../src/plugins/persistence";
import {
	localStorageAdapter,
	type StorageLike,
} from "../src/plugins/storage-adapters";
import type { WizardPlugin } from "../src/plugins/types";
import { tick } from "./operation-fixtures";

// Plugins are told about a restore (FINDING-28, decision 21): `onRestore`,
// dispatched by `restore()` whoever calls it, like `onReset`. The analytics
// plugin uses it, so its report follows a restored session whichever of the
// persistence and the analytics plugin is registered first, and a `reset()`
// afterwards restarts it on the real initial step. The finding needs four
// acceptance tests: each order, after the reload and after the reset.

type Data = { name: string };

const funnel = () =>
	createWizard<Data>("funnel")
		.step("welcome", (step) => step.next("role"))
		.step("role", (step) => step.next("goals"))
		.step("goals", (step) => step)
		.build();

function memoryStorage(): StorageLike {
	const items = new Map<string, string>();
	return {
		getItem: (key) => items.get(key) ?? null,
		setItem: (key, value) => void items.set(key, value),
		removeItem: (key) => void items.delete(key),
	};
}

type Order = "persistence first" | "analytics first";

/** One page load of the funnel over `storage`, with a clock of its own. */
function openPage(
	order: Order,
	storage: StorageLike,
	clock: { now: number },
	adapter: WizardPersistenceAdapter<Data> = localStorageAdapter<Data>(
		"progress",
		{ storage },
	),
) {
	const tracked: string[] = [];
	const persistence = createPersistencePlugin<Data>({ adapter, debounceMs: 0 });
	const analytics = createAnalyticsPlugin<Data>({
		now: () => clock.now,
		onStepView: (stepId) => tracked.push(`view:${stepId}`),
		onStepComplete: (stepId, ms) => tracked.push(`complete:${stepId}:${ms}`),
		onBacktrack: (from, to) => tracked.push(`backtrack:${from}>${to}`),
		onDropOff: (stepId, ms) => tracked.push(`drop-off:${stepId}:${ms}`),
	});
	const machine = new WizardMachine<Data>(
		funnel(),
		{},
		{ name: "" },
		{},
		order === "persistence first"
			? [persistence, analytics]
			: [analytics, persistence],
	);
	const report = () => {
		const { currentStep, stepTimings, startedAt, backtrackCount } =
			analytics.getReport();
		return { currentStep, stepTimings, startedAt, backtrackCount };
	};
	return { machine, persistence, analytics, tracked, report };
}

/** The first page load goes to "goals" and is left there after 2 s on it. */
async function leaveOnGoals(storage: StorageLike, clock: { now: number }) {
	const first = openPage("persistence first", storage, clock);
	await first.machine.goNext();
	await first.machine.goNext();
	await tick();
	clock.now += 2000;
	await first.machine.destroy();
}

describe.each<Order>([
	"persistence first",
	"analytics first",
])("the analytics report of a resumed session, %s (FINDING-28)", (order) => {
	it("is on the restored step after the reload, and books the time there", async () => {
		const storage = memoryStorage();
		const clock = { now: 0 };
		await leaveOnGoals(storage, clock);

		clock.now = 10_000;
		const page = openPage(order, storage, clock);
		await tick();
		expect(page.machine.snapshot.currentStepId).toBe("goals");
		clock.now = 14_000;

		expect(page.report()).toEqual({
			currentStep: "goals",
			stepTimings: { goals: 4000 },
			startedAt: 10_000,
			backtrackCount: 0,
		});
		// The session that is reported is the one on the restored step.
		expect(page.tracked.at(-1)).toBe("view:goals");

		// The steps of the restored history count as viewed: going back to
		// one of them is a backtrack, booked against the restored step.
		await page.machine.goPrevious();
		expect(page.report()).toMatchObject({
			currentStep: "role",
			stepTimings: { goals: 4000, role: 0 },
			backtrackCount: 1,
		});
		expect(page.tracked.slice(-3)).toEqual([
			"complete:goals:4000",
			"backtrack:goals>role",
			"view:role",
		]);
		await page.machine.destroy();
	});

	it("restarts on the initial step after a reset, and books the time there", async () => {
		const storage = memoryStorage();
		const clock = { now: 0 };
		await leaveOnGoals(storage, clock);
		clock.now = 10_000;
		const page = openPage(order, storage, clock);
		await tick();
		clock.now = 14_000;

		page.machine.reset();
		await tick();
		expect(page.machine.snapshot.currentStepId).toBe("welcome");
		expect(page.report()).toEqual({
			currentStep: "welcome",
			stepTimings: { welcome: 0 },
			startedAt: 14_000,
			backtrackCount: 0,
		});

		clock.now = 17_000; // three seconds on "welcome"
		await page.machine.goNext();
		expect(page.report()).toEqual({
			currentStep: "role",
			stepTimings: { welcome: 3000, role: 0 },
			startedAt: 14_000,
			backtrackCount: 0,
		});
		expect(page.tracked.slice(-2)).toEqual([
			"complete:welcome:3000",
			"view:role",
		]);
		await page.machine.destroy();
	});
});

describe("the analytics report and an asynchronous restore (FINDING-28)", () => {
	it.each<Order>([
		"persistence first",
		"analytics first",
	])("moves to the restored step when the load lands (%s)", async (order) => {
		const clock = { now: 0 };
		const stored = await (async () => {
			const source = new WizardMachine<Data>(funnel(), {}, { name: "Ada" });
			await source.goNext();
			await source.goNext();
			return source.serialize();
		})();
		let land!: (snapshot: PersistedWizardSnapshot<Data>) => void;
		const adapter: WizardPersistenceAdapter<Data> = {
			load: () =>
				new Promise((resolve) => {
					land = resolve;
				}),
			save: () => {},
			clear: () => {},
		};
		const page = openPage(order, memoryStorage(), clock, adapter);
		clock.now = 1000; // a second on "welcome" while the draft is on its way
		expect(page.report().currentStep).toBe("welcome");

		land({ envelope: 1, version: 1, savedAt: 0, state: stored });
		await page.persistence.ready;
		clock.now = 4000;

		expect(page.machine.snapshot.currentStepId).toBe("goals");
		expect(page.report()).toEqual({
			currentStep: "goals",
			stepTimings: { goals: 3000 },
			startedAt: 1000,
			backtrackCount: 0,
		});
		expect(page.tracked).toEqual(["view:welcome", "view:goals"]);

		page.machine.reset();
		expect(page.report().currentStep).toBe("welcome");
		await page.machine.destroy();
	});
});

describe("restore() tells the plugins (FINDING-28)", () => {
	it("calls onRestore of every plugin, in registration order, after onStateChange, with the restored state", async () => {
		const calls: string[] = [];
		const spy = (name: string): WizardPlugin<Data> => ({
			name,
			onRestore: (state) =>
				void calls.push(`${name}:${state.currentStepId}:${state.data.name}`),
		});
		const machine = new WizardMachine<Data>(
			funnel(),
			{},
			{ name: "" },
			{ onStateChange: (state) => calls.push(`state:${state.currentStepId}`) },
			[spy("first"), spy("second")],
		);
		await tick();
		const source = new WizardMachine<Data>(funnel(), {}, { name: "Ada" });
		await source.goNext();
		calls.length = 0;

		machine.restore(source.serialize());

		expect(calls).toEqual(["state:role", "first:role:Ada", "second:role:Ada"]);
	});

	it("is called whoever restores: the application, or another plugin", async () => {
		const onRestore = vi.fn();
		const machine = new WizardMachine<Data>(funnel(), {}, { name: "" }, {}, [
			{ name: "spy", onRestore },
		]);
		const state = machine.serialize();

		machine.restore({ ...state, data: { name: "by hand" } });

		expect(onRestore).toHaveBeenCalledTimes(1);
		expect(onRestore.mock.calls[0][0]).toMatchObject({
			currentStepId: "welcome",
			data: { name: "by hand" },
		});
	});

	it("does not tell a plugin whose onInit has not been called: its onInit finds the restored state", async () => {
		const storage = memoryStorage();
		await leaveOnGoals(storage, { now: 0 });
		const calls: string[] = [];
		const late: WizardPlugin<Data> = {
			name: "late",
			onInit: (machine) =>
				void calls.push(`init:${machine.snapshot.currentStepId}`),
			onRestore: (state) => void calls.push(`restore:${state.currentStepId}`),
		};
		const early: WizardPlugin<Data> = {
			name: "early",
			onInit: (machine) =>
				void calls.push(`init:${machine.snapshot.currentStepId}`),
			onRestore: (state) => void calls.push(`restore:${state.currentStepId}`),
		};
		const persistence = createPersistencePlugin<Data>({
			adapter: localStorageAdapter<Data>("progress", { storage }),
		});

		new WizardMachine<Data>(funnel(), {}, { name: "" }, {}, [
			early,
			persistence,
			late,
		]);

		expect(calls).toEqual(["init:welcome", "restore:goals", "init:goals"]);
	});

	it("reports a failing onRestore with phase lifecycle, after every plugin was told", async () => {
		const calls: string[] = [];
		const onError = vi.fn((error: Error) =>
			calls.push(`events.onError:${error.message}`),
		);
		const machine = new WizardMachine<Data>(
			funnel(),
			{},
			{ name: "" },
			{ onError },
			[
				{
					name: "broken",
					onRestore: () => {
						throw new Error("boom");
					},
				},
				{
					name: "after",
					onRestore: () => void calls.push("after.onRestore"),
					onError: (_error, ctx) =>
						void calls.push(`after.onError:${ctx.phase}:${ctx.stepId}`),
				},
				{
					name: "async",
					onRestore: () => Promise.reject(new Error("late")),
				},
			],
		);
		await tick();

		machine.restore(machine.serialize());
		await tick();

		expect(calls).toEqual([
			"after.onRestore",
			"events.onError:boom",
			"after.onError:lifecycle:welcome",
			"events.onError:late",
			"after.onError:lifecycle:welcome",
		]);
	});

	it("tells no further plugin, and reports nothing, once a plugin ended the session", async () => {
		const onError = vi.fn();
		const second = vi.fn();
		let rejectLate!: (error: Error) => void;
		const machine: WizardMachine<Data> = new WizardMachine<Data>(
			funnel(),
			{},
			{ name: "" },
			{ onError },
			[
				{
					name: "resets",
					onRestore: () => {
						machine.reset();
						return new Promise<void>((_resolve, reject) => {
							rejectLate = reject;
						});
					},
				},
				{ name: "second", onRestore: second },
			],
		);
		await tick();

		machine.restore(machine.serialize());
		rejectLate(new Error("too late"));
		await tick();

		expect(second).not.toHaveBeenCalled();
		expect(onError).not.toHaveBeenCalled();
	});

	it("is not called for a payload the wizard refuses, nor on a destroyed wizard", async () => {
		const onRestore = vi.fn();
		const machine = new WizardMachine<Data>(funnel(), {}, { name: "" }, {}, [
			{ name: "spy", onRestore },
		]);
		const state = machine.serialize();

		expect(() =>
			machine.restore({ ...state, currentStepId: "gone" }),
		).toThrow();
		await machine.destroy();
		machine.restore(state);

		expect(onRestore).not.toHaveBeenCalled();
	});

	it("is logged by the logging plugin", async () => {
		const lines: string[] = [];
		const machine = new WizardMachine<Data>(funnel(), {}, { name: "" }, {}, [
			createLoggingPlugin<Data>({
				logger: {
					debug: (line: string) => lines.push(line),
					log: () => {},
					warn: () => {},
				},
			}),
		]);
		const source = new WizardMachine<Data>(funnel(), {}, { name: "" });
		await source.goNext();

		machine.restore(source.serialize());

		expect(lines).toEqual([
			'[wizard:logging] init @ step "welcome"',
			'[wizard:logging] restore @ step "role"',
		]);
	});
});

describe("the analytics plugin and a restored state", () => {
	it("restarts its session on a restore made by the application", async () => {
		const clock = { now: 0 };
		const analytics = createAnalyticsPlugin<Data>({ now: () => clock.now });
		const machine = new WizardMachine<Data>(funnel(), {}, { name: "" }, {}, [
			analytics,
		]);
		await machine.goNext();
		clock.now = 1000;
		const saved = machine.serialize();
		await machine.goNext();
		clock.now = 3000;

		machine.restore(saved);
		clock.now = 3500;

		expect(analytics.getReport()).toMatchObject({
			currentStep: "role",
			stepTimings: { role: 500 },
			startedAt: 3000,
			completed: false,
		});
	});

	it("takes a restored completed state for a finished session: no timer, no drop-off", async () => {
		const clock = { now: 0 };
		const onDropOff = vi.fn();
		const onStepView = vi.fn();
		const analytics = createAnalyticsPlugin<Data>({
			now: () => clock.now,
			onDropOff,
			onStepView,
		});
		const machine = new WizardMachine<Data>(funnel(), {}, { name: "" }, {}, [
			analytics,
		]);
		onStepView.mockClear();
		clock.now = 1000;

		machine.restore({ ...machine.serialize(), isCompleted: true });
		clock.now = 5000;

		expect(analytics.getReport()).toMatchObject({
			completed: true,
			stepTimings: {},
			totalDuration: 0,
		});
		expect(onStepView).not.toHaveBeenCalled();
		await machine.destroy();
		expect(onDropOff).not.toHaveBeenCalled();
	});
});

describe("the persistence plugin and a restore by the application", () => {
	it("does not apply a late load over a state the application restored meanwhile", async () => {
		let land!: (snapshot: PersistedWizardSnapshot<Data>) => void;
		const adapter: WizardPersistenceAdapter<Data> = {
			load: () =>
				new Promise((resolve) => {
					land = resolve;
				}),
			save: () => {},
			clear: () => {},
		};
		const persistence = createPersistencePlugin<Data>({ adapter });
		const machine = new WizardMachine<Data>(funnel(), {}, { name: "" }, {}, [
			persistence,
		]);
		const source = new WizardMachine<Data>(funnel(), {}, { name: "stored" });
		await source.goNext();
		await source.goNext();

		machine.restore({ ...machine.serialize(), data: { name: "the app's" } });
		land({ envelope: 1, version: 1, savedAt: 0, state: source.serialize() });

		await expect(persistence.ready).resolves.toEqual({
			status: "skipped",
			reason: "stale",
		});
		expect(machine.snapshot.data).toEqual({ name: "the app's" });
		expect(machine.snapshot.currentStepId).toBe("welcome");
	});
});

describe.each<Order>([
	"persistence first",
	"analytics first",
])("the analytics report of a state restored from a synchronous storage, %s (FINDING-58)", (order) => {
	/** A record the storage holds before the page is opened. */
	function storedDraft(state: ReturnType<WizardMachine<Data>["serialize"]>) {
		const storage = memoryStorage();
		storage.setItem(
			"progress",
			JSON.stringify({ envelope: 1, version: 1, savedAt: 0, state }),
		);
		return storage;
	}

	it("a completed state: the report is completed, with no timer and no drop-off", async () => {
		const source = new WizardMachine<Data>(funnel(), {}, { name: "Ada" });
		await source.goNext();
		await source.goNext();
		await source.submit();
		const storage = storedDraft(source.serialize());
		const clock = { now: 1000 };
		const tracked: string[] = [];
		const persistence = createPersistencePlugin<Data>({
			adapter: localStorageAdapter<Data>("progress", { storage }),
			clearOnComplete: false,
		});
		const analytics = createAnalyticsPlugin<Data>({
			now: () => clock.now,
			onStepView: (stepId) => tracked.push(`view:${stepId}`),
			onDropOff: (stepId) => tracked.push(`drop-off:${stepId}`),
		});
		const machine = new WizardMachine<Data>(
			funnel(),
			{},
			{ name: "" },
			{},
			order === "persistence first"
				? [persistence, analytics]
				: [analytics, persistence],
		);
		clock.now = 5000;

		expect(machine.snapshot.isCompleted).toBe(true);
		expect(analytics.getReport()).toMatchObject({
			completed: true,
			stepTimings: {},
			totalDuration: 0,
		});
		expect(tracked.filter((t) => t !== "view:welcome")).toEqual([]);
		await machine.destroy();
		expect(tracked).not.toContain("drop-off:goals");
	});

	it("an unfinished state: the steps it visited count as viewed, so a goTo back is a backtrack", async () => {
		const source = new WizardMachine<Data>(funnel(), {}, { name: "Ada" });
		await source.goNext();
		await source.goNext();
		const storage = memoryStorage();
		storage.setItem(
			"progress",
			JSON.stringify({
				envelope: 1,
				version: 1,
				savedAt: 0,
				state: source.serialize(),
			}),
		);
		const page = openPage(order, storage, { now: 0 });
		expect(page.machine.snapshot.currentStepId).toBe("goals");

		await page.machine.goTo("welcome");

		expect(page.report().backtrackCount).toBe(1);
		expect(page.tracked).toContain("backtrack:goals>welcome");
		await page.machine.destroy();
	});
});

describe("a plugin added to a wizard that is already under way", () => {
	it("analytics registered after a completion reports a completed session", async () => {
		const machine = new WizardMachine<Data>(funnel(), {}, { name: "" });
		await machine.goNext();
		await machine.goNext();
		await machine.submit();
		const onStepView = vi.fn();
		const analytics = createAnalyticsPlugin<Data>({
			now: () => 0,
			onStepView,
		});

		machine.use(analytics);

		expect(analytics.getReport().completed).toBe(true);
		expect(onStepView).not.toHaveBeenCalled();
	});

	it("analytics registered on a later step: a goTo back to a visited step is a backtrack", async () => {
		const machine = new WizardMachine<Data>(funnel(), {}, { name: "" });
		await machine.goNext();
		await machine.goNext();
		const analytics = createAnalyticsPlugin<Data>({ now: () => 0 });
		machine.use(analytics);

		await machine.goTo("role");

		expect(analytics.getReport().backtrackCount).toBe(1);
	});
});
