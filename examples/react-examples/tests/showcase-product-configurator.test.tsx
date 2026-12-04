import { render, screen, waitFor, within } from "@testing-library/react";
import type { OrderService } from "@wizardkit/example-scenarios/scenarios/state/product-configurator/definition";
import type { LaptopData } from "@wizardkit/example-scenarios/scenarios/state/product-configurator/types";
import { describe, expect, it } from "vitest";
import { ProductConfiguratorShowcase } from "../src/showcase/product-configurator";
import {
	choose,
	currentStepOf,
	errorOf,
	expectFocusOn,
	fill,
	modes,
	press,
	step,
	stepperTitles,
	tick,
	watchTheConsole,
} from "./showcase-support";

// The hand-written configurator of the Showcase tab. The wizard underneath
// is the catalog scenario `product-configurator`, whose walkthroughs cover
// what a new model clears; these tests cover what the user is shown of it.

watchTheConsole();

const STEPPER = "Configuration steps";
const heading = (name: string) => () =>
	screen.getByRole("heading", { level: 2, name });

/** The labels a group of radio cards offers, in order. */
const offered = (group: string): string[] =>
	within(screen.getByRole("radiogroup", { name: group }))
		.queryAllByRole("radio")
		.map((radio) => radio.closest("label")?.textContent ?? "");

/** The options of a select, without its "nothing chosen" entry. */
const optionsOf = (label: string): string[] =>
	Array.from(screen.getByLabelText<HTMLSelectElement>(label).options)
		.slice(1)
		.map((option) => option.textContent ?? "");

const sidebar = (): string =>
	screen.getByRole("complementary", { name: "Your laptop" }).textContent ?? "";

/** How the stepper describes a step to a screen reader. */
function stepperEntry(title: string): string {
	const stepper = screen.getByRole("navigation", { name: STEPPER });
	const entry = within(stepper)
		.getAllByRole("listitem")
		.find((item) => item.textContent?.includes(title));
	return entry?.textContent ?? "";
}

function recordingOrders() {
	const placed: LaptopData[] = [];
	const orders: OrderService = { place: (order) => placed.push({ ...order }) };
	return { placed, orders };
}

/** An Air with the smallest of everything, collected in Hamburg. */
async function configureAnAir(): Promise<void> {
	await step("Model");
	choose(/Air/);
	await press("Continue");
	await step("Specs");
	choose("M3");
	choose("8 GB");
	choose("256 GB");
	await press("Continue");
	await step("Accessories");
	choose("35 W");
	await press("Continue");
	await step("Delivery");
	choose("Pick up in a store");
	fill("Store", "hamburg");
	await press("Continue");
	await step("Review");
}

describe.each(modes)("Product configurator showcase ($mode)", ({ mount }) => {
	it("offers what fits the answers so far, and places the order", async () => {
		const { orders, placed } = recordingOrders();
		mount(<ProductConfiguratorShowcase orders={orders} />);
		await step("Model");
		await waitFor(() => {
			expect(stepperTitles(STEPPER)).toEqual([
				"Model",
				"Specs",
				"Accessories",
				"Delivery",
				"Review",
			]);
		});

		choose(/Pro/);
		expect(sidebar()).toContain("Pro, 14 inch");
		await press("Continue");

		await step("Specs");
		await expectFocusOn(heading("Specs"));
		// The chips of the Pro; the memory depends on the chip.
		expect(offered("Chip")).toEqual(["M3 Plus", "M3 Max"]);
		expect(offered("Memory")).toEqual([]);
		expect(
			screen.getByText("Choose a chip to see how much memory it takes."),
		).toBeTruthy();
		expect(offered("Storage")).toEqual(["512 GB", "1 TB"]);

		choose("M3 Max");
		expect(offered("Memory")).toEqual(["32 GB", "64 GB"]);
		choose("64 GB");
		choose("1 TB");
		expect(sidebar()).toContain("Chip: M3 Max");
		expect(sidebar()).toContain("Memory: 64 GB");
		await press("Continue");

		await step("Accessories");
		expect(offered("Charger")).toEqual(["140 W"]);
		expect(optionsOf("Sleeve")).toEqual(["Sleeve, 14 inch"]);
		choose("140 W");
		await press("Continue");

		await step("Delivery");
		choose("Pick up in a store");
		// The stores that have a Pro.
		expect(optionsOf("Store")).toEqual(["Berlin", "Munich"]);
		fill("Store", "munich");
		await press("Continue");

		await step("Review");
		await waitFor(() => {
			expect(screen.getByRole("status").textContent).toContain(
				"Everything fits together.",
			);
		});
		expect(screen.queryByRole("alert")).toBeNull();
		tick("The configuration is correct");
		await press("Place order");

		await step("Your laptop is ordered");
		await expectFocusOn(heading("Your laptop is ordered"));
		expect(placed).toHaveLength(1);
		expect(placed[0]).toMatchObject({
			model: "pro",
			chip: "m3-max",
			memory: "64gb",
			storage: "1tb",
			charger: "140w",
			delivery: "pickup",
			store: "munich",
			confirmed: true,
		});
		expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
	});

	it("finds the steps a new model emptied, and leads back to the first", async () => {
		const { orders, placed } = recordingOrders();
		mount(<ProductConfiguratorShowcase orders={orders} />);
		await configureAnAir();

		// From the review to the model. The review's own checkbox is not
		// ticked, and the jump is made all the same.
		await press("Edit Model");
		await step("Model");
		await expectFocusOn(heading("Model"));
		choose(/Studio/);

		// The user is told what the change cost them...
		expect(screen.getByRole("status").textContent).toBe(
			"No longer available with what you chose, and cleared: Chip, Memory, Storage, Charger, Store.",
		);
		expect(sidebar()).toContain("Chip: Not chosen yet");
		expect(sidebar()).toContain("Pick up in a store that is not chosen yet");
		// ...and which finished steps are not finished any more.
		await waitFor(() => {
			expect(stepperEntry("Specs")).toContain("(needs attention)");
		});
		expect(stepperEntry("Accessories")).toContain("(needs attention)");
		expect(stepperEntry("Delivery")).toContain("(needs attention)");

		// Straight back to the review, over the three emptied steps.
		await press("Back to review");
		await step("Review");
		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain("3 steps need another look");
		expect(alert.textContent).toContain(
			"Specs: Choose a chip, Choose the memory, Choose the storage",
		);
		expect(alert.textContent).toContain("Accessories: Choose a charger");
		expect(alert.textContent).toContain("Delivery: Choose a store");

		// The order is refused, with the focus on what is wrong.
		tick("The configuration is correct");
		await press("Place order");
		await expectFocusOn(() => screen.getByRole("alert"));
		expect(placed).toEqual([]);

		await press("Go to Specs");
		await step("Specs");
		await expectFocusOn(heading("Specs"));
		expect(offered("Chip")).toEqual(["M3 Max", "M3 Ultra"]);
		choose("M3 Ultra");
		choose("128 GB");
		choose("2 TB");
		await press("Back to review");

		await step("Review");
		await waitFor(() => {
			expect(screen.getByRole("alert").textContent).toContain(
				"2 steps need another look",
			);
		});
		await press("Go to Accessories");
		await step("Accessories");
		choose("140 W");
		await press("Continue");
		await step("Delivery");
		expect(optionsOf("Store")).toEqual(["Berlin"]);
		fill("Store", "berlin");
		await press("Continue");

		await step("Review");
		await waitFor(() => {
			expect(screen.queryByRole("alert")).toBeNull();
		});
		expect(stepperEntry("Specs")).not.toContain("(needs attention)");
		await press("Place order");

		await step("Your laptop is ordered");
		expect(placed).toMatchObject([
			{ model: "studio", chip: "m3-ultra", store: "berlin" },
		]);
	});
});

