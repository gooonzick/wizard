import {
	type PersistencePlugin,
	type WizardData,
	WizardMachine,
	type WizardMachineReadonly,
	WizardRestoreError,
} from "@wizardkit/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { jobApplication } from "../src/scenarios/state/job-application";
import { DRAFT_KEY } from "../src/scenarios/state/job-application/draft-storage";
import {
	createJobApplicationFixture,
	type JobApplicationFixture,
} from "../src/scenarios/state/job-application/fixture";
import type {
	DraftSeed,
	JobApplicationOptions,
} from "../src/scenarios/state/job-application/types";
import { expectKnownMismatch } from "../src/testing";

// Dedicated tests of the scenario "job-application": the parts of the
// persistence plugin that the generic runner has no control for. A runner
// cannot hold the plugin object (`ready`, `flush()`, `clear()`), cannot hide
// the page (`flushOnUnload`) and never builds a machine facade without
// `serialize()` / `restore()` (the skip reason "unsupported").

const tick = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

interface Page {
	fixture: JobApplicationFixture;
	machine: WizardMachine<WizardData>;
	plugin: PersistencePlugin<WizardData>;
	/** What the fixture's storage holds under the draft key, parsed. */
	stored: () => { state: { currentStepId: string; data: WizardData } } | null;
}

