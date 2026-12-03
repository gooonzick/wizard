import { createStandardSchemaValidator } from "@wizardkit/core";
import { describe, expect, it } from "vitest";
import { registrationSchemas } from "../src/scenarios/basic/schema-registration/definition";
import {
	initialRegistrationData,
	type SchemaLibrary,
	toRegistrationRequest,
} from "../src/scenarios/basic/schema-registration/types";

// Dedicated tests of the scenario "schema-registration".

const LIBRARIES: SchemaLibrary[] = ["zod", "valibot"];

// ---------------------------------------------------------------------------
// Issue paths
// ---------------------------------------------------------------------------

// A field of the generic renderer writes one top-level property, so no
// walkthrough can hand a step nested data. The last step of the scenario
// builds a nested request itself and maps the issue paths back with
// `mapIssueToField`. This is what it would get without that option.
describe.each(
	LIBRARIES,
)("schema-registration: issue paths of the nested request (%s)", (library) => {
	const { request } = registrationSchemas(library);
	const invalid = toRegistrationRequest({
		...initialRegistrationData,
		username: "Grace Hopper",
		email: "grace@",
		password: "hunter2",
		confirmPassword: "hunter",
		displayName: "G",
		birthDate: "2015-06-01",
		country: "de",
	});

	it("reports one issue per broken rule, each with the path to its value", async () => {
		const result = await request["~standard"].validate(invalid);
		const paths = (result.issues ?? []).map((issue) =>
			(issue.path ?? [])
				.map((segment) => (typeof segment === "object" ? segment.key : segment))
				.join("."),
		);

		expect([...paths].sort()).toEqual([
			"account.email",
			"account.username",
			"consents.terms",
			"credentials.confirmPassword",
			"credentials.password",
			"profile.birthDate",
			"profile.displayName",
		]);
	});

	// What the issues of each top-level property say, in the order both
	// libraries report them.
	const NESTED_MESSAGES = {
		account:
			"Use lowercase letters, digits and underscores only; Enter a valid email address",
		credentials: "Use at least 8 characters; The passwords do not match",
		profile:
			"Enter a name of at least 2 characters; You must be 16 or older to register",
	};

	it("files an issue under the first segment of its path when mapIssueToField is not given, and keeps every message", async () => {
		const validate = createStandardSchemaValidator(request);
		const result = await validate(invalid, {});

		// Seven issues under four keys: the two issues of "account",
		// "credentials" and "profile" are joined with "; ", in the order the
		// schema reported them (FINDING-13, decisions 3 and 17).
		expect(result.valid).toBe(false);
		expect(result.errors).toEqual({
			...NESTED_MESSAGES,
			// Each library words the missing consent its own way.
			consents: expect.any(String),
		});
		expect(result.errors?.consents).not.toContain("; ");
	});

	it("files every issue under general when mapIssueToField returns undefined", async () => {
		const validate = createStandardSchemaValidator(request, {
			mapIssueToField: () => undefined,
		});
		const result = await validate(invalid, {});

		// Not the first segment: undefined means "form-level" (decision 17).
		expect(Object.keys(result.errors ?? {})).toEqual(["general"]);
		expect(result.errors?.general.split("; ")).toHaveLength(7);
		expect(result.errors?.general).toContain(NESTED_MESSAGES.account);
	});
});
