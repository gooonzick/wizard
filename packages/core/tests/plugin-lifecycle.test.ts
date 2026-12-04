import { describe, expect, it, vi } from "vitest";
import { WizardConfigurationError } from "../src/errors";
import {
	type WizardEvents,
	WizardMachine,
} from "../src/machine/wizard-machine";
import { createAnalyticsPlugin } from "../src/plugins/analytics";
import { createLoggingPlugin } from "../src/plugins/logging";
import {
	createPersistencePlugin,
	type PersistedWizardSnapshot,
} from "../src/plugins/persistence";
import type {
	ErrorContext,
	WizardMachineReadonly,
	WizardPlugin,
} from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";
import { tick } from "./operation-fixtures";

// The life of a plugin on a wizard: `onInit` … `destroy`, one wizard at a
// time, and what becomes of a failure of a hook nobody awaits.
// FINDING-29, FINDING-31 and FINDING-37.

type Data = { name: string };

const definition: WizardDefinition<Data> = {
	id: "plugin-lifecycle",
	initialStepId: "a",
	steps: {
		a: { id: "a", next: { type: "static", to: "b" } },
		b: { id: "b", previous: { type: "static", to: "a" } },
	},
};

function open(
	plugins: WizardPlugin<Data>[],
	events: WizardEvents<Data> = {},
): WizardMachine<Data> {
	return new WizardMachine<Data>(definition, {}, { name: "" }, events, plugins);
}

/** A plugin that records the hooks it is called with, as `"<name>.<hook>"`. */
function recorder(name: string, calls: string[]): WizardPlugin<Data> {
	return {
		name,
		onInit: () => void calls.push(`${name}.onInit`),
		afterTransition: () => void calls.push(`${name}.afterTransition`),
		onDataChange: () => void calls.push(`${name}.onDataChange`),
		onReset: () => void calls.push(`${name}.onReset`),
		destroy: () => void calls.push(`${name}.destroy`),
	};
}

function memoryAdapter() {
	let stored: PersistedWizardSnapshot<Data> | null = null;
	const saved: PersistedWizardSnapshot<Data>[] = [];
	return {
		adapter: {
			load: () => stored,
			save: (snapshot: PersistedWizardSnapshot<Data>) => {
				stored = snapshot;
				saved.push(snapshot);
			},
			clear: () => {
				stored = null;
			},
		},
		saved,
		stored: () => stored,
	};
}