/** Builds the wizard of the scenario the way a runner does, on a machine. */
function openPage(
	options: JobApplicationOptions = {},
	fixture = createJobApplicationFixture(options),
): Page {
	const instance = jobApplication.create(options, fixture);
	const plugin = instance.plugins?.[0] as PersistencePlugin<WizardData>;
	const machine = new WizardMachine<WizardData>(
		instance.definition,
		instance.context ?? {},
		instance.initialData,
		{},
		instance.plugins,
	);
	return {
		fixture,
		machine,
		plugin,
		stored: () => {
			const raw = fixture.storages[fixture.kind].peek(DRAFT_KEY);
			return raw === null ? null : JSON.parse(raw);
		},
	};
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("job-application: PersistencePlugin.ready", () => {
	it("resolves with the reason a missing draft was skipped for", async () => {
		const { plugin } = openPage();

		await expect(plugin.ready).resolves.toEqual({
			status: "skipped",
			reason: "empty",
		});
	});

	it("resolves with the restored state", async () => {
		const first = openPage({ debounceMs: 0 });
		first.machine.updateField("fullName", "Ada Lovelace");
		first.machine.updateField("email", "ada@example.com");
		await first.machine.goNext();
		await first.machine.destroy();

		const second = openPage({ debounceMs: 0 }, first.fixture);
		const outcome = await second.plugin.ready;

		expect(outcome).toMatchObject({
			status: "restored",
			state: {
				currentStepId: "experience",
				history: ["personal", "experience"],
			},
		});
		// With a synchronous adapter the draft is there before the constructor
		// returns: the first snapshot a UI renders is the restored one.
		expect(second.machine.snapshot.currentStepId).toBe("experience");
		expect(second.machine.snapshot.data.fullName).toBe("Ada Lovelace");
	});

	it.each<[DraftSeed, string]>([
		["expired", "expired"],
		["older-version", "version-mismatch"],
		["completed", "completed"],
	])("resolves skipped for the seed %s, and the record is cleared", async (seed, reason) => {
		const fixture = createJobApplicationFixture({ seed });
		// The record is there before the wizard is built.
		expect(fixture.storages.local.keys()).toEqual([DRAFT_KEY]);

		const { plugin, machine } = openPage({ seed }, fixture);

		await expect(plugin.ready).resolves.toEqual({ status: "skipped", reason });
		await tick();
		expect(fixture.storages.local.keys()).toEqual([]);
		expect(machine.snapshot.currentStepId).toBe("personal");
	});

	it.each<[DraftSeed, string]>([
		["unknown-step", 'Serialized current step "references" does not exist'],
		["foreign-data", "Persisted wizard snapshot envelope is malformed"],
		["not-json", `Stored wizard snapshot at "${DRAFT_KEY}" is not valid JSON`],
	])("resolves failed for the seed %s and never rejects", async (seed, message) => {
		const errors: Error[] = [];
		const options: JobApplicationOptions = { seed };
		const fixture = createJobApplicationFixture(options);
		const instance = jobApplication.create(options, fixture);
		const plugin = instance.plugins?.[0] as PersistencePlugin<WizardData>;
		const machine = new WizardMachine<WizardData>(
			instance.definition,
			instance.context ?? {},
			instance.initialData,
			{ onError: (error) => errors.push(error) },
			instance.plugins,
		);

		const outcome = await plugin.ready;

		expect(outcome.status).toBe("failed");
		if (outcome.status === "failed") {
			expect(outcome.error).toBeInstanceOf(WizardRestoreError);
			expect(outcome.error.message).toBe(message);
		}
		await tick();
		// A persistence failure never reaches the machine's error channel.
		expect(errors).toEqual([]);
		expect(machine.snapshot.currentStepId).toBe("personal");
	});

	// FINDING-26: the plugin guide says a corrupt record "is cleared so it
	// cannot re-fail on every mount". One that is not JSON stays.
	it("FINDING-26: a record that is not JSON is still stored after the load that failed on it", async () => {
		const fixture = createJobApplicationFixture({ seed: "not-json" });
		expect(fixture.storages.local.keys()).toEqual([DRAFT_KEY]);
		const { plugin } = openPage({ seed: "not-json" }, fixture);

		const outcome = await plugin.ready;
		await tick();

		// The load failed on the record, as it should.
		expect(outcome.status).toBe("failed");
		expectKnownMismatch(
			"FINDING-26: a stored record that is not JSON is never cleared",
			{
				expected: [],
				observed: [DRAFT_KEY],
				actual: fixture.storages.local.keys(),
			},
		);
	});

	it("fails again on every page load while the record stays (FINDING-26)", async () => {
		const fixture = createJobApplicationFixture({ seed: "not-json" });
		for (let load = 0; load < 3; load += 1) {
			const { plugin, machine } = openPage({ seed: "not-json" }, fixture);
			expect((await plugin.ready).status).toBe("failed");
			await machine.destroy();
		}
		expect(fixture.pageLoads.map((page) => page.outcome)).toEqual(
			Array.from(
				{ length: 3 },
				() =>
					`failed:Stored wizard snapshot at "${DRAFT_KEY}" is not valid JSON`,
			),
		);
	});

	it("keeps the outcome of the restore attempt after the machine is destroyed", async () => {
		const { plugin, machine } = openPage({ ignoreDraft: true });
		await expect(plugin.ready).resolves.toEqual({
			status: "skipped",
			reason: "disabled",
		});

		await machine.destroy();

		// The same promise: `ready` reports the restore attempt, which ended
		// before the machine was destroyed.
		await expect(plugin.ready).resolves.toEqual({
			status: "skipped",
			reason: "disabled",
		});
	});
});

describe("job-application: the skip reason unsupported", () => {
	it("stays inert on a machine facade without serialize() and restore()", async () => {
		const options: JobApplicationOptions = { seed: "expired" };
		const fixture = createJobApplicationFixture(options);
		const instance = jobApplication.create(options, fixture);
		const plugin = instance.plugins?.[0] as PersistencePlugin<WizardData>;
		const machine = new WizardMachine<WizardData>(
			instance.definition,
			instance.context ?? {},
			instance.initialData,
		);
		// The three members a plugin could count on before persistence existed.
		const facade: WizardMachineReadonly<WizardData> = {
			snapshot: machine.snapshot,
			currentStep: machine.currentStep,
			getStepStatus: (stepId) => machine.getStepStatus(stepId),
		};

		plugin.onInit?.(facade);

		await expect(plugin.ready).resolves.toEqual({
			status: "skipped",
			reason: "unsupported",
		});
		expect(fixture.observe?.().restore).toBe("skipped:unsupported");
		// It did not even read the storage: the expired record is still there.
		expect(fixture.storages.local.keys()).toEqual([DRAFT_KEY]);
		// And a hook that would save does nothing instead of throwing.
		plugin.afterTransition?.({
			type: "next",
			fromStepId: "personal",
			toStepId: "experience",
			data: machine.snapshot.data,
			timestamp: 0,
		});
		await tick();
		expect(fixture.saveErrors).toEqual([]);
	});
});

describe("job-application: PersistencePlugin.flush and clear", () => {
	// An hour: nothing is written by the debounce timer during a test.
	const patient = { debounceMs: 3_600_000 };

	it("flush() writes what the debounce is holding back", async () => {
		const { machine, plugin, stored } = openPage(patient);
		machine.updateField("fullName", "Ada Lovelace");
		await tick();
		expect(stored()).toBeNull();

		await plugin.flush();

		expect(stored()?.state.data.fullName).toBe("Ada Lovelace");
		await machine.destroy();
	});

	it("flush() with nothing pending writes nothing", async () => {
		const { machine, plugin, stored } = openPage(patient);

		await plugin.flush();

		expect(stored()).toBeNull();
		await machine.destroy();
	});

	it("clear() removes the record and drops a save that was waiting", async () => {
		const { machine, plugin, stored } = openPage(patient);
		machine.updateField("fullName", "Ada Lovelace");
		machine.updateField("email", "ada@example.com");
		await machine.goNext();
		await tick();
		expect(stored()?.state.currentStepId).toBe("experience");
		// Typed, and still waiting for the debounce.
		machine.updateField("currentTitle", "Analyst");

		// What the recipe recommends on sign-out.
		await plugin.clear();

		expect(stored()).toBeNull();
		await plugin.flush();
		expect(stored()).toBeNull();
		// The wizard itself is untouched, and its next change is saved again.
		expect(machine.snapshot.currentStepId).toBe("experience");
		machine.updateField("currentTitle", "Senior analyst");
		await plugin.flush();
		expect(stored()?.state.data.currentTitle).toBe("Senior analyst");
		await machine.destroy();
	});

	it("destroy() writes a pending save, and only a pending one", async () => {
		const first = openPage(patient);
		await first.machine.destroy();
		expect(first.stored()).toBeNull();

		const second = openPage(patient);
		second.machine.updateField("fullName", "Ada Lovelace");
		await second.machine.destroy();
		expect(second.stored()?.state.data.fullName).toBe("Ada Lovelace");
	});
});

describe("job-application: flushOnUnload", () => {
	/** A window to hide: the plugin listens for `pagehide` on `globalThis`. */
	function stubWindow() {
		const target = new EventTarget();
		const addEventListener = vi.fn(target.addEventListener.bind(target));
		const removeEventListener = vi.fn(target.removeEventListener.bind(target));
		vi.stubGlobal("addEventListener", addEventListener);
		vi.stubGlobal("removeEventListener", removeEventListener);
		return {
			hide: () => target.dispatchEvent(new Event("pagehide")),
			addEventListener,
			removeEventListener,
		};
	}

	it("writes a pending save when the page is hidden", async () => {
		const page = stubWindow();
		const { machine, stored } = openPage({ debounceMs: 3_600_000 });
		machine.updateField("fullName", "Ada Lovelace");
		await tick();
		expect(stored()).toBeNull();

		page.hide();
		// The write is queued, not made inside the event handler.
		await tick();

		expect(stored()?.state.data.fullName).toBe("Ada Lovelace");
		await machine.destroy();
	});

	it("listens once per machine and stops listening when it is destroyed", async () => {
		const page = stubWindow();
		const { machine, stored } = openPage({ debounceMs: 3_600_000 });
		expect(page.addEventListener).toHaveBeenCalledTimes(1);
		expect(page.addEventListener).toHaveBeenCalledWith(
			"pagehide",
			expect.any(Function),
		);
		const [, handler] = page.addEventListener.mock.calls[0] ?? [];

		await machine.destroy();

		expect(page.removeEventListener).toHaveBeenCalledWith("pagehide", handler);
		page.hide();
		await tick();
		expect(stored()).toBeNull();
	});
});

// One wizard replaced by another in the same task: what a `key` change or a
// route change does in an application, where the cleanup of an effect starts
// `destroy()` and cannot wait for it. Each wizard has its own persistence
// plugin over the same storage (so this is not FINDING-29).
describe("job-application: a wizard replaced by another in the same task", () => {
	// The save is held back for an hour: what is typed is only in the wizard.
	const HELD: JobApplicationOptions = { debounceMs: 3_600_000 };

	async function typeAndReplace(
		replace: (first: Page, open: () => Page) => Page | Promise<Page>,
	) {
		const fixture = createJobApplicationFixture(HELD);
		const first = openPage(HELD, fixture);
		await first.plugin.ready;
		first.machine.updateField("fullName", "Ada Lovelace");
		await tick();
		// Typed, and not written yet.
		expect(first.stored()).toBeNull();

		const second = await replace(first, () => openPage(HELD, fixture));
		const outcome = await second.plugin.ready;
		const shown = second.machine.snapshot.data.fullName;
		await tick();
		// Either way the draft of the first wizard reaches the storage.
		const flushed = second.stored()?.state.data.fullName;

		// The second wizard goes on: its first save is written at once.
		second.machine.updateField("email", "ada@example.com");
		await second.plugin.flush();
		const kept = second.stored()?.state.data;
		await second.machine.destroy();
		return { outcome, shown, flushed, kept };
	}

	it("finds the pending draft when the first wizard was destroyed, and awaited, before", async () => {
		const result = await typeAndReplace(async (first, open) => {
			await first.machine.destroy();
			return open();
		});

		expect(result.outcome.status).toBe("restored");
		expect(result.shown).toBe("Ada Lovelace");
		expect(result.kept).toMatchObject({
			fullName: "Ada Lovelace",
			email: "ada@example.com",
		});
	});

	const restored = (result: Awaited<ReturnType<typeof typeAndReplace>>) => ({
		restore:
			result.outcome.status === "skipped"
				? `skipped:${result.outcome.reason}`
				: result.outcome.status,
		shown: result.shown,
		nameAfterTheNextSave: result.kept?.fullName,
	});
	const THE_DRAFT = {
		restore: "restored",
		shown: "Ada Lovelace",
		nameAfterTheNextSave: "Ada Lovelace",
	};

	// `destroy()` writes the pending save before it returns (the storage is
	// synchronous), so the `onInit` of the next plugin finds it (FINDING-36).
	it("finds the pending draft when the first wizard is destroyed without waiting, and keeps it", async () => {
		const result = await typeAndReplace((first, open) => {
			void first.machine.destroy();
			// Written when destroy() has returned, not a microtask later.
			expect(first.stored()?.state.data.fullName).toBe("Ada Lovelace");
			return open();
		});

		expect(result.flushed).toBe("Ada Lovelace");
		expect(restored(result)).toEqual(THE_DRAFT);
	});

	// What React does on a new `key`: the new component renders, and builds
	// its wizard, before the cleanup of the old one runs. The plugin of the
	// new wizard starts from what the plugin of the old one still holds
	// back for the same record; the old one writes it when it is taken down.
	it("finds the pending draft when the second wizard is built before the first is destroyed", async () => {
		const fixture = createJobApplicationFixture(HELD);
		const storage = fixture.storages.local;
		const write = storage.setItem.bind(storage);
		let writes = 0;
		storage.setItem = (key, value) => {
			writes += 1;
			write(key, value);
		};
		const first = openPage(HELD, fixture);
		await first.plugin.ready;
		first.machine.updateField("fullName", "Ada Lovelace");

		const second = openPage(HELD, fixture);
		const writesBeforeTheTeardown = writes;
		void first.machine.destroy();
		await tick();

		expect((await second.plugin.ready).status).toBe("restored");
		expect(second.machine.snapshot.data.fullName).toBe("Ada Lovelace");
		// Nothing was written to start the second wizard (React attaches its
		// plugins before it runs the cleanup of the first); the teardown of
		// the first wrote the draft, once.
		expect(writesBeforeTheTeardown).toBe(0);
		expect(writes).toBe(1);
		expect(second.stored()?.state.data.fullName).toBe("Ada Lovelace");
		await second.machine.destroy();
	});

	it("does not bring back a draft that the new wizard discarded", async () => {
		const fixture = createJobApplicationFixture(HELD);
		const first = openPage(HELD, fixture);
		await first.plugin.ready;
		first.machine.updateField("fullName", "Ada Lovelace");

		const second = openPage(HELD, fixture);
		// "Start over" in the new wizard: the plugin clears the record.
		second.machine.reset();
		void first.machine.destroy();
		await tick();

		expect(fixture.storages.local.keys()).toEqual([]);
		expect(second.machine.snapshot.data.fullName).toBe("");
		await second.machine.destroy();
	});
});
