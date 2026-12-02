import {
	cleanup,
	fireEvent,
	type RenderResult,
	render,
	screen,
	waitFor,
	within,
} from "@testing-library/react";
import {
	expectQuietConsole,
	watchConsole,
} from "@wizardkit/example-scenarios/testing";
import type { ReactElement } from "react";
import { afterEach, beforeEach, expect } from "vitest";

// What the showcase tests share: the console guard, the two React modes and
// the handful of things a user does to a form. Everything is found the way a
// user (or a screen reader) finds it: by role and by label.

/**
 * The storage of the jsdom window the tests run in. Not the global
 * `localStorage`: Node 25 and later define one of their own, which hides the
 * window's in Vitest's jsdom environment (see `scenarios-view.test.tsx`).
 */
export function browserStorage(): Storage {
	const { jsdom } = globalThis as { jsdom?: { window: Window } };
	return (jsdom?.window ?? window).localStorage;
}

/**
 * Registers the hooks every showcase test file needs. The wizard settles its
 * actions outside `act`, so the tests wait for the DOM instead, and anything
 * React writes to the console fails the test.
 */
export function watchTheConsole(): void {
	beforeEach(() => {
		(
			globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
		).IS_REACT_ACT_ENVIRONMENT = false;
		watchConsole();
	});
	afterEach(() => {
		try {
			cleanup();
			browserStorage().clear();
		} finally {
			expectQuietConsole();
		}
	});
}

/** The app runs under StrictMode, so the examples are tested in both. */
export const modes = [
	{ mode: "plain", mount: (ui: ReactElement): RenderResult => render(ui) },
	{
		mode: "StrictMode",
		mount: (ui: ReactElement): RenderResult =>
			render(ui, { reactStrictMode: true }),
	},
];

type Name = string | RegExp;

/** Waits until the button can be pressed, then presses it. */
export async function press(name: Name): Promise<void> {
	const button = await waitFor(() => {
		const found = screen.getByRole<HTMLButtonElement>("button", { name });
		expect(found.disabled).toBe(false);
		return found;
	});
	fireEvent.click(button);
}

export const button = (name: Name): HTMLButtonElement =>
	screen.getByRole<HTMLButtonElement>("button", { name });

/** Types into a text field, or picks an entry of a select, by its label. */
export function fill(label: Name, value: string): void {
	fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

export function choose(name: Name): void {
	fireEvent.click(screen.getByRole("radio", { name }));
}

export function tick(name: Name): void {
	fireEvent.click(screen.getByRole("checkbox", { name }));
}

/** Resolves when the step with this heading is on screen. */
export const step = (name: Name): Promise<HTMLElement> =>
	screen.findByRole("heading", { level: 2, name });

/** Waits until the keyboard focus is on the element the callback finds. */
export async function expectFocusOn(find: () => HTMLElement): Promise<void> {
	await waitFor(() => {
		expect(document.activeElement).toBe(find());
	});
}

/** The error message a field is described by, or `null`. */
export function errorOf(control: HTMLElement): string | null {
	if (control.getAttribute("aria-invalid") !== "true") {
		return null;
	}
	const ids = (control.getAttribute("aria-describedby") ?? "").split(" ");
	const error = ids
		.map((id) => document.getElementById(id))
		.find((element) => element?.id.endsWith("-error"));
	return error?.textContent ?? null;
}

/** The titles a stepper shows, in order, as a sighted user reads them. */
export function stepperTitles(label: string): string[] {
	const stepper = screen.getByRole("navigation", { name: label });
	return within(stepper)
		.getAllByRole("listitem")
		.map((item) => {
			const copy = item.cloneNode(true) as HTMLElement;
			for (const hidden of copy.querySelectorAll("[aria-hidden], .sr-only")) {
				hidden.remove();
			}
			return copy.textContent ?? "";
		});
}

/** The step a stepper marks as the current one. */
export function currentStepOf(label: string): string {
	const stepper = screen.getByRole("navigation", { name: label });
	const current = within(stepper)
		.getAllByRole("listitem")
		.find((item) => item.getAttribute("aria-current") === "step");
	return current?.textContent ?? "";
}
