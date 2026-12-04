import { AlertCircle, Check } from "lucide-react";
import { cn } from "@/lib/utils";

export interface StepperItem {
	id: string;
	title: string;
	state: "done" | "current" | "upcoming" | "attention";
}

const STATE_TEXT: Record<StepperItem["state"], string> = {
	done: "completed",
	current: "current step",
	upcoming: "not started",
	attention: "needs attention",
};

const BADGE: Record<StepperItem["state"], string> = {
	done: "border-primary bg-primary text-primary-foreground",
	current: "border-primary bg-background text-foreground",
	upcoming: "border-input bg-background text-muted-foreground",
	attention: "border-destructive bg-destructive text-white",
};

/**
 * The path through a wizard as an ordered list. Presentational: each example
 * decides which steps are on the path and what state they are in.
 */
export function Stepper({
	label,
	items,
}: {
	label: string;
	items: StepperItem[];
}) {
	return (
		<nav aria-label={label}>
			<ol className="flex flex-wrap gap-x-4 gap-y-2">
				{items.map((item, index) => (
					<li
						key={item.id}
						aria-current={item.state === "current" ? "step" : undefined}
						className="flex items-center gap-2 text-sm"
					>
						<span
							aria-hidden="true"
							className={cn(
								"flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold",
								BADGE[item.state],
							)}
						>
							{item.state === "done" ? (
								<Check className="size-3.5" />
							) : item.state === "attention" ? (
								<AlertCircle className="size-3.5" />
							) : (
								index + 1
							)}
						</span>
						<span
							className={cn(
								item.state === "current"
									? "font-semibold text-foreground"
									: "text-muted-foreground",
							)}
						>
							{item.title}
						</span>
						<span className="sr-only">({STATE_TEXT[item.state]})</span>
					</li>
				))}
			</ol>
		</nav>
	);
}
