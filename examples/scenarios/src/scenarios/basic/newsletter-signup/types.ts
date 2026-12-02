export type NewsletterData = {
	email: string;
	name: string;
	frequency: "" | "daily" | "weekly" | "monthly";
	productNews: boolean;
};

export const initialNewsletterData: NewsletterData = {
	email: "",
	name: "",
	frequency: "",
	productNews: false,
};
