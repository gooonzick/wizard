import type { WizardContext } from "@wizardkit/core";
import { createGates } from "../../../gates";
import { USERNAME_SERVICE_ERROR } from "./rules";
import type {
	RegisteredAccount,
	RegistrationFixture,
	RegistrationOptions,
} from "./types";

/** The backend that knows which usernames exist. */
export interface UsernameService {
	isAvailable: (name: string) => Promise<boolean>;
}

/** The backend that creates the account. */
export interface AccountService {
	register: (account: RegisteredAccount) => void;
}

/** What the registration expects to find in the wizard context. */
export type RegistrationContext = WizardContext & {
	usernames: UsernameService;
	accounts: AccountService;
};

/** The names somebody else has. */
const TAKEN = ["ada", "admin", "root"];

export function createRegistrationFixture(
	options: RegistrationOptions = {},
): RegistrationFixture {
	const fixture: RegistrationFixture = {
		gates: createGates(options.hold),
		checks: [],
		registered: [],
		observe: () => ({
			checks: fixture.checks,
			registered: fixture.registered,
			waiting: fixture.gates.waiting(),
		}),
	};
	return fixture;
}

/**
 * In-memory username service. It answers at once unless the gate of the
 * name is held (`username:<name>`), and it fails for the checks the options
 * name.
 */
export function createUsernameService(
	options: RegistrationOptions,
	fixture: RegistrationFixture,
): UsernameService {
	return {
		async isAvailable(name) {
			fixture.checks.push(name);
			if (options.failChecks?.includes(fixture.checks.length)) {
				throw new Error(USERNAME_SERVICE_ERROR);
			}
			await fixture.gates.pass(`username:${name}`);
			return !TAKEN.includes(name);
		},
	};
}

export function createAccountService(
	fixture: RegistrationFixture,
): AccountService {
	return {
		register(account) {
			fixture.registered.push(account);
		},
	};
}
