import { Check, CircleAlert, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { DraftState } from "./draft-tracker";

const time = new Intl.DateTimeFormat("en-GB", {
	day: "numeric",
	month: "short",
	hour: "2-digit",
	minute: "2-digit",
});

/** What happened to the draft last, in words. A live region: it is announced. */
function DraftIndicator({ status }: { status: DraftState["status"] }) {
	return (
		<p
			role="status"
			className="flex items-center gap-1.5 text-sm text-muted-foreground"
		>
			{status.kind === "none" && "Nothing is saved on this device yet"}
			{status.kind === "unsaved" && (
				<>
					<LoaderCircle className="size-4 animate-spin" aria-hidden="true" />
					Saving draft…
				</>
			)}
			{status.kind === "saved" && (
				<>
					<Check className="size-4" aria-hidden="true" />
					Draft saved on this device, {time.format(status.at)}
				</>
			)}
			{status.kind === "failed" && (
				<span className="flex items-center gap-1.5 text-destructive">
					<CircleAlert className="size-4" aria-hidden="true" />
					Draft not saved: {status.reason}
				</span>
			)}
			{status.kind === "unreadable" &&
				"A saved draft could not be read and was removed"}
		</p>
	);
}

/**
 * The draft indicator, with the two things a reader of this example wants to
 * try: reload the page, and throw the draft away.
 */
export function DraftBar({
	status,
	disabled,
	onReload,
	onDiscard,
}: {
	status: DraftState["status"];
	/** The wizard is working: nothing may be pressed. */
	disabled: boolean;
	onReload: () => void;
	onDiscard: () => void;
}) {
	// Discarding cannot be undone, so it takes a second click.
	const [confirming, setConfirming] = useState(false);
	const hasDraft = status.kind !== "none" && status.kind !== "unreadable";

	return (
		<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2">
			<DraftIndicator status={status} />
			{confirming ? (
				<div className="flex flex-wrap items-center gap-2 text-sm">
					<span>Delete everything you have entered?</span>
					<Button
						type="button"
						size="sm"
						variant="destructive"
						onClick={() => {
							setConfirming(false);
							onDiscard();
						}}
					>
						Yes, discard the draft
					</Button>
					<Button
						type="button"
						size="sm"
						variant="outline"
						onClick={() => setConfirming(false)}
					>
						Keep it
					</Button>
				</div>
			) : (
				<div className="flex flex-wrap gap-2">
					<Button
						type="button"
						size="sm"
						variant="outline"
						disabled={disabled}
						onClick={onReload}
					>
						Reload the page
					</Button>
					<Button
						type="button"
						size="sm"
						variant="ghost"
						disabled={disabled || !hasDraft}
						onClick={() => setConfirming(true)}
					>
						Discard draft
					</Button>
				</div>
			)}
		</div>
	);
}
