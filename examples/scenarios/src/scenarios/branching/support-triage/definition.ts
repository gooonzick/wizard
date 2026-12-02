import {
	createValidator,
	createWizard,
	type StepGuard,
	type StepId,
	type WizardContext,
	type WizardDefinition,
} from "@wizardkit/core";
import type { SupportDesk, TriageContext } from "./support-desk";
import type { TriageData } from "./types";

type Answer = (data: TriageData) => boolean;
type Fork = Array<{ when: Answer; to: StepId }>;

const otherwise: Answer = () => true;

/**
 * "The internet is not working", as a decision tree. Every question step
 * forks on its answer, and three steps end a session: `resolved`,
 * `replace-router` and `contact-support`.
 *
 *     scope
 *     ├─ all devices → router-lights
 *     │    ├─ off   → power-check ──── yes → resolved
 *     │    │                           no  → replace-router
 *     │    ├─ red   → cable-check ──── green → resolved
 *     │    │                           red   → line-test ── ok    → restart-router
 *     │    │                                                fault → contact-support
 *     │    └─ green → restart-router ─ yes → resolved
 *     │                                no  → contact-support
 *     └─ one device → connection
 *          ├─ wifi  → wifi-signal ──── yes → reconnect ── yes → resolved
 *          │                           no  → wired-test   no  → wired-test
 *          └─ cable → wired-test ───── yes → resolved
 *                                      no  → contact-support
 *
 * `restart-router`, `wired-test` and the three outcomes have more than one
 * way in, so Back cannot be a fixed `previous` transition: `goPrevious()`
 * follows the history.
 *
 * Every fork ends with a catch-all branch, which is also where an unanswered
 * question leads. Without it a question that nobody has answered yet would
 * have no next step, `progress.isLastStep` would be true and the primary
 * button would read "Finish".
 */
const TREE = {
	scope: [
		{ when: (data) => data.scope === "all-devices", to: "router-lights" },
		{ when: otherwise, to: "connection" },
	],
	"router-lights": [
		{ when: (data) => data.routerLights === "off", to: "power-check" },
		{ when: (data) => data.routerLights === "red", to: "cable-check" },
		{ when: otherwise, to: "restart-router" },
	],
	"power-check": [
		{ when: (data) => data.powerRestored === "yes", to: "resolved" },
		{ when: otherwise, to: "replace-router" },
	],
	"cable-check": [
		{ when: (data) => data.internetLight === "green", to: "resolved" },
		{ when: otherwise, to: "line-test" },
	],
	"line-test": [
		{ when: (data) => data.lineTest === "ok", to: "restart-router" },
		{ when: otherwise, to: "contact-support" },
	],
	"restart-router": [
		{ when: (data) => data.restartHelped === "yes", to: "resolved" },
		{ when: otherwise, to: "contact-support" },
	],
	connection: [
		{ when: (data) => data.connection === "wifi", to: "wifi-signal" },
		{ when: otherwise, to: "wired-test" },
	],
	"wifi-signal": [
		{ when: (data) => data.networkVisible === "yes", to: "reconnect" },
		{ when: otherwise, to: "wired-test" },
	],
	reconnect: [
		{ when: (data) => data.reconnectHelped === "yes", to: "resolved" },
		{ when: otherwise, to: "wired-test" },
	],
	"wired-test": [
		{ when: (data) => data.wiredWorks === "yes", to: "resolved" },
		{ when: otherwise, to: "contact-support" },
	],
} satisfies Record<StepId, Fork>;

const forks: Record<StepId, Fork | undefined> = TREE;

/**
 * The steps the answers lead through, from the first question to an
 * outcome. An unanswered question takes its catch-all branch, so the trail
 * always ends at an outcome: it is the path the wizard would take if nothing
 * else were answered.
 */
function trailFor(data: TriageData): StepId[] {
	const trail: StepId[] = ["scope"];
	let fork = forks.scope;
	while (fork) {
		const taken = fork.find((branch) => branch.when(data));
		if (!taken) {
			break;
		}
		trail.push(taken.to);
		fork = forks[taken.to];
	}
	return trail;
}

/**
 * The guard of every step but the first: the step is enabled while the
 * answers lead to it. It reads the same table as the transitions, so the two
 * cannot disagree, and it marks every step off the trail as "skipped":
 * the step list and the progress only count the path ahead.
 */
const onTrail =
	(stepId: StepId): StepGuard<TriageData> =>
	(data) =>
		trailFor(data).includes(stepId);

const desk = (context: WizardContext): SupportDesk =>
	(context as TriageContext).desk;

