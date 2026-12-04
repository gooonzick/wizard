import type { StandardSchemaV1 } from "@standard-schema/spec";
import { describe, expect, test } from "vitest";
import {
	combineValidators,
	createStandardSchemaValidator,
	createValidator,
	requiredFields,
} from "../src/machine/validators";
import type { Validator } from "../src/types/step";

describe("requiredFields", () => {
	test("should validate required fields are present", async () => {
		const validator = requiredFields<{ name: string; email: string }>(
			"name",
			"email",
		);

		const valid = await validator(
			{ name: "John", email: "john@example.com" },
			{},
		);
		expect(valid.valid).toBe(true);

		const invalid = await validator(
			{ name: "", email: "john@example.com" },
			{},
		);
		expect(invalid.valid).toBe(false);
		expect(invalid.errors?.name).toBeDefined();
	});

	test("should handle null and undefined", async () => {
		const validator = requiredFields<{ field?: string }>("field");

		const nullResult = await validator({ field: undefined }, {});
		expect(nullResult.valid).toBe(false);

		const undefinedResult = await validator({ field: undefined }, {});
		expect(undefinedResult.valid).toBe(false);
	});
});

describe("combineValidators", () => {
	test("should combine multiple validators with AND logic", async () => {
		const validator1: Validator<{ age: number }> = (data) => ({
			valid: data.age >= 18,
			errors: data.age < 18 ? { age: "Must be adult" } : undefined,
		});

		const validator2: Validator<{ age: number }> = (data) => ({
			valid: data.age <= 100,
			errors: data.age > 100 ? { age: "Invalid age" } : undefined,
		});

		const combined = combineValidators(validator1, validator2);

		const valid = await combined({ age: 25 }, {});
		expect(valid.valid).toBe(true);
	});

	test("should merge error messages", async () => {
		const emailValidator: Validator<{ email: string }> = (data) => ({
			valid: data.email.includes("@"),
			errors: !data.email.includes("@")
				? { email: "Invalid email" }
				: undefined,
		});

		const lengthValidator: Validator<{ email: string }> = (data) => ({
			valid: data.email.length >= 5,
			errors: data.email.length < 5 ? { length: "Too short" } : undefined,
		});

		const combined = combineValidators(emailValidator, lengthValidator);
		const result = await combined({ email: "ab" }, {});

		expect(result.valid).toBe(false);
		expect(result.errors).toHaveProperty("email");
		expect(result.errors).toHaveProperty("length");
	});
});

describe("createStandardSchemaValidator", () => {
	const schema: StandardSchemaV1<{ email: string; age: number }> = {
		"~standard": {
			version: 1,
			vendor: "unit-test",
			validate: (value) => {
				const issues: StandardSchemaV1.Issue[] = [];

				const data = value as { email?: string; age?: number };
				if (!data.email?.includes("@")) {
					issues.push({ message: "Invalid email", path: ["email"] });
				}

				if (!data.age || data.age < 18) {
					issues.push({ message: "Must be adult", path: ["age"] });
				}

				if (issues.length > 0) {
					return { issues };
				}

				if (!data.email || !data.age) {
					return { issues: [] };
				}

				return { value: { email: data.email, age: data.age } };
			},
		},
	};

	test("returns valid when schema passes", async () => {
		const validator = createStandardSchemaValidator(schema);
		const result = await validator({ email: "user@example.com", age: 25 }, {});
		expect(result.valid).toBe(true);
		expect(result.errors).toBeUndefined();
	});

	test("maps issues to field errors", async () => {
		const validator = createStandardSchemaValidator(schema);
		const result = await validator({ email: "user", age: 16 }, {});

		expect(result.valid).toBe(false);
		expect(result.errors).toEqual({
			email: "Invalid email",
			age: "Must be adult",
		});
	});

	test("supports custom issue mapping", async () => {
		const validator = createStandardSchemaValidator(schema, {
			mapIssueToField: (issue) =>
				issue.path?.map(String).join(".") ?? "general",
			formatMessage: (issue) => `ERR:${issue.message}`,
		});

		const result = await validator({ email: "missing-at", age: 17 }, {});

		expect(result.valid).toBe(false);
		expect(result.errors?.email).toBe("ERR:Invalid email");
	});
});