describe("a wizard that is destroyed and built again in the same task (FINDING-29)", () => {
	it("calls every destroy() before destroy() returns, in reverse order", () => {
		const calls: string[] = [];
		const machine = open([
			recorder("a", calls),
			recorder("b", calls),
			recorder("c", calls),
		]);
		calls.length = 0;

		// Not awaited: the cleanup of an effect cannot wait.
		void machine.destroy();

		expect(calls).toEqual(["c.destroy", "b.destroy", "a.destroy"]);
	});

	it("gives every plugin onInit, destroy, onInit: not only the one registered last", async () => {
		const calls: string[] = [];
		const plugins = [
			recorder("a", calls),
			recorder("b", calls),
			recorder("c", calls),
		];

		const first = open(plugins);
		void first.destroy();
		const second = open(plugins);
		await tick();

		expect(calls).toEqual([
			"a.onInit",
			"b.onInit",
			"c.onInit",
			"c.destroy",
			"b.destroy",
			"a.destroy",
			"a.onInit",
			"b.onInit",
			"c.onInit",
		]);
		expect(second.isDestroyed).toBe(false);
	});

	it("goes on calling the hooks of the second wizard for every plugin", async () => {
		const calls: string[] = [];
		const plugins = [recorder("a", calls), recorder("b", calls)];
		void open(plugins).destroy();
		const second = open(plugins);
		await tick();
		calls.length = 0;

		second.updateField("name", "Ada");
		await second.goNext();

		expect(calls).toEqual([
			"a.onDataChange",
			"b.onDataChange",
			"a.afterTransition",
			"b.afterTransition",
		]);
	});

	it.each([
		["first", 0],
		["last", 1],
	] as const)("keeps the persistence plugin saving when it is registered %s", async (_position, index) => {
		const storage = memoryAdapter();
		const persistence = createPersistencePlugin<Data>({
			adapter: storage.adapter,
			debounceMs: 0,
		});
		const other: WizardPlugin<Data> = { name: "other" };
		const plugins = index === 0 ? [persistence, other] : [other, persistence];

		void open(plugins).destroy();
		const second = open(plugins);
		second.updateField("name", "Ada");
		await second.goNext();
		await tick();

		expect(storage.stored()?.state.currentStepId).toBe("b");
		expect(storage.stored()?.state.data).toEqual({ name: "Ada" });
	});

	it("reports no drop-off for the wizard that is open, and times its steps", async () => {
		let now = 0;
		const dropOffs: string[] = [];
		const analytics = createAnalyticsPlugin<Data>({
			now: () => now,
			onDropOff: (stepId, ms) => void dropOffs.push(`${stepId}:${ms}`),
		});
		// Registered first, where its destroy() used to arrive after the
		// second onInit.
		const plugins = [analytics, { name: "last" }];

		void open(plugins).destroy();
		// The one drop-off there is: the first wizard, which was abandoned.
		expect(dropOffs).toEqual(["a:0"]);

		const second = open(plugins);
		await tick();
		now = 1000;
		await second.goNext();
		now = 5000;

		expect(dropOffs).toEqual(["a:0"]);
		expect(analytics.getReport()).toMatchObject({
			currentStep: "b",
			stepTimings: { a: 1000, b: 4000 },
		});
	});

	it("logs the destroy of the first wizard before the init of the second", async () => {
		const lines: string[] = [];
		const logger = {
			log: (line: string) => void lines.push(line),
			debug: (line: string) => void lines.push(line),
			warn: (line: string) => void lines.push(line),
		};
		const plugins = [
			createLoggingPlugin<Data>({ logger }),
			{ name: "last" } as WizardPlugin<Data>,
		];

		void open(plugins).destroy();
		open(plugins);
		await tick();

		expect(lines).toEqual([
			'[wizard:logging] init @ step "a"',
			"[wizard:logging] destroy",
			'[wizard:logging] init @ step "a"',
		]);
	});
});

describe("a destroy() that is still working when the plugin is initialised again (FINDING-29)", () => {
	it("the persistence plugin writes the draft of the wizard that was destroyed, and serves the new one", async () => {
		// An asynchronous storage: the write of the teardown is in flight
		// while the next wizard is built from the same plugin object.
		const writes: { name: string; step: string }[] = [];
		let stored: PersistedWizardSnapshot<Data> | null = null;
		let active = 0;
		let overlapped = false;
		const call = async <R>(work: () => R): Promise<R> => {
			if (++active > 1) overlapped = true;
			await tick();
			active--;
			return work();
		};
		const persistence = createPersistencePlugin<Data>({
			debounceMs: 60_000,
			restoreOnInit: false,
			adapter: {
				load: () => call(() => stored),
				save: (snapshot) =>
					call(() => {
						stored = snapshot;
						writes.push({
							name: snapshot.state.data.name,
							step: snapshot.state.currentStepId,
						});
					}),
				clear: () =>
					call(() => {
						stored = null;
					}),
			},
		});
		const plugins = [persistence, { name: "last" } as WizardPlugin<Data>];

		const first = open(plugins);
		first.updateField("name", "first wizard");
		const teardown = first.destroy();
		const second = open(plugins);
		// The new wizard is used before the old write has landed.
		second.updateField("name", "second wizard");
		await second.goNext();
		await teardown;
		await persistence.flush();

		expect(writes).toEqual([
			{ name: "first wizard", step: "a" },
			{ name: "second wizard", step: "b" },
		]);
		expect(overlapped).toBe(false);
	});

	it("a plugin whose destroy() resumes later is not called for the old wizard again", async () => {
		// The rule for a plugin with an asynchronous destroy(): what it does
		// after its first await uses what it captured before it.
		const closed: string[] = [];
		let connection: { id: string } | null = null;
		let lives = 0;
		const plugin: WizardPlugin<Data> = {
			name: "socket",
			onInit: () => {
				connection = { id: `connection-${++lives}` };
			},
			destroy: async () => {
				const mine = connection;
				connection = null;
				await tick();
				if (mine) closed.push(mine.id);
			},
		};
		const plugins = [plugin, { name: "last" } as WizardPlugin<Data>];

		const teardown = open(plugins).destroy();
		open(plugins);
		await teardown;

		expect(closed).toEqual(["connection-1"]);
		expect(connection).toEqual({ id: "connection-2" });
	});
});

