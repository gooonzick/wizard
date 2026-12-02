import { WizardValidationError } from "@wizardkit/core";
import type { BookingFixture } from "@wizardkit/example-scenarios/scenarios/async/appointment-booking/booking-api";
import type {
	BookingData,
	BookingOptions,
} from "@wizardkit/example-scenarios/scenarios/async/appointment-booking/types";
import { useWizard } from "@wizardkit/react";
import { type FormEvent, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { FailureBanner, StepHeading } from "../shared/step-layout";
import { Stepper } from "../shared/stepper";
import {
	STEP_HEADING,
	useNavigationFocus,
} from "../shared/use-navigation-focus";
import { NavigationBar } from "./navigation-bar";
import {
	AppointmentDetails,
	ConfirmStep,
	ContactStep,
	DateStep,
	ServiceStep,
	SlotStep,
	SpecialistStep,
} from "./steps";
import { useBookingNavigation } from "./use-booking-navigation";
import { createBooking, stepsOf } from "./wizard";

export interface AppointmentBookingShowcaseProps {
	/** Failure switches of the scenario's mock salon. */
	options?: BookingOptions;
	/**
	 * The mock salon's state and gates. A test passes one to decide when the
	 * salon answers; without it the scenario builds its own.
	 */
	fixture?: BookingFixture;
}

/** The steps whose `onEnter` asks the salon: entering them takes time. */
const LOADS_ON_ENTER = ["slot", "confirm"];

/**
 * Async: booking an appointment. The free times are loaded when their step
 * is entered, and the chosen one is reserved when the confirm step is.
 *
 * One `useWizard()` at the top, passed down as a prop: `onDataChange` needs
 * the wizard's own actions for the cascading resets, and only the hook gives
 * both in one place.
 */
export function AppointmentBookingShowcase({
	options,
	fixture,
}: AppointmentBookingShowcaseProps) {
	// `useWizard` reads the definition, the context and the plugins once.
	const [booking] = useState(() => createBooking(options, fixture));
	const [steps] = useState(() => stepsOf(booking));
	const [failure, setFailure] = useState<string | null>(null);
	// The wizard has left a step and is entering the next one: see below.
	const [entering, setEntering] = useState(false);

	const wizard = useWizard<BookingData>({
		definition: booking.definition,
		initialData: booking.initialData,
		context: booking.context,
		plugins: booking.plugins,
		onError: (error) => {
			// Validation failures arrive here as well. Their messages are in
			// `validationErrors` and already next to the fields.
			if (!(error instanceof WizardValidationError)) {
				setFailure(error.message);
			}
		},
		// Fires once the step is validated and left, before the `onEnter` of
		// the step the wizard goes to.
		onStepLeave: () => setEntering(true),
		// A specialist who does not offer the new service, a time of another
		// day: the scenario says what else has to change, the form writes it.
		onDataChange: (previous, next, changedFields) => {
			const patch = booking.derive?.(next, changedFields, previous);
			if (patch) {
				wizard.actions.updateData((data) => ({ ...data, ...patch }));
			}
		},
	});
	const { state } = wizard;

	const container = useRef<HTMLDivElement>(null);
	const focusAfter = useNavigationFocus(container);
	const navigation = useBookingNavigation(
		wizard,
		steps.map((step) => step.id),
		{
			onStart: () => setFailure(null),
			onSettled: (moved) => {
				setEntering(false);
				focusAfter(moved);
			},
		},
	);

	// While the wizard enters a step that loads something, the binding still
	// reports the step before, and no flag says "entering". The form shows
	// where the user is going from the moment the step before is left.
	const target = navigation.pending?.target ?? null;
	const loadingStep =
		entering && target !== null && LOADS_ON_ENTER.includes(target)
			? target
			: null;
	const shownStepId = loadingStep ?? state.currentStepId;
	const books = state.currentStepId === steps.at(-1)?.id;

	const handleSubmit = (event: FormEvent) => {
		event.preventDefault();
		if (navigation.halfEnteredStep !== null) {
			return;
		}
		if (books) {
			navigation.book();
		} else {
			navigation.next();
		}
	};

	const handleBookAnother = () => {
		setFailure(null);
		wizard.actions.reset();
		focusAfter(true);
	};

	if (state.isCompleted) {
		// FINDING-17: Back still moves a completed wizard and nothing moves it
		// forward again, so a booked appointment has no navigation at all.
		return (
			<Card ref={container} className="gap-4 p-6">
				<h2 {...STEP_HEADING} className="text-xl font-semibold outline-none">
					You are booked
				</h2>
				<AppointmentDetails data={state.data} />
				<div>
					<Button type="button" variant="outline" onClick={handleBookAnother}>
						Book another appointment
					</Button>
				</div>
			</Card>
		);
	}

	return (
		<Card ref={container} className="gap-6 p-6">
			<Stepper
				label="Booking steps"
				items={steps.map((step) => ({
					...step,
					state:
						step.id === shownStepId
							? "current"
							: state.stepStatuses[step.id] === "completed"
								? "done"
								: "upcoming",
				}))}
			/>
			<form
				aria-label="Book an appointment"
				noValidate
				onSubmit={handleSubmit}
				aria-busy={navigation.busy}
				className="space-y-5"
			>
				<StepHeading
					title={steps.find((step) => step.id === shownStepId)?.title ?? ""}
				/>
				{loadingStep === "slot" ? (
					<TimesLoading />
				) : loadingStep === "confirm" ? (
					<p role="status" className="text-sm text-muted-foreground">
						Reserving {state.data.slot} for you…
					</p>
				) : navigation.halfEnteredStep !== null ? (
					// FINDING-21: the wizard is on a step whose `onEnter` failed. The
					// step is not shown: the times were never loaded, the time was
					// never reserved. Each of them has its own way out.
					<FailureBanner message={failure ?? "This step could not be loaded."}>
						{state.currentStepId === "slot" ? (
							<Button type="button" size="sm" onClick={navigation.reloadTimes}>
								Try again
							</Button>
						) : (
							<Button
								type="button"
								size="sm"
								onClick={navigation.chooseAnotherTime}
							>
								Choose another time
							</Button>
						)}
					</FailureBanner>
				) : (
					<>
						<FailureBanner message={failure} />
						{state.currentStepId === "service" && (
							<ServiceStep wizard={wizard} />
						)}
						{state.currentStepId === "specialist" && (
							<SpecialistStep wizard={wizard} />
						)}
						{state.currentStepId === "date" && <DateStep wizard={wizard} />}
						{state.currentStepId === "slot" && (
							<SlotStep wizard={wizard} slots={booking.context.session.slots} />
						)}
						{state.currentStepId === "contact" && (
							<ContactStep wizard={wizard} />
						)}
						{state.currentStepId === "confirm" && (
							<ConfirmStep wizard={wizard} />
						)}
					</>
				)}
				<NavigationBar wizard={wizard} navigation={navigation} books={books} />
			</form>
		</Card>
	);
}

/** Stands in for the list of times while the salon is asked for it. */
function TimesLoading() {
	return (
		<div role="status" className="space-y-3">
			<p className="text-sm text-muted-foreground">Looking for free times…</p>
			<div aria-hidden="true" className="grid gap-2 sm:grid-cols-3">
				{["first", "second", "third"].map((placeholder) => (
					<div
						key={placeholder}
						className="h-11 animate-pulse rounded-lg bg-muted"
					/>
				))}
			</div>
		</div>
	);
}
