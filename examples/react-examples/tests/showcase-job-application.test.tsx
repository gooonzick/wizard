import { render, screen, waitFor } from "@testing-library/react";
import type { PersistedWizardSnapshot, StorageLike } from "@wizardkit/core";
import { createGates } from "@wizardkit/example-scenarios";
import type { ApplicationService } from "@wizardkit/example-scenarios/scenarios/state/job-application/definition";
import {
	createDraftStorage,
	DRAFT_KEY,
	QUOTA_ERROR,
	seedValue,
} from "@wizardkit/example-scenarios/scenarios/state/job-application/draft-storage";
import type { JobApplicationData } from "@wizardkit/example-scenarios/scenarios/state/job-application/types";
import { describe, expect, it } from "vitest";
import { JobApplicationShowcase } from "../src/showcase/job-application";
import {
	browserStorage,
	button,
	choose,
	currentStepOf,
	errorOf,
	expectFocusOn,
	fill,
	modes,
	press,
	step,
	tick,
	watchTheConsole,
} from "./showcase-support";

// The hand-written job application of the Showcase tab. The wizard and its
// persistence plugin are the catalog scenario `job-application`, whose
// walkthroughs cover what is stored and when. These tests cover what the
// user is shown of it. The draft is kept in the `localStorage` of the jsdom
// window, and "reloading the page" is unmounting the example and mounting it
// again over the same storage.

watchTheConsole();

const STEPPER = "Application steps";
const heading = (name: string) => () =>
	screen.getByRole("heading", { level: 2, name });
const indicator = (): string => screen.getByRole("status").textContent ?? "";
const input = (label: string | RegExp): HTMLInputElement =>
	screen.getByLabelText<HTMLInputElement>(label);

/** The draft as the plugin stored it, or `null`. */
function storedDraft(
	storage: StorageLike,
): PersistedWizardSnapshot<JobApplicationData> | null {
	const raw = storage.getItem(DRAFT_KEY);
	return raw === null
		? null
		: (JSON.parse(raw) as PersistedWizardSnapshot<JobApplicationData>);
}

/** An application service that records what it gets and answers at a gate. */
function recordingApplications(hold: string[] = []) {
	const gates = createGates(hold);
	const received: JobApplicationData[] = [];
	const applications: ApplicationService = {
		async submit(application) {
			await gates.pass("submit");
			received.push(application);
		},
	};
	return { gates, received, applications };
}

async function fillPersonal(): Promise<void> {
	await step("About you");
	fill("Full name", "Ada Lovelace");
	fill("Email", "ada@example.com");
	await press("Continue");
	await step("Experience");
}

/** From the experience step to the review step. */
async function fillTheRest(): Promise<void> {
	fill("Current job title", "Analyst");
	fill("Years of experience", "4");
	await press("Continue");
	await step("Education");
	fill("Highest degree", "master");
	fill("School", "University of London");
	await press("Continue");
	await step("Skills");
	choose("Data");
	await press("Continue");
	await step("Documents");
	fill("Link to your résumé", "https://example.com/ada.pdf");
	await press("Continue");
	await step("Review");
}