describe("a plugin object that is registered on a second wizard while the first is alive (FINDING-29)", () => {
	it("ends its life on the first wizard before it begins on the second", async () => {
		const calls: string[] = [];
		const plugins = [
			recorder("a", calls),
			recorder("b", calls),
			recorder("c", calls),
		];

		// The order of a keyed remount in React: the new component renders,
		// and builds its wizard, before the cleanup of the old one runs.
		const first = open(plugins);
		const second = open(plugins);
		void first.destroy();
		await tick();

		expect(calls).toEqual([
			"a.onInit",
			"b.onInit",
			"c.onInit",
			// Taken over: torn down on the first wizard, in reverse order...
			"c.destroy",
			"b.destroy",
			"a.destroy",
			// ...then initialised on the second. The destroy() of the first
			// wizard, which comes afterwards, finds nothing left to tear down.
			"a.onInit",
			"b.onInit",
			"c.onInit",
		]);
		expect(second.isDestroyed).toBe(false);
	});

	it("the first wizard goes on without the plugin, and the second one calls it", async () => {
		const calls: string[] = [];
		const shared = recorder("shared", calls);
		const first = open([shared]);
		const second = open([shared]);
		await tick();
		calls.length = 0;

		first.updateField("name", "nobody hears this");
		await first.goNext();
		first.reset();
		expect(calls).toEqual([]);
		expect(first.snapshot.currentStepId).toBe("a");

		second.updateField("name", "Ada");
		expect(calls).toEqual(["shared.onDataChange"]);

		// The plugin can be registered on the first wizard again: that takes
		// it from the second.
		calls.length = 0;
		first.use(shared);
		second.updateField("name", "nobody hears this either");
		expect(calls).toEqual(["shared.destroy", "shared.onInit"]);
	});

	it("keeps the persistence plugin working: the draft of the first wizard is written, the second one saves", async () => {
		const storage = memoryAdapter();
		const persistence = createPersistencePlugin<Data>({
			adapter: storage.adapter,
			debounceMs: 60_000,
		});
		const plugins = [persistence, { name: "last" } as WizardPlugin<Data>];

		const first = open(plugins);
		first.updateField("name", "Ada");
		expect(storage.stored()).toBeNull();

		// Built before the first one is destroyed.
		const second = open(plugins);
		expect(second.snapshot.data).toEqual({ name: "Ada" });
		void first.destroy();

		second.updateField("name", "Ada Lovelace");
		await persistence.flush();
		expect(storage.stored()?.state.data).toEqual({ name: "Ada Lovelace" });
		// One write per wizard: the teardown of the first wrote nothing more.
		expect(storage.saved.map((snapshot) => snapshot.state.data.name)).toEqual([
			"Ada",
			"Ada Lovelace",
		]);
	});

	it("reports a destroy() that fails on a take-over to the wizard that lost the plugin", async () => {
		const firstErrors: string[] = [];
		const secondErrors: string[] = [];
		const shared: WizardPlugin<Data> = {
			name: "shared",
			destroy: () => {
				throw new Error("teardown failed");
			},
		};
		open([shared], {
			onError: (error) => void firstErrors.push(error.message),
		});
		open([shared], {
			onError: (error) => void secondErrors.push(error.message),
		});
		await tick();

		expect(firstErrors).toEqual(["teardown failed"]);
		expect(secondErrors).toEqual([]);
	});

	it("takes nothing over when the registration is refused", async () => {
		const calls: string[] = [];
		const shared = recorder("shared", calls);
		const first = open([shared]);
		calls.length = 0;

		const second = open([{ name: "shared" }]);
		expect(() => second.use(shared)).toThrowError(WizardConfigurationError);
		expect(
			() =>
				new WizardMachine<Data>(definition, {}, { name: "" }, {}, [
					{ name: "twice" },
					shared,
					{ name: "twice" },
				]),
		).toThrowError(WizardConfigurationError);

		first.updateField("name", "Ada");
		expect(calls).toEqual(["shared.onDataChange"]);
	});

	it("gives a plugin that was removed and registered again a second life", async () => {
		const calls: string[] = [];
		const plugin = recorder("again", calls);
		const machine = open([plugin]);

		void machine.removePlugin("again");
		machine.use(plugin);
		machine.updateField("name", "Ada");

		expect(calls).toEqual([
			"again.onInit",
			"again.destroy",
			"again.onInit",
			"again.onDataChange",
		]);
	});
});

