import type { JobApplicationData } from "@wizardkit/example-scenarios/scenarios/state/job-application/types";
import { useWizardData } from "@wizardkit/react";
import type { ComponentType } from "react";
import {
	CheckboxField,
	ChoiceField,
	NumberField,
	SelectField,
	TextAreaField,
	TextField,
} from "../shared/form-controls";
import { useApplicationField } from "./wizard";

// One component per step. Nothing here knows about the draft: the fields
// write to the wizard, and the persistence plugin saves what the wizard holds.

const DEGREES = [
	{ value: "none", label: "No degree" },
	{ value: "bachelor", label: "Bachelor" },
	{ value: "master", label: "Master" },
	{ value: "doctorate", label: "Doctorate" },
] as const;

const SKILLS = [
	{ value: "frontend", label: "Frontend" },
	{ value: "backend", label: "Backend" },
	{ value: "design", label: "Design" },
	{ value: "data", label: "Data" },
] as const;

function PersonalStep() {
	const fullName = useApplicationField("fullName");
	const email = useApplicationField("email");
	const phone = useApplicationField("phone");
	return (
		<>
			<TextField label="Full name" autoComplete="name" {...fullName} />
			<TextField label="Email" type="email" autoComplete="email" {...email} />
			<TextField
				label="Phone"
				hint="Optional"
				type="tel"
				autoComplete="tel"
				{...phone}
			/>
		</>
	);
}

function ExperienceStep() {
	const currentTitle = useApplicationField("currentTitle");
	const yearsOfExperience = useApplicationField("yearsOfExperience");
	const salaryExpectation = useApplicationField("salaryExpectation");
	return (
		<>
			<TextField
				label="Current job title"
				autoComplete="organization-title"
				{...currentTitle}
			/>
			<NumberField label="Years of experience" min={0} {...yearsOfExperience} />
			<NumberField
				label="Salary expectation"
				// The plugin's `beforeSave` takes it out of every draft.
				hint="Optional. Never saved on this device: you will have to enter it again after a reload."
				min={0}
				{...salaryExpectation}
			/>
		</>
	);
}

function EducationStep() {
	const degree = useApplicationField("degree");
	const school = useApplicationField("school");
	return (
		<>
			<SelectField
				label="Highest degree"
				placeholder="Choose a degree…"
				options={DEGREES}
				{...degree}
			/>
			{degree.value !== "none" && <TextField label="School" {...school} />}
		</>
	);
}

function SkillsStep() {
	const primarySkill = useApplicationField("primarySkill");
	const skillNotes = useApplicationField("skillNotes");
	return (
		<>
			<ChoiceField
				label="Strongest area"
				options={SKILLS}
				columns={2}
				{...primarySkill}
			/>
			<TextAreaField label="Anything to add?" hint="Optional" {...skillNotes} />
		</>
	);
}

function DocumentsStep() {
	const resumeUrl = useApplicationField("resumeUrl");
	const coverLetter = useApplicationField("coverLetter");
	return (
		<>
			<TextField
				label="Link to your résumé"
				type="url"
				placeholder="https://"
				{...resumeUrl}
			/>
			<TextAreaField
				label="Cover letter"
				hint="Optional"
				rows={6}
				{...coverLetter}
			/>
		</>
	);
}

function ReviewStep() {
	const { data } = useWizardData<JobApplicationData>();
	const confirmAccuracy = useApplicationField("confirmAccuracy");
	return (
		<>
			<ApplicationDetails data={data} />
			<CheckboxField
				label="The information above is accurate"
				{...confirmAccuracy}
			/>
		</>
	);
}

/** The application as it will be sent, read from the wizard data. */
export function ApplicationDetails({ data }: { data: JobApplicationData }) {
	const degree = DEGREES.find((option) => option.value === data.degree);
	const skill = SKILLS.find((option) => option.value === data.primarySkill);
	return (
		<dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-[auto_1fr]">
			<dt className="text-muted-foreground">Name</dt>
			<dd>{data.fullName}</dd>
			<dt className="text-muted-foreground">Email</dt>
			<dd>{data.email}</dd>
			<dt className="text-muted-foreground">Experience</dt>
			<dd>
				{data.currentTitle}, {data.yearsOfExperience} years
			</dd>
			<dt className="text-muted-foreground">Education</dt>
			<dd>
				{[degree?.label, data.degree === "none" ? "" : data.school]
					.filter(Boolean)
					.join(", ")}
			</dd>
			<dt className="text-muted-foreground">Strongest area</dt>
			<dd>{skill?.label}</dd>
			<dt className="text-muted-foreground">Résumé</dt>
			<dd className="break-all">{data.resumeUrl}</dd>
		</dl>
	);
}

/** The component of every step of the definition, by step id. */
export const APPLICATION_STEP_COMPONENTS: Record<string, ComponentType> = {
	personal: PersonalStep,
	experience: ExperienceStep,
	education: EducationStep,
	skills: SkillsStep,
	documents: DocumentsStep,
	review: ReviewStep,
};
