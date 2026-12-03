import type {
	TransitionEvent,
	WizardMachineReadonly,
	WizardPlugin,
} from "@wizardkit/core";
import { PAID_STEP } from "./definition";
import type { PaywallFixture, ReportServices } from "./fixture";
import {
	crmError,
	type PaywallOptions,
	type PluginHook,
	type ReportData,
} from "./types";

type ReportPlugin = WizardPlugin<ReportData>;

/** A move as the log shows it: `next layout>advanced`. */
const move = (event: TransitionEvent<ReportData>): string =>
	`${event.type} ${event.fromStepId}>${event.toStepId}`;

/**
 * What every plugin of the scenario does in `onInit` and `destroy`: it leaves
 * a note. React StrictMode initialises each of them twice, with a `destroy`
 * in between.
 */
const lifecycle = (fixture: PaywallFixture, name: string) => ({
	initialised: (): void => {
		fixture.lifecycle.push(`${name}.onInit`);
	},
	destroyed: (): void => {
		fixture.lifecycle.push(`${name}.destroy`);
	},
});

/**
 * Counts every attempt to move, whatever becomes of it. Registered first, so
 * it is asked before the paywall and sees the moves the paywall vetoes.
 */
export function createUsageMeterPlugin(fixture: PaywallFixture): ReportPlugin {
	const { initialised, destroyed } = lifecycle(fixture, "usage-meter");
	return {
		name: "usage-meter",
		onInit: initialised,
		beforeTransition(event) {
			fixture.log.push(`usage-meter: attempt ${move(event)}`);
			return undefined;
		},
		destroy: destroyed,
	};
}

/**
 * The paywall: nobody enters the advanced step without the Pro plan, whether
 * by Next, by Back or by a jump from the step list.
 *
 * `beforeTransition` answers in three ways:
 * - at once and without a word for every other step (`undefined`);
 * - at once with a veto for the free plan (`false`);
 * - later for the Pro plan, when the billing service has confirmed the
 *   licence (a promise).
 *
 * A veto is a silent no: the navigation settles without an error and the
 * wizard stays where it was, with its history and statuses untouched.
 */
export function createPaywallPlugin(
	fixture: PaywallFixture,
	services: ReportServices,
): ReportPlugin {
	// The read-only view of the machine that `onInit` hands out. An event
	// carries the data the move started with; this is how the plugin reads
	// what the data is by the time billing has answered.
	//
	// `destroy` lets go of it: a plugin's life on a wizard is `onInit` …
	// `destroy`, and under React StrictMode, which builds a second wizard
	// from the same plugin objects, the first life has ended before the
	// second begins.
	let wizard: WizardMachineReadonly<ReportData> | undefined;
	const { initialised, destroyed } = lifecycle(fixture, "paywall");

	const veto = (event: TransitionEvent<ReportData>, why: string): false => {
		fixture.log.push(`paywall: veto ${move(event)} (${why})`);
		return false;
	};

	return {
		name: "paywall",
		onInit(machine) {
			wizard = machine;
			fixture.startedOn = machine.snapshot.currentStepId;
			initialised();
		},
		beforeTransition(event) {
			if (event.toStepId !== PAID_STEP) {
				return undefined;
			}
			if (event.data.plan !== "pro") {
				return veto(event, "free plan");
			}
			return services.verifyLicence().then((valid) => {
				if (!valid) {
					return veto(event, "licence expired");
				}
				if (wizard?.snapshot.data.plan !== "pro") {
					return veto(event, "plan changed");
				}
				fixture.log.push(`paywall: allow ${move(event)}`);
				return undefined;
			});
		},
		destroy() {
			wizard = undefined;
			destroyed();
		},
	};
}

/**
 * Writes down everything a plugin can observe. Registered last: its
 * `beforeTransition` only sees the moves the plugins before it let through.
 *
 * `afterTransition` waits for the log to be written (gate `audit`). The
 * navigation waits for it in turn, so a slow observer keeps the wizard busy
 * after it has moved.
 */
export function createAuditLogPlugin(fixture: PaywallFixture): ReportPlugin {
	const { initialised, destroyed } = lifecycle(fixture, "audit-log");
	const write = (entry: string): void => {
		fixture.log.push(`audit-log: ${entry}`);
	};

	return {
		name: "audit-log",
		onInit: initialised,
		beforeTransition(event) {
			write(`before ${move(event)}`);
			return undefined;
		},
		async afterTransition(event) {
			await fixture.gates.pass("audit");
			write(`after ${move(event)}`);
		},
		onError(error, context) {
			write(`error ${context.phase}@${context.stepId} ${error.message}`);
		},
		onComplete(data) {
			write(`complete ${data.reportName}`);
		},
		onReset() {
			write("reset");
		},
		onDataChange(_previous, _next, changedFields) {
			write(`change ${changedFields.join(",")}`);
		},
		destroy: destroyed,
	};
}

/**
 * A CRM integration with a bug: it fails in the hook the options name, by
 * throwing or by rejecting. Registered between the usage meter and the
 * paywall, so the log shows who still gets a turn after it failed.
 */
export function createCrmSyncPlugin(
	fixture: PaywallFixture,
	options: PaywallOptions,
): ReportPlugin {
	const { initialised, destroyed } = lifecycle(fixture, "crm-sync");
	const sync = (hook: PluginHook): Promise<undefined> | undefined => {
		if (hook !== options.crmFailsIn) {
			return undefined;
		}
		const error = new Error(crmError(hook));
		if (options.crmFailsAsync) {
			return Promise.reject(error);
		}
		throw error;
	};

	return {
		name: "crm-sync",
		onInit() {
			initialised();
			return sync("onInit");
		},
		beforeTransition: () => sync("beforeTransition"),
		afterTransition: () => sync("afterTransition"),
		onError: () => sync("onError"),
		onComplete: () => sync("onComplete"),
		onReset: () => sync("onReset"),
		onDataChange: () => sync("onDataChange"),
		destroy() {
			destroyed();
			return sync("destroy");
		},
	};
}