describe("a destroy() that fails while the machine is destroyed (FINDING-31)", () => {
	function reporter(name: string, log: string[]): WizardPlugin<Data> {
		return {
			name,
			onError: (error, ctx) =>
				void log.push(`${name}.onError ${ctx.phase}: ${error.message}`),
			destroy: () => void log.push(`${name}.destroy`),
		};
	}

	it("reaches the plugins that are still attached, and the machine's onError", async () => {
		const log: string[] = [];
		const machine = open(
			[
				reporter("before", log),
				{
					name: "faulty",
					destroy: () => {
						log.push("faulty.destroy");
						throw new Error("The socket was already closed");
					},
				},
				reporter("after", log),
			],
			{ onError: (error) => void log.push(`events.onError: ${error.message}`) },
		);
		await tick();

		await machine.destroy();

		expect(log).toEqual([
			// Reverse order: the plugin registered after the faulty one is
			// gone when it fails, and hears nothing.
			"after.destroy",
			"faulty.destroy",
			"events.onError: The socket was already closed",
			"before.onError lifecycle: The socket was already closed",
			"before.destroy",
		]);
	});

	it("hands the plugins the context of the wizard as it was destroyed", async () => {
		const contexts: ErrorContext<Data>[] = [];
		const machine = open([
			{ name: "reporter", onError: (_error, ctx) => void contexts.push(ctx) },
			{
				name: "faulty",
				destroy: () => {
					throw new Error("teardown failed");
				},
			},
		]);
		machine.updateField("name", "Ada");
		await machine.goNext();

		await machine.destroy();

		expect(contexts).toEqual([
			{ stepId: "b", phase: "lifecycle", data: { name: "Ada" } },
		]);
	});

	it("a destroy() that rejects later reaches the machine's onError only: every plugin is gone by then", async () => {
		const log: string[] = [];
		const machine = open(
			[
				reporter("before", log),
				{
					name: "faulty",
					destroy: async () => {
						await tick();
						throw new Error("flush failed");
					},
				},
			],
			{ onError: (error) => void log.push(`events.onError: ${error.message}`) },
		);
		await tick();

		await machine.destroy();

		expect(log).toEqual(["before.destroy", "events.onError: flush failed"]);
	});

	it("removePlugin() tells both, as before", async () => {
		const log: string[] = [];
		const machine = open(
			[
				reporter("reporter", log),
				{
					name: "faulty",
					destroy: () => {
						throw new Error("The socket was already closed");
					},
				},
			],
			{ onError: (error) => void log.push(`events.onError: ${error.message}`) },
		);

		await machine.removePlugin("faulty");

		expect(log).toEqual([
			"events.onError: The socket was already closed",
			"reporter.onError lifecycle: The socket was already closed",
		]);
	});

	it("does not call a hook other than onError on a plugin that waits for its teardown", async () => {
		const calls: string[] = [];
		const witness = recorder("witness", calls);
		const machine = open([
			witness,
			{
				name: "meddler",
				// A destroy() that calls back into the machine it is leaving.
				destroy: () => {
					machine.updateField("name", "too late");
					machine.reset();
				},
			},
		]);
		calls.length = 0;

		await machine.destroy();

		expect(calls).toEqual(["witness.destroy"]);
		expect(machine.snapshot.data).toEqual({ name: "" });
	});
});

