import type { FieldOption, Scenario } from "../../../types";
import type { TriageData } from "./types";

const YES_NO: FieldOption[] = [
	{ value: "yes", label: "Yes" },
	{ value: "no", label: "No" },
];

export const triageFields: Scenario<TriageData>["fields"] = {
	scope: [
		{
			kind: "radio",
			name: "scope",
			label: "What is offline?",
			options: [
				{ value: "all-devices", label: "Everything in the house" },
				{ value: "one-device", label: "Only one device" },
			],
		},
	],
	"router-lights": [
		{
			kind: "radio",
			name: "routerLights",
			label: "What do the lights on the router show?",
			options: [
				{ value: "off", label: "All lights are off" },
				{ value: "red", label: "The internet light is red" },
				{ value: "green", label: "All lights are green" },
			],
		},
	],
	"power-check": [
		{
			kind: "radio",
			name: "powerRestored",
			label: "Plug the router into another socket. Did the lights come on?",
			options: YES_NO,
		},
	],
	"cable-check": [
		{
			kind: "radio",
			name: "internetLight",
			label:
				"Unplug the cable from the WAN port and plug it back in. What does the internet light show now?",
			options: [
				{ value: "green", label: "Green" },
				{ value: "red", label: "Still red" },
			],
		},
	],
	"line-test": [
		{
			kind: "select",
			name: "lineTest",
			label: "Run the line test in your account. What does it report?",
			options: [
				{ value: "ok", label: "No fault found" },
				{ value: "fault", label: "A fault on the line" },
			],
		},
	],
	"restart-router": [
		{
			kind: "radio",
			name: "restartHelped",
			label:
				"Switch the router off, wait a minute and switch it on. Are you back online?",
			options: YES_NO,
		},
	],
	connection: [
		{
			kind: "radio",
			name: "connection",
			label: "How is the device connected?",
			options: [
				{ value: "wifi", label: "Wi-Fi" },
				{ value: "cable", label: "Network cable" },
			],
		},
	],
	"wifi-signal": [
		{
			kind: "radio",
			name: "networkVisible",
			label: "Does the device see your Wi-Fi network?",
			options: YES_NO,
		},
	],
	reconnect: [
		{
			kind: "radio",
			name: "reconnectHelped",
			label: "Forget the network and connect again. Is the device online?",
			options: YES_NO,
		},
	],
	"wired-test": [
		{
			kind: "radio",
			name: "wiredWorks",
			label:
				"Connect the device to the router with a cable. Is the device online?",
			options: YES_NO,
		},
	],
	"replace-router": [
		{
			kind: "checkbox",
			name: "confirmReplacement",
			label: "Send me a replacement router",
		},
	],
	"contact-support": [
		{ kind: "text", name: "contactName", label: "Your name" },
		{ kind: "text", name: "contactPhone", label: "Phone number" },
		{
			kind: "select",
			name: "callbackTime",
			label: "Best time to call (optional)",
			options: [
				{ value: "morning", label: "Morning" },
				{ value: "afternoon", label: "Afternoon" },
				{ value: "evening", label: "Evening" },
			],
		},
		{
			kind: "textarea",
			name: "problemNotes",
			label: "Anything else we should know? (optional)",
		},
	],
};
