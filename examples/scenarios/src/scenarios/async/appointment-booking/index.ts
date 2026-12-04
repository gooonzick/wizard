import { defineScenario } from "../../../define-scenario";
import {
	type BookingContext,
	type BookingFixture,
	createBookingApi,
	createBookingFixture,
} from "./booking-api";
import { createBookingDefinition, endVisit } from "./definition";
import { bookingFields } from "./fields";
import { offersService } from "./salon";
import {
	type BookingData,
	type BookingOptions,
	initialBookingData,
} from "./types";
import { bookingWalkthroughs } from "./walkthroughs";

export const appointmentBooking = defineScenario<
	BookingData,
	BookingOptions,
	BookingFixture
>({
	id: "appointment-booking",
	group: "async",
	title: "Appointment booking",
	summary:
		"Free times are loaded when their step is entered, and the chosen one is reserved while the visitor confirms. Hooks that take time, and what a second click does meanwhile.",
	features: [
		"createWizard",
		"WizardBuilder.onComplete",
		"WizardBuilder.onCancel",
		"StepBuilder.onEnter",
		"StepBuilder.onLeave",
		"StepBuilder.enabled",
		"StepBuilder.required",
		"requiredFields",
		"createValidator",
		"combineValidators",
		"WizardMachine.goPrevious",
		"WizardMachine.goTo",
		"GoToOptions.skipValidation",
		"WizardMachine.reset",
		"WizardMachine.cancel",
		"WizardMachine.isBusy",
		"loading.isNavigating",
		"WizardMachine.updateData",
		"WizardEvents.onDataChange",
		"WizardContext",
		"ApiContext",
		"WizardPlugin.onReset",
		"dependent fields",
	],
	createFixture: createBookingFixture,
	// The app's Scenarios view passes no fixture: build one.
	create: (options = {}, fixture = createBookingFixture(options)) => {
		const context: BookingContext = {
			api: createBookingApi(options, fixture),
			session: { slots: [], hold: null, visit: 0 },
		};
		return {
			definition: createBookingDefinition(),
			initialData: { ...initialBookingData },
			context,
			plugins: [
				{
					// reset() runs no hook of the definition: the reservation is
					// given back from here. Stateless, so React StrictMode's
					// onInit / destroy / onInit means nothing to it.
					name: "appointment-hold",
					onReset: () => endVisit(context),
				},
			],
			// Cascading resets, the application code a form would have: a
			// specialist who does not offer the new service is no choice any
			// more, and a time belongs to one specialist on one date.
			derive: (data, changedFields) => {
				if (
					changedFields.includes("service") &&
					data.specialist !== "" &&
					!offersService(data.specialist, data.service)
				) {
					return { specialist: "" };
				}
				if (
					changedFields.includes("specialist") ||
					changedFields.includes("date")
				) {
					return { slot: "" };
				}
				return undefined;
			},
		};
	},
	fields: bookingFields,
	walkthroughs: bookingWalkthroughs,
});
