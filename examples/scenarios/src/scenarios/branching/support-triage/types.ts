import type { ScenarioCreateOptions } from "../../../types";

/** The answer to a "did that help?" question. `""` until it is answered. */
export type YesNo = "" | "yes" | "no";

export type TriageData = {
	// scope
	scope: "" | "all-devices" | "one-device";
	// router-lights
	routerLights: "" | "off" | "red" | "green";
	// power-check
	powerRestored: YesNo;
	// cable-check
	internetLight: "" | "green" | "red";
	// line-test
	lineTest: "" | "ok" | "fault";
	// restart-router
	restartHelped: YesNo;
	// connection
	connection: "" | "wifi" | "cable";
	// wifi-signal
	networkVisible: YesNo;
	// reconnect
	reconnectHelped: YesNo;
	// wired-test
	wiredWorks: YesNo;
	// replace-router
	confirmReplacement: boolean;
	// contact-support
	contactName: string;
	contactPhone: string;
	callbackTime: "" | "morning" | "afternoon" | "evening";
	problemNotes: string;
};

export const initialTriageData: TriageData = {
	scope: "",
	routerLights: "",
	powerRestored: "",
	internetLight: "",
	lineTest: "",
	restartHelped: "",
	connection: "",
	networkVisible: "",
	reconnectHelped: "",
	wiredWorks: "",
	confirmReplacement: false,
	contactName: "",
	contactPhone: "",
	callbackTime: "",
	problemNotes: "",
};

export interface TriageOptions extends ScenarioCreateOptions {
	/** The support desk refuses a ticket this many times before it takes one. Default 0. */
	failTicketTimes?: number;
}
