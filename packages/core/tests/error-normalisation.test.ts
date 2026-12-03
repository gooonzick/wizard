import { describe, expect, it, vi } from "vitest";
import { WizardStepLoadError } from "../src/errors";
import { WizardMachine } from "../src/machine/wizard-machine";
import { createLoggingPlugin } from "../src/plugins/logging";
import { createPersistencePlugin } from "../src/plugins/persistence";
import type { WizardPlugin } from "../src/plugins/types";
import type { WizardDefinition } from "../src/types/definition";
import { tick } from "./operation-fixtures";

// A thrown value that cannot be turned into a string (FINDING-68, reviewer
// C4): `Object.create(null)` has no `toString`, so `String(value)` throws a
// `TypeError`. Wherever the library makes an `Error` of a thrown value, it
// falls back to an `Error` with a fixed message whose `cause` is the value,
// and the operation that reports it is not affected.

type Data = { name: string };

const UNPRINTABLE = "A value that is not an Error was thrown";

const unprintable = (): object => Object.create(null);

describe("an unprintable thrown value (FINDING-68)", () => {
	it("onReset throws it: reset() does not throw, onError gets an Error with the value as cause", async () => {
		const thrown = unprintable();
		const onError = vi.fn();
		const pluginErrors: Error[] = [];
		const plugin: WizardPlugin<Data> = {
			name: "errors",
			onError: (error) => void pluginErrors.push(error),
		};
		const machine = new WizardMachine<Data>(
			{ id: "u", initialStepId: "a", steps: { a: { id: "a" } } },
			{},
			{ name: "" },
			{
				onReset: () => {
					throw thrown;
				},
				onError,
			},
			[plugin],
		);

		expect(() => machine.reset()).not.toThrow();
		await tick();

		expect(onError).toHaveBeenCalledTimes(1);
		const reported = onError.mock.calls[0][0] as Error;
		expect(reported).toBeInstanceOf(Error);
		expect(reported.message).toBe(UNPRINTABLE);
		expect(reported.cause).toBe(thrown);
		expect(pluginErrors).toEqual([reported]);
	});

	it("an onEnter rejects with it: the move is refused and the error is reported", async () => {
		const thrown = unprintable();
		const onError = vi.fn();
		const machine = new WizardMachine<Data>(
			{
				id: "u",
				initialStepId: "a",
				steps: {
					a: { id: "a", next: { type: "static", to: "b" } },
					b: {
						id: "b",
						onEnter: () => Promise.reject(thrown),
					},
				},
			},
			{},
			{ name: "" },
			{ onError },
		);

		await expect(machine.goNext()).rejects.toBe(thrown);
		expect(machine.snapshot.currentStepId).toBe("a");
		expect(onError).toHaveBeenCalledTimes(1);
		expect(onError.mock.calls[0][0].cause).toBe(thrown);
	});

	it("a lazy load rejects with it: a WizardStepLoadError with a readable message", async () => {
		const thrown = unprintable();
		const onError = vi.fn();
		const machine = new WizardMachine<Data>(
			{
				id: "u",
				initialStepId: "a",
				steps: {
					a: { id: "a", next: { type: "static", to: "b" } },
					b: { id: "b", load: () => Promise.reject(thrown) },
				},
			},
			{},
			{ name: "" },
			{ onError },
		);

		const failure = await machine.goNext().catch((error: unknown) => error);
		expect(failure).toBeInstanceOf(WizardStepLoadError);
		expect((failure as Error).message).toBe(
			`Failed to load step "b": ${UNPRINTABLE}`,
		);
		expect((failure as Error).cause).toBe(thrown);
		expect(onError).toHaveBeenCalledTimes(1);
	});

	it("validateAll(): a validator that throws it makes its step invalid with a readable _error", async () => {
		const definition: WizardDefinition<Data> = {
			id: "u",
			initialStepId: "a",
			steps: {
				a: {
					id: "a",
					validate: () => {
						throw unprintable();
					},
				},
			},
		};
		const machine = new WizardMachine<Data>(definition, {}, { name: "" });

		const summary = await machine.validateAll();

		expect(summary.valid).toBe(false);
		expect(summary.steps[0].errors).toEqual({ _error: UNPRINTABLE });
	});

	it("the persistence plugin: a load and a save that throw it are reported as Errors", async () => {
		const loadThrown = unprintable();
		const saveThrown = unprintable();
		const onRestoreError = vi.fn();
		const onSaveError = vi.fn();
		const plugin = createPersistencePlugin<Data>({
			adapter: {
				load: () => {
					throw loadThrown;
				},
				save: () => {
					throw saveThrown;
				},
				clear: () => undefined,
			},
			debounceMs: 0,
			onRestoreError,
			onSaveError,
		});
		const machine = new WizardMachine<Data>(
			{ id: "u", initialStepId: "a", steps: { a: { id: "a" } } },
			{},
			{ name: "" },
			{},
			[plugin],
		);

		const outcome = await plugin.ready;
		expect(outcome.status).toBe("failed");
		expect(onRestoreError).toHaveBeenCalledTimes(1);
		expect(onRestoreError.mock.calls[0][0].message).toBe(UNPRINTABLE);
		expect(onRestoreError.mock.calls[0][0].cause).toBe(loadThrown);

		machine.updateField("name", "typed");
		await plugin.flush();
		expect(onSaveError).toHaveBeenCalledTimes(1);
		expect(onSaveError.mock.calls[0][0].cause).toBe(saveThrown);
	});

	it("a value whose toString throws gets the same fallback", async () => {
		const thrown = {
			toString() {
				throw new Error("no");
			},
		};
		const onError = vi.fn();
		const machine = new WizardMachine<Data>(
			{ id: "u", initialStepId: "a", steps: { a: { id: "a" } } },
			{},
			{ name: "" },
			{
				onReset: () => {
					throw thrown;
				},
				onError,
			},
		);
		machine.reset();
		expect(onError.mock.calls[0][0].message).toBe(UNPRINTABLE);
		expect(onError.mock.calls[0][0].cause).toBe(thrown);
	});

	it("a printable value keeps its message", async () => {
		const onError = vi.fn();
		const machine = new WizardMachine<Data>(
			{ id: "u", initialStepId: "a", steps: { a: { id: "a" } } },
			{},
			{ name: "" },
			{
				onReset: () => {
					throw "plain string";
				},
				onError,
			},
		);
		machine.reset();
		expect(onError.mock.calls[0][0].message).toBe("plain string");
	});
});

