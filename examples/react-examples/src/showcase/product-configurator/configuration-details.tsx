import type { LaptopData } from "@wizardkit/example-scenarios/scenarios/state/product-configurator/types";
import { Button } from "@/components/ui/button";
import { chosenLabel, DELIVERIES, MODELS, titleOf } from "./wizard";

const NOT_CHOSEN = "Not chosen yet";

/** What each step has settled, in words, for the data as it is. */
function sections(
	data: LaptopData,
): Array<{ stepId: string; lines: string[] }> {
	const model = MODELS.find((option) => option.value === data.model);
	const delivery = DELIVERIES.find((option) => option.value === data.delivery);
	return [
		{
			stepId: "model",
			lines: [model ? `${model.label}, ${model.detail}` : NOT_CHOSEN],
		},
		{
			stepId: "specs",
			lines: [
				`Chip: ${chosenLabel("chip", data) ?? NOT_CHOSEN}`,
				`Memory: ${chosenLabel("memory", data) ?? NOT_CHOSEN}`,
				`Storage: ${chosenLabel("storage", data) ?? NOT_CHOSEN}`,
			],
		},
		{
			stepId: "accessories",
			lines: [
				`Charger: ${chosenLabel("charger", data) ?? NOT_CHOSEN}`,
				`Sleeve: ${chosenLabel("sleeve", data) ?? "None"}`,
			],
		},
		// Only while the trade-in step is on the path.
		...(data.tradeIn
			? [
					{
						stepId: "trade-in",
						lines: [`Serial number: ${data.tradeInSerial || NOT_CHOSEN}`],
					},
				]
			: []),
		{
			stepId: "delivery",
			lines: [
				delivery
					? data.delivery === "pickup"
						? `Pick up in ${chosenLabel("store", data) ?? "a store that is not chosen yet"}`
						: delivery.label
					: NOT_CHOSEN,
			],
		},
	];
}

/**
 * The configuration, step by step. Read from the wizard data on every
 * render, so it is live: the sidebar shows it while the user chooses, the
 * review step shows it with a way back to every step.
 */
export function ConfigurationDetails({
	data,
	onEdit,
	disabled,
}: {
	data: LaptopData;
	/** With it, every step gets a button that opens it again. */
	onEdit?: (stepId: string) => void;
	disabled?: boolean;
}) {
	return (
		<dl className="space-y-3 text-sm">
			{sections(data).map(({ stepId, lines }) => (
				<div key={stepId} className="flex items-start justify-between gap-3">
					<div>
						<dt className="font-medium">{titleOf(stepId)}</dt>
						{lines.map((line) => (
							<dd key={line} className="text-muted-foreground">
								{line}
							</dd>
						))}
					</div>
					{onEdit && (
						<Button
							type="button"
							size="sm"
							variant="ghost"
							aria-label={`Edit ${titleOf(stepId)}`}
							disabled={disabled}
							onClick={() => onEdit(stepId)}
						>
							Edit
						</Button>
					)}
				</div>
			))}
		</dl>
	);
}
