import type { ComponentProps, ReactNode } from "react";
import { useId } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import type { FieldBinding } from "./use-field";

// Form controls for the showcase examples. Each takes a `FieldBinding`
// (`useField` / `useFieldOf`) and ties its label, hint and error message to
// the native control: `htmlFor`, `aria-invalid`, `aria-describedby`.

interface ControlProps<V> extends FieldBinding<V> {
	label: string;
	hint?: string;
}

const NATIVE_CONTROL =
	"border-input w-full min-w-0 rounded-md border bg-transparent px-3 py-2 text-base shadow-xs outline-none transition-[color,box-shadow] md:text-sm focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] aria-invalid:border-destructive aria-invalid:ring-destructive/20 disabled:cursor-not-allowed disabled:opacity-50";

/** The ids of a control's hint and error, and what `aria-describedby` lists. */
function useDescription(hint: string | undefined, error: string | undefined) {
	const id = useId();
	const hintId = hint ? `${id}-hint` : undefined;
	const errorId = error ? `${id}-error` : undefined;
	return {
		id,
		hintId,
		errorId,
		describedBy: [hintId, errorId].filter(Boolean).join(" ") || undefined,
	};
}

function Hint({ id, children }: { id: string | undefined; children?: string }) {
	return children ? (
		<p id={id} className="text-xs text-muted-foreground">
			{children}
		</p>
	) : null;
}

function ErrorMessage({
	id,
	children,
}: {
	id: string | undefined;
	children: string | undefined;
}) {
	return children ? (
		<p id={id} className="text-sm text-destructive">
			{children}
		</p>
	) : null;
}

type InputExtras = Pick<
	ComponentProps<"input">,
	"type" | "autoComplete" | "inputMode" | "placeholder" | "min" | "max"
>;

export function TextField({
	label,
	hint,
	value,
	onChange,
	error,
	disabled,
	...input
}: ControlProps<string> & InputExtras) {
	const { id, hintId, errorId, describedBy } = useDescription(hint, error);
	return (
		<div className="space-y-1.5">
			<Label htmlFor={id}>{label}</Label>
			<Input
				id={id}
				value={value}
				disabled={disabled}
				aria-invalid={error !== undefined}
				aria-describedby={describedBy}
				onChange={(event) => onChange(event.target.value)}
				{...input}
			/>
			<Hint id={hintId}>{hint}</Hint>
			<ErrorMessage id={errorId}>{error}</ErrorMessage>
		</div>
	);
}

/** A number, or `null` while the input is empty. */
export function NumberField({
	label,
	hint,
	value,
	onChange,
	error,
	disabled,
	...input
}: ControlProps<number | null> & InputExtras) {
	const { id, hintId, errorId, describedBy } = useDescription(hint, error);
	return (
		<div className="space-y-1.5">
			<Label htmlFor={id}>{label}</Label>
			<Input
				id={id}
				type="number"
				inputMode="numeric"
				value={value ?? ""}
				disabled={disabled}
				aria-invalid={error !== undefined}
				aria-describedby={describedBy}
				onChange={(event) =>
					onChange(
						event.target.value === "" ? null : Number(event.target.value),
					)
				}
				{...input}
			/>
			<Hint id={hintId}>{hint}</Hint>
			<ErrorMessage id={errorId}>{error}</ErrorMessage>
		</div>
	);
}

export function TextAreaField({
	label,
	hint,
	value,
	onChange,
	error,
	disabled,
	rows = 3,
}: ControlProps<string> & { rows?: number }) {
	const { id, hintId, errorId, describedBy } = useDescription(hint, error);
	return (
		<div className="space-y-1.5">
			<Label htmlFor={id}>{label}</Label>
			<textarea
				id={id}
				rows={rows}
				value={value}
				disabled={disabled}
				aria-invalid={error !== undefined}
				aria-describedby={describedBy}
				onChange={(event) => onChange(event.target.value)}
				className={NATIVE_CONTROL}
			/>
			<Hint id={hintId}>{hint}</Hint>
			<ErrorMessage id={errorId}>{error}</ErrorMessage>
		</div>
	);
}

export interface Choice<V extends string> {
	value: V;
	label: string;
	/** A second line: a price, a size, an opening time. */
	detail?: string;
}

/**
 * A native select. `placeholder` is the entry for "nothing chosen" (`""`),
 * which is also what is shown when the data holds a value that is not on
 * offer any more.
 */
