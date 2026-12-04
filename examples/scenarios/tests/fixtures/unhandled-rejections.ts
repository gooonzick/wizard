// The package compiles without Node types; this is all the tests need.
type RejectionListener = (reason: unknown) => void;
declare const process: {
	listeners: (event: "unhandledRejection") => RejectionListener[];
	removeAllListeners: (event: "unhandledRejection") => void;
	on: (event: "unhandledRejection", listener: RejectionListener) => void;
	off: (event: "unhandledRejection", listener: RejectionListener) => void;
};

/** A task later: Node has reported every rejection nobody handled. */
export const settled = (): Promise<void> =>
	new Promise((resolve) => setTimeout(resolve, 0));

/**
 * Runs `work` and returns the reasons of the promise rejections that nobody
 * handled meanwhile, one entry per rejection, in the order Node reported
 * them. Vitest's own listener, which fails the whole run for one of them, is
 * taken off for that time and put back afterwards.
 */
export async function unhandledRejectionsDuring(
	work: () => Promise<void>,
): Promise<string[]> {
	const others = process.listeners("unhandledRejection");
	const seen: string[] = [];
	const record: RejectionListener = (reason) => {
		seen.push(reason instanceof Error ? reason.message : String(reason));
	};
	process.removeAllListeners("unhandledRejection");
	process.on("unhandledRejection", record);
	try {
		await work();
		await settled();
	} finally {
		process.off("unhandledRejection", record);
		for (const listener of others) {
			process.on("unhandledRejection", listener);
		}
	}
	return seen;
}
