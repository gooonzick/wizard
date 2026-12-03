import { describe, expect, expectTypeOf, test } from "vitest";
import { createStep } from "../src/builders/create-step";
import { createWizard } from "../src/builders/create-wizard";
import { WizardMachine } from "../src/machine/wizard-machine";
import type {
	SyncOrAsync,
	ValidationResult,
	WizardContext,
	WizardData,
} from "../src/types/base";
import type {
	ApiContext,
	ExtendContext,
	LoggerContext,
	RouterContext,
} from "../src/types/context";
import type { LazyStepImplementation, StepLoader } from "../src/types/step";
import type { StepTransition } from "../src/types/transitions";

describe("Base Types", () => {
	test("SyncOrAsync should accept sync values", () => {
		expectTypeOf<42>().toMatchTypeOf<SyncOrAsync<number>>();
	});

	test("SyncOrAsync should accept Promise values", () => {
		expectTypeOf<Promise<number>>().toMatchTypeOf<SyncOrAsync<number>>();
	});

	test("ValidationResult should have correct shape", () => {
		expectTypeOf<ValidationResult>().toHaveProperty("valid");
		expectTypeOf<{ valid: true }>().toMatchTypeOf<ValidationResult>();
		expectTypeOf<{
			valid: false;
			errors: { field: string };
		}>().toMatchTypeOf<ValidationResult>();
	});

	test("WizardContext should be extensible", () => {
		interface ExtendedContext extends WizardContext {
			customField: string;
		}

		expectTypeOf<ExtendedContext>().toMatchTypeOf<WizardContext>();
		expectTypeOf<{ customField: "value" }>().toMatchTypeOf<ExtendedContext>();
	});
});

describe("wizard data declared as the JSDoc of WizardData shows (FINDING-1)", () => {
	test("a type alias satisfies WizardData as it is", () => {
		type MyFormData = { name: string; email: string };
		expectTypeOf<MyFormData>().toMatchTypeOf<WizardData>();
		const definition = createWizard<MyFormData>("alias")
			.step("a", (step) => step)
			.build();
		expect(definition.initialStepId).toBe("a");
	});

	test("an interface satisfies it when it extends Record<string, unknown>, and not without", () => {
		interface WithRecord extends Record<string, unknown> {
			name: string;
		}
		interface Plain {
			name: string;
		}
		expectTypeOf<WithRecord>().toMatchTypeOf<WizardData>();
		expectTypeOf<Plain>().not.toMatchTypeOf<WizardData>();
	});
});

describe("the context helper types (FINDING-33)", () => {
	const definition = createWizard<{ name: string }>("ctx")
		.step("a", (step) => step)
		.build();

	test("each helper is a WizardContext", () => {
		expectTypeOf<RouterContext>().toMatchTypeOf<WizardContext>();
		expectTypeOf<LoggerContext>().toMatchTypeOf<WizardContext>();
		expectTypeOf<ApiContext>().toMatchTypeOf<WizardContext>();
		expectTypeOf<
			ExtendContext<WizardContext, RouterContext>
		>().toMatchTypeOf<WizardContext>();
		expectTypeOf<
			ExtendContext<RouterContext, { tenantId: string }>
		>().toMatchTypeOf<WizardContext>();
		expectTypeOf<
			RouterContext & LoggerContext & ApiContext
		>().toMatchTypeOf<WizardContext>();
	});

	test("Required<> of a helper asks for the helper's members only", () => {
		const fetch = <R>(): Promise<R> => Promise.reject(new Error("offline"));
		const context: WizardContext & Required<ApiContext> = { api: { fetch } };
		expectTypeOf(context.api.fetch).toBeFunction();
	});

	test("a value of each helper type is accepted as the context of a wizard", () => {
		const routerContext: RouterContext = {
			router: { navigate: () => {}, back: () => {} },
		};
		const loggerContext: LoggerContext = {};
		const apiContext: ApiContext = {};
		const extended: ExtendContext<WizardContext, RouterContext> = routerContext;
		const combined: RouterContext & LoggerContext = {
			...routerContext,
			logger: { log: () => {}, error: () => {}, debug: () => {} },
		};
		for (const context of [
			routerContext,
			loggerContext,
			apiContext,
			extended,
			combined,
		]) {
			const machine = new WizardMachine(definition, context, { name: "" });
			expect(machine.snapshot.currentStepId).toBe("a");
		}
	});

	test("the router's methods may return a promise", async () => {
		const visited: string[] = [];
		const router: NonNullable<RouterContext["router"]> = {
			navigate: async (path) => {
				visited.push(path);
			},
			back: () => Promise.resolve(),
		};
		const context: RouterContext = { router };
		await context.router?.navigate("/a");
		await context.router?.back();
		expect(visited).toEqual(["/a"]);
	});
});

describe("Transition Types", () => {
	test("Static transition should have correct type", () => {
		expectTypeOf<{
			type: "static";
			to: "nextStep";
		}>().toMatchTypeOf<StepTransition<unknown>>();
	});

	test("Conditional transition should support multiple branches", () => {
		type Conditional = Extract<
			StepTransition<{ age: number }>,
			{ type: "conditional" }
		>;
		expectTypeOf<Conditional>().toHaveProperty("branches");
	});

	test("Resolver transition should accept async functions", () => {
		type Resolver = Extract<StepTransition<unknown>, { type: "resolver" }>;
		expectTypeOf<Resolver>().toHaveProperty("resolve");
	});
});

describe("StepBuilder.required types", () => {
	type Form = { email: string; name: string };

	test("accepts a trailing RequiredFieldsOptions object (JSDoc example)", () => {
		const step = createStep<Form>("contact");
		expectTypeOf(step.required).toBeCallableWith("email", {
			messages: { email: "Please enter your email" },
		});
		expectTypeOf(step.required).toBeCallableWith("email", "name");
		// Compile-only usage mirroring the JSDoc example.
		step.required("email", { messages: { email: "Please enter your email" } });
		step.required("name", { defaultMessage: "{field} is mandatory" });
	});

	test("still rejects unknown field names and unknown message keys", () => {
		const step = createStep<Form>("contact");
		// @ts-expect-error - "nope" is not a key of Form
		step.required("nope");
		// @ts-expect-error - messages keys must be keys of Form
		step.required("email", { messages: { nope: "x" } });
	});
});

describe("WIZ-013 lazy step types", () => {
	type D = { name: string };

	test("LazyStepImplementation has exactly the four hook keys", () => {
		expectTypeOf<keyof LazyStepImplementation<D>>().toEqualTypeOf<
			"validate" | "onEnter" | "onLeave" | "onSubmit"
		>();
	});

	test("StepLoader accepts bare and default-export module shapes", () => {
		expectTypeOf<() => Promise<{ onEnter: () => void }>>().toMatchTypeOf<
			StepLoader<D>
		>();
		expectTypeOf<
			() => Promise<{ default: { validate: () => { valid: true } } }>
		>().toMatchTypeOf<StepLoader<D>>();
	});

	test("StepLoader rejects results that only carry skeleton keys", () => {
		expectTypeOf<
			() => Promise<{ next: { type: "static"; to: string } }>
		>().not.toMatchTypeOf<StepLoader<D>>();
	});
});
