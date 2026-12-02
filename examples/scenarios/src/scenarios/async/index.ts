import type { AnyScenario } from "../../types";
import { appointmentBooking } from "./appointment-booking";
import { flightCheckIn } from "./flight-check-in";
import { identityVerification } from "./identity-verification";
import { paymentConfirmation } from "./payment-confirmation";
import { workspaceOnboarding } from "./workspace-onboarding";

/** Scenarios of the "async" group, in catalog order. */
export const asyncScenarios: AnyScenario[] = [
	appointmentBooking,
	identityVerification,
	paymentConfirmation,
	workspaceOnboarding,
	flightCheckIn,
];
