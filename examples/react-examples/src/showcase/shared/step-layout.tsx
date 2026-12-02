import { CircleAlert, LoaderCircle } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { STEP_HEADING } from "./use-navigation-focus";

/** The title of a step, and where the focus lands when the step is entered. */
export function StepHeading({
	title,
	description,
}: {
	title: string;
	description?: string;
}) {
	return (
		<header className="space-y-1">
			<h2
				{...STEP_HEADING}
				className="rounded-sm text-xl font-semibold outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
			>
				{title}
			</h2>
			{description && (
				<p className="text-sm text-muted-foreground">{description}</p>
			)}
		</header>
	);
}

/**
 * An error that is not about a field: a service that failed, a hook that
 * threw. It comes from the wizard's `onError`. Focusable from script, so the
 * focus can be moved here when nothing on the step is invalid.
 */
export function FailureBanner({
	message,
	children,
}: {
	message: string | null;
	/** What the user can do about it, e.g. a retry button. */
	children?: ReactNode;
}) {
	if (message === null) {
		return null;
	}
	return (
		<Alert variant="destructive" tabIndex={-1} className="outline-none">
			<CircleAlert />
			<AlertTitle>Something went wrong</AlertTitle>
			<AlertDescription>
				<p>{message}</p>
				{children}
			</AlertDescription>
		</Alert>
	);
}

/** A button that says what it is doing while the wizard works. */
export function BusyButton({
	busy,
	busyLabel,
	children,
	...button
}: ComponentProps<typeof Button> & {
	busy: boolean;
	busyLabel: string;
}) {
	return (
		<Button aria-busy={busy} {...button}>
			{busy && <LoaderCircle className="animate-spin" aria-hidden="true" />}
			{busy ? busyLabel : children}
		</Button>
	);
}