// A revoked proxy (review round 3, E4, FINDING-73): every operation on it
// throws a `TypeError`, `instanceof Error` included (the check reads its
// prototype). Making an `Error` of it, or reporting it, must not throw.
const revoked = (): object => {
	const { proxy, revoke } = Proxy.revocable({}, {});
	revoke();
	return proxy;
};

describe("a revoked proxy is thrown (FINDING-73)", () => {
	it("onReset throws it: reset() does not throw, onError gets an Error with the value as cause", () => {
		const thrown = revoked();
		const onError = vi.fn();
		const machine = new WizardMachine<Data>(
			{ id: "u", initialStepId: "a", steps: { a: { id: "a" } } },
			{},
			{ name: "" },
			{
				onReset: () => {
					throw thrown;
				},
				onError,
			},
		);

		expect(() => machine.reset()).not.toThrow();
		expect(onError).toHaveBeenCalledTimes(1);
		const reported = onError.mock.calls[0][0] as Error;
		expect(reported).toBeInstanceOf(Error);
		expect(reported.message).toBe(UNPRINTABLE);
		expect(reported.cause === thrown).toBe(true);
	});

	it("an onEnter rejects with it: the move is refused, rolled back and reported", async () => {
		const thrown = revoked();
		const onError = vi.fn();
		const machine = new WizardMachine<Data>(
			{
				id: "u",
				initialStepId: "a",
				steps: {
					a: { id: "a", next: { type: "static", to: "b" } },
					b: { id: "b", onEnter: () => Promise.reject(thrown) },
				},
			},
			{},
			{ name: "" },
			{ onError },
		);

		// Compared by identity: `expect` itself cannot look into it.
		// Wrapped: a promise resolved with it would read its `then`.
		const failure = await machine.goNext().then(
			() => undefined,
			(error: unknown) => ({ error }),
		);
		expect(failure?.error === thrown).toBe(true);
		expect(machine.snapshot.currentStepId).toBe("a");
		expect(machine.isBusy).toBe(false);
		expect(onError).toHaveBeenCalledTimes(1);
		expect(onError.mock.calls[0][0].cause === thrown).toBe(true);
	});

	it("a lazy load rejects with it: a WizardStepLoadError with a readable message", async () => {
		const thrown = revoked();
		const onError = vi.fn();
		const machine = new WizardMachine<Data>(
			{
				id: "u",
				initialStepId: "a",
				steps: {
					a: { id: "a", next: { type: "static", to: "b" } },
					b: { id: "b", load: () => Promise.reject(thrown) },
				},
			},
			{},
			{ name: "" },
			{ onError },
		);

		const failure = await machine.goNext().catch((error: unknown) => error);
		expect(failure).toBeInstanceOf(WizardStepLoadError);
		expect((failure as Error).message).toBe(
			`Failed to load step "b": ${UNPRINTABLE}`,
		);
		expect((failure as Error).cause === thrown).toBe(true);
		expect(onError).toHaveBeenCalledTimes(1);
	});

	it("a validator throws it: the step is invalid, validate() and validateAll() resolve", async () => {
		const onError = vi.fn();
		const machine = new WizardMachine<Data>(
			{
				id: "u",
				initialStepId: "a",
				steps: {
					a: {
						id: "a",
						validate: () => {
							throw revoked();
						},
					},
				},
			},
			{},
			{ name: "" },
			{ onError },
		);

		await expect(machine.validate()).resolves.toMatchObject({ valid: false });
		const summary = await machine.validateAll();
		expect(summary.valid).toBe(false);
		expect(summary.steps[0].errors).toEqual({ _error: UNPRINTABLE });
	});

	it("an onSubmit rejects with it: submit() rejects with it and reports it", async () => {
		const thrown = revoked();
		const onError = vi.fn();
		const machine = new WizardMachine<Data>(
			{
				id: "u",
				initialStepId: "a",
				steps: { a: { id: "a", onSubmit: () => Promise.reject(thrown) } },
			},
			{},
			{ name: "" },
			{ onError },
		);

		// Wrapped: a promise resolved with it would read its `then`.
		const failure = await machine.submit().then(
			() => undefined,
			(error: unknown) => ({ error }),
		);
		expect(failure?.error === thrown).toBe(true);
		expect(machine.isBusy).toBe(false);
		expect(onError).toHaveBeenCalledTimes(1);
		expect(onError.mock.calls[0][0].cause === thrown).toBe(true);
	});

	it("the persistence plugin: a load that throws it is reported and the draft kept", async () => {
		const thrown = revoked();
		const onRestoreError = vi.fn();
		const calls: string[] = [];
		const plugin = createPersistencePlugin<Data>({
			adapter: {
				load: () => {
					throw thrown;
				},
				save: () => void calls.push("save"),
				clear: () => void calls.push("clear"),
			},
			onRestoreError,
		});
		new WizardMachine<Data>(
			{ id: "u", initialStepId: "a", steps: { a: { id: "a" } } },
			{},
			{ name: "" },
			{},
			[plugin],
		);

		const outcome = await plugin.ready;
		expect(outcome.status).toBe("failed");
		expect(onRestoreError).toHaveBeenCalledTimes(1);
		expect(onRestoreError.mock.calls[0][0].cause === thrown).toBe(true);
		// Not known to be corrupt: the stored draft is kept.
		expect(calls).toEqual([]);
	});
});

