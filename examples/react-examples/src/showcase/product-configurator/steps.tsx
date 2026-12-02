import { optionsOf } from "@wizardkit/example-scenarios/scenarios/state/product-configurator/catalogue";
import {
	CheckboxField,
	ChoiceField,
	SelectField,
	TextField,
} from "../shared/form-controls";
import { useFieldOf } from "../shared/use-field";
import { DELIVERIES, type LaptopWizard, MODELS } from "./wizard";

// One component per step. What a picker offers is `optionsOf(field)(data)`:
// the scenario's catalogue, asked with the answers given so far. The same
// catalogue decides what a new model clears and what the validators accept.

interface StepProps {
	wizard: LaptopWizard;
}

export function ModelStep({ wizard }: StepProps) {
	const model = useFieldOf(wizard, "model");
	const tradeIn = useFieldOf(wizard, "tradeIn");
	return (
		<>
			<ChoiceField label="Model" options={MODELS} columns={3} {...model} />
			<CheckboxField
				label="I trade in an old device"
				hint="Adds a step for its serial number."
				{...tradeIn}
			/>
		</>
	);
}

export function SpecsStep({ wizard }: StepProps) {
	const { data } = wizard.state;
	const chip = useFieldOf(wizard, "chip");
	const memory = useFieldOf(wizard, "memory");
	const storage = useFieldOf(wizard, "storage");
	return (
		<>
			<ChoiceField
				label="Chip"
				options={optionsOf("chip")(data)}
				columns={2}
				{...chip}
			/>
			<ChoiceField
				label="Memory"
				options={optionsOf("memory")(data)}
				empty="Choose a chip to see how much memory it takes."
				columns={2}
				{...memory}
			/>
			<ChoiceField
				label="Storage"
				options={optionsOf("storage")(data)}
				columns={2}
				{...storage}
			/>
		</>
	);
}

export function AccessoriesStep({ wizard }: StepProps) {
	const { data } = wizard.state;
	const charger = useFieldOf(wizard, "charger");
	const sleeve = useFieldOf(wizard, "sleeve");
	return (
		<>
			<ChoiceField
				label="Charger"
				options={optionsOf("charger")(data)}
				columns={2}
				{...charger}
			/>
			<SelectField
				label="Sleeve"
				hint="Optional"
				placeholder="No sleeve"
				options={optionsOf("sleeve")(data)}
				{...sleeve}
			/>
		</>
	);
}

export function TradeInStep({ wizard }: StepProps) {
	const tradeInSerial = useFieldOf(wizard, "tradeInSerial");
	return (
		<TextField
			label="Serial number of the old device"
			autoComplete="off"
			{...tradeInSerial}
		/>
	);
}

export function DeliveryStep({ wizard }: StepProps) {
	const { data } = wizard.state;
	const delivery = useFieldOf(wizard, "delivery");
	const store = useFieldOf(wizard, "store");
	return (
		<>
			<ChoiceField
				label="How would you like to get it?"
				options={DELIVERIES}
				columns={2}
				{...delivery}
			/>
			{delivery.value === "pickup" && (
				<SelectField
					label="Store"
					hint="The stores that have this model in stock."
					placeholder="Choose a store…"
					options={optionsOf("store")(data)}
					{...store}
				/>
			)}
		</>
	);
}
