import {
	type WizardData,
	WizardDestroyedError,
	WizardMachine,
} from "@wizardkit/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { paywallStep } from "../src/scenarios/state/paywall-step";
import { createReportDefinition } from "../src/scenarios/state/paywall-step/definition";
import {
	createPaywallFixture,
	type PaywallFixture,
} from "../src/scenarios/state/paywall-step/fixture";
import {
	createAuditLogPlugin,
	createCrmSyncPlugin,
} from "../src/scenarios/state/paywall-step/plugins";
import {
	crmError,
	initialReportData,
	type PaywallOptions,
	type PluginHook,
	type ReportData,
} from "../src/scenarios/state/paywall-step/types";

// Dedicated tests of the scenario "paywall-step": what its plugins do when
// the wizard is torn down, and what a plugin that fails in each of its hooks
// does to the wizard. No walkthrough can look at a destroyed wizard, and a
// plugin whose `onError` throws is reported on the console, which the runner
// tests keep quiet.

/** Lets fire-and-forget work of the machine run: the entry, async dispatch. */
const settled = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

interface Mounted {
	machine: WizardMachine<WizardData>;
	fixture: PaywallFixture;
	/** Messages of what reached `onError`, validation failures left out. */
	reported: string[];
}

/** The wizard of the scenario on a bare machine, as a binding builds it. */
async function mount(options: PaywallOptions = {}): Promise<Mounted> {
	const fixture = createPaywallFixture(options);
	const instance = paywallStep.create(options, fixture);
	const reported: string[] = [];
	const machine = new WizardMachine<WizardData>(
		instance.definition,
		instance.context ?? {},
		instance.initialData,
		{
			onError: (error) => {
				if (error.name !== "WizardValidationError") {
					reported.push(error.message);
				}
			},
		},
		instance.plugins,
	);
	await settled();
	return { machine, fixture, reported };
}

const consoleError = vi.spyOn(console, "error");

afterEach(() => {
	consoleError.mockReset();
});

describe("paywall-step: tearing the wizard down", () => {
	it("destroys the plugins in reverse registration order", async () => {
		const { machine, fixture } = await mount();

		await machine.destroy();

		expect(fixture.lifecycle).toEqual([
			"usage-meter.onInit",
			"paywall.onInit",
			"audit-log.onInit",
			"audit-log.destroy",
			"paywall.destroy",
			"usage-meter.destroy",
		]);
	});

	it("destroys them once, however often destroy() is called", async () => {
		const { machine, fixture } = await mount();

		await machine.destroy();
		await machine.destroy();

		expect(
			fixture.lifecycle.filter((call) => call.endsWith(".destroy")),
		).toHaveLength(3);
	});

	it("asks and tells no plugin anything after destroy(), because the wizard does nothing more", async () => {
		const { machine, fixture, reported } = await mount();
		await machine.destroy();

		// The paywall is gone, and nothing can walk past where it stood: a
		// destroyed machine takes no data and refuses to move.
		machine.updateData((data) => ({
			...data,
			reportName: "Weekly sales",
			dataset: "sales",
			customise: true,
		}));
		await expect(machine.goNext()).rejects.toBeInstanceOf(WizardDestroyedError);
		await expect(machine.goTo("advanced")).rejects.toBeInstanceOf(
			WizardDestroyedError,
		);
		await settled();

		expect(machine.history).toEqual(["source"]);
		expect(machine.snapshot.data).toEqual(initialReportData);
		expect(fixture.log).toEqual([]);
		expect(reported).toEqual([]);
	});

	it("destroys the remaining plugins when one of them fails in destroy", async () => {
		const { machine, fixture, reported } = await mount({
			crmFailsIn: "destroy",
		});

		await machine.destroy();
		await settled();

		expect(
			fixture.lifecycle.filter((call) => call.endsWith(".destroy")),
		).toEqual([
			"audit-log.destroy",
			"paywall.destroy",
			"crm-sync.destroy",
			"usage-meter.destroy",
		]);
		expect(reported).toEqual([crmError("destroy")]);
		expect(consoleError).not.toHaveBeenCalled();
	});

	/** A machine with an error reporter that outlives the broken plugin. */
	function mountReporterAndCrm(): Mounted {
		const options: PaywallOptions = { crmFailsIn: "destroy" };
		const fixture = createPaywallFixture(options);
		const reported: string[] = [];
		const machine = new WizardMachine<ReportData>(
			createReportDefinition(),
			{},
			{ ...initialReportData },
			{ onError: (error) => reported.push(error.message) },
			// The audit log is registered first, so it is destroyed last: it is
			// alive when the CRM plugin's destroy() fails.
			[createAuditLogPlugin(fixture), createCrmSyncPlugin(fixture, options)],
		);
		return {
			machine: machine as unknown as WizardMachine<WizardData>,
			fixture,
			reported,
		};
	}
	const destroyFailure = `audit-log: error lifecycle@source ${crmError("destroy")}`;

	it("tells the other plugins when removePlugin() meets a failing destroy", async () => {
		const { machine, fixture, reported } = mountReporterAndCrm();
		await settled();

		await machine.removePlugin("crm-sync");
		await settled();

		expect(reported).toEqual([crmError("destroy")]);
		expect(fixture.log).toEqual([destroyFailure]);
	});

	// The plugin guide lists a plugin's `destroy` failure under the errors a
	// plugin's `onError` receives (phase "lifecycle"). When the whole machine
	// is destroyed, the plugins that have not been torn down yet receive it:
	// a plugin leaves the host as its own destroy() is called (FINDING-31).
	it("tells the plugins that are still there when machine.destroy() meets a failing destroy", async () => {
		const { machine, fixture, reported } = mountReporterAndCrm();
		await settled();
		expect(fixture.log).toEqual([]);

		await machine.destroy();
		await settled();

		// The CRM plugin's destroy() failed, and the application was told.
		expect(reported).toEqual([crmError("destroy")]);
		expect(fixture.log).toEqual([destroyFailure]);
		// The audit log heard of it before it was destroyed itself.
		expect(fixture.lifecycle.slice(-2)).toEqual([
			"crm-sync.destroy",
			"audit-log.destroy",
		]);
	});

	it("does not tell a plugin that was torn down before the one that failed", async () => {
		// The scenario's own order: the audit log is registered last, so it is
		// destroyed first and is gone when the CRM plugin fails.
		const { machine, fixture, reported } = await mount({
			crmFailsIn: "destroy",
		});
		fixture.log.length = 0;

		await machine.destroy();
		await settled();

		expect(reported).toEqual([crmError("destroy")]);
		expect(fixture.log).toEqual([]);
	});
});

