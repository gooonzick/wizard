import { specialistsFor } from "@wizardkit/example-scenarios/scenarios/async/appointment-booking/salon";
import type { BookingData } from "@wizardkit/example-scenarios/scenarios/async/appointment-booking/types";
import {
	CheckboxField,
	ChoiceField,
	TextAreaField,
	TextField,
} from "../shared/form-controls";
import { useFieldOf } from "../shared/use-field";
import { type BookingWizard, formatDate, SERVICE_CHOICES } from "./wizard";

// One component per step. The wizard comes from `useWizard()` at the top of
// the example and is passed down; `useFieldOf` binds one of its fields.

interface StepProps {
	wizard: BookingWizard;
}

export function ServiceStep({ wizard }: StepProps) {
	const service = useFieldOf(wizard, "service");
	return (
		<ChoiceField
			label="What can we do for you?"
			options={SERVICE_CHOICES}
			columns={3}
			{...service}
		/>
	);
}

export function SpecialistStep({ wizard }: StepProps) {
	const specialist = useFieldOf(wizard, "specialist");
	return (
		<ChoiceField
			label="Who would you like to see?"
			// Who is offered depends on the service chosen a step earlier.
			options={specialistsFor(wizard.state.data.service)}
			columns={3}
			{...specialist}
		/>
	);
}

export function DateStep({ wizard }: StepProps) {
	const date = useFieldOf(wizard, "date");
	return (
		<TextField
			label="Date"
			type="date"
			hint="We are closed on Sundays."
			{...date}
		/>
	);
}

/**
 * The free times that the step's `onEnter` loaded. A hook cannot write
 * wizard data, so the scenario keeps them in the wizard context
 * (`session.slots`); the form reads them from there when the step is shown.
 */
export function SlotStep({ wizard, slots }: StepProps & { slots: string[] }) {
	const slot = useFieldOf(wizard, "slot");
	return (
		<ChoiceField
			label={`Free times on ${formatDate(wizard.state.data.date)}`}
			options={slots.map((time) => ({ value: time, label: time }))}
			empty="Nothing is free on this day. Go back and pick another date."
			columns={3}
			{...slot}
		/>
	);
}

export function ContactStep({ wizard }: StepProps) {
	const name = useFieldOf(wizard, "name");
	const phone = useFieldOf(wizard, "phone");
	const notes = useFieldOf(wizard, "notes");
	return (
		<>
			<TextField label="Name" autoComplete="name" {...name} />
			<TextField label="Phone" type="tel" autoComplete="tel" {...phone} />
			<TextAreaField
				label="Anything we should know?"
				hint="Optional"
				{...notes}
			/>
		</>
	);
}

export function ConfirmStep({ wizard }: StepProps) {
	const acceptPolicy = useFieldOf(wizard, "acceptPolicy");
	return (
		<>
			<p className="text-sm text-muted-foreground">
				{wizard.state.data.slot} is reserved for you while you check the
				details.
			</p>
			<AppointmentDetails data={wizard.state.data} />
			<CheckboxField
				label="I accept the cancellation policy"
				{...acceptPolicy}
			/>
		</>
	);
}

/** What is being booked, read from the wizard data. */
export function AppointmentDetails({ data }: { data: BookingData }) {
	const service = SERVICE_CHOICES.find(
		(choice) => choice.value === data.service,
	);
	const specialist = specialistsFor(data.service).find(
		(choice) => choice.value === data.specialist,
	);
	return (
		<dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
			<dt className="text-muted-foreground">Service</dt>
			<dd>{service?.label}</dd>
			<dt className="text-muted-foreground">With</dt>
			<dd>{specialist?.label}</dd>
			<dt className="text-muted-foreground">When</dt>
			<dd>
				{formatDate(data.date)}, {data.slot}
			</dd>
			<dt className="text-muted-foreground">Name</dt>
			<dd>
				{data.name}, {data.phone}
			</dd>
		</dl>
	);
}
