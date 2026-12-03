import { describe, expect, test } from "vitest";
import {
	andGuards,
	evaluateGuard,
	notGuard,
	orGuards,
	resolveTransition,
} from "../src/machine/transitions";
import type { StepGuard, StepTransition } from "../src/types/transitions";

describe("resolveTransition", () => {
	test("should resolve static transition", async () => {
		const transition: StepTransition<unknown> = {
			type: "static",
			to: "nextStep",
		};

		const result = await resolveTransition(transition, {}, {});
		expect(result).toBe("nextStep");
	});

	test("should resolve conditional transition", async () => {
		const transition: StepTransition<{ premium: boolean }> = {
			type: "conditional",
			branches: [
				{ when: (d: { premium: boolean }) => d.premium, to: "premiumStep" },
				{ when: () => true, to: "basicStep" },
			],
		};

		const premiumResult = await resolveTransition(
			transition,
			{ premium: true },
			{},
		);
		expect(premiumResult).toBe("premiumStep");

		const basicResult = await resolveTransition(
			transition,
			{ premium: false },
			{},
		);
		expect(basicResult).toBe("basicStep");
	});

	test("should resolve dynamic transition", async () => {
		const transition: StepTransition<{ id: string }> = {
			type: "resolver",
			resolve: async (data: { id: string }) => `step-${data.id}`,
		};

		const result = await resolveTransition(transition, { id: "123" }, {});
		expect(result).toBe("step-123");
	});

	test("should return null for no matching branch", async () => {
		const transition: StepTransition<{ value: number }> = {
			type: "conditional",
			branches: [{ when: (d: { value: number }) => d.value > 10, to: "high" }],
		};

		const result = await resolveTransition(transition, { value: 5 }, {});
		expect(result).toBeNull();
	});
});

