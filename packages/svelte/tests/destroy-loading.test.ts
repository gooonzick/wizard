import { render } from "@testing-library/svelte";
import type { WizardDefinition } from "@wizardkit/core";
import { get } from "svelte/store";
import { describe, expect, it } from "vitest";
import type { Wizard } from "../src/runes/types";
import type { CreateWizardStoreOptions, WizardStore } from "../src/types";
import RunesOptions from "./fixtures/runes-options.svelte";
import StoreOptions from "./fixtures/store-options.svelte";
import { flush } from "./helpers/flush";

/**
 * FINDING-74 in the Svelte binding, stores and runes: a wizard unmounted
 * while it is busy leaves no loading flag on, for a subscriber that was
 * there before (it gets the manager's last, all-idle loading snapshot) and
 * for a read afterwards; the late end of the operation that was in flight
 * turns nothing back on.
 */

type Data = { name: string };

type Flag = "isNavigating" | "isValidating" | "isSubmitting" | "isEntering";

const OPERATIONS: Array<[string, Flag]> = [
	["goNext", "isNavigating"],
	["validate", "isValidating"],
	["submit", "isSubmitting"],
	["cancel", "isNavigating"],
	["entry", "isEntering"],
];

function options(operation: string) {
	const gates: Array<() => void> = [];
	const hold = (): Promise<void> =>
		new Promise<void>((resolve) => gates.push(resolve));
	let entered = false;
	const definition: WizardDefinition<Data> = {
		id: "destroy-loading",
		initialStepId: "a",
		onCancel: hold,
		steps: {
			a: {
				id: "a",
				next: { type: "static", to: "b" },
				onEnter: () => {
					if (operation === "entry" && !entered) {
						entered = true;
						return hold();
					}
				},
				validate: async () => {
					if (operation !== "entry" && operation !== "cancel") {
						await hold();
					}
					return { valid: true };
				},
			},
			b: { id: "b" },
		},
	};
	const wizardOptions: CreateWizardStoreOptions<Data> = {
		definition,
		initialData: { name: "" },
		onError: () => undefined,
	};
	return {
		options: wizardOptions,
		release: () => {
			for (const open of gates.splice(0)) open();
		},
	};
}

interface Mounted {
	start(operation: string): Promise<unknown> | undefined;
	unmount(): void;
	/** What a subscriber that was there before the unmount saw last. */
	observed(flag: Flag): boolean | undefined;
	/** A read after the fact (a new subscription for the stores). */
	read(flag: Flag): boolean;
}

function start(
	actions: WizardStore<Data>["actions"] | Wizard<Data>["actions"],
	goNext: () => Promise<boolean>,
	operation: string,
): Promise<unknown> | undefined {
	if (operation === "goNext") return goNext();
	if (operation === "validate") return actions.validate();
	if (operation === "submit") return actions.submit();
	if (operation === "cancel") return actions.cancel();
	return undefined;
}

const APIS: Array<
	[string, (options: CreateWizardStoreOptions<Data>) => Mounted]
> = [
	[
		"createWizardStore",
		(options) => {
			let wizard!: WizardStore<Data>;
			const { unmount } = render(StoreOptions, {
				props: {
					options,
					onready: (created: WizardStore<Data>) => {
						wizard = created;
					},
				},
			});
			let lastLoading: Record<Flag, boolean> | undefined;
			let lastAggregate: Record<Flag, boolean> | undefined;
			wizard.loading.subscribe((value) => {
				lastLoading = value;
			});
			wizard.subscribe((value) => {
				lastAggregate = value;
			});
			return {
				start: (operation) => start(wizard.actions, wizard.goNext, operation),
				unmount,
				observed: (flag) => {
					// The loading store and the aggregate store agree.
					expect(lastAggregate?.[flag]).toBe(lastLoading?.[flag]);
					return lastLoading?.[flag];
				},
				read: (flag) => {
					expect(get(wizard)[flag]).toBe(get(wizard.loading)[flag]);
					return get(wizard.loading)[flag];
				},
			};
		},
	],
	[
		"createWizard (runes)",
		(options) => {
			let wizard!: Wizard<Data>;
			const { unmount } = render(RunesOptions, {
				props: {
					options,
					onready: (created: Wizard<Data>) => {
						wizard = created;
					},
				},
			});
			return {
				start: (operation) => start(wizard.actions, wizard.goNext, operation),
				unmount,
				observed: (flag) => wizard[flag],
				read: (flag) => wizard[flag],
			};
		},
	],
];

describe.each(APIS)("%s", (_api, mountWizard) => {
	describe.each(
		OPERATIONS,
	)("unmounted while %s is in flight (FINDING-74)", (operation, flag) => {
		it(`${flag} goes off and stays off`, async () => {
			const { options: wizardOptions, release } = options(operation);
			const mounted = mountWizard(wizardOptions);
			await flush();
			const started = mounted.start(operation);
			await flush();
			expect(mounted.read(flag)).toBe(true);
			expect(mounted.observed(flag)).toBe(true);

			mounted.unmount();

			expect(mounted.observed(flag)).toBe(false);
			expect(mounted.read(flag)).toBe(false);
			release();
			await Promise.allSettled([started]);
			await flush();
			expect(mounted.observed(flag)).toBe(false);
			expect(mounted.read(flag)).toBe(false);
			expect(mounted.read("isEntering")).toBe(false);
		});
	});
});