describe("a hook nobody awaits that fails late (FINDING-37)", () => {
	/** A plugin whose first call of each hook waits for the test. */
	function syncPlugin() {
		const fail: Record<string, (error: Error) => void> = {};
		const pending = (hook: string): Promise<void> | undefined =>
			hook in fail
				? undefined
				: new Promise<void>((_resolve, reject) => {
						fail[hook] = reject;
					});
		const plugin: WizardPlugin<Data> = {
			name: "sync",
			onInit: () => pending("onInit"),
			onDataChange: () => pending("onDataChange"),
			onReset: () => pending("onReset"),
			onComplete: () => pending("onComplete"),
		};
		return { plugin, fail };
	}

	function setup() {
		const errors: string[] = [];
		const contexts: string[] = [];
		const { plugin, fail } = syncPlugin();
		const machine = open(
			[
				plugin,
				{
					name: "witness",
					onError: (error, ctx) =>
						void contexts.push(
							`${error.message}: ${ctx.phase} on "${ctx.stepId}" with ${JSON.stringify(ctx.data)}`,
						),
				},
			],
			{ onError: (error) => void errors.push(error.message) },
		);
		return { machine, fail, errors, contexts };
	}

	it("reports a failure in its own session with the step and the data the hook was called on", async () => {
		const { machine, fail, errors, contexts } = setup();
		machine.updateField("name", "Ada"); // the request of onDataChange goes out
		machine.updateField("name", "Ada Lovelace");
		await machine.goNext();

		fail.onDataChange(new Error("401 from onDataChange"));
		await tick();

		expect(errors).toEqual(["401 from onDataChange"]);
		expect(contexts).toEqual([
			'401 from onDataChange: data on "a" with {"name":"Ada"}',
		]);
	});

	const enders: [string, (machine: WizardMachine<Data>) => unknown][] = [
		["reset()", (machine) => machine.reset()],
		["cancel()", (machine) => machine.cancel()],
		["restore()", (machine) => machine.restore(machine.serialize())],
		["destroy()", (machine) => machine.destroy()],
	];

	it.each(
		enders,
	)("drops a failure of onDataChange, onReset and onComplete that arrives after %s", async (_label, end) => {
		const { machine, fail, errors, contexts } = setup();
		machine.updateField("name", "old session");
		machine.reset(); // the request of onReset goes out
		await machine.goNext();
		await machine.submit(); // the request of onComplete goes out
		expect(machine.snapshot.isCompleted).toBe(true);

		await end(machine);
		for (const hook of ["onDataChange", "onReset", "onComplete"]) {
			fail[hook](new Error(`401 from ${hook}`));
		}
		await tick();

		expect(errors).toEqual([]);
		expect(contexts).toEqual([]);
	});

	it("reports a failing onInit across a reset, with the step and the data of the initialisation", async () => {
		const { machine, fail, errors, contexts } = setup();
		machine.updateField("name", "old session");
		await machine.goNext();
		machine.reset();
		machine.updateField("name", "new session");

		fail.onInit(new Error("401 from onInit"));
		await tick();

		// Initialisation belongs to the plugin's life on the wizard, not to
		// a session of the wizard.
		expect(errors).toEqual(["401 from onInit"]);
		expect(contexts).toEqual([
			'401 from onInit: lifecycle on "a" with {"name":""}',
		]);
	});

	it.each([
		[
			"the wizard was destroyed",
			(machine: WizardMachine<Data>) => machine.destroy(),
		],
		[
			"the plugin was removed",
			(machine: WizardMachine<Data>) => machine.removePlugin("sync"),
		],
	])("drops a failing onInit once %s", async (_label, end) => {
		const { machine, fail, errors, contexts } = setup();

		await end(machine);
		fail.onInit(new Error("401 from onInit"));
		await tick();

		expect(errors).toEqual([]);
		expect(contexts).toEqual([]);
	});

	it("drops a failing onInit of a life that has ended, also when the plugin was registered again", async () => {
		const { machine, fail, errors } = setup();
		const plugin = { name: "sync", onInit: vi.fn() };

		await machine.removePlugin("sync");
		machine.use(plugin);
		fail.onInit(new Error("401 from the first onInit"));
		await tick();

		expect(errors).toEqual([]);
		expect(plugin.onInit).toHaveBeenCalledTimes(1);
	});

	it.each([
		[
			"throws",
			() => {
				throw new Error("no connection");
			},
		],
		["rejects", () => Promise.reject(new Error("no connection"))],
	])("a plugin whose onInit %s stays registered: its hooks are called and it is destroyed", async (_label, onInit) => {
		const calls: string[] = [];
		const errors: string[] = [];
		const machine = open(
			[{ ...recorder("faulty", calls), onInit }, recorder("other", calls)],
			{ onError: (error) => void errors.push(error.message) },
		);
		await tick();
		expect(errors).toEqual(["no connection"]);

		machine.updateField("name", "Ada");
		await machine.destroy();

		expect(calls).toEqual([
			"other.onInit",
			"faulty.onDataChange",
			"other.onDataChange",
			"other.destroy",
			"faulty.destroy",
		]);
	});

	it("drops a hook that throws after it has ended the session itself", async () => {
		const errors: string[] = [];
		let machine: WizardMachine<Data> | undefined;
		machine = open(
			[
				{
					name: "resetter",
					onDataChange: () => {
						machine?.reset();
						throw new Error("failed in a session that is over");
					},
				},
			],
			{ onError: (error) => void errors.push(error.message) },
		);

		machine.updateField("name", "Ada");

		expect(errors).toEqual([]);
		expect(machine.snapshot.data).toEqual({ name: "" });
	});
});

