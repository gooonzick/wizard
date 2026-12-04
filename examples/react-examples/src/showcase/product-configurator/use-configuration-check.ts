import type { ValidationSummary } from "@wizardkit/core";
import type { LaptopData } from "@wizardkit/example-scenarios/scenarios/state/product-configurator/types";
import { useEffect, useState } from "react";
import type { LaptopWizard } from "./wizard";

export interface ConfigurationCheck {
	/** What `validateAll()` last said, or `null` before its first answer. */
	summary: ValidationSummary | null;
	/** The data has changed since, and the next answer is on its way. */
	checking: boolean;
}

/**
 * Which steps do not validate for the data as it is.
 *
 * The wizard validates a step when the user leaves it with Next, and a
 * step's status does not follow the data afterwards: a new model empties
 * the specs step and leaves it "completed". `validateAll()` asks every
 * enabled step again. It is a dry run: no status and no error message is
 * written, so it can run after every change of the data.
 */
export function useConfigurationCheck(
	wizard: LaptopWizard,
): ConfigurationCheck {
	const { validateAll } = wizard.actions;
	const { data } = wizard.state;
	const [checked, setChecked] = useState<{
		data: LaptopData;
		summary: ValidationSummary;
	} | null>(null);

	useEffect(() => {
		void validateAll().then((summary) => setChecked({ data, summary }));
	}, [validateAll, data]);

	return {
		summary: checked?.summary ?? null,
		checking: checked?.data !== data,
	};
}