export function createTriageDefinition(): WizardDefinition<TriageData> {
	return (
		createWizard<TriageData>("support-triage")
			.step("scope", (step) =>
				step
					.title("What is offline?")
					.nextWhen(TREE.scope)
					.required("scope", {
						messages: { scope: "Tell us what is offline" },
					}),
			)

			// Everything in the house is offline: start at the router.
			.step("router-lights", (step) =>
				step
					.title("Router lights")
					.enabled(onTrail("router-lights"))
					.nextWhen(TREE["router-lights"])
					.required("routerLights", {
						messages: { routerLights: "Tell us what the lights show" },
					}),
			)
			.step("power-check", (step) =>
				step
					.title("Power")
					.enabled(onTrail("power-check"))
					.nextWhen(TREE["power-check"])
					.required("powerRestored", {
						messages: { powerRestored: "Tell us whether the lights came on" },
					}),
			)
			.step("cable-check", (step) =>
				step
					.title("Internet cable")
					.enabled(onTrail("cable-check"))
					.nextWhen(TREE["cable-check"])
					.required("internetLight", {
						messages: { internetLight: "Tell us what the light shows now" },
					}),
			)
			.step("line-test", (step) =>
				step
					.title("Line test")
					.enabled(onTrail("line-test"))
					.nextWhen(TREE["line-test"])
					.required("lineTest", {
						messages: { lineTest: "Choose the result of the line test" },
					}),
			)
			.step("restart-router", (step) =>
				step
					.title("Restart the router")
					.enabled(onTrail("restart-router"))
					.nextWhen(TREE["restart-router"])
					.required("restartHelped", {
						messages: { restartHelped: "Tell us whether the restart helped" },
					}),
			)

			// One device is offline: start at the device.
			.step("connection", (step) =>
				step
					.title("Connection")
					.enabled(onTrail("connection"))
					.nextWhen(TREE.connection)
					.required("connection", {
						messages: { connection: "Tell us how the device is connected" },
					}),
			)
			.step("wifi-signal", (step) =>
				step
					.title("Wi-Fi network")
					.enabled(onTrail("wifi-signal"))
					.nextWhen(TREE["wifi-signal"])
					.required("networkVisible", {
						messages: {
							networkVisible: "Tell us whether the device sees the network",
						},
					}),
			)
			.step("reconnect", (step) =>
				step
					.title("Reconnect")
					.enabled(onTrail("reconnect"))
					.nextWhen(TREE.reconnect)
					.required("reconnectHelped", {
						messages: {
							reconnectHelped: "Tell us whether reconnecting helped",
						},
					}),
			)
			.step("wired-test", (step) =>
				step
					.title("Cable test")
					.enabled(onTrail("wired-test"))
					.nextWhen(TREE["wired-test"])
					.required("wiredWorks", {
						messages: {
							wiredWorks: "Tell us whether the device is online by cable",
						},
					}),
			)

			// The outcomes. None has a next step: each one ends the session, and
			// its `onSubmit` tells the support desk how.
			.step("resolved", (step) =>
				step
					.title("Back online")
					.enabled(onTrail("resolved"))
					.onSubmit((data, context) =>
						desk(context).file({ outcome: "resolved", trail: trailFor(data) }),
					),
			)
			.step("replace-router", (step) =>
				step
					.title("Replace the router")
					.enabled(onTrail("replace-router"))
					.validate(
						createValidator(
							(data) => data.confirmReplacement,
							"Confirm the replacement to order it",
							"confirmReplacement",
						),
					)
					.onSubmit((data, context) =>
						desk(context).file({
							outcome: "replacement",
							trail: trailFor(data),
						}),
					),
			)
			.step("contact-support", (step) =>
				step
					.title("Contact support")
					.enabled(onTrail("contact-support"))
					.validate(
						createValidator(
							(data) =>
								data.contactPhone === "" ||
								/^\+?\d[\d\s-]{5,}\d$/.test(data.contactPhone),
							"Enter a phone number, digits only",
							"contactPhone",
						),
					)
					.required("contactName", "contactPhone", {
						messages: {
							contactName: "Enter your name",
							contactPhone: "Enter a number we can call you back on",
						},
					})
					.onSubmit((data, context) =>
						desk(context).file({
							outcome: "ticket",
							trail: trailFor(data),
							callback: {
								contactName: data.contactName,
								contactPhone: data.contactPhone,
								callbackTime: data.callbackTime,
								problemNotes: data.problemNotes,
							},
						}),
					),
			)
			.build()
	);
}
