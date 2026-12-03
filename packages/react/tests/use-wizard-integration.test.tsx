import { act, renderHook, waitFor } from "@testing-library/react";
import type { WizardSerializedState } from "@wizardkit/core";
import { createLinearWizard, WizardRestoreError } from "@wizardkit/core";
import { describe, expect, it, vi } from "vitest";
import { useWizard } from "../src/use-wizard";

describe("useWizard hook integration", () => {
	const createTestDefinition = () =>
		createLinearWizard<{ name: string; email: string }>({
			id: "test",
			steps: [
				{
					id: "step1",
					title: "Step 1",
					validate: async (data) => ({
						valid: !!data.name,
						errors: data.name ? undefined : { name: "Name is required" },
					}),
				},
				{
					id: "step2",
					title: "Step 2",
					validate: async (data) => ({
						valid: !!data.email,
						errors: data.email ? undefined : { email: "Email is required" },
					}),
				},
			],
		});

	describe("new nested structure", () => {
		it("should provide nested state slice", async () => {
			const definition = createTestDefinition();
			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);

			await waitFor(() => {
				expect(result.current.state).toBeDefined();
				expect(result.current.state.currentStepId).toBe("step1");
				expect(result.current.state.currentStep).toBeDefined();
				expect(result.current.state.data).toEqual({ name: "", email: "" });
				expect(result.current.state.isCompleted).toBe(false);
			});
		});

		it("should provide nested validation slice", async () => {
			const definition = createTestDefinition();
			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);

			await waitFor(() => {
				expect(result.current.validation).toBeDefined();
				expect(typeof result.current.validation.isValid).toBe("boolean");
				// At rest with an unvalidated step1, no validators have run yet.
				expect(result.current.validation.validationErrors).toBeUndefined();
			});
		});

		it("should provide nested navigation slice", async () => {
			const definition = createTestDefinition();
			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);

			await waitFor(() => {
				expect(result.current.navigation).toBeDefined();
				expect(typeof result.current.navigation.canGoNext).toBe("boolean");
				expect(typeof result.current.navigation.canGoPrevious).toBe("boolean");
				expect(typeof result.current.navigation.isFirstStep).toBe("boolean");
				expect(typeof result.current.navigation.isLastStep).toBe("boolean");
				expect(Array.isArray(result.current.navigation.visitedSteps)).toBe(
					true,
				);
				expect(Array.isArray(result.current.navigation.availableSteps)).toBe(
					true,
				);
				expect(Array.isArray(result.current.navigation.stepHistory)).toBe(true);
				expect(typeof result.current.navigation.goNext).toBe("function");
				expect(typeof result.current.navigation.goPrevious).toBe("function");
				expect(typeof result.current.navigation.goBack).toBe("function");
				expect(typeof result.current.navigation.goToStep).toBe("function");
			});
		});

		it("should provide nested loading slice", async () => {
			const definition = createTestDefinition();
			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);

			await waitFor(() => {
				expect(result.current.loading).toBeDefined();
				expect(typeof result.current.loading.isValidating).toBe("boolean");
				expect(typeof result.current.loading.isSubmitting).toBe("boolean");
				expect(typeof result.current.loading.isNavigating).toBe("boolean");
			});
		});

		it("should provide nested actions slice", async () => {
			const definition = createTestDefinition();
			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);

			await waitFor(() => {
				expect(result.current.actions).toBeDefined();
				expect(typeof result.current.actions.updateData).toBe("function");
				expect(typeof result.current.actions.setData).toBe("function");
				expect(typeof result.current.actions.updateField).toBe("function");
				expect(typeof result.current.actions.validate).toBe("function");
				expect(typeof result.current.actions.canSubmit).toBe("function");
				expect(typeof result.current.actions.submit).toBe("function");
				expect(typeof result.current.actions.reset).toBe("function");
			});
		});

		it("should update data via nested actions.updateField method", async () => {
			const definition = createTestDefinition();

			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);

			expect(result.current.state.data.name).toBe("");

			await act(async () => {
				result.current.actions.updateField("name", "John");
			});

			await waitFor(() => {
				expect(result.current.state.data.name).toBe("John");
			});
		});

		it("should navigate using nested navigation.goNext method", async () => {
			const definition = createTestDefinition();

			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "John", email: "" },
				}),
			);

			expect(result.current.state.currentStepId).toBe("step1");

			await act(async () => {
				await result.current.navigation.goNext();
			});

			await waitFor(() => {
				expect(result.current.state.currentStepId).toBe("step2");
			});
		});
	});

	describe("event callbacks", () => {
		it("should call onStateChange when data updates", async () => {
			const definition = createTestDefinition();
			const onStateChange = vi.fn();

			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
					onStateChange,
				}),
			);

			await act(async () => {
				result.current.actions.updateField("name", "John");
			});

			await waitFor(() => {
				expect(onStateChange).toHaveBeenCalled();
			});
		});

		it("should call onStepEnter when navigating", async () => {
			const definition = createTestDefinition();
			const onStepEnter = vi.fn();

			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "John", email: "" },
					onStepEnter,
				}),
			);

			await act(async () => {
				await result.current.navigation.goNext();
			});

			await waitFor(() => {
				expect(onStepEnter).toHaveBeenCalledWith("step2", expect.any(Object));
			});
		});
	});

	describe("memoization and reference stability", () => {
		it("should maintain stable slice references when dependencies don't change", async () => {
			const definition = createTestDefinition();

			const { result, rerender } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "John", email: "" },
				}),
			);

			await waitFor(() => {
				expect(result.current.state).toBeDefined();
			});

			// Capture initial references
			const initialState = result.current.state;
			const initialValidation = result.current.validation;
			const initialNavigation = result.current.navigation;
			const initialLoading = result.current.loading;
			const initialActions = result.current.actions;

			// Force a re-render without changing any dependencies
			act(() => {
				rerender();
			});

			// Verify slices maintain same references
			expect(result.current.state).toBe(initialState);
			expect(result.current.validation).toBe(initialValidation);
			expect(result.current.navigation).toBe(initialNavigation);
			expect(result.current.loading).toBe(initialLoading);
			expect(result.current.actions).toBe(initialActions);
		});

		it("should update state slice reference only when state dependencies change", async () => {
			const definition = createTestDefinition();

			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);

			const initialState = result.current.state;
			const initialValidation = result.current.validation;
			const initialActions = result.current.actions;

			// Update data - should change state slice but not others
			await act(async () => {
				result.current.actions.updateField("name", "John");
			});

			await waitFor(() => {
				// State slice should have new reference (data changed)
				expect(result.current.state).not.toBe(initialState);
				expect(result.current.state.data.name).toBe("John");

				// Other slices should maintain references if unchanged
				expect(result.current.validation).toBe(initialValidation);
				expect(result.current.actions).toBe(initialActions);
				// Navigation and loading might change based on internal logic
			});
		});

		it("should update navigation slice reference only when navigation dependencies change", async () => {
			const definition = createTestDefinition();

			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "John", email: "" },
				}),
			);

			const initialState = result.current.state;
			const initialNavigation = result.current.navigation;
			const initialActions = result.current.actions;

			// Navigate to next step - should change both state and navigation slices
			await act(async () => {
				await result.current.navigation.goNext();
			});

			await waitFor(() => {
				// Both state and navigation should have new references
				expect(result.current.state).not.toBe(initialState);
				expect(result.current.navigation).not.toBe(initialNavigation);

				// Actions should maintain reference (callbacks are stable)
				expect(result.current.actions).toBe(initialActions);
			});
		});

		it("should maintain stable action references across renders", async () => {
			const definition = createTestDefinition();

			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);

			const initialActions = result.current.actions;

			// Trigger multiple updates
			await act(async () => {
				result.current.actions.updateField("name", "John");
			});

			await waitFor(() => {
				expect(result.current.state.data.name).toBe("John");
			});

			await act(async () => {
				result.current.actions.updateField("email", "john@example.com");
			});

			await waitFor(() => {
				expect(result.current.state.data.email).toBe("john@example.com");
			});

			// Actions slice should still have same reference (callbacks are memoized)
			expect(result.current.actions).toBe(initialActions);
		});
	});

	describe("validation and error handling", () => {
		it("should set validation errors when goNext fails validation", async () => {
			const definition = createTestDefinition();

			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);

			await act(async () => {
				await expect(result.current.navigation.goNext()).resolves.toBe(false);
			});

			await waitFor(() => {
				expect(result.current.validation.isValid).toBe(false);
				expect(result.current.validation.validationErrors).toHaveProperty(
					"name",
				);
			});
		});

		it("should call onError when navigation fails", async () => {
			const definition = createTestDefinition();
			const onError = vi.fn();

			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
					onError,
				}),
			);

			await act(async () => {
				await expect(result.current.navigation.goNext()).resolves.toBe(false);
			});

			await waitFor(() => {
				expect(onError).toHaveBeenCalledTimes(1);
				expect(onError).toHaveBeenCalledWith(expect.any(Error));
			});
		});

		it("should call onComplete when wizard finishes", async () => {
			const simpleDefinition = createLinearWizard<{
				name: string;
				email: string;
			}>({
				id: "complete-test",
				steps: [{ id: "step1", title: "Step 1" }],
			});
			const onComplete = vi.fn();

			const { result } = renderHook(() =>
				useWizard({
					definition: simpleDefinition,
					initialData: { name: "John", email: "john@test.com" },
					onComplete,
				}),
			);

			await act(async () => {
				await result.current.actions.submit();
			});

			await waitFor(() => {
				expect(onComplete).toHaveBeenCalledWith(
					expect.objectContaining({ name: "John" }),
				);
				expect(result.current.state.isCompleted).toBe(true);
			});
		});

		it("should clear validation errors after successful validate call", async () => {
			const definition = createTestDefinition();

			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);

			// Trigger validation failure
			await act(async () => {
				await expect(result.current.navigation.goNext()).resolves.toBe(false);
			});

			await waitFor(() => {
				expect(result.current.validation.isValid).toBe(false);
			});

			// Fix data and navigate
			await act(async () => {
				result.current.actions.updateField("name", "John");
				await result.current.navigation.goNext();
			});

			await waitFor(() => {
				expect(result.current.state.currentStepId).toBe("step2");
				expect(result.current.validation.isValid).toBe(true);
			});
		});
	});

	describe("reset functionality", () => {
		it("should reset wizard state", async () => {
			const definition = createTestDefinition();
			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);

			// Make changes
			await act(async () => {
				result.current.actions.updateField("name", "John");
				await result.current.navigation.goNext();
			});

			await waitFor(() => {
				expect(result.current.state.currentStepId).toBe("step2");
				expect(result.current.state.data.name).toBe("John");
			});

			// Reset
			await act(async () => {
				result.current.actions.reset();
			});

			await waitFor(() => {
				expect(result.current.state.currentStepId).toBe("step1");
				expect(result.current.state.data.name).toBe("");
			});
		});

		it("should reset with new data", async () => {
			const definition = createTestDefinition();
			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);

			await act(async () => {
				result.current.actions.reset({
					name: "Jane",
					email: "jane@example.com",
				});
			});

			await waitFor(() => {
				expect(result.current.state.data).toEqual({
					name: "Jane",
					email: "jane@example.com",
				});
			});
		});

		it("should fire onReset event after reset()", async () => {
			const definition = createTestDefinition();
			const onReset = vi.fn();
			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
					onReset,
				}),
			);

			await act(async () => {
				result.current.actions.reset();
			});

			await waitFor(() => {
				expect(onReset).toHaveBeenCalled();
			});
		});
	});

	describe("cancel functionality", () => {
		it("should expose actions.cancel as a function", async () => {
			const definition = createTestDefinition();
			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);

			await waitFor(() => {
				expect(typeof result.current.actions.cancel).toBe("function");
			});
		});

		it("should call onCancel and reset to initial step", async () => {
			const definition = createTestDefinition();
			const onCancel = vi.fn();
			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
					onCancel,
				}),
			);

			await act(async () => {
				result.current.actions.updateField("name", "John");
				await result.current.navigation.goNext();
			});

			await waitFor(() => {
				expect(result.current.state.currentStepId).toBe("step2");
			});

			await act(async () => {
				await result.current.actions.cancel();
			});

			await waitFor(() => {
				expect(onCancel).toHaveBeenCalledWith(
					expect.objectContaining({ name: "John" }),
				);
				expect(result.current.state.currentStepId).toBe("step1");
				expect(result.current.state.data.name).toBe("");
			});
		});
	});

	describe("restore functionality", () => {
		it("should call onError with WizardRestoreError for a malformed snapshot", async () => {
			const definition = createTestDefinition();
			const onError = vi.fn();
			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
					onError,
				}),
			);

			act(() => {
				result.current.actions.restore({
					version: -1,
				} as unknown as WizardSerializedState<{ name: string; email: string }>);
			});

			await waitFor(() => {
				expect(onError).toHaveBeenCalledTimes(1);
			});
			expect(onError.mock.calls[0][0]).toBeInstanceOf(WizardRestoreError);
			// The failed restore must not move the wizard.
			expect(result.current.state.currentStepId).toBe("step1");
		});

		it("should round-trip serialize/restore", async () => {
			const definition = createTestDefinition();
			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);

			await act(async () => {
				result.current.actions.updateField("name", "John");
				await result.current.navigation.goNext();
			});

			await waitFor(() => {
				expect(result.current.state.currentStepId).toBe("step2");
			});

			const serialized = result.current.actions.serialize();

			await act(async () => {
				result.current.actions.reset();
			});

			await waitFor(() => {
				expect(result.current.state.currentStepId).toBe("step1");
			});

			await act(async () => {
				result.current.actions.restore(serialized);
			});

			await waitFor(() => {
				expect(result.current.state.currentStepId).toBe("step2");
				expect(result.current.state.data.name).toBe("John");
			});
		});

		it("restores the validation state as serialized and validates nothing (FINDING-27)", async () => {
			const definition = createTestDefinition();
			const { result } = renderHook(() =>
				useWizard({
					definition,
					initialData: { name: "", email: "" },
				}),
			);
			await act(async () => {
				result.current.actions.updateField("name", "John");
				await result.current.navigation.goNext();
			});
			// Just arrived on step2: its email is empty and nobody pressed Next.
			const serialized = result.current.actions.serialize();
			expect(serialized).toMatchObject({
				currentStepId: "step2",
				isValid: true,
			});
			await act(async () => {
				result.current.actions.reset();
			});

			await act(async () => {
				result.current.actions.restore(serialized);
				await new Promise((resolve) => setTimeout(resolve, 10));
			});

			expect(result.current.state.currentStepId).toBe("step2");
			expect(result.current.validation.isValid).toBe(true);
			expect(result.current.validation.validationErrors).toBeUndefined();
			expect(result.current.actions.serialize()).toEqual(serialized);

			// Next validates the step itself.
			await act(async () => {
				await expect(result.current.navigation.goNext()).resolves.toBe(false);
			});
			expect(result.current.validation.validationErrors).toEqual({
				email: "Email is required",
			});
		});
	});
});