describe("createValidator", () => {
	test("returns valid when predicate passes", async () => {
		const validator = createValidator<{ age: number }>(
			(data) => data.age >= 18,
			"Must be an adult",
			"age",
		);

		const result = await validator({ age: 25 }, {});
		expect(result.valid).toBe(true);
		expect(result.errors).toBeUndefined();
	});

	test("returns error on specified field when predicate fails", async () => {
		const validator = createValidator<{ age: number }>(
			(data) => data.age >= 18,
			"Must be an adult",
			"age",
		);

		const result = await validator({ age: 15 }, {});
		expect(result.valid).toBe(false);
		expect(result.errors).toEqual({ age: "Must be an adult" });
	});

	test("defaults to 'general' field when no field specified", async () => {
		const validator = createValidator<{ age: number }>(
			(data) => data.age >= 18,
			"Invalid data",
		);

		const result = await validator({ age: 10 }, {});
		expect(result.valid).toBe(false);
		expect(result.errors).toEqual({ general: "Invalid data" });
	});

	test("works with combineValidators", async () => {
		const ageValidator = createValidator<{ age: number; name: string }>(
			(data) => data.age >= 18,
			"Must be an adult",
			"age",
		);
		const nameValidator = createValidator<{ age: number; name: string }>(
			(data) => data.name.length > 0,
			"Name is required",
			"name",
		);

		const combined = combineValidators(ageValidator, nameValidator);
		const result = await combined({ age: 10, name: "" }, {});

		expect(result.valid).toBe(false);
		expect(result.errors).toEqual({
			age: "Must be an adult",
			name: "Name is required",
		});
	});
});

