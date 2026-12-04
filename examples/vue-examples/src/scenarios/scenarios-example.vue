<script setup lang="ts">
import {
	getScenario,
	scenarioGroups,
	scenarios,
} from "@wizardkit/example-scenarios";
import { computed, ref } from "vue";
import Button from "@/components/ui/button.vue";
import Card from "@/components/ui/card.vue";
import ScenarioRunner from "./scenario-runner.vue";

// The catalog is shared by the React, Vue, Svelte and Solid example apps:
// every scenario is a framework-free wizard that the generic ScenarioRunner
// renders through `useWizard`.
const groups = scenarioGroups.filter((group) => group.scenarios.length > 0);

const selectedId = ref(scenarios[0]?.id ?? "");
const selected = computed(() => getScenario(selectedId.value));

// The runner builds its wizard once per mount. A new key gives a fresh one:
// it changes with the scenario and with every Restart.
const restarts = ref(0);
</script>

<template>
	<div class="min-h-screen bg-gray-50 py-8 px-4">
		<div class="max-w-7xl mx-auto">
			<h1 class="text-4xl font-bold text-gray-900 mb-2">Scenarios</h1>
			<p class="text-gray-600 mb-6">
				Realistic wizards from the shared scenario catalog, rendered by one
				generic runner on top of <code>useWizard</code>.
			</p>

			<div class="xl:grid-cols-[320px_1fr] grid gap-6 items-start">
				<!-- The catalog is long: the list scrolls on its own, so the runner
				     of the selected scenario stays in view. -->
				<Card
					class="p-4 space-y-5 max-h-[60vh] overflow-y-auto xl:sticky xl:top-4 xl:max-h-[calc(100vh-2rem)]"
				>
					<section v-for="group in groups" :key="group.id">
						<h2
							class="px-2 mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500"
						>
							{{ group.title }}
						</h2>
						<ul class="space-y-1">
							<li v-for="scenario in group.scenarios" :key="scenario.id">
								<button
									type="button"
									:data-scenario-id="scenario.id"
									:aria-pressed="scenario.id === selectedId"
									:class="[
										'block w-full rounded-lg border p-3 text-left transition',
										scenario.id === selectedId
											? 'border-blue-500 bg-blue-50'
											: 'border-transparent hover:bg-gray-50',
									]"
									@click="selectedId = scenario.id"
								>
									<span class="block font-medium text-gray-900">
										{{ scenario.title }}
									</span>
									<span class="block mt-1 text-sm text-gray-600">
										{{ scenario.summary }}
									</span>
									<span class="flex flex-wrap gap-1 mt-2">
										<span
											v-for="feature in scenario.features"
											:key="feature"
											class="rounded bg-white/70 border border-gray-200 px-1.5 py-0.5 font-mono text-[11px] text-gray-600"
										>
											{{ feature }}
										</span>
									</span>
								</button>
							</li>
						</ul>
					</section>
				</Card>

				<div v-if="selected">
					<div class="flex items-center justify-between gap-4 mb-4">
						<h2 class="text-2xl font-semibold text-gray-900">
							{{ selected.title }}
						</h2>
						<Button
							type="button"
							variant="outline"
							size="sm"
							data-scenario-restart
							@click="restarts += 1"
						>
							Restart
						</Button>
					</div>
					<ScenarioRunner
						:key="`${selected.id}:${restarts}`"
						:scenario="selected"
					/>
				</div>
			</div>
		</div>
	</div>
</template>