describe("the order in which the plugins hear of things", () => {
	it("tells every plugin of a reset before the write that followed it", async () => {
		const calls: string[] = [];
		const machine = open([recorder("a", calls), recorder("b", calls)]);
		calls.length = 0;

		machine.reset();
		machine.updateField("name", "Ada");

		// Synchronously: nothing is waiting for a microtask.
		expect(calls).toEqual([
			"a.onReset",
			"b.onReset",
			"a.onDataChange",
			"b.onDataChange",
		]);
	});

	it("keeps the order of two data changes for the second plugin when the first one is slow", async () => {
		const heard: string[] = [];
		let slow = true;
		const machine = open([
			{
				name: "slow-once",
				onDataChange: async () => {
					if (slow) {
						slow = false;
						await tick();
						await tick();
					}
				},
			},
			{
				name: "mirror",
				onDataChange: (_prev, next) => void heard.push(next.name),
			},
		]);

		machine.updateField("name", "first");
		machine.updateField("name", "second");
		await tick();
		await tick();
		await tick();

		expect(heard).toEqual(["first", "second"]);
	});

	it("tells every plugin of an error at once, in registration order", () => {
		const heard: string[] = [];
		const listener = (name: string): WizardPlugin<Data> => ({
			name,
			onError: async (error) => {
				heard.push(`${name}: ${error.message}`);
				await tick();
			},
		});
		const machine = open([listener("a"), listener("b")], {
			onDataChange: () => {
				throw new Error("listener failed");
			},
			onError: () => {},
		});

		machine.updateField("name", "Ada");

		expect(heard).toEqual(["a: listener failed", "b: listener failed"]);
	});

	it("stops telling the plugins once one of them has ended the session", () => {
		const calls: string[] = [];
		let machine: WizardMachine<Data> | undefined;
		machine = open([
			{
				name: "resetter",
				onDataChange: () => {
					calls.push("resetter.onDataChange");
					machine?.reset();
				},
				onReset: () => void calls.push("resetter.onReset"),
			},
			recorder("after", calls),
		]);
		calls.length = 0;

		machine.updateField("name", "Ada");

		expect(calls).toEqual([
			"resetter.onDataChange",
			"resetter.onReset",
			"after.onReset",
		]);
	});

	it("reports a hook that throws once the notification has reached every plugin", async () => {
		const log: string[] = [];
		const witness = (name: string): WizardPlugin<Data> => ({
			name,
			onInit: () => void log.push(`${name}.onInit`),
			onDataChange: () => void log.push(`${name}.onDataChange`),
			onReset: () => void log.push(`${name}.onReset`),
			onComplete: () => void log.push(`${name}.onComplete`),
			onError: (error) => void log.push(`${name}.onError ${error.message}`),
		});
		const fail = (hook: string) => () => {
			throw new Error(`${hook} failed`);
		};
		const machine = open(
			[
				witness("before"),
				{
					name: "faulty",
					onInit: fail("onInit"),
					onDataChange: fail("onDataChange"),
					onReset: fail("onReset"),
					onComplete: fail("onComplete"),
				},
				witness("after"),
			],
			{ onError: (error) => void log.push(`events.onError ${error.message}`) },
		);
		// A plugin that reports errors is not told of one before its own
		// onInit has run, wherever it is registered.
		expect(log).toEqual([
			"before.onInit",
			"after.onInit",
			"events.onError onInit failed",
			"before.onError onInit failed",
			"after.onError onInit failed",
		]);

		log.length = 0;
		machine.updateField("name", "Ada");
		expect(log).toEqual([
			"before.onDataChange",
			"after.onDataChange",
			"events.onError onDataChange failed",
			"before.onError onDataChange failed",
			"after.onError onDataChange failed",
		]);

		log.length = 0;
		machine.reset();
		expect(log).toEqual([
			"before.onReset",
			"after.onReset",
			"events.onError onReset failed",
			"before.onError onReset failed",
			"after.onError onReset failed",
		]);

		log.length = 0;
		await machine.goNext();
		await machine.submit();
		expect(log).toEqual([
			"before.onComplete",
			"after.onComplete",
			"events.onError onComplete failed",
			"before.onError onComplete failed",
			"after.onError onComplete failed",
		]);
	});

	it("hands onInit the same view for the whole life of the plugin", async () => {
		const views: WizardMachineReadonly<Data>[] = [];
		const plugin: WizardPlugin<Data> = {
			name: "viewer",
			onInit: (view) => void views.push(view),
		};
		const first = open([plugin]);
		void first.destroy();
		const second = open([plugin]);
		second.updateField("name", "Ada");

		expect(views).toHaveLength(2);
		expect(views[0]).not.toBe(views[1]);
		// The view of the destroyed wizard still answers, with its own state.
		expect(views[0].snapshot.data).toEqual({ name: "" });
		expect(views[1].snapshot.data).toEqual({ name: "Ada" });
	});
});
