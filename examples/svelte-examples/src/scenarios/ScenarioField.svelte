<script lang="ts">
	import type { WizardContext, WizardData } from "@wizardkit/core";
	import {
		controlShowsValue,
		type FieldSpec,
		type FieldValue,
		fieldOptions,
		fromControlValue,
		TEST_IDS,
		toControlValue,
	} from "@wizardkit/example-scenarios";

	interface Props {
		field: FieldSpec<WizardData>;
		/** The wizard data: the field's value and what its options depend on. */
		data: WizardData;
		/** The context of the scenario instance: options may depend on it too. */
		context?: WizardContext;
		/** The validation error of this field, if any. */
		error?: string;
		/** Receives the value to pass to `updateField(field.name, value)`. */
		onwrite: (value: FieldValue) => void;
	}

	let { field, data, context, error, onwrite }: Props = $props();

	// Controlled by the wizard data: the control shows what the data holds and
	// its handler only reports the new value. No `bind:`, no local copy.
	const shown = $derived(toControlValue(field, data, context));
	// What a select or a radio group offers for the current data.
	const options = $derived(fieldOptions(field, data, context));

	let input = $state<HTMLInputElement>();
	const text = $derived.by(() => {
		// A number input can hold "1.0" while the data holds 1. Writing "1" back
		// would eat the ".0" under the user's cursor, so the text that is already
		// there stays for as long as it means the number the data holds.
		// (`bind:value` has the same guard built in.)
		if (input !== undefined && controlShowsValue(field, input.value, data, context)
		) {
			return input.value;
		}
		return String(shown);
	});
	const write = (control: string | boolean): void =>
		onwrite(fromControlValue(field, control));
</script>

{#if field.kind === "checkbox"}
	<label class="choice">
		<input
			type="checkbox"
			data-testid={TEST_IDS.fieldInput}
			data-field={field.name}
			data-kind={field.kind}
			checked={shown === true}
			onchange={(event) => write(event.currentTarget.checked)}
		/>
		{field.label}
	</label>
{:else if field.kind === "radio"}
	<fieldset>
		<legend>{field.label}</legend>
		{#each options as option (option.value)}
			<label class="choice">
				<input
					type="radio"
					data-testid={TEST_IDS.fieldInput}
					data-field={field.name}
					data-kind={field.kind}
					name={field.name}
					value={option.value}
					checked={shown === option.value}
					onchange={() => write(option.value)}
				/>
				{option.label}
			</label>
		{/each}
	</fieldset>
{:else}
	<label>
		<span>{field.label}</span>
		{#if field.kind === "select"}
			<select
				data-testid={TEST_IDS.fieldInput}
				data-field={field.name}
				data-kind={field.kind}
				value={text}
				onchange={(event) => write(event.currentTarget.value)}
			>
				<option value="">Select…</option>
				{#each options as option (option.value)}
					<option value={option.value}>{option.label}</option>
				{/each}
			</select>
		{:else if field.kind === "textarea"}
			<textarea
				data-testid={TEST_IDS.fieldInput}
				data-field={field.name}
				data-kind={field.kind}
				rows="3"
				value={text}
				oninput={(event) => write(event.currentTarget.value)}
			></textarea>
		{:else}
			<input
				bind:this={input}
				type={field.kind}
				data-testid={TEST_IDS.fieldInput}
				data-field={field.name}
				data-kind={field.kind}
				value={text}
				oninput={(event) => write(event.currentTarget.value)}
			/>
		{/if}
	</label>
{/if}

{#if error !== undefined}
	<p
		class="error field-error"
		data-testid={TEST_IDS.validationError}
		data-field={field.name}
	>
		{error}
	</p>
{/if}