describe.each(modes)("Job application showcase ($mode)", ({ mount }) => {
	it("says when the draft is saved", async () => {
		const storage = browserStorage();
		mount(<JobApplicationShowcase storage={storage} />);
		await step("About you");
		expect(indicator()).toBe("Nothing is saved on this device yet");
		expect(button("Discard draft").disabled).toBe(true);

		fill("Full name", "Ada Lovelace");

		// The plugin writes a moment after the last keystroke.
		expect(indicator()).toBe("Saving draft…");
		expect(storedDraft(storage)).toBeNull();
		await waitFor(() => {
			expect(indicator()).toMatch(/^Draft saved on this device, /);
		});
		expect(storedDraft(storage)?.state.data.fullName).toBe("Ada Lovelace");
		expect(button("Discard draft").disabled).toBe(false);

		// A step change is written at once.
		fill("Email", "ada@example.com");
		await press("Continue");
		await step("Experience");
		await waitFor(() => {
			expect(storedDraft(storage)?.state.currentStepId).toBe("experience");
		});
		expect(indicator()).toMatch(/^Draft saved on this device, /);
	});

	// What "Restart" of the Showcase does to this example: a new `key`, so
	// React builds the second wizard and then takes the first one down, in
	// one task. The save of what was just typed is still held back by the
	// debounce of the first wizard (FINDING-36).
	it("keeps what was typed when the example is replaced inside the debounce window", async () => {
		const storage = browserStorage();
		const view = mount(
			<JobApplicationShowcase key="first" storage={storage} />,
		);
		await step("About you");
		fill("Full name", "Ada Lovelace");
		expect(indicator()).toBe("Saving draft…");
		expect(storedDraft(storage)).toBeNull();

		view.rerender(<JobApplicationShowcase key="second" storage={storage} />);

		// The new wizard found the draft: it asks, as after a reload.
		await screen.findByRole("heading", { name: "Resume your application?" });
		expect(
			screen.getByText(/You were on step 1 of 6, “About you”/),
		).toBeTruthy();
		expect(storedDraft(storage)?.state.data.fullName).toBe("Ada Lovelace");

		await press("Resume application");
		await step("About you");
		expect(input("Full name").value).toBe("Ada Lovelace");
		expect(indicator()).toMatch(/^Draft saved on this device, /);
	});

	it("does not bring a draft back that was discarded after such a replacement", async () => {
		const storage = browserStorage();
		const view = mount(
			<JobApplicationShowcase key="first" storage={storage} />,
		);
		await step("About you");
		fill("Full name", "Ada Lovelace");

		view.rerender(<JobApplicationShowcase key="second" storage={storage} />);
		await screen.findByRole("heading", { name: "Resume your application?" });
		await press("Discard draft and start over");

		await step("About you");
		expect(input("Full name").value).toBe("");
		await waitFor(() => {
			expect(storedDraft(storage)).toBeNull();
		});
		// Nothing of the first wizard arrives later: its debounce is 300 ms.
		await new Promise((resolve) => setTimeout(resolve, 400));
		expect(storedDraft(storage)).toBeNull();
		expect(indicator()).toBe("Nothing is saved on this device yet");
	});

	it("asks before it continues a draft after a reload", async () => {
		const storage = browserStorage();
		const first = mount(<JobApplicationShowcase storage={storage} />);
		await fillPersonal();
		fill("Current job title", "Analyst");
		fill("Salary expectation", "90000");

		// The reload comes before the debounce has run out: what was typed
		// last is written when the wizard is taken down.
		first.unmount();
		await waitFor(() => {
			expect(storedDraft(storage)?.state.data.currentTitle).toBe("Analyst");
		});
		mount(<JobApplicationShowcase storage={storage} />);

		await screen.findByRole("heading", { name: "Resume your application?" });
		expect(
			screen.getByText(/You were on step 2 of 6, “Experience”/),
		).toBeTruthy();
		// The form is not shown before the user has answered.
		expect(screen.queryByRole("form")).toBeNull();

		await press("Resume application");

		await step("Experience");
		await expectFocusOn(heading("Experience"));
		expect(currentStepOf(STEPPER)).toContain("Experience");
		expect(input("Current job title").value).toBe("Analyst");
		// The salary never reaches the device.
		expect(input(/^Salary expectation/).value).toBe("");
		expect(indicator()).toMatch(/^Draft saved on this device, /);
		// The step comes back as it was saved: nobody had pressed Continue on
		// it, so it shows no "required" message.
		expect(errorOf(input("Years of experience"))).toBeNull();
		expect(screen.queryByText("Enter your years of experience")).toBeNull();

		// They appear when the user tries to leave the step.
		await press("Continue");
		await waitFor(() => {
			expect(errorOf(input("Years of experience"))).toBe(
				"Enter your years of experience",
			);
		});
		await expectFocusOn(() => input("Years of experience"));

		// Back shows what was restored for the step before.
		await press("Back");
		await step("About you");
		expect(input("Full name").value).toBe("Ada Lovelace");
	});

	it("brings the messages of a step the user was refused on back with the draft", async () => {
		const storage = browserStorage();
		const first = mount(<JobApplicationShowcase storage={storage} />);
		await fillPersonal();
		fill("Current job title", "Analyst");
		await press("Continue");
		await waitFor(() => {
			expect(errorOf(input("Years of experience"))).toBe(
				"Enter your years of experience",
			);
		});
		// A change after the refusal: the draft is written with it, and with
		// the validation state the wizard holds then.
		fill("Salary expectation", "90000");

		first.unmount();
		await waitFor(() => {
			expect(storedDraft(storage)?.state.validationErrors).toEqual({
				yearsOfExperience: "Enter your years of experience",
			});
		});
		mount(<JobApplicationShowcase storage={storage} />);
		await screen.findByRole("heading", { name: "Resume your application?" });
		await press("Resume application");

		// As it was left: the refusal and its message, nothing validated anew.
		await step("Experience");
		expect(errorOf(input("Years of experience"))).toBe(
			"Enter your years of experience",
		);
		expect(errorOf(input("Current job title"))).toBeNull();
	});

	it("starts over when the user discards the restored draft", async () => {
		const storage = browserStorage();
		const first = mount(<JobApplicationShowcase storage={storage} />);
		await fillPersonal();
		first.unmount();
		mount(<JobApplicationShowcase storage={storage} />);
		await screen.findByRole("heading", { name: "Resume your application?" });

		await press("Discard draft and start over");

		await step("About you");
		await expectFocusOn(heading("About you"));
		expect(input("Full name").value).toBe("");
		await waitFor(() => {
			expect(storedDraft(storage)).toBeNull();
		});
		expect(indicator()).toBe("Nothing is saved on this device yet");
	});
});