/**
 * The free-plan path from the first step to a finished and then reset
 * wizard, with one refused move at the start. Returns the moves that were
 * refused.
 */
async function journey(machine: WizardMachine<WizardData>): Promise<string[]> {
	const refused: string[] = [];
	const attempt = async (
		name: string,
		move: () => Promise<unknown>,
	): Promise<void> => {
		try {
			await move();
		} catch {
			refused.push(name);
		}
	};

	await attempt("empty form", () => machine.goNext());
	machine.updateField("reportName", "Weekly sales");
	machine.updateField("dataset", "sales");
	await attempt("to layout", () => machine.goNext());
	await attempt("to delivery", () => machine.goNext());
	machine.updateField("recipient", "ada@example.com");
	await attempt("to review", () => machine.goNext());
	machine.updateField("confirmed", true);
	await attempt("finish", () => machine.submit());
	await settled();
	return refused;
}

/** What a hook that fails must cost, and nothing more. */
const consequences: Record<
	Exclude<PluginHook, "destroy">,
	{
		/** Moves of the journey that are refused. */
		refused: string[];
		/** How often the failure reaches `onError` during the journey. */
		reported: number;
		completed: boolean;
		/** Where the audit log, a plugin registered later, hears of it. */
		heardAs?: string;
		/** How often the reset after the journey reports it. */
		reportedByReset?: number;
	}
> = {
	onInit: {
		refused: ["empty form"],
		reported: 1,
		completed: true,
		heardAs: "lifecycle@source",
	},
	// The one hook that is not isolated: every move fails, for good.
	beforeTransition: {
		refused: ["empty form", "to layout", "to delivery", "to review"],
		reported: 3,
		completed: false,
		heardAs: "transition@source",
	},
	afterTransition: {
		refused: ["empty form"],
		reported: 3,
		completed: true,
	},
	// Swallowed: an error in an error handler is not reported as an error.
	onError: { refused: ["empty form"], reported: 0, completed: true },
	onComplete: {
		refused: ["empty form"],
		reported: 1,
		completed: true,
		heardAs: "lifecycle@review",
	},
	onReset: {
		refused: ["empty form"],
		reported: 0,
		completed: true,
		reportedByReset: 1,
	},
	// Four fields were typed.
	onDataChange: { refused: ["empty form"], reported: 4, completed: true },
};

describe.each([
	{ how: "throws", crmFailsAsync: false },
	{ how: "rejects", crmFailsAsync: true },
])("paywall-step: a plugin that $how in a hook", ({ crmFailsAsync }) => {
	it.each(
		Object.entries(consequences).map(
			([hook, expected]) => [hook as PluginHook, expected] as const,
		),
	)("%s", async (hook, expected) => {
		consoleError.mockImplementation(() => {});
		const { machine, fixture, reported } = await mount({
			crmFailsIn: hook,
			crmFailsAsync,
		});

		const refused = await journey(machine);

		expect(refused).toEqual(expected.refused);
		expect(reported).toEqual(
			Array.from({ length: expected.reported }, () => crmError(hook)),
		);
		expect(machine.snapshot.isCompleted).toBe(expected.completed);
		expect(fixture.delivered).toHaveLength(expected.completed ? 1 : 0);
		// The plugins around the broken one go on working: the audit log has
		// every change that was typed, and hears of every failure once.
		expect(
			fixture.log.filter((entry) => entry.startsWith("audit-log: change ")),
		).toHaveLength(4);
		if (expected.heardAs !== undefined) {
			expect(
				fixture.log.filter(
					(entry) =>
						entry === `audit-log: error ${expected.heardAs} ${crmError(hook)}`,
				),
			).toHaveLength(expected.reported);
		}

		reported.length = 0;
		machine.reset();
		await settled();

		expect(machine.snapshot.currentStepId).toBe("source");
		expect(machine.snapshot.isCompleted).toBe(false);
		expect(reported).toEqual(
			Array.from({ length: expected.reportedByReset ?? 0 }, () =>
				crmError(hook),
			),
		);
		expect(fixture.log).toContain("audit-log: reset");

		// A plugin whose onError fails has nowhere left to report to: the
		// machine writes it to the console, once per error it was handed (here
		// the one validation failure of the journey).
		if (hook === "onError") {
			expect(consoleError).toHaveBeenCalledTimes(1);
			expect(consoleError.mock.calls[0]?.[0]).toBe(
				'[WizardMachine] plugin "crm-sync" onError threw',
			);
			expect(fixture.log).toContain(
				"audit-log: error validation@source Validation failed",
			);
		} else {
			expect(consoleError).not.toHaveBeenCalled();
		}

		await machine.destroy();
	});
});
