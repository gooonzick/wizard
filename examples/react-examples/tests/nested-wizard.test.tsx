import { act, cleanup, render, waitFor } from "@testing-library/react";
import type { ValidationResult, WizardPlugin } from "@wizardkit/core";
import {
	type AnyScenario,
	getScenario,
	type ScenarioInstance,
} from "@wizardkit/example-scenarios";
import {
	MESSAGES,
	needsPassport,
} from "@wizardkit/example-scenarios/scenarios/scale/nested-wizard/rules";
import {
	createTravellerDefinition,
	type TravellerContext,
	toTraveller,
} from "@wizardkit/example-scenarios/scenarios/scale/nested-wizard/traveller-wizard";
import {
	blankTraveller,
	type Traveller,
	type TravellerDraft,
	type TripData,
} from "@wizardkit/example-scenarios/scenarios/scale/nested-wizard/types";
import {
	expectKnownMismatch,
	expectQuietConsole,
	watchConsole,
} from "@wizardkit/example-scenarios/testing";
import { type UseWizardReturn, useWizard } from "@wizardkit/react";
import { type ReactElement, useRef, useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

// Dedicated test of the "nested-wizard" scenario in a binding: two `useWizard`
// hooks. The outer one is the catalog scenario, a group booking. The inner
// one, "add a traveller", lives in a component that the outer wizard renders
// while it is on its "travellers" step, so React's mount and unmount are the
// life of the inner machine. The headless twin, with a host that owns the
// inner machine itself, is `examples/scenarios/tests/nested-wizard.test.ts`.

const scenario = getScenario("nested-wizard") as AnyScenario;

/** What the tests reach the two wizards through. Set on every render. */
const handles: {
	outer?: UseWizardReturn<TripData>;
	inner?: UseWizardReturn<TravellerDraft>;
} = {};

/**
 * What the plugin of each mounted inner wizard saw. `useWizard` returns a new
 * object on every render, so this is how a test tells one inner wizard from
 * the next.
 */
interface InnerLife {
	started: boolean;
	alive: boolean;
}
let innerWizards: InnerLife[] = [];

/** A plugin that records the life of the inner wizard it is given to. */
function lifeOf(record: InnerLife): WizardPlugin<TravellerDraft> {
	return {
		name: "life",
		onInit: () => {
			record.started = true;
			record.alive = true;
		},
		destroy: () => {
			record.alive = false;
		},
	};
}

/** The last step of the inner wizard answers when the test says so. */
let slowMeal: { answer: (result: ValidationResult) => void } | undefined;

function TravellerWizard(props: {
	needsPassport: boolean;
	onDone: (draft: TravellerDraft) => void;
}): ReactElement {
	// useWizard reads the definition, the context and the plugins once. The
	// context still has to follow the outer wizard, so it reads a ref.
	const tripNeedsPassport = useRef(props.needsPassport);
	tripNeedsPassport.current = props.needsPassport;
	const [config] = useState(() => {
		const record: InnerLife = { started: false, alive: false };
		innerWizards.push(record);
		const base = createTravellerDefinition();
		const slow = slowMeal;
		const context: TravellerContext = {
			trip: {
				get needsPassport() {
					return tripNeedsPassport.current;
				},
			},
		};
		return {
			definition: slow
				? {
						...base,
						steps: {
							...base.steps,
							meal: {
								...(base.steps.meal as (typeof base.steps)[string]),
								validate: () =>
									new Promise<ValidationResult>((resolve) => {
										slow.answer = resolve;
									}),
							},
						},
					}
				: base,
			context,
			plugins: [lifeOf(record)],
		};
	});
	const inner = useWizard<TravellerDraft>({
		definition: config.definition,
		initialData: { ...blankTraveller },
		context: config.context,
		plugins: config.plugins,
		// The result leaves through a callback: the inner wizard has no other
		// way to reach the outer one.
		onComplete: (draft) => props.onDone(draft),
	});
	handles.inner = inner;

	return (
		<fieldset data-testid="inner" data-step={inner.state.currentStepId}>
			<output data-testid="inner-data">
				{JSON.stringify(inner.state.data)}
			</output>
			<output data-testid="inner-errors">
				{JSON.stringify(inner.validation.validationErrors ?? {})}
			</output>
		</fieldset>
	);
}

function BookingWizard(): ReactElement {
	const [instance] = useState(
		() => scenario.create() as unknown as ScenarioInstance<TripData>,
	);
	const outer = useWizard<TripData>({
		definition: instance.definition,
		initialData: instance.initialData,
		context: instance.context,
	});
	handles.outer = outer;
	const { state, validation, actions } = outer;
	const seatsLeft =
		(state.data.travellerCount ?? 0) - state.data.travellers.length;

	return (
		<main
			data-testid="outer"
			data-step={state.currentStepId}
			data-completed={String(state.isCompleted)}
		>
			<output data-testid="travellers">
				{JSON.stringify(state.data.travellers)}
			</output>
			<output data-testid="outer-errors">
				{JSON.stringify(validation.validationErrors ?? {})}
			</output>
			{state.currentStepId === "travellers" && seatsLeft > 0 && (
				<TravellerWizard
					// A new key for every traveller: a new component, and with it a
					// new inner machine on its first step.
					key={state.data.travellers.length}
					needsPassport={needsPassport(state.data.destination)}
					onDone={(draft) =>
						actions.updateData((data) => ({
							...data,
							travellers: [
								...data.travellers,
								toTraveller(draft, needsPassport(data.destination)),
							],
						}))
					}
				/>
			)}
		</main>
	);
}

beforeEach(() => {
	watchConsole();
	handles.outer = undefined;
	handles.inner = undefined;
	innerWizards = [];
	slowMeal = undefined;
});

afterEach(() => {
	try {
		cleanup();
	} finally {
		expectQuietConsole();
	}
});

const outerStep = (): string | null | undefined =>
	document.body
		.querySelector('[data-testid="outer"]')
		?.getAttribute("data-step");
const innerStep = (): string | null | undefined =>
	document.body
		.querySelector('[data-testid="inner"]')
		?.getAttribute("data-step");
const travellersOnPage = (): Traveller[] =>
	JSON.parse(
		document.body.querySelector('[data-testid="travellers"]')?.textContent ??
			"[]",
	);
const innerDataOnPage = (): TravellerDraft =>
	JSON.parse(
		document.body.querySelector('[data-testid="inner-data"]')?.textContent ??
			"{}",
	);
/** Inner wizards whose machine is running. */
const liveInnerWizards = (): number =>
	innerWizards.filter((wizard) => wizard.alive).length;
/** Inner wizards that were ever mounted. */
const startedInnerWizards = (): number =>
	innerWizards.filter((wizard) => wizard.started).length;

const outer = (): UseWizardReturn<TripData> =>
	handles.outer as UseWizardReturn<TripData>;
const inner = (): UseWizardReturn<TravellerDraft> =>
	handles.inner as UseWizardReturn<TravellerDraft>;

const ada: Traveller = {
	firstName: "Ada",
	lastName: "Lovelace",
	dateOfBirth: "1985-12-10",
	passportNumber: "",
	meal: "vegetarian",
};
const charles: Traveller = {
	firstName: "Charles",
	lastName: "Babbage",
	dateOfBirth: "1981-12-26",
	passportNumber: "",
	meal: "standard",
};

/** Fills the trip step of the outer wizard and moves to the hosting step. */
async function toTravellers(
	destination: TripData["destination"] = "lisbon",
): Promise<void> {
	await waitFor(() => expect(outerStep()).toBe("trip"));
	act(() => {
		outer().actions.updateData((data) => ({
			...data,
			destination,
			departureDate: "2027-05-14",
			travellerCount: 2,
		}));
	});
	await act(async () => {
		expect(await outer().navigation.goNext()).toBe(true);
	});
	await waitFor(() => {
		expect(outerStep()).toBe("travellers");
		expect(innerStep()).toBe("identity");
	});
}

/** Fills the first step of the inner wizard and moves on. */
async function identify(traveller: Traveller): Promise<void> {
	act(() => {
		inner().actions.updateData((data) => ({
			...data,
			firstName: traveller.firstName,
			lastName: traveller.lastName,
			dateOfBirth: traveller.dateOfBirth,
		}));
	});
	await act(async () => {
		expect(await inner().navigation.goNext()).toBe(true);
	});
}

/** Plays one run of the inner wizard to the end. */
async function enter(traveller: Traveller): Promise<void> {
	await identify(traveller);
	if (innerStep() === "passport") {
		act(() =>
			inner().actions.updateField("passportNumber", traveller.passportNumber),
		);
		await act(async () => {
			expect(await inner().navigation.goNext()).toBe(true);
		});
	}
	await waitFor(() => expect(innerStep()).toBe("meal"));
	act(() => inner().actions.updateField("meal", traveller.meal));
	await act(async () => {
		expect(await inner().actions.submit()).toBe(true);
	});
}

const modes = [
	{ mode: "plain", mount: (ui: ReactElement) => render(ui) },
	{
		mode: "StrictMode",
		mount: (ui: ReactElement) => render(ui, { reactStrictMode: true }),
	},
];

describe.each(modes)("nested-wizard with two useWizard hooks ($mode)", ({
	mount,
}) => {
	it("runs the inner wizard once per seat and writes each result into the outer data", async () => {
		mount(<BookingWizard />);
		await toTravellers();
		expect(startedInnerWizards()).toBe(1);

		await enter(ada);

		// Written once, also when StrictMode has built every machine twice.
		await waitFor(() => expect(travellersOnPage()).toEqual([ada]));
		// The key changed: another component, another machine, a blank form.
		await waitFor(() => expect(innerStep()).toBe("identity"));
		expect(startedInnerWizards()).toBe(2);
		expect(innerDataOnPage()).toEqual(blankTraveller);
		expect(liveInnerWizards()).toBe(1);
		// The outer wizard stays on the step: one seat is still free.
		await act(async () => {
			expect(await outer().navigation.goNext()).toBe(false);
		});
		expect(outer().validation.validationErrors).toEqual({
			travellers: MESSAGES.addTravellers(1),
		});

		await enter(charles);

		await waitFor(() => expect(travellersOnPage()).toEqual([ada, charles]));
		// Every seat is taken: the inner wizard is unmounted, its machine gone.
		await waitFor(() => expect(innerStep()).toBeUndefined());
		expect(liveInnerWizards()).toBe(0);
		await act(async () => {
			expect(await outer().navigation.goNext()).toBe(true);
		});
		await waitFor(() => expect(outerStep()).toBe("extras"));
	});

	it("asks for a passport when the trip of the outer wizard needs one", async () => {
		mount(<BookingWizard />);
		await toTravellers("kyoto");

		await identify(ada);

		await waitFor(() => expect(innerStep()).toBe("passport"));
		act(() => inner().actions.updateField("passportNumber", "X1234567"));
		await act(async () => {
			expect(await inner().navigation.goNext()).toBe(true);
		});
		act(() => inner().actions.updateField("meal", "vegan"));
		await act(async () => {
			expect(await inner().actions.submit()).toBe(true);
		});
		await waitFor(() =>
			expect(travellersOnPage()).toEqual([
				{ ...ada, passportNumber: "X1234567", meal: "vegan" },
			]),
		);
	});

	it("Back in the outer wizard unmounts the inner one, and what was typed is gone", async () => {
		mount(<BookingWizard />);
		await toTravellers();
		await identify(ada);
		await waitFor(() => expect(innerStep()).toBe("meal"));

		await act(async () => {
			expect(await outer().navigation.goPrevious()).toBe(true);
		});

		await waitFor(() => expect(outerStep()).toBe("trip"));
		expect(innerStep()).toBeUndefined();
		expect(liveInnerWizards()).toBe(0);
		expect(travellersOnPage()).toEqual([]);

		await act(async () => {
			expect(await outer().navigation.goNext()).toBe(true);
		});
		// A new inner wizard: the first step, nothing filled in.
		await waitFor(() => expect(innerStep()).toBe("identity"));
		expect(innerDataOnPage()).toEqual(blankTraveller);
		expect(liveInnerWizards()).toBe(1);
	});

	it("reset of the outer wizard takes the inner one down with it", async () => {
		mount(<BookingWizard />);
		await toTravellers();
		await enter(ada);
		await waitFor(() => expect(travellersOnPage()).toEqual([ada]));
		await waitFor(() => expect(innerStep()).toBe("identity"));
		await identify(charles);

		act(() => outer().actions.reset());

		await waitFor(() => expect(outerStep()).toBe("trip"));
		expect(travellersOnPage()).toEqual([]);
		expect(innerStep()).toBeUndefined();
		expect(liveInnerWizards()).toBe(0);
	});

	it("cancel in the inner wizard starts its run over and leaves the outer data alone", async () => {
		mount(<BookingWizard />);
		await toTravellers();
		await enter(ada);
		await waitFor(() => expect(innerStep()).toBe("identity"));
		await identify(charles);
		await waitFor(() => expect(innerStep()).toBe("meal"));
		const started = startedInnerWizards();

		await act(async () => {
			await inner().actions.cancel();
		});

		await waitFor(() => expect(innerStep()).toBe("identity"));
		expect(innerDataOnPage()).toEqual(blankTraveller);
		// The same inner machine, and the outer wizard saw nothing.
		expect(startedInnerWizards()).toBe(started);
		expect(liveInnerWizards()).toBe(1);
		expect(travellersOnPage()).toEqual([ada]);
		expect(outerStep()).toBe("travellers");
	});

	// FINDING-34. destroy() does not stop a wizard that is in the middle of a
	// submit: the unmounted inner wizard validates, completes and calls
	// onComplete. As it is today the traveller lands in a booking whose user
	// has left the step, and an application has to keep a "still mounted"
	// flag itself.
	it("FINDING-34: an inner wizard that is unmounted while it submits still writes its traveller", async () => {
		slowMeal = { answer: () => {} };
		const slow = slowMeal;
		mount(<BookingWizard />);
		await toTravellers();
		await identify(ada);
		await waitFor(() => expect(innerStep()).toBe("meal"));
		act(() => inner().actions.updateField("meal", ada.meal));
		let submitting: Promise<boolean> | undefined;
		act(() => {
			submitting = inner().actions.submit();
		});
		await waitFor(() => expect(inner().loading.isSubmitting).toBe(true));

		// The user presses Back in the outer wizard meanwhile.
		await act(async () => {
			expect(await outer().navigation.goPrevious()).toBe(true);
		});
		await waitFor(() => expect(outerStep()).toBe("trip"));
		expect(liveInnerWizards()).toBe(0);

		await act(async () => {
			slow.answer({ valid: true });
			await submitting;
		});

		// The user is on the trip step and added nobody.
		expect(outerStep()).toBe("trip");
		expectKnownMismatch(
			"FINDING-34: destroy() does not stop a wizard that is validating or submitting",
			{ expected: [], observed: [ada], actual: travellersOnPage() },
		);
	});

	// FINDING-34 without a race: an application that kept the actions of a
	// wizard (in a ref, a closure, a toast with a button) calls one of them
	// after the wizard was unmounted. The binding documents `true` for "the
	// wizard completed" and `false` for everything else.
	it("FINDING-34: submit() of an unmounted wizard, called through actions that were kept, completes it", async () => {
		mount(<BookingWizard />);
		await toTravellers();
		await identify(ada);
		await waitFor(() => expect(innerStep()).toBe("meal"));
		act(() => inner().actions.updateField("meal", ada.meal));
		await waitFor(() => expect(innerDataOnPage().meal).toBe(ada.meal));
		const kept = inner().actions;

		// The user presses Back in the outer wizard: the inner one is gone.
		await act(async () => {
			expect(await outer().navigation.goPrevious()).toBe(true);
		});
		await waitFor(() => expect(outerStep()).toBe("trip"));
		expect(liveInnerWizards()).toBe(0);
		expect(travellersOnPage()).toEqual([]);

		let result: boolean | undefined;
		await act(async () => {
			result = await kept.submit();
		});

		expect(outerStep()).toBe("trip");
		expectKnownMismatch(
			"FINDING-34: destroy() does not stop a wizard: a destroyed machine still submits",
			{
				expected: { result: false, travellers: [] },
				observed: { result: true, travellers: [ada] },
				actual: { result, travellers: travellersOnPage() },
			},
		);
	});
});
