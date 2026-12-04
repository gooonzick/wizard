import { scenarioGroups, scenarios } from "@wizardkit/example-scenarios";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { ScenarioRunner } from "./scenario-runner";

/**
 * The scenario catalog: every scenario of `@wizardkit/example-scenarios`,
 * group by group, and the generic runner for the selected one.
 */
export function ScenariosView() {
	const [selectedId, setSelectedId] = useState(scenarios[0]?.id);
	// Part of the runner's key: Restart remounts it with a fresh wizard.
	const [run, setRun] = useState(0);
	const selected = scenarios.find((scenario) => scenario.id === selectedId);

	return (
		<div className="min-h-screen bg-gray-50 py-8 px-4">
			<div className="max-w-7xl mx-auto">
				<div className="mb-8">
					<h1 className="text-3xl font-bold text-gray-900">Scenarios</h1>
					<p className="text-gray-600 mt-2">
						Realistic wizards from the shared catalog, rendered by one generic
						runner on top of <code>useWizard</code>.
					</p>
				</div>

				<div className="grid grid-cols-1 lg:grid-cols-[320px_1fr] gap-6 items-start">
					{/* The catalog is long: the list scrolls on its own, so the runner
					    of the selected scenario stays in view. */}
					<nav
						aria-label="Scenarios"
						className="max-h-[60vh] space-y-5 overflow-y-auto pr-1 lg:sticky lg:top-4 lg:max-h-[calc(100vh-2rem)]"
					>
						{scenarioGroups
							.filter((group) => group.scenarios.length > 0)
							.map((group) => (
								<section key={group.id}>
									<h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">
										{group.title}
									</h2>
									<ul className="space-y-2">
										{group.scenarios.map((scenario) => {
											const isSelected = scenario.id === selectedId;
											return (
												<li key={scenario.id}>
													<button
														type="button"
														data-testid="scenario-option"
														data-scenario-id={scenario.id}
														aria-pressed={isSelected}
														onClick={() => setSelectedId(scenario.id)}
														className={cn(
															"w-full rounded-lg border p-3 text-left transition",
															isSelected
																? "border-blue-500 bg-blue-50"
																: "border-gray-200 bg-white hover:bg-gray-50",
														)}
													>
														<span className="block text-sm font-semibold text-gray-900">
															{scenario.title}
														</span>
														<span className="mt-1 block text-xs text-gray-600">
															{scenario.summary}
														</span>
														<span className="mt-2 flex flex-wrap gap-1">
															{scenario.features.map((feature) => (
																<code
																	key={feature}
																	className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-700"
																>
																	{feature}
																</code>
															))}
														</span>
													</button>
												</li>
											);
										})}
									</ul>
								</section>
							))}
					</nav>

					{selected ? (
						<div>
							<div className="mb-4 flex items-start justify-between gap-4">
								<div>
									<h2 className="text-xl font-semibold text-gray-900">
										{selected.title}
									</h2>
									<p className="mt-1 text-sm text-gray-600">
										{selected.summary}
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
							<ScenarioRunner
								key={`${selected.id}:${run}`}
								scenario={selected}
							/>
						</div>
					) : (
						<p className="text-sm text-gray-500">The catalog is empty.</p>
					)}
				</div>
			</div>
		</div>
	);
}
