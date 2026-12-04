// Test-side surface, framework-free and DOM-free: the walkthrough
// interpreter, the headless driver, the runner probes and the console guard.
// The DOM driver is a separate entry, `@wizardkit/example-scenarios/dom`.
export { expectQuietConsole, watchConsole } from "./console-guard";
export { expectKnownMismatch, type KnownMismatch } from "./known-mismatch";
export {
	createMachineDriver,
	type MachineDriverOptions,
} from "./machine-driver";
export { asyncProbeScenario } from "./probe-async-scenario";
export {
	type ProbeFailureCase,
	probeCases,
	probeFailureCases,
	probeScenario,
	probeScenarios,
} from "./probe-scenario";
export {
	assertWalkthrough,
	type DriverFactory,
	type DriverInit,
	diffExpectation,
	type RunWalkthroughOptions,
	runWalkthrough,
	WalkthroughError,
	type WalkthroughFailure,
	type WalkthroughResult,
} from "./run-walkthrough";