describe("an Error whose message cannot be read (FINDING-81)", () => {
	const UNREADABLE = "An error whose message cannot be read was thrown";

	/** An `Error` whose `message` getter throws. */
	function unreadable(): Error {
		const error = new Error("hidden");
		Object.defineProperty(error, "message", {
			get() {
				throw new Error("message getter");
			},
		});
		return error;
	}

	it("preloadStep(): the load error is a WizardStepLoadError with the original as cause", async () => {
		const thrown = unreadable();
		const machine = new WizardMachine<Data>(
			{
				id: "u",
				initialStepId: "a",
				steps: {
					a: { id: "a", next: { type: "static", to: "b" } },
					b: { id: "b", load: () => Promise.reject(thrown) },
				},
			},
			{},
			{ name: "" },
		);

		const failure = await machine
			.preloadStep("b")
			.catch((error: unknown) => error);

		expect(failure).toBeInstanceOf(WizardStepLoadError);
		expect((failure as Error).message).toBe(
			`Failed to load step "b": ${UNREADABLE}`,
		);
		expect((failure as Error).cause).toBe(thrown);
	});

	it("a navigation into a step whose load fails with it is refused with WizardStepLoadError and reported", async () => {
		const thrown = unreadable();
		const onError = vi.fn();
		const machine = new WizardMachine<Data>(
			{
				id: "u",
				initialStepId: "a",
				steps: {
					a: { id: "a", next: { type: "static", to: "b" } },
					b: { id: "b", load: () => Promise.reject(thrown) },
				},
			},
			{},
			{ name: "" },
			{ onError },
		);

		const failure = await machine.goNext().catch((error: unknown) => error);

		expect(failure).toBeInstanceOf(WizardStepLoadError);
		expect((failure as Error).cause).toBe(thrown);
		expect(onError).toHaveBeenCalledTimes(1);
		expect(onError.mock.calls[0][0]).toBe(failure);
	});

	it("validateAll(): a validator that throws it makes its step invalid with a readable _error", async () => {
		const machine = new WizardMachine<Data>(
			{
				id: "u",
				initialStepId: "a",
				steps: {
					a: {
						id: "a",
						validate: () => {
							throw unreadable();
						},
					},
				},
			},
			{},
			{ name: "" },
		);

		const summary = await machine.validateAll();

		expect(summary.valid).toBe(false);
		expect(summary.steps[0].errors).toEqual({ _error: UNREADABLE });
	});

	it("the logging plugin logs it instead of throwing in its onError", async () => {
		const warn = vi.fn();
		const logger = {
			debug: vi.fn(),
			log: vi.fn(),
			info: vi.fn(),
			warn,
			error: vi.fn(),
		};
		const consoleError = vi
			.spyOn(console, "error")
			.mockImplementation(() => undefined);
		try {
			const machine = new WizardMachine<Data>(
				{ id: "u", initialStepId: "a", steps: { a: { id: "a" } } },
				{},
				{ name: "" },
				{
					onReset: () => {
						throw unreadable();
					},
				},
				[createLoggingPlugin<Data>({ logger })],
			);
			machine.reset();
			await tick();

			expect(warn).toHaveBeenCalledTimes(1);
			expect(warn.mock.calls[0][0]).toContain(UNREADABLE);
			// The plugin's onError did not throw.
			expect(consoleError).not.toHaveBeenCalled();
		} finally {
			consoleError.mockRestore();
		}
	});

	it("the persistence plugin warns about a load and a save that fail with it", async () => {
		const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
		try {
			const plugin = createPersistencePlugin<Data>({
				adapter: {
					load: () => {
						throw unreadable();
					},
					save: () => {
						throw unreadable();
					},
					clear: () => undefined,
				},
				debounceMs: 0,
			});
			const machine = new WizardMachine<Data>(
				{ id: "u", initialStepId: "a", steps: { a: { id: "a" } } },
				{},
				{ name: "" },
				{},
				[plugin],
			);

			const outcome = await plugin.ready;
			expect(outcome.status).toBe("failed");
			machine.updateField("name", "typed");
			await plugin.flush();

			expect(warn.mock.calls.map((call) => call[0])).toEqual([
				`[wizard:persistence] restore failed: ${UNREADABLE}`,
				`[wizard:persistence] save failed: ${UNREADABLE}`,
			]);
		} finally {
			warn.mockRestore();
		}
	});
});
