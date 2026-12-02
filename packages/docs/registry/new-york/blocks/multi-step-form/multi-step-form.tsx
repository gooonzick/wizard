"use client";

import { WizardValidationError } from "@wizardkit/core";
import { useWizard } from "@wizardkit/react";
import { type FormEvent, useId, useState } from "react";
import {
	initialSignupData,
	signupWizard,
} from "@/registry/new-york/blocks/multi-step-form/lib/signup-wizard";
import { Button } from "@/registry/new-york/ui/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardFooter,
	CardHeader,
	CardTitle,
} from "@/registry/new-york/ui/card";
import { Checkbox } from "@/registry/new-york/ui/checkbox";
import { Input } from "@/registry/new-york/ui/input";
import { Label } from "@/registry/new-york/ui/label";
import { Progress } from "@/registry/new-york/ui/progress";

const descriptions: Record<string, string> = {
	account: "Tell us who you are.",
	plan: "Choose how you will use the product.",
	team: "Tell us about your team.",
	review: "Check your answers before you create the account.",
};

export function MultiStepForm() {
	const id = useId();
	const [failure, setFailure] = useState<string>();

	const { state, navigation, actions, validation, loading } = useWizard({
		definition: signupWizard,
		initialData: initialSignupData,
	});

	const { data, progress } = state;
	const errors = validation.validationErrors ?? {};
	const step = state.currentStepId;
	const busy = loading.isNavigating;

	// Navigation promises reject when validation fails or the submit request fails.
	// Field errors are already in `validation.validationErrors`; anything else
	// is shown as a form-level message.
	async function move(go: () => Promise<void>) {
		setFailure(undefined);
		try {
			await go();
		} catch (error) {
			if (!(error instanceof WizardValidationError)) {
				setFailure("Something went wrong. Please try again.");
			}
		}
	}

	function handleSubmit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		void move(navigation.goNext);
	}

	if (state.isCompleted) {
		return (
			<Card className="w-full max-w-md">
				<CardHeader>
					<CardTitle>You are all set</CardTitle>
					<CardDescription>
						We created an account for {data.email}.
					</CardDescription>
				</CardHeader>
				<CardFooter>
					<Button variant="outline" onClick={() => actions.reset()}>
						Start over
					</Button>
				</CardFooter>
			</Card>
		);
	}

	return (
		<Card className="w-full max-w-md">
			<form onSubmit={handleSubmit} noValidate>
				<CardHeader>
					<p className="text-muted-foreground text-sm">
						Step {progress.currentStepIndex + 1} of {progress.enabledSteps}
					</p>
					<CardTitle>{state.currentStep?.meta?.title}</CardTitle>
					<CardDescription>{descriptions[step]}</CardDescription>
					<Progress
						value={progress.percentage}
						aria-label="Signup progress"
						className="mt-2"
					/>
				</CardHeader>

				<CardContent className="grid gap-4 py-6">
					{step === "account" && (
						<>
							<div className="grid gap-2">
								<Label htmlFor={`${id}-name`}>Name</Label>
								<Input
									id={`${id}-name`}
									autoComplete="name"
									value={data.name}
									onChange={(e) => actions.updateField("name", e.target.value)}
									aria-invalid={Boolean(errors.name)}
									aria-describedby={
										errors.name ? `${id}-name-error` : undefined
									}
								/>
								<FieldError id={`${id}-name-error`} message={errors.name} />
							</div>
							<div className="grid gap-2">
								<Label htmlFor={`${id}-email`}>Email</Label>
								<Input
									id={`${id}-email`}
									type="email"
									autoComplete="email"
									value={data.email}
									onChange={(e) => actions.updateField("email", e.target.value)}
									aria-invalid={Boolean(errors.email)}
									aria-describedby={
										errors.email ? `${id}-email-error` : undefined
									}
								/>
								<FieldError id={`${id}-email-error`} message={errors.email} />
							</div>
						</>
					)}

					{step === "plan" && (
						<div className="flex items-start gap-3">
							<Checkbox
								id={`${id}-team`}
								checked={data.isTeam}
								onCheckedChange={(checked) =>
									actions.updateField("isTeam", checked === true)
								}
							/>
							<div className="grid gap-1">
								<Label htmlFor={`${id}-team`}>I am signing up a team</Label>
								<p className="text-muted-foreground text-sm">
									Adds one step for the company name and number of seats.
								</p>
							</div>
						</div>
					)}

					{step === "team" && (
						<>
							<div className="grid gap-2">
								<Label htmlFor={`${id}-company`}>Company</Label>
								<Input
									id={`${id}-company`}
									autoComplete="organization"
									value={data.company}
									onChange={(e) =>
										actions.updateField("company", e.target.value)
									}
									aria-invalid={Boolean(errors.company)}
									aria-describedby={
										errors.company ? `${id}-company-error` : undefined
									}
								/>
								<FieldError
									id={`${id}-company-error`}
									message={errors.company}
								/>
							</div>
							<div className="grid gap-2">
								<Label htmlFor={`${id}-seats`}>Seats</Label>
								<Input
									id={`${id}-seats`}
									type="number"
									min={2}
									value={Number.isNaN(data.seats) ? "" : data.seats}
									onChange={(e) =>
										actions.updateField("seats", e.target.valueAsNumber)
									}
									aria-invalid={Boolean(errors.seats)}
									aria-describedby={
										errors.seats ? `${id}-seats-error` : undefined
									}
								/>
								<FieldError id={`${id}-seats-error`} message={errors.seats} />
							</div>
						</>
					)}

					{step === "review" && (
						<dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
							<dt className="text-muted-foreground">Name</dt>
							<dd>{data.name}</dd>
							<dt className="text-muted-foreground">Email</dt>
							<dd>{data.email}</dd>
							<dt className="text-muted-foreground">Plan</dt>
							<dd>{data.isTeam ? "Team" : "Personal"}</dd>
							{data.isTeam && (
								<>
									<dt className="text-muted-foreground">Company</dt>
									<dd>{data.company}</dd>
									<dt className="text-muted-foreground">Seats</dt>
									<dd>{data.seats}</dd>
								</>
							)}
						</dl>
					)}

					{failure && (
						<p role="alert" className="text-destructive text-sm">
							{failure}
						</p>
					)}
				</CardContent>

				<CardFooter className="justify-between">
					<Button
						type="button"
						variant="outline"
						disabled={!navigation.canGoBack || busy}
						onClick={() => void move(() => navigation.goBack())}
					>
						Back
					</Button>
					<Button type="submit" disabled={busy}>
						{navigation.isLastStep ? "Create account" : "Continue"}
					</Button>
				</CardFooter>
			</form>
		</Card>
	);
}

function FieldError({ id, message }: { id: string; message?: string }) {
	if (!message) return null;
	return (
		<p id={id} role="alert" className="text-destructive text-sm">
			{message}
		</p>
	);
}