export function SelectField<V extends string>({
	label,
	hint,
	value,
	onChange,
	error,
	disabled,
	options,
	placeholder = "Choose…",
}: ControlProps<V> & {
	options: ReadonlyArray<Choice<V>>;
	placeholder?: string;
}) {
	const { id, hintId, errorId, describedBy } = useDescription(hint, error);
	const offered = options.some((option) => option.value === value);
	return (
		<div className="space-y-1.5">
			<Label htmlFor={id}>{label}</Label>
			<select
				id={id}
				value={offered ? value : ""}
				disabled={disabled}
				aria-invalid={error !== undefined}
				aria-describedby={describedBy}
				onChange={(event) => onChange(event.target.value as V)}
				className={cn(NATIVE_CONTROL, "h-9 py-1")}
			>
				<option value="">{placeholder}</option>
				{options.map((option) => (
					<option key={option.value} value={option.value}>
						{option.label}
					</option>
				))}
			</select>
			<Hint id={hintId}>{hint}</Hint>
			<ErrorMessage id={errorId}>{error}</ErrorMessage>
		</div>
	);
}

/**
 * One choice out of a few, as a group of radio cards. `empty` is shown in
 * place of the cards when there is nothing to choose from yet.
 */
export function ChoiceField<V extends string>({
	label,
	hint,
	value,
	onChange,
	error,
	disabled,
	options,
	empty,
	columns = 1,
}: ControlProps<V> & {
	options: ReadonlyArray<Choice<V>>;
	empty?: ReactNode;
	columns?: 1 | 2 | 3;
}) {
	const { id, hintId, errorId, describedBy } = useDescription(hint, error);
	return (
		<div
			role="radiogroup"
			aria-labelledby={`${id}-label`}
			aria-invalid={error !== undefined}
			aria-describedby={describedBy}
			className="min-w-0 space-y-2"
		>
			<p id={`${id}-label`} className="text-sm font-medium">
				{label}
			</p>
			<Hint id={hintId}>{hint}</Hint>
			{options.length === 0 ? (
				<p className="text-sm text-muted-foreground">{empty}</p>
			) : (
				<div
					className={cn(
						"grid gap-2",
						columns === 2 && "sm:grid-cols-2",
						columns === 3 && "sm:grid-cols-3",
					)}
				>
					{options.map((option) => (
						<label
							key={option.value}
							className={cn(
								"flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-2.5 text-sm transition-colors",
								"has-focus-visible:border-ring has-focus-visible:ring-ring/50 has-focus-visible:ring-[3px]",
								"has-disabled:cursor-not-allowed has-disabled:opacity-50",
								value === option.value
									? "border-primary bg-secondary"
									: "border-input hover:bg-accent",
							)}
						>
							<input
								type="radio"
								name={id}
								value={option.value}
								checked={value === option.value}
								disabled={disabled}
								onChange={() => onChange(option.value)}
								className="mt-0.5 accent-primary"
							/>
							<span>
								<span className="block font-medium">{option.label}</span>
								{option.detail && (
									<span className="block text-muted-foreground">
										{option.detail}
									</span>
								)}
							</span>
						</label>
					))}
				</div>
			)}
			<ErrorMessage id={errorId}>{error}</ErrorMessage>
		</div>
	);
}

export function CheckboxField({
	label,
	hint,
	value,
	onChange,
	error,
	disabled,
}: ControlProps<boolean>) {
	const { id, hintId, errorId, describedBy } = useDescription(hint, error);
	return (
		<div className="space-y-1.5">
			<div className="flex items-start gap-2">
				{/* A native checkbox: the kit's Radix one measures itself with
				    ResizeObserver, which jsdom does not have. */}
				<input
					id={id}
					type="checkbox"
					checked={value}
					disabled={disabled}
					aria-invalid={error !== undefined}
					aria-describedby={describedBy}
					onChange={(event) => onChange(event.target.checked)}
					className="mt-0.5 size-4 shrink-0 accent-primary disabled:cursor-not-allowed disabled:opacity-50"
				/>
				<Label htmlFor={id} className="leading-snug">
					{label}
				</Label>
			</div>
			<Hint id={hintId}>{hint}</Hint>
			<ErrorMessage id={errorId}>{error}</ErrorMessage>
		</div>
	);
}