describe("several messages under one key (FINDING-12, FINDING-13, FINDING-14)", () => {
	type Feedback = { rating: number | null; comment: string; blocker: boolean };
	const needsRatingOrComment = createValidator<Feedback>(
		(data) => data.rating !== null || data.comment !== "",
		"Give a rating or write a comment",
	);
	const needsReplyForBlocker = createValidator<Feedback>(
		(data) => !data.blocker,
		"We need to reach you about a blocker",
	);
	const broken: Feedback = { rating: null, comment: "", blocker: true };

	test("requiredFields replaces every {field} of the template", () => {
		const validate = requiredFields<{ email: string }>("email", {
			defaultMessage: "{field} is required. Enter your {field}.",
		});
		expect(validate({ email: "" }, {})).toEqual({
			valid: false,
			errors: { email: "email is required. Enter your email." },
		});
	});

	test("requiredFields inserts the field name as it is, $ patterns included", () => {
		const validate = requiredFields<{ $amount: string }>("$amount", {
			defaultMessage: "{field}: {field}",
		});
		expect(validate({ $amount: "" }, {})).toEqual({
			valid: false,
			errors: { $amount: "$amount: $amount" },
		});
	});

	test("combineValidators keeps two form-level errors, joined in the order of the validators", async () => {
		expect(
			await combineValidators(needsRatingOrComment, needsReplyForBlocker)(
				broken,
				{},
			),
		).toEqual({
			valid: false,
			errors: {
				general:
					"Give a rating or write a comment; We need to reach you about a blocker",
			},
		});
		expect(
			await combineValidators(needsReplyForBlocker, needsRatingOrComment)(
				broken,
				{},
			),
		).toEqual({
			valid: false,
			errors: {
				general:
					"We need to reach you about a blocker; Give a rating or write a comment",
			},
		});
	});

	test("combineValidators keeps the order of the validators when the first one answers last", async () => {
		const slow: Validator<{ age: number }> = async () => {
			await new Promise((resolve) => setTimeout(resolve, 5));
			return { valid: false, errors: { age: "Must be adult" } };
		};
		const fast: Validator<{ age: number }> = () => ({
			valid: false,
			errors: { age: "Must be a whole number", other: "Elsewhere" },
		});
		expect(await combineValidators(slow, fast)({ age: 1.5 }, {})).toEqual({
			valid: false,
			errors: {
				age: "Must be adult; Must be a whole number",
				other: "Elsewhere",
			},
		});
	});

	test("combineValidators does not repeat a message that is already there", async () => {
		const combined = combineValidators<{ name: string; email: string }>(
			requiredFields("name"),
			requiredFields("name", "email"),
		);
		expect(await combined({ name: "", email: "" }, {})).toEqual({
			valid: false,
			errors: { name: "name is required", email: "email is required" },
		});
	});

	test("combineValidators ignores the errors of a validator that passes", async () => {
		const passesWithNote: Validator<Feedback> = () => ({
			valid: true,
			errors: { general: "a note" },
		});
		expect(
			await combineValidators(passesWithNote, needsReplyForBlocker)(broken, {}),
		).toEqual({
			valid: false,
			errors: { general: "We need to reach you about a blocker" },
		});
	});

	/** A schema that reports the issues it is given, in that order. */
	const reporting = (
		issues: StandardSchemaV1.Issue[],
	): StandardSchemaV1<Record<string, unknown>> => ({
		"~standard": {
			version: 1,
			vendor: "unit-test",
			validate: () => ({ issues }),
		},
	});

	test("the schema validator keeps every issue of a field, joined in the order of the issues", async () => {
		const validator = createStandardSchemaValidator(
			reporting([
				{ message: "Use at least 8 characters", path: ["password"] },
				{ message: "Include at least one digit", path: ["password"] },
			]),
		);
		expect(await validator({}, {})).toEqual({
			valid: false,
			errors: {
				password: "Use at least 8 characters; Include at least one digit",
			},
		});
	});

	test("the schema validator files a nested issue under the first segment of its path, Zod and Valibot alike", async () => {
		const validator = createStandardSchemaValidator(
			reporting([
				// Zod reports keys...
				{ message: "Enter the city", path: ["address", "city"] },
				// ...Valibot objects with a key.
				{
					message: "Enter the postal code",
					path: [{ key: "address" }, { key: "postalCode" }],
				},
				{ message: "Too long", path: [{ key: "name" }] },
			]),
		);
		expect(await validator({}, {})).toEqual({
			valid: false,
			errors: {
				address: "Enter the city; Enter the postal code",
				name: "Too long",
			},
		});
	});

	test("the schema validator files issues without a path under general, joined", async () => {
		const validator = createStandardSchemaValidator(
			reporting([
				{ message: "Give a rating or write a comment" },
				{ message: "Name it", path: ["name"] },
				{ message: "We need to reach you about a blocker", path: [] },
			]),
		);
		expect(await validator({}, {})).toEqual({
			valid: false,
			errors: {
				general:
					"Give a rating or write a comment; We need to reach you about a blocker",
				name: "Name it",
			},
		});
	});

	test("a mapIssueToField that returns undefined files the issue under general, not under the default key", async () => {
		const validator = createStandardSchemaValidator(
			reporting([
				{ message: "Enter the city", path: ["address", "city"] },
				{ message: "Name it", path: ["name"] },
				{ message: "Too short", path: ["name"] },
			]),
			{
				mapIssueToField: (issue) =>
					issue.path?.length === 2 ? undefined : "person",
			},
		);
		expect(await validator({}, {})).toEqual({
			valid: false,
			errors: { general: "Enter the city", person: "Name it; Too short" },
		});
	});

	test("the documented mapIssueToField gives dotted paths for Zod and Valibot paths", async () => {
		const validator = createStandardSchemaValidator(
			reporting([
				{ message: "Enter the city", path: ["address", "city"] },
				{
					message: "Enter the postal code",
					path: [{ key: "address" }, { key: "postalCode" }],
				},
				{ message: "Form-level" },
			]),
			{
				mapIssueToField: (issue) =>
					issue.path
						?.map((s) => String(typeof s === "object" ? s.key : s))
						.join("."),
			},
		);
		expect(await validator({}, {})).toEqual({
			valid: false,
			errors: {
				"address.city": "Enter the city",
				"address.postalCode": "Enter the postal code",
				general: "Form-level",
			},
		});
	});
});
