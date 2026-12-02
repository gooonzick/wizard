import type { WizardData } from "@wizardkit/core";
import type { FieldSpec } from "../types";

/** A real calendar date in the form a date input holds: `YYYY-MM-DD`. */
function isCalendarDate(value: string): boolean {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
	if (!match) {
		return false;
	}
	const [year, month, day] = [
		Number(match[1]),
		Number(match[2]),
		Number(match[3]),
	];
	if (year < 1) {
		return false;
	}
	const date = new Date(Date.UTC(2000, month - 1, day));
	// The year is set apart: `Date.UTC` reads 0–99 as 1900–1999.
	date.setUTCFullYear(year, month - 1, day);
	return (
		date.getUTCFullYear() === year &&
		date.getUTCMonth() === month - 1 &&
		date.getUTCDate() === day
	);
}

/**
 * Throws when a field is given a value its native control cannot hold. Both
 * drivers check this before they write, so a walkthrough that passes
 * headless can also be typed into a rendered form:
 *
 * - `text`, `password`: a string without line breaks (an `<input>` drops them);
 * - `email`: the same, and no blank at either end (the input trims them);
 * - `textarea`: a string without `\r` (a textarea normalises line breaks);
 * - `date`: `""` or a real date as `YYYY-MM-DD` (the input clears anything else);
 * - `number`: a finite number or `null`;
 * - `checkbox`: a boolean;
 * - `select`: one of the values the field offers at the moment, or `""`;
 * - `radio`: one of those values (a radio group cannot be cleared).
 *
 * `offered` are the option values of a `select` or a `radio` as they are
 * now: `fieldOptions(field, data, context)` headless, the rendered options
 * in a runner. It is ignored for every other kind.
 */
export function assertFieldValue(
	field: FieldSpec<WizardData>,
	value: unknown,
	offered: readonly string[],
): void {
	const fail = (expected: string): never => {
		throw new Error(
			`cannot fill ${field.kind} field "${field.name}" with ${JSON.stringify(value)}: expected ${expected}`,
		);
	};

	switch (field.kind) {
		case "checkbox":
			if (typeof value !== "boolean") {
				fail("a boolean");
			}
			return;
		case "number":
			if (
				value !== null &&
				!(typeof value === "number" && Number.isFinite(value))
			) {
				fail("a finite number or null");
			}
			return;
		case "select":
		case "radio": {
			const allowed = [...offered];
			if (field.kind === "select") {
				allowed.push("");
			}
			if (typeof value !== "string" || !allowed.includes(value)) {
				fail(`one of ${JSON.stringify(allowed)}`);
			}
			return;
		}
		case "date":
			if (typeof value !== "string") {
				fail("a string");
			} else if (value !== "" && !isCalendarDate(value)) {
				fail('a calendar date as "YYYY-MM-DD" or ""');
			}
			return;
		case "textarea":
			if (typeof value !== "string") {
				fail("a string");
			} else if (value.includes("\r")) {
				fail('a string without "\\r"');
			}
			return;
		default:
			if (typeof value !== "string") {
				fail("a string");
			} else if (/[\r\n]/.test(value)) {
				fail("a string without line breaks");
			} else if (field.kind === "email" && value !== value.trim()) {
				fail("a string without a blank at either end");
			}
	}
}
