import type { ScenarioCreateOptions } from "../../../types";

export type BookingData = {
	// service
	service: "" | "haircut" | "colour" | "beard-trim";
	// specialist: who is offered depends on the service
	specialist: string;
	// date
	date: string;
	// slot: the offered times are loaded when the step is entered
	slot: string;
	// contact
	name: string;
	phone: string;
	notes: string;
	// confirm
	acceptPolicy: boolean;
};

export const initialBookingData: BookingData = {
	service: "",
	specialist: "",
	date: "",
	slot: "",
	name: "",
	phone: "",
	notes: "",
	acceptPolicy: false,
};

export interface BookingOptions extends ScenarioCreateOptions {
	/** The list of free times fails to load this many times. Default 0. */
	failSlotLoads?: number;
	/**
	 * Times another customer books right after they were offered here: they
	 * are in the first list, and reserving one fails. Default: none.
	 */
	contestedSlots?: string[];
}
