import {
	combineValidators,
	createValidator,
	createWizard,
	requiredFields,
	type Validator,
	type WizardContext,
	type WizardDefinition,
} from "@wizardkit/core";
import {
	AMOUNTS,
	BULK_THRESHOLD,
	DISCOUNT_CODES,
	normaliseCode,
	withAmounts,
} from "./pricing";
import type { QuoteData } from "./types";

/** The backend the calculator sends an accepted quote to. */
export interface OrderService {
	place: (quote: QuoteData) => void;
}

/** What the calculator expects to find in the wizard context. */
export type QuoteContext = WizardContext & { orders: OrderService };

export const OUT_OF_DATE =
	"The amounts are out of date. Change an option to recalculate them.";

const productChosen = requiredFields<QuoteData>("product", {
	messages: { product: "Choose a product" },
});

const quantityOrdered = createValidator<QuoteData>(
	(data) =>
		data.quantity !== null &&
		Number.isInteger(data.quantity) &&
		data.quantity >= 1,
	"Order at least one whole unit",
	"quantity",
);

/** Reads a dependent field: whether a code applies depends on the subtotal. */
const discountApplies: Validator<QuoteData> = (data) => {
	const code = normaliseCode(data.discountCode);
	if (code === "") {
		return { valid: true };
	}
	if (!DISCOUNT_CODES.includes(code)) {
		return {
			valid: false,
			errors: { discountCode: "This discount code is not valid" },
		};
	}
	if (code === "BULK50" && (data.subtotal ?? 0) < BULK_THRESHOLD) {
		return {
			valid: false,
			errors: {
				discountCode: `BULK50 needs an order of €${BULK_THRESHOLD} or more`,
			},
		};
	}
	return { valid: true };
};

const regionChosen = requiredFields<QuoteData>("region", {
	messages: { region: "Choose where the order ships" },
});

/**
 * The amounts in the data are the ones the choices add up to. They can
 * differ: a dependent field is a field, so the user (or a data set given to
 * `reset(data)`) can hold a value nobody calculated.
 */
const amountsUpToDate = createValidator<QuoteData>(
	(data) => {
		const calculated = withAmounts(data);
		return AMOUNTS.every((amount) => data[amount] === calculated[amount]);
	},
	OUT_OF_DATE,
	"total",
);

const quoteAccepted = createValidator<QuoteData>(
	(data) => data.accepted,
	"Accept the quote to place the order",
	"accepted",
);

/**
 * product → options → discount → summary.
 *
 * No step writes an amount. They are dependent fields: the application
 * recalculates them in `onDataChange` (see `pricing.ts`), and the steps only
 * read them.
 *
 * The summary validates every step again. A step is validated when the user
 * leaves it with Next, and what it checked can stop being true afterwards:
 * lowering the quantity on the options step makes a code on the discount
 * step invalid without anybody visiting that step.
 */
export function createQuoteDefinition(): WizardDefinition<QuoteData> {
	return createWizard<QuoteData>("price-calculator")
		.step("product", (step) =>
			step.title("Product").next("options").validate(productChosen),
		)
		.step("options", (step) =>
			step
				.title("Quantity and options")
				.next("discount")
				.validate(quantityOrdered),
		)
		.step("discount", (step) =>
			step
				.title("Discount and shipping")
				.next("summary")
				.validate(combineValidators(discountApplies, regionChosen)),
		)
		.step("summary", (step) =>
			step
				.title("Summary")
				.validate(
					combineValidators(
						productChosen,
						quantityOrdered,
						discountApplies,
						regionChosen,
						amountsUpToDate,
						quoteAccepted,
					),
				),
		)
		.onComplete((data, ctx) => {
			(ctx as QuoteContext).orders.place(data);
		})
		.build();
}