describe("Product configurator showcase", () => {
	it("keeps the choices a new model still offers", async () => {
		render(<ProductConfiguratorShowcase />);
		await step("Model");
		choose(/Air/);
		await press("Continue");
		await step("Specs");
		choose("M3 Plus");
		choose("16 GB");
		choose("512 GB");

		await press("Back");
		await step("Model");
		choose(/Pro/);

		// The Pro has the same chip and the same storage on offer.
		expect(screen.queryByRole("status")).toBeNull();
		expect(sidebar()).toContain("Chip: M3 Plus");
		expect(sidebar()).toContain("Memory: 16 GB");
		expect(sidebar()).toContain("Storage: 512 GB");
	});

	it("adds the trade-in step to the path when its box is ticked", async () => {
		render(<ProductConfiguratorShowcase />);
		await step("Model");
		choose(/Air/);

		tick("I trade in an old device");
		await waitFor(() => {
			expect(stepperTitles(STEPPER)).toEqual([
				"Model",
				"Specs",
				"Accessories",
				"Trade-in",
				"Delivery",
				"Review",
			]);
		});

		tick("I trade in an old device");
		await waitFor(() => {
			expect(stepperTitles(STEPPER)).not.toContain("Trade-in");
		});
	});

	it("puts each refusal on its group and the focus on the first one", async () => {
		render(<ProductConfiguratorShowcase />);
		await step("Model");
		choose(/Air/);
		await press("Continue");
		await step("Specs");
		choose("M3");

		await press("Continue");

		const memory = screen.getByRole("radiogroup", { name: "Memory" });
		await waitFor(() => {
			expect(errorOf(memory)).toBe("Choose the memory");
		});
		expect(errorOf(screen.getByRole("radiogroup", { name: "Storage" }))).toBe(
			"Choose the storage",
		);
		expect(
			errorOf(screen.getByRole("radiogroup", { name: "Chip" })),
		).toBeNull();
		await expectFocusOn(() => screen.getByRole("radio", { name: "8 GB" }));
		expect(currentStepOf(STEPPER)).toContain("Specs");
	});

	it("asks for the confirmation before anything else on a valid review", async () => {
		const { orders, placed } = recordingOrders();
		render(<ProductConfiguratorShowcase orders={orders} />);
		await configureAnAir();

		await press("Place order");

		const box = screen.getByRole("checkbox", {
			name: "The configuration is correct",
		});
		await waitFor(() => {
			expect(errorOf(box)).toBe("Confirm the configuration to place the order");
		});
		await expectFocusOn(() => box);
		expect(placed).toEqual([]);
	});

	it("starts a new configuration after an order", async () => {
		render(<ProductConfiguratorShowcase />);
		await configureAnAir();
		tick("The configuration is correct");
		await press("Place order");
		await step("Your laptop is ordered");

		await press("Configure another laptop");

		await step("Model");
		await expectFocusOn(heading("Model"));
		expect(sidebar()).toContain("Not chosen yet");
		expect(screen.queryByRole("button", { name: "Back to review" })).toBeNull();
	});
});
