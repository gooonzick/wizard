import {
	combineValidators,
	createValidator,
	createWizard,
	requiredFields,
	type StepGuard,
	type Validator,
	type WizardContext,
	type WizardDefinition,
} from "@wizardkit/core";
import { offered } from "./catalogue";
import type { ChoiceField, LaptopData } from "./types";

/** The backend the configurator sends an order to. */
export interface OrderService {
	place: (order: LaptopData) => void;
}

/** What the configurator expects to find in the wizard context. */
export type LaptopContext = WizardContext & { orders: OrderService };

const tradesIn: StepGuard<LaptopData> = (data) => data.tradeIn;

/**
 * A choice out of a list that depends on the data. An empty choice and a
 * choice that is not on offer (any more) get different messages: the second
 * is what a new model leaves behind when nothing cleared the field.
 */
function chosen(
	field: ChoiceField,
	messages: { missing?: string; unavailable: string },
): Validator<LaptopData> {
	return (data) => {
		const value = data[field];
		if (value === "") {
			return messages.missing === undefined
				? { valid: true }
				: { valid: false, errors: { [field]: messages.missing } };
		}
		return offered[field](data).includes(value)
			? { valid: true }
			: { valid: false, errors: { [field]: messages.unavailable } };
	};
}

const modelChosen = requiredFields<LaptopData>("model", {
	messages: { model: "Choose a model" },
});

const specsChosen = combineValidators<LaptopData>(
	chosen("chip", {
		missing: "Choose a chip",
		unavailable: "This model does not come with that chip",
	}),
	chosen("memory", {
		missing: "Choose the memory",
		unavailable: "This chip does not take that much memory",
	}),
	chosen("storage", {
		missing: "Choose the storage",
		unavailable: "This model does not come with that storage",
	}),
);

const accessoriesChosen = combineValidators<LaptopData>(
	chosen("charger", {
		missing: "Choose a charger",
		unavailable: "That charger does not fit this chip",
	}),
	// The sleeve is optional.
	chosen("sleeve", { unavailable: "That sleeve does not fit this model" }),
);

const tradeInDescribed = requiredFields<LaptopData>("tradeInSerial", {
	messages: {
		tradeInSerial: "Enter the serial number of the device you trade in",
	},
});

const deliveryChosen: Validator<LaptopData> = (data, ctx) => {
	if (data.delivery === "") {
		return {
			valid: false,
			errors: { delivery: "Choose how to get your laptop" },
		};
	}
	if (data.delivery !== "pickup") {
		return { valid: true };
	}
	return chosen("store", {
		missing: "Choose a store",
		unavailable: "That store does not have this model",
	})(data, ctx);
};

const orderConfirmed = createValidator<LaptopData>(
	(data) => data.confirmed,
	"Confirm the configuration to place the order",
	"confirmed",
);

/**
 * model → specs → accessories → (trade-in) → delivery → review.
 *
 * The review step validates the whole configuration, not only its own
 * checkbox. A step is validated when the user leaves it with Next, and a
 * later change of the model can empty it again without anybody going there.
 * An application would also call `validateAll()` on the review step to show
 * which steps need another look, and `goTo(summary.firstInvalidStepId)` to
 * get there.
 */
export function createLaptopDefinition(): WizardDefinition<LaptopData> {
	return createWizard<LaptopData>("laptop-configurator")
		.step("model", (step) =>
			step.title("Model").next("specs").validate(modelChosen),
		)
		.step("specs", (step) =>
			step.title("Specs").next("accessories").validate(specsChosen),
		)
		.step("accessories", (step) =>
			step.title("Accessories").next("trade-in").validate(accessoriesChosen),
		)
		.step("trade-in", (step) =>
			step
				.title("Trade-in")
				.enabled(tradesIn)
				.next("delivery")
				.validate(tradeInDescribed),
		)
		.step("delivery", (step) =>
			step.title("Delivery").next("review").validate(deliveryChosen),
		)
		.step("review", (step) =>
			step.title("Review").validate(
				combineValidators(
					modelChosen,
					specsChosen,
					accessoriesChosen,
					// Only while the trade-in step is on the path.
					(data, ctx) =>
						data.tradeIn ? tradeInDescribed(data, ctx) : { valid: true },
					deliveryChosen,
					orderConfirmed,
				),
			),
		)
		.onComplete((data, ctx) => {
			(ctx as LaptopContext).orders.place(data);
		})
		.build();
}
