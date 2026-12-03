import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { App } from "../src/App";
import { ShowcaseView } from "../src/showcase/showcase-view";
import { modes, press, step, watchTheConsole } from "./showcase-support";

// The Showcase tab: the four hand-written examples and the way to them.
// What each example does is tested in `showcase-<scenario-id>.test.tsx`.

watchTheConsole();

/** The name of each example's entry and the heading of its first step. */
const EXAMPLES = [
	{ entry: /Checkout/, title: "Checkout", firstStep: "Cart" },
	{
		entry: /Appointment booking/,
		title: "Appointment booking",
		firstStep: "Service",
	},
	{
		entry: /Job application/,
		title: "Job application",
		firstStep: "About you",
	},
	{
		entry: /Product configurator/,
		title: "Product configurator",
		firstStep: "Model",
	},
];

const entries = (): HTMLElement[] =>
	within(
		screen.getByRole("navigation", { name: "Showcase examples" }),
	).getAllByRole("button");

describe.each(modes)("Showcase view ($mode)", ({ mount }) => {
	it("mounts each of the four examples", async () => {
		mount(<ShowcaseView />);

		expect(entries().map((entry) => entry.textContent)).toEqual([
			"BranchingCheckout",
			"AsyncAppointment booking",
			"PersistenceJob application",
			"Dependent dataProduct configurator",
		]);

		for (const example of [...EXAMPLES].reverse()) {
			await press(example.entry);

			await step(example.title);
			await step(example.firstStep);
			expect(
				screen
					.getByRole("button", { name: example.entry })
					.getAttribute("aria-pressed"),
			).toBe("true");
			expect(screen.getByText(/^Source:/).textContent).toContain(
				"src/showcase/",
			);
		}
	});
});

describe("Showcase view", () => {
	it("gives the example a fresh wizard on Restart", async () => {
		render(<ShowcaseView />);
		await step("Cart");
		await press("Continue");
		await step("Shipping");

		await press("Restart");

		await step("Cart");
	});

	// The view keeps its selection in the global `localStorage`, as the app
	// keeps its tab. Node 25 and later hide the jsdom window's storage behind
	// one of their own that is not there (see `scenarios-view.test.tsx`).
	const hasStorage =
		typeof (globalThis as { localStorage?: Storage }).localStorage?.setItem ===
		"function";

	// The job application keeps a draft, and "Restart" replaces its wizard
	// in one task: inside the 300 ms the plugin waits before it saves, the
	// new wizard would start without what was just typed (FINDING-36).
	it.skipIf(!hasStorage)(
		"Restart inside the debounce window of the job application keeps what was typed",
		async () => {
			render(<ShowcaseView />);
			await press(/Job application/);
			await step("About you");
			fireEvent.change(screen.getByLabelText("Full name"), {
				target: { value: "Ada Lovelace" },
			});
			expect(screen.getByRole("status").textContent).toBe("Saving draft…");

			await press("Restart");

			await screen.findByRole("heading", { name: "Resume your application?" });
			await press("Resume application");
			await step("About you");
			expect(screen.getByLabelText<HTMLInputElement>("Full name").value).toBe(
				"Ada Lovelace",
			);
		},
	);

	it.skipIf(!hasStorage)(
		"remembers the selected example across a reload",
		async () => {
			const first = render(<ShowcaseView />);
			await press(/Product configurator/);
			await step("Model");

			first.unmount();
			render(<ShowcaseView />);

			await step("Model");
		},
	);
});

describe("Appointment booking in the app", () => {
	it("starts a new booking when a failure switch is flipped", async () => {
		render(<ShowcaseView />);
		await press(/Appointment booking/);
		await step("Service");
		fireEvent.click(screen.getByRole("radio", { name: "Haircut" }));

		fireEvent.click(
			screen.getByRole("checkbox", {
				name: "The free times fail to load once",
			}),
		);

		await step("Service");
		expect(
			screen.getByRole<HTMLInputElement>("radio", { name: "Haircut" }).checked,
		).toBe(false);
	});
});

describe("App", () => {
	it("opens the Showcase from its tab", async () => {
		render(<App />);

		await press("Showcase");

		await screen.findByRole("heading", { level: 1, name: "Showcase" });
		await step("Cart");
	});
});
