import type { WizardData } from "@wizardkit/core";
import {
	type UseWizardReturn,
	useWizardField,
	useWizardLoading,
	useWizardValidation,
} from "@wizardkit/react";
import { useState } from "react";

/** What a form control needs from the wizard for one field. */
export interface FieldBinding<V> {
	value: V;
	onChange: (value: V) => void;
	error: string | undefined;
	disabled: boolean;
}

/**
 * The message of one field, for as long as the field holds the value that
 * was judged. The wizard validates when the user navigates, not while they
 * type, so `validationErrors` keeps a message until the next Next: without
 * this it would stay under a field that has been corrected.
 */
function useFieldError(
	errors: Record<string, string> | undefined,
	name: string,
	value: unknown,
): string | undefined {
	const [judged, setJudged] = useState({ errors, value });
	if (judged.errors !== errors) {
		// A new validation result: it is about the value the field holds now.
		setJudged({ errors, value });
		return errors?.[name];
	}
	return Object.is(judged.value, value) ? errors?.[name] : undefined;
}

/**
 * Binds one field of a wizard that is provided by `<WizardProvider>`.
 *
 *     const street = useField<CheckoutData, "street">("street");
 *     <TextField label="Street" {...street} />
 */
export function useField<T extends WizardData, K extends keyof T & string>(
	name: K,
): FieldBinding<T[K]> {
	const [value, onChange] = useWizardField<T, K>(name);
	const { validationErrors } = useWizardValidation();
	const { isNavigating, isSubmitting } = useWizardLoading();
	return {
		value,
		onChange,
		error: useFieldError(validationErrors, name, value),
		// The field is locked while Next or Finish is working. The wizard
		// drops a move whose data changes while it is being decided, so a
		// keystroke in that moment would cost the user the click they made.
		disabled: isNavigating || isSubmitting,
	};
}

/** The same binding for a wizard that comes from `useWizard()`. */
export function useFieldOf<T extends WizardData, K extends keyof T & string>(
	wizard: UseWizardReturn<T>,
	name: K,
): FieldBinding<T[K]> {
	const [value, onChange] = useWizardField(wizard, name);
	return {
		value,
		onChange,
		error: useFieldError(wizard.validation.validationErrors, name, value),
		// Locked while Next or Finish is working, as above.
		disabled: wizard.loading.isNavigating || wizard.loading.isSubmitting,
	};
}
