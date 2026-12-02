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

	it("keys an issue by the first segment of its path when mapIssueToField is not given", async () => {
		const validate = createStandardSchemaValidator(request);
		const result = await validate(invalid, {});

		// Seven issues under four keys: the two of "account" share one message.
		expect(result.valid).toBe(false);
		expect(Object.keys(result.errors ?? {}).sort()).toEqual([
			"account",
			"consents",
			"credentials",
			"profile",
		]);
	});

	it("falls back to the first segment when mapIssueToField returns undefined", async () => {
		const validate = createStandardSchemaValidator(request, {
			mapIssueToField: () => undefined,
		});
		const result = await validate(invalid, {});

		expect(Object.keys(result.errors ?? {}).sort()).toEqual([
			"account",
			"consents",
			"credentials",
			"profile",
		]);
	});
});