describe("Job application showcase", () => {
	it("reloads the page from its button and finds the draft again", async () => {
		const storage = browserStorage();
		// A reload: the page goes away and is built again over the same storage.
		let page = render(<div />);
		const open = (): void => {
			page.unmount();
			page = render(<JobApplicationShowcase storage={storage} reload={open} />);
		};
		open();
		await fillPersonal();

		await press("Reload the page");

		await screen.findByRole("heading", { name: "Resume your application?" });
		await press("Resume application");
		await step("Experience");
	});

	it("discards a draft from the form, after a second click", async () => {
		const storage = browserStorage();
		render(<JobApplicationShowcase storage={storage} />);
		await fillPersonal();
		await waitFor(() => {
			expect(storedDraft(storage)).not.toBeNull();
		});

		await press("Discard draft");
		await press("Keep it");
		expect(storedDraft(storage)).not.toBeNull();
		expect(currentStepOf(STEPPER)).toContain("Experience");

		await press("Discard draft");
		await press("Yes, discard the draft");

		await step("About you");
		expect(input("Full name").value).toBe("");
		await waitFor(() => {
			expect(storedDraft(storage)).toBeNull();
		});
		expect(indicator()).toBe("Nothing is saved on this device yet");
	});

	it("sends the application once, and clears the draft", async () => {
		const storage = browserStorage();
		const { applications, received, gates } = recordingApplications(["submit"]);
		const first = render(
			<JobApplicationShowcase storage={storage} applications={applications} />,
		);
		await fillPersonal();
		await fillTheRest();
		expect(screen.getByText("Analyst, 4 years")).toBeTruthy();
		tick("The information above is accurate");

		await press("Send application");

		const sending = await screen.findByRole("button", { name: "Sending…" });
		expect((sending as HTMLButtonElement).disabled).toBe(true);
		expect(sending.getAttribute("aria-busy")).toBe("true");
		expect(button("Back").disabled).toBe(true);
		expect(button("Reload the page").disabled).toBe(true);
		// Nothing can be changed while the application is sent: a change would
		// make the wizard drop the submit.
		expect(
			screen.getByRole<HTMLInputElement>("checkbox", {
				name: "The information above is accurate",
			}).disabled,
		).toBe(true);
		expect(received).toEqual([]);

		gates.release("submit");

		await step("Application sent");
		await expectFocusOn(heading("Application sent"));
		expect(received).toHaveLength(1);
		expect(received[0]).toMatchObject({
			fullName: "Ada Lovelace",
			degree: "master",
			primarySkill: "data",
			confirmAccuracy: true,
		});
		await waitFor(() => {
			expect(storedDraft(storage)).toBeNull();
		});
		expect(screen.queryByRole("button", { name: "Back" })).toBeNull();

		// Nothing to resume after that.
		first.unmount();
		render(<JobApplicationShowcase storage={storage} />);
		await step("About you");
		expect(
			screen.queryByRole("heading", { name: "Resume your application?" }),
		).toBeNull();
		expect(input("Full name").value).toBe("");
	});

	it("shows a failed submission as a message and keeps the draft", async () => {
		const storage = browserStorage();
		let failures = 1;
		const applications: ApplicationService = {
			async submit() {
				if (failures > 0) {
					failures -= 1;
					throw new Error("The application could not be sent. Try again.");
				}
			},
		};
		render(
			<JobApplicationShowcase storage={storage} applications={applications} />,
		);
		await fillPersonal();
		await fillTheRest();
		tick("The information above is accurate");

		await press("Send application");

		const alert = await screen.findByRole("alert");
		expect(alert.textContent).toContain(
			"The application could not be sent. Try again.",
		);
		await expectFocusOn(() => alert);
		expect(storedDraft(storage)?.state.currentStepId).toBe("review");

		await press("Send application");
		await step("Application sent");
		expect(screen.queryByRole("alert")).toBeNull();
	});

	it("puts each error next to its field and the focus on the first one", async () => {
		render(<JobApplicationShowcase storage={browserStorage()} />);
		await step("About you");
		fill("Email", "ada");

		await press("Continue");

		await waitFor(() => {
			expect(errorOf(input("Full name"))).toBe("Enter your full name");
		});
		expect(errorOf(input("Email"))).toBe("Enter a valid email address");
		expect(errorOf(input("Phone"))).toBeNull();
		await expectFocusOn(() => input("Full name"));
	});

	it("starts clean over a draft that cannot be read, and removes it", async () => {
		const storage = browserStorage();
		storage.setItem(DRAFT_KEY, seedValue("not-json"));

		render(<JobApplicationShowcase storage={storage} />);

		await step("About you");
		expect(
			screen.queryByRole("heading", { name: "Resume your application?" }),
		).toBeNull();
		expect(indicator()).toBe("A saved draft could not be read and was removed");
		// The plugin reports such a record and clears it: the next page load
		// does not fail on it again.
		await waitFor(() => {
			expect(storage.getItem(DRAFT_KEY)).toBeNull();
		});
	});

	it("does not offer a draft of an older version", async () => {
		const storage = browserStorage();
		storage.setItem(DRAFT_KEY, seedValue("older-version"));

		render(<JobApplicationShowcase storage={storage} />);

		await step("About you");
		expect(
			screen.queryByRole("heading", { name: "Resume your application?" }),
		).toBeNull();
		await waitFor(() => {
			expect(indicator()).toBe("Nothing is saved on this device yet");
		});
		expect(storage.getItem(DRAFT_KEY)).toBeNull();
	});

	it("says so when the draft cannot be saved", async () => {
		// A storage that is as good as full.
		const storage = createDraftStorage({ quotaChars: 10 });
		render(<JobApplicationShowcase storage={storage} />);
		await step("About you");

		fill("Full name", "Ada Lovelace");

		await waitFor(() => {
			expect(indicator()).toBe(`Draft not saved: ${QUOTA_ERROR}`);
		});
		expect(storage.peek(DRAFT_KEY)).toBeNull();
		// The form goes on working without a draft.
		fill("Email", "ada@example.com");
		await press("Continue");
		await step("Experience");
	});
});
