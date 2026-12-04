import { type ReactElement, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AppointmentBookingDemo } from "./appointment-booking/demo";
import { CheckoutShowcase } from "./checkout";
import { JobApplicationShowcase } from "./job-application";
import { ProductConfiguratorShowcase } from "./product-configurator";

interface Example {
	id: string;
	title: string;
	/** What the example is about, in the words of the scenario catalog. */
	theme: string;
	summary: string;
	render: () => ReactElement;
}

const EXAMPLES: Example[] = [
	{
		id: "checkout",
		title: "Checkout",
		theme: "Branching",
		summary:
			"Delivery or pickup, then card, invoice or wallet. The stepper shows the steps of the branch that was chosen, and Back follows the path that was taken.",
		render: () => <CheckoutShowcase />,
	},
	{
		id: "appointment-booking",
		title: "Appointment booking",
		theme: "Async",
		summary:
			"Free times are loaded when their step is entered and the chosen one is reserved before it is confirmed: loading states, a retry, and a time that was just taken.",
		render: () => <AppointmentBookingDemo />,
	},
	{
		id: "job-application",
		title: "Job application",
		theme: "Persistence",
		summary:
			"Six steps whose draft is kept in localStorage by the persistence plugin. Type something, reload the page, and decide whether to resume.",
		render: () => <JobApplicationShowcase />,
	},
	{
		id: "product-configurator",
		title: "Product configurator",
		theme: "Dependent data",
		summary:
			"A laptop whose options depend on earlier answers. A new model clears what no longer fits, and the review leads back to every step that needs another look.",
		render: () => <ProductConfiguratorShowcase />,
	},
];

// The selected example survives a reload, like the selected tab of the app:
// the job application asks its reader to reload the page.
const STORAGE_KEY = "wizard-react-showcase";

const readSavedExample = (): string => {
	try {
		const saved = localStorage.getItem(STORAGE_KEY);
		return EXAMPLES.some((example) => example.id === saved)
			? (saved as string)
			: EXAMPLES[0].id;
	} catch {
		return EXAMPLES[0].id; // private mode / storage disabled
	}
};

/**
 * Four scenarios of the catalog with a UI written by hand: the code an
 * application would have, where the Scenarios tab renders every scenario
 * with one generic runner. Each example lives in `src/showcase/<id>/`.
 */
export function ShowcaseView() {
	const [selectedId, setSelectedId] = useState(readSavedExample);
	// Part of the example's key: Restart remounts it with a fresh wizard.
	const [run, setRun] = useState(0);
	const selected =
		EXAMPLES.find((example) => example.id === selectedId) ?? EXAMPLES[0];

	useEffect(() => {
		try {
			localStorage.setItem(STORAGE_KEY, selectedId);
		} catch {
			/* ignore */
		}
	}, [selectedId]);

	return (
		<div className="min-h-screen bg-gray-50 px-4 py-8">
			<div className="mx-auto max-w-5xl space-y-6">
				<header>
					<h1 className="text-3xl font-bold text-gray-900">Showcase</h1>
					<p className="mt-2 text-gray-600">
						Four wizards of the scenario catalog with a hand-written React UI.
						The wizard logic is the scenario's; the components are what an
						application would write around it.
					</p>
				</header>

				<nav aria-label="Showcase examples">
					<ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
						{EXAMPLES.map((example) => {
							const isSelected = example.id === selected.id;
							return (
								<li key={example.id}>
									<button
										type="button"
										aria-pressed={isSelected}
										onClick={() => setSelectedId(example.id)}
										className={cn(
											"h-full w-full rounded-lg border p-3 text-left transition",
											isSelected
												? "border-gray-900 bg-white shadow-sm"
												: "border-gray-200 bg-white hover:bg-gray-50",
										)}
									>
										<span className="block text-xs font-semibold uppercase tracking-wide text-gray-500">
											{example.theme}
										</span>
										<span className="mt-1 block text-sm font-semibold text-gray-900">
											{example.title}
										</span>
									</button>
								</li>
							);
						})}
					</ul>
				</nav>

				<section aria-labelledby="showcase-example-title" className="space-y-4">
					<div className="flex flex-wrap items-start justify-between gap-4">
						<div className="max-w-2xl">
							<h2
								id="showcase-example-title"
								className="text-lg font-semibold text-gray-900"
							>
								{selected.title}
							</h2>
							<p className="mt-1 text-sm text-gray-600">{selected.summary}</p>
							<p className="mt-1 text-xs text-gray-500">
								Source: <code>src/showcase/{selected.id}/</code>
							</p>
						</div>
						<Button
							type="button"
							variant="outline"
							onClick={() => setRun((current) => current + 1)}
						>
							Restart
						</Button>
					</div>
					<div key={`${selected.id}:${run}`}>{selected.render()}</div>
				</section>
			</div>
		</div>
	);
}
