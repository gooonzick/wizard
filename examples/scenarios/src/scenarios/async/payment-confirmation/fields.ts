import type { Scenario } from "../../../types";
import type { PaymentData } from "./types";

const paysByCard = (data: PaymentData): boolean => data.method === "card";

export const paymentFields: Scenario<PaymentData>["fields"] = {
	amount: [
		{ kind: "number", name: "amount", label: "Amount" },
		{ kind: "text", name: "reference", label: "Payment reference" },
	],
	method: [
		{
			kind: "radio",
			name: "method",
			label: "Pay by",
			options: [
				{ value: "card", label: "Card" },
				{ value: "bank-transfer", label: "Bank transfer" },
			],
		},
		{
			kind: "select",
			name: "cardNetwork",
			label: "Card network",
			options: [
				{ value: "visa", label: "Visa" },
				{ value: "mastercard", label: "Mastercard" },
				{ value: "amex", label: "American Express" },
			],
			visibleWhen: paysByCard,
		},
		{
			kind: "text",
			name: "cardNumber",
			label: "Card number",
			visibleWhen: paysByCard,
		},
		{
			kind: "text",
			name: "iban",
			label: "IBAN",
			visibleWhen: (data) => data.method === "bank-transfer",
		},
	],
	confirmation: [
		{
			kind: "text",
			name: "confirmationCode",
			label: "Code from your bank",
		},
	],
	review: [
		{ kind: "checkbox", name: "authorise", label: "I authorise this payment" },
	],
};