describe("Guard Combinators", () => {
	type TestData = { age: number; email?: string; plan?: string };
	const isAdult: StepGuard<TestData> = (d: TestData) => d.age >= 18;
	const hasEmail: StepGuard<TestData> = (d: TestData) => !!d.email;
	const isPremium: StepGuard<TestData> = (d: TestData) => d.plan === "premium";

	test("andGuards should require all guards to pass", async () => {
		const combined = andGuards(isAdult, hasEmail);

		const allTrue = await combined({ age: 25, email: "test@example.com" }, {});
		expect(allTrue).toBe(true);

		const oneFalse = await combined({ age: 15, email: "test@example.com" }, {});
		expect(oneFalse).toBe(false);
	});

	test("orGuards should require at least one guard to pass", async () => {
		const combined = orGuards(isAdult, isPremium);

		const bothTrue = await combined({ age: 25, plan: "premium" }, {});
		expect(bothTrue).toBe(true);

		const oneTrue = await combined({ age: 15, plan: "premium" }, {});
		expect(oneTrue).toBe(true);

		const noneTrue = await combined({ age: 15, plan: "basic" }, {});
		expect(noneTrue).toBe(false);
	});

	test("notGuard should negate the guard", async () => {
		const isMinor = notGuard(isAdult);

		const minor = await isMinor({ age: 15 }, {});
		expect(minor).toBe(true);

		const adult = await isMinor({ age: 25 }, {});
		expect(adult).toBe(false);
	});

	test("andGuards should work with async guards", async () => {
		const asyncAdult: StepGuard<TestData> = async (d: TestData) => d.age >= 18;
		const asyncHasEmail: StepGuard<TestData> = async (d: TestData) => !!d.email;

		const combined = andGuards(asyncAdult, asyncHasEmail);

		const allTrue = await combined({ age: 25, email: "test@example.com" }, {});
		expect(allTrue).toBe(true);

		const oneFalse = await combined({ age: 25 }, {});
		expect(oneFalse).toBe(false);
	});

	test("orGuards should work with async guards", async () => {
		const asyncAdult: StepGuard<TestData> = async (d: TestData) => d.age >= 18;
		const asyncPremium: StepGuard<TestData> = async (d: TestData) =>
			d.plan === "premium";

		const combined = orGuards(asyncAdult, asyncPremium);

		const oneTrue = await combined({ age: 15, plan: "premium" }, {});
		expect(oneTrue).toBe(true);

		const noneTrue = await combined({ age: 15, plan: "basic" }, {});
		expect(noneTrue).toBe(false);
	});

	test("notGuard should work with async guard", async () => {
		const asyncAdult: StepGuard<TestData> = async (d: TestData) => d.age >= 18;
		const isMinor = notGuard(asyncAdult);

		const minor = await isMinor({ age: 15 }, {});
		expect(minor).toBe(true);

		const adult = await isMinor({ age: 25 }, {});
		expect(adult).toBe(false);
	});

	test("andGuards should work with mixed sync and async guards", async () => {
		const syncAdult: StepGuard<TestData> = (d: TestData) => d.age >= 18;
		const asyncHasEmail: StepGuard<TestData> = async (d: TestData) => !!d.email;

		const combined = andGuards(syncAdult, asyncHasEmail);

		const result = await combined({ age: 25, email: "test@example.com" }, {});
		expect(result).toBe(true);

		const fail = await combined({ age: 25 }, {});
		expect(fail).toBe(false);
	});

	describe("stay synchronous while their parts are", () => {
		const data: TestData = { age: 25, email: "ada@example.com" };
		const never: StepGuard<TestData> = () => false;
		const always: StepGuard<TestData> = () => true;

		test("combinators of plain functions answer at once, with a boolean", () => {
			expect(andGuards(isAdult, hasEmail)(data, {})).toBe(true);
			expect(andGuards(isAdult, isPremium)(data, {})).toBe(false);
			expect(orGuards(isPremium, isAdult)(data, {})).toBe(true);
			expect(orGuards(isPremium, never)(data, {})).toBe(false);
			expect(notGuard(isPremium)(data, {})).toBe(true);
			expect(notGuard(isAdult)(data, {})).toBe(false);
			// Nested.
			expect(
				andGuards(orGuards(isPremium, isAdult), notGuard(never))(data, {}),
			).toBe(true);
		});

		test("no guards: andGuards() is true and orGuards() is false, at once", () => {
			expect(andGuards<TestData>()(data, {})).toBe(true);
			expect(orGuards<TestData>()(data, {})).toBe(false);
		});

		test("a truthy or falsy answer is turned into a boolean", () => {
			const truthy = (() => "yes") as unknown as StepGuard<TestData>;
			const falsy = (() => 0) as unknown as StepGuard<TestData>;
			expect(andGuards(truthy)(data, {})).toBe(true);
			expect(andGuards(falsy)(data, {})).toBe(false);
			expect(orGuards(falsy, truthy)(data, {})).toBe(true);
			expect(notGuard(truthy)(data, {})).toBe(false);
		});

		test("a promise from the first asynchronous guard that has to be asked", async () => {
			const asyncAlways: StepGuard<TestData> = async () => true;
			const asyncNever: StepGuard<TestData> = async () => false;

			const and = andGuards(always, asyncAlways, always)(data, {});
			expect(and).toBeInstanceOf(Promise);
			expect(await and).toBe(true);

			const or = orGuards(never, asyncNever, always)(data, {});
			expect(or).toBeInstanceOf(Promise);
			expect(await or).toBe(true);

			const not = notGuard(asyncNever)(data, {});
			expect(not).toBeInstanceOf(Promise);
			expect(await not).toBe(true);

			// Decided before the asynchronous guard is reached: still at once.
			expect(andGuards(never, asyncAlways)(data, {})).toBe(false);
			expect(orGuards(always, asyncNever)(data, {})).toBe(true);
		});

		test("the guards are asked in order, and no further than the one that decides", async () => {
			const asked: string[] = [];
			const guard =
				(
					name: string,
					answer: boolean | Promise<boolean>,
				): StepGuard<TestData> =>
				() => {
					asked.push(name);
					return answer;
				};

			expect(
				andGuards(
					guard("a", true),
					guard("b", false),
					guard("c", true),
				)(data, {}),
			).toBe(false);
			expect(asked).toEqual(["a", "b"]);

			asked.length = 0;
			expect(
				await andGuards(
					guard("a", true),
					guard("b", Promise.resolve(true)),
					guard("c", false),
					guard("d", true),
				)(data, {}),
			).toBe(false);
			expect(asked).toEqual(["a", "b", "c"]);

			asked.length = 0;
			expect(
				await orGuards(
					guard("a", Promise.resolve(false)),
					guard("b", true),
					guard("c", true),
				)(data, {}),
			).toBe(true);
			expect(asked).toEqual(["a", "b"]);
		});

		test("a guard that throws: thrown at once among plain functions, a rejection behind an asynchronous one", async () => {
			const broken: StepGuard<TestData> = () => {
				throw new Error("rules unavailable");
			};

			expect(() => andGuards(always, broken)(data, {})).toThrow(
				"rules unavailable",
			);
			expect(() => orGuards(never, broken)(data, {})).toThrow(
				"rules unavailable",
			);
			expect(() => notGuard(broken)(data, {})).toThrow("rules unavailable");

			const behind = andGuards<TestData>(async () => true, broken)(data, {});
			expect(behind).toBeInstanceOf(Promise);
			await expect(behind).rejects.toThrow("rules unavailable");

			// evaluateGuard() gives a promise either way.
			await expect(
				evaluateGuard(andGuards(always, broken), data, {}),
			).rejects.toThrow("rules unavailable");
		});

		test("a thenable that is no Promise is awaited too", async () => {
			const thenable = {
				// biome-ignore lint/suspicious/noThenProperty: a thenable is the case
				then: (resolve: (value: boolean) => void) => resolve(false),
			} as unknown as Promise<boolean>;
			const guard: StepGuard<TestData> = () => thenable;

			expect(await andGuards(guard)(data, {})).toBe(false);
			expect(await orGuards(guard, always)(data, {})).toBe(true);
			expect(await notGuard(guard)(data, {})).toBe(true);
		});
	});
});
