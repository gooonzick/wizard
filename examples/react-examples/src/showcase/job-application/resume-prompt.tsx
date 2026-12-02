import { Button } from "@/components/ui/button";

/**
 * Shown in place of the form when the persistence plugin has restored a
 * draft. The wizard already holds the draft at this point: resuming only
 * shows it, and discarding resets the wizard.
 */
export function ResumePrompt({
	stepNumber,
	stepCount,
	stepTitle,
	onResume,
	onDiscard,
}: {
	stepNumber: number;
	stepCount: number;
	stepTitle: string;
	onResume: () => void;
	onDiscard: () => void;
}) {
	return (
		<>
			<h2 className="text-xl font-semibold">Resume your application?</h2>
			<p className="text-sm text-muted-foreground">
				A draft is saved on this device. You were on step {stepNumber} of{" "}
				{stepCount}, “{stepTitle}”.
			</p>
			<div className="flex flex-wrap gap-2">
				<Button type="button" onClick={onResume}>
					Resume application
				</Button>
				<Button type="button" variant="outline" onClick={onDiscard}>
					Discard draft and start over
				</Button>
			</div>
		</>
	);
}
