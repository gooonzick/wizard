# Example Scenarios: Library Findings

Problems in the WizardKit packages found while writing the scenario catalog (`examples/scenarios`): 24 scenarios, 295 walkthroughs, run headless on `WizardMachine` and through eight runners (the vanilla reference runner, React plain and under StrictMode, Vue, Svelte runes and store, Solid). Each entry says what was done, what happened, what was expected and how to reproduce it. A fix goes into a separate PR with a test in `packages/*/tests`. Nothing under `packages/{core,state,react,vue,svelte,solid}` was changed for this log.

This is one log of 36 findings. Findings 1 to 5 are from stage 1. Findings 6 to 34 were reported by the eight authors of stages 2 to 4 (keys A to H) in separate files, merged here: duplicates folded into one entry, every reproduction run again, the ids renumbered. The table at the end maps the old ids to the new ones. Findings 35 and 36 were added in the closing pass, after an independent review of the log and of the harness: 35 is the second half of what FINDING-3 used to say, and 36 was found by the author of the hand-written React examples. What that pass changed is listed under "Revision of the closing pass", right below.

**How a finding is pinned.** A walkthrough step affected by a finding is written as it should be and carries a `knownIssue` marker. The marker names the finding, where the bug shows and the exact mismatch it causes:

```ts
knownIssue: {
	finding: "FINDING-24: isNavigating turns off while cancel() is still waiting for its handler",
	runners: ["bindings"], // not the machine, not the vanilla reference runner
	observed: { "loading.isNavigating": false },
}
```

The step must then fail in exactly that way: on those assertions, with those observations, and on nothing else. Every other assertion of the step still has to hold, and a step the driver could not perform never counts. The announced values must also be what the wizard settles in: they are read again over a short window before the step counts as failed as announced, so a value the wizard only passes through certifies nothing. Where the marker does not apply, the step must pass. When the bug is fixed the step passes, the run fails and asks for the marker to be removed. Nothing else in the walkthrough needs to change, with the exceptions listed under "Decisions needed".

A bug no walkthrough can show is pinned by a dedicated test: an ordinary `it` whose title starts with `FINDING-<n>:`, which checks its set-up with plain assertions and then hands the one value the bug gets wrong to `expectKnownMismatch("FINDING-<n>: …", { expected, observed, actual })`. That call passes only while the value is **the exact wrong value recorded here**; the expected value fails it with "no longer reproduces" and what to change, and any third value fails it too. (Until the closing pass these tests were declared with `it.fails`, which also passed when the call threw, when the wizard was on the wrong step or when the set-up was broken.) The rules are in `examples/scenarios/README.md`, "Library bugs".

**What "verified" means here.** Every reproduction below was run again on 2026-12-02, from the directory named with it, against the packages built from this branch (`pnpm build`; the library sources are those of commit 3890741). Where an entry says "the output above is what it printed", the output was compared with what the author had pasted and was identical. Two things did not hold up and are corrected in their entries: the stage 1.3 script of FINDING-5, which did not print what its comments promised, and three sentences of stage 1.3 that later authors disproved (FINDING-5 on guards, the observation on the plugin lifecycle under StrictMode, and the observation that the machine alone never reports a throwing resolver). No two authors' reproductions contradict each other. Where two authors read the same behaviour differently (a defect for one, documented behaviour for the other), the entry says so and the question is under "Decisions needed".

## Fixes

The findings are fixed in groups, by root cause (see "Proposed fix order"). Each fix gives its findings a line **Status: fixed** at the top of their entries, which says what changed and where the tests are; the rest of an entry is kept as it was written, as the record of what was found. The decisions the maintainer took for a group are moved from "Decisions needed" to "Decisions taken".

- **Group 1, 2026-12-03: destruction, cancellation and supersession around side effects.** FINDING-34, FINDING-23, FINDING-35, FINDING-22 and FINDING-24, by decisions 13, 7, 6 and 15. One mechanism in `packages/core/src/machine/wizard-machine.ts`: an operation (a navigation, a submit, a cancel) remembers the session it started in and holds the lock as an object of its own; `reset()`, `cancel()`, `restore()` and `destroy()` end the session and drop the lock. The fix made FINDING-3 show on four more steps and in one more test (see its entry), and found FINDING-37.
- **Group 2, 2026-12-03: coherent validation and submission.** FINDING-8, FINDING-6, FINDING-7, FINDING-10, FINDING-25 and FINDING-9, by decisions 4, 10 and 5. Two counters in `packages/core/src/machine/wizard-machine.ts` next to the session of group 1. `validationRun` is the owner of the validation state: every `runValidation()` takes a number and every committed move bumps it, so an answer writes only while its run is the latest (6, 7). `dataRevision` counts the changes of the data: an operation that validates remembers the revision its validator was given (`op.validation`) and is dropped, with the new internal outcome `"outdated"`, at the first step it reaches after the data moved on (8). The same record carries "already reported" per call, in place of the machine-wide flag (10); a superseded validation returns the documented result on every path (25); a validator that throws writes the failed verdict (9). The fix made FINDING-3 show on six more steps (see its entry): a move dropped for its data resolves, and a binding takes that for a move that was made.

- **Group 3, 2026-12-03: speculative promise handling, progress and step statuses.** FINDING-5, FINDING-15, FINDING-16, FINDING-19 and FINDING-32, by decisions 8 and 11 (groups 3 and 7 of the fix order, which share the code). In `packages/core/src/machine/wizard-machine.ts`: the peek at the way forward that `progress.isLastStep` needs (`peekNextStep()`) is kept per step and data object, keeps an eye on a promise it cannot wait for, and reports a failure once for the state it was found in (5); the guard refresh is split into asking (`askGuards()`) and applying (`mergeGuardAnswers()`), so that a completion can ask before `onComplete` and apply in its one state write (15) and `clearHistory()` can ask again (19); `percentage` is 100 on a completed wizard (16); and `validateAll({ updateStatuses: true })` remembers what each of its marks replaced (`errorMarks`) and takes off the marks that no longer hold (32). In `packages/core/src/machine/transitions.ts` the guard combinators are as synchronous as their parts, which settles the observation on combinators. No marker of another finding changed. The fix found FINDING-38.

- **Review follow-up for groups 1 and 2, 2026-12-03: every call into user code is a session boundary.** FINDING-39, which an independent review of those two fixes found: the operation model protected a new session from an old promise, and not from code that resumes right after a synchronous call into user code (an event, a watcher, an updater, the first part of a hook). In `packages/core/src/machine/wizard-machine.ts` every such call is now followed by a look at the session (and, before the commit, at the data revision) before anything is written, announced or asked; the operation carries an explicit `committed`; the loops take a stop predicate; a destroyed machine runs no code of the application at all. In `packages/state/src/manager.ts` the loading references of a session are retired once. Three decisions came with it, and they revise what groups 1 and 2 had decided or documented: a completion is not taken back once its handler has been called (A), `onSubmit` may return a patch of the data (B), and the validation of an operation publishes the verdict it acts on (C, documentation). No marker of another finding changed. The fix found FINDING-40.

- **Group 4, with the re-entrant half of group 6, 2026-12-03: plugin ownership across teardown and start, and the order of data notifications.** FINDING-29, FINDING-36, FINDING-31, FINDING-37, FINDING-30 and FINDING-40, by decisions 18 and 19. Three mechanisms. (1) In `packages/core/src/plugins/plugin-host.ts` a plugin's life on a wizard is `onInit` … `destroy`, and the hosts never let two lives of one plugin object overlap: `destroyAll()` calls every `destroy()` before it returns (a plugin leaves the list as its own `destroy()` is called, which is what lets the plugins that are still there hear of a failure: 31), and a host that registers a plugin object which is still attached to another host takes it over, the other host tearing it down first (the order of a keyed remount in React, where the new wizard is built before the old one is destroyed; 29). Every hook that is not part of a navigation is a notification, called for all plugins synchronously; a failure of one is reported with the step and data it was called on, after the notification has reached every plugin, and dropped once its session is over or the wizard destroyed (37). (2) In `packages/core/src/plugins/persistence.ts` everything the plugin knows about a wizard lives in a session per `onInit`, the adapter calls of one stored record are serialized across plugins, `destroy()` / `flush()` / `clear()` call the adapter before they return, and a plugin that loads a record starts from the snapshot another plugin of the same record still holds back, or waits for a write of it in flight; `WizardPersistenceAdapter.key` (new, optional) says which record an adapter names (36). (3) In `packages/core/src/machine/wizard-machine.ts` a write is committed at once and its data change is queued and delivered in the order of the writes (`deliverDataChanges`), and `updateData()` diffs against the data as it is when the updater returns (30, 40). Two expectations of `paywall-step` changed their order and one showcase its cascade (see the entries of 37 and 30). No marker of another finding changed: the two of FINDING-28 in `onboarding-funnel / resumed-session` now run under React StrictMode as well, and hold there as announced.

- **Group 5, 2026-12-03: navigation outcome and availability.** FINDING-2, FINDING-3, FINDING-21, FINDING-17 and FINDING-18, by decisions 12, 2 (with 20) and 1. (1) In `packages/core/src/machine/wizard-machine.ts` the outcome of an operation is public: the navigation methods and `submit()` resolve `NavigationOutcome` (`"done" | "vetoed" | "superseded" | "outdated"`), and `settled()` in `packages/state/src/actions.ts` resolves `true` for `"done"` only (2, 3). An operation whose move or completion has been announced (`op.announced`) is `"done"` whatever ends the session afterwards, which revises one line of the precedence of FINDING-39.10. (2) `navigateToStep()` records what its commit changes and takes it back when the target's `onEnter` fails, while the operation still owns the session (`rollBackMove()`, 21). (3) `goPrevious()` / `goBack()` refuse a completed wizard, `canGoBack` is `false` there, and the navigation slice says `canGoPrevious: false`, `canGoNext: false` (17). (4) `WizardStateManager` computes the navigation slice latest-wins, and commits the answers that are in a task after the first when one question is still waiting (18). The headless driver of the catalog checks the machine's outcome of every navigation now. The fix found that `url-synced / blocked-navigation` and `blocked-then-onwards` asserted FINDING-21 as it was without being listed; no marker of another finding changed.

- **Review follow-up for groups 3 and 4, 2026-12-03: commit boundaries, re-entrant ownership, record coordination, causal depth.** FINDING-41 to FINDING-50, the ten points an independent review of `9db82e2` and `4ca6ee3` raised; each was reproduced by a library test that failed on `a3a2c54` (FINDING-49 by a GC script against the built packages; its test pins the new identity). (1) In `packages/react` the machine is built without plugins while rendering and `machine.use(...plugins)` runs in a layout effect at the commit (`useCommitPlugins`), so a render React does not commit takes nothing (50); `machine.use()` accepts several plugins. (2) In `packages/core/src/plugins/plugin-host.ts` a take-over reserves its plugins before any teardown (`acquisitions`, the registration made last wins), verifies after the teardowns before it installs, installs nothing on a wizard destroyed meanwhile (43), and each losing host tears its plugins down in its own reverse registration order (44). (3) In `packages/core/src/plugins/persistence.ts` a stored record is reserved before any adapter or `beforeSave` code runs (46), counts the writes scheduled for it so that a late load clears only what nobody has replaced (47), and is kept while a load is out; each session settles its own `ready` (48); a built-in adapter without a storage names no record (`key: null`, 45) and its identity is a string with no per-key state (49). (4) In `packages/core/src/machine/wizard-machine.ts` the cascade limit is a causal depth of 100 applied before a write is committed (42), and the guard refresh throws away answers about data that changed meanwhile and asks again (41). No marker or pin changed; one group-4 test counted the old cap and now counts the chain.

- **Group 6, 2026-12-03: restore and persistence semantics.** FINDING-26, FINDING-28 and FINDING-27, by decisions 14, 21 and 9 (the re-entrant half of the group, 30 and 40, was done with group 4). Three changes. (1) In `packages/core/src/plugins/persistence.ts` a failed load clears the stored record only when the failure is a `WizardRestoreError` (`isCorrupt()`), in `failLoad()` for a `load()` that throws or rejects and in the `catch` of `applyLoaded()`; the built-in adapters already threw one for a value that is not JSON. The revision check of FINDING-47 still applies (26). (2) `WizardPlugin.onRestore(state)` is new: `restore()` dispatches it after its `onStateChange` through `PluginHost.dispatchRestore()`, a notification like `onReset`, to the plugins whose life has begun (`begun`, set by `dispatchInit()`; a plugin that an earlier plugin's `onInit` restored for finds the state in its own `onInit`). `createAnalyticsPlugin` restarts its session on the restored step in `onRestore` and on the step the machine is on in `onReset`; `createLoggingPlugin` logs it; the persistence plugin takes an application's restore for "moved on" (28). (3) `restore()` no longer ends with a fire-and-forget `validate()`: the validation state comes back as serialized, with one `onStateChange` and a round trip; what "FIX 11" protected (a stale `isValid: true`) is held by the operations, which validate before they act, and the lazy load the validation used to start is started by `restore()` itself (27). No marker or pin of another finding changed. One walkthrough was added (`onboarding-funnel / resumed-session-persistence-last`).

- **Group 8, 2026-12-03: examples, types and small validator behaviour.** FINDING-20, FINDING-11, FINDING-33, FINDING-1, FINDING-14, FINDING-12, FINDING-13, FINDING-4 and FINDING-38, by decisions 3, 17, 16 and 22. (1) Docs: the Solid quick start has one primary button, disabled only while navigating and labelled from `wizard.isLastStep` (20; the older `docs/` guides had the same dead end on every last step and are corrected with it); the reference of `createStandardSchemaValidator` documents the default mapping, the joining, `formatMessage` and a `mapIssueToField` that works with Valibot paths (11). (2) Types: `RouterContext`, `LoggerContext` and `ApiContext` in `packages/core/src/types/context.ts` are object type aliases, so they are wizard contexts, with the members the reference now lists and a router whose methods may return a promise (33); the JSDoc of `WizardData` shows a type alias (1). (3) In `packages/core/src/machine/validators.ts` one collector (`ErrorMessages`) keeps every message under a key, joined with `"; "` in the order of the validators or of the issues, without repeating one (12, 13); a `mapIssueToField` that returns `undefined` files the issue under `general` (13, decision 17); `requiredFields` replaces every `{field}` (14). (4) In `packages/core/src/machine/wizard-machine.ts` `snapshot.isEntering` is on while the entry that begins a session (construction, `reset()`, the reset of a `cancel()`) has something to wait for, and the state change that ends the entry says `false`; a flag, not a lock; a `restore()` during the entry drops it, documented (4). `WizardStateManager` mirrors it into the loading slice and every binding exposes it. (5) `validateAll()` counts a step whose `enabled` guard throws or rejects as invalid with `errors._error` and resolves its summary (38). The harness counts `isEntering` among the library's busy flags, and every runner renders it (`data-is-entering`). No marker of another finding changed: none is left in the catalog.

- **Review round 1, 2026-12-03: listeners are observers, a provisional move is no draft, plugins that leave have no say.** FINDING-51 to FINDING-60, the ten points of an independent review of `a3a2c54`, `30d1d50`, `5158e5f` and `a56d281` (reviewers A and B); each was reproduced by a library test that failed on `a56d281`. (1) In `packages/core/src/machine/wizard-machine.ts` **an `events.*` listener is an observer**, the rule decided for A3 and B3: every listener is called through `callObserver()`, a throw is reported through `onError` with the phase of the operation, and the operation goes on to its documented end; an audit of every call site found six more places of the same kind (53, 54, 59). A move or a completion that was announced is `"done"` on every path of `runOperation()` (54). `serialize()` reports the state a rollback would leave while the target of a move is being entered (`provisionalMove`), so a draft never holds a step whose entry may still fail (51). (2) In `packages/core/src/plugins/plugin-host.ts` an initialisation dispatch initialises registrations, not plugin objects (55), and a plugin that left while its `beforeTransition` was pending has no say (56). (3) In `packages/core/src/plugins/persistence.ts` `onInit` installs nothing when the adapter's `key` getter took the plugin away (`lives`, 52), `onRestore` derives `inert` from the restored state (57), and a corrupt-record error is recognised by its name across realms (60). (4) `createAnalyticsPlugin` seeds its session in `onInit` from the wizard it finds (58). One existing text was reversed: `cancel()` resolves when the `onCancel` event fails (it rejected "when a handler throws"; `definition.onCancel` still rejects). No library test, walkthrough, marker or pin changed.

- **Review round 2, 2026-12-03: a refused restore changes nothing, the entry of the first step ends when it is left, persistence on a completed wizard stays inert, reporting never fails.** FINDING-61 to FINDING-69, the points of an independent review of `d6fb1a1` (reviewer C: C1 to C4) and of the whole branch against `main` (reviewer D: D1 to D6); every defect was reproduced by a library test that failed on `d6fb1a1` (D5 is a docs correction, pinned by a test; D6 a simplification). (1) In `packages/core/src/machine/wizard-machine.ts` `restore()` prepares everything it puts in place first (`prepareRestore()`: the checks, the clone of the data, the statuses, history and visited list, the state object), and supersedes and assigns only once nothing can refuse it any more; a refused payload changes nothing (61). `assertRestorableState()` checks the type of every field and describes untrusted values with `describeValue()`; data that cannot be cloned is a `WizardRestoreError` with the clone error as `cause` (62). The status a payload holds for the current step is restored as it is (64). `initializeFirstStep()` runs under an identity (`initialEntry`) that a committed move takes away and a rolled-back move gives back, so an entry the user left announces and reports nothing, eager and lazy, and `isEntering` goes off with the move (63). `notifyStateChange()` and the cancel's late report look at the session before they report (67). `handleError()` and the other places that make an `Error` of a thrown value use `toError()` of `packages/core/src/errors.ts`, which never throws (68). `ProvisionalMove.op`, assigned and never read, is gone (D6). (2) In `packages/core/src/plugins/persistence.ts` `onRestore` of a completed state with `clearOnComplete` drops a held-back save and clears the record, as `onComplete` does (65), and `onInit` starts a session inert on a completed wizard (66). (3) In `packages/state/src/manager.ts` `runRestore()` retires the loading references from the restore's own state change (`restoreEpoch`, as a cancel does with `cancelEpoch`), so a refused restore changes no flag (61); `@wizardkit/state` exports `toError()`, used by the manager and by every binding (68). (4) Docs: the "exactly one `onStateChange`" of a restore is corrected in the API reference, the migration guide and the changeset (69). Two library tests encoded the reversed behaviour of FINDING-63 and were changed (`lazy-steps.test.ts`, "a NON-lazy initial step …"; `entry-readiness.test.ts`, "is a flag, not a lock …"), and one encoded the loading notifications of a refused restore (`packages/state/tests/restore.test.ts`, T3). No walkthrough, marker or pin changed.

- **Review round 3, 2026-12-04: an entry given back is finished, a left entry stays silent, plain data only, reporting never throws, no loading flag outlives a wizard.** FINDING-70 to FINDING-75, the points of an independent review of `4b5352f` (reviewer E: E1 to E4) and of the bindings at run time (reviewer F: F1, F2); every defect was reproduced by a library test that failed on `4b5352f` (F2 is documented behaviour, decided to be kept: a docs clarification, pinned by a test). (1) In `packages/core/src/machine/wizard-machine.ts` the entry of the first step (`initializeFirstStep()`) waits, at each of its waits (the load, the hook, the guard refresh), for a move that took it away and can still be taken back (`entryGivenBack()`: a waiter on the `ProvisionalMove`, released when the move is kept, taken back, dropped by a `reset()` / `restore()`, or the wizard destroyed); when the move is taken back the entry goes on from where it was, as if it had settled in place, so `onStepEnter` (or the report of its failure) and the state change with `isEntering: false` come right after the rollback (70). The guard refresh of the entry runs under the entry's identity, so a left entry emits no state change on the step the wizard moved to and reports no guard failure there; the FINDING-41 rule (answers about outdated data are thrown away) is untouched (71). `assertRestorableState()` takes `data` only when its prototype is `null` or an `Object.prototype` of any realm, and its record check never throws (72). (2) In `packages/core/src/errors.ts` `toError()` makes its `instanceof` check inside its guard, and `isInstanceOf()` (internal) answers `false` where `instanceof` throws; the machine, the message of `WizardStepLoadError` and the persistence plugin's `isCorrupt()` use them. In `packages/state` `toError()` and `isNavigationRefusal()` do the same (73). (3) `WizardStateManager.destroy()` retires every loading reference, makes the loading slice all-idle and tells the subscribers it still has once, after the machine's synchronous teardown and before they are dropped; the Vue binding destroys the manager before it stops mirroring the slice (74). (4) Docs: "When the wizard is ready" and the teardown paragraph of `defining-wizards.md` (both copies), the restore contract in the API reference (both copies), the error rule (both copies), the StrictMode note of the analytics plugin (both copies, 75), the migration guide and `.changeset/entry-rollback-and-idle-teardown.md`. One library test encoded the old notifications of a destroy and was changed: `packages/state/tests/session-boundaries.test.ts`, "destroy() from onStepLeave during goNext() …" (at most two notifications now: `isNavigating` on, and the all-idle snapshot of the destroy). No walkthrough, marker or pin changed.

- **Review round 4, 2026-12-04: one gate for every wait of the first step's entry, plain data by its prototype, an unreadable message.** FINDING-76 to FINDING-81, the points of an independent review of `103cb74` (reviewer G: G1 to G6); each was reproduced by a library test that failed on `103cb74` (G3 was traced; its test makes it observable through garbage collection). (1) In `packages/core/src/machine/wizard-machine.ts` the entry of the first step is restructured instead of patched again: its steps are a generator (`firstStepEntry()`) that yields what it waits for (the load of a lazy first step, each part of its `onEnter`, the guard refresh), and `initializeFirstStep()` is its only continuation. After every wait the driver passes one gate (`entryTurn()`: the session, the wizard alive, the entry's identity `initialEntry`, and a provisional move that took it away) and hands the outcome back in the same synchronous run in which the entry goes on to call user code or announce anything, so no continuation can resume on a state it does not belong to (76), and the boundary between the parts of a composed `onEnter` is a wait like the others (77). `supersedeOperations()` releases a waiting entry, so a pending cancel lets go of it (78); `entryGivenBack()`, `entryMayComeBack()`, `dropProvisionalMove()`, the `abandoned` / `left` pair of predicates, the second `isStale` of the hook and the explicit release in `destroy()` are gone. `assertRestorableState()` tells plain `data` by its prototype alone (no `Object.prototype.toString`), and accepts another realm's prototype only when its own `constructor` is that realm's intrinsic `Object` (its own `prototype` is the prototype, and its source is native code named `Object`) (79, 80). (2) In `packages/core/src/errors.ts` `messageOf()` (internal) reads the message of a thrown value without letting it throw; `WizardStepLoadError`, the `_error` of `validateAll()`, the warnings of the persistence plugin and the logging plugin's `onError` use it (81). (3) Docs: "A move that is taken back gives the entry back" (both copies of `defining-wizards.md`), the restore contract and the error rule of the API reference (both copies), the JSDoc of `restore()`, the migration guide and `.changeset/entry-gate-and-plain-data.md`. No existing library test changed; no walkthrough, marker or pin changed.

- **Review round 5, 2026-12-04: every resumption of an entry through its gate, the replay included; a restore payload read once, its copy checked.** FINDING-82 to FINDING-85, the points H1 to H4 of an independent review of `dbfb957` (reviewer H), and H5, a test of FINDING-78 that depended on garbage collection; each of H1 to H4 was reproduced by a library test that failed on `dbfb957`. (1) In `packages/core/src/machine/wizard-machine.ts` the entry of the first step no longer calls the user code it waits for itself: every `yield` of the generator hands the driver a function that starts the wait (the load of a lazy first step, each part of `onEnter`, the guard refresh), and the driver (`driveEntry()`, which replaces the loop of `initializeFirstStep()`) calls it under one `try`; an outcome, a rejection or a synchronous throw reaches the entry only through the gate (82). A bare `yield` passes the gate after user code the entry calls itself (`onStepEnter`, the report of its failure, the state change that ends a failed entry), so no path of the entry notifies, reports or calls user code without it; `isEntering` ends in the generator's `finally`. The replay of an entry that a failed load skipped runs on the same driver, with the same waits (`enterHookWaits()`) and announcement (`announceEntry()`), and a gate of its own (session, live wizard, still on the initial step); `runInitialEntryReplay()` is gone, and the replay is published with a promise that settles when it ends, before `onEnter` is called (83). (2) `restore()` reads the payload once (`readRestorePayload()`, which replaces `assertRestorableState()`): each field of the envelope is read once, lists and records are copied once, and the checks and the installation use those copies (84); the cloned `data` must have this realm's `Object.prototype`, which a `Map` or a `Date` under a swapped prototype does not (85). `isRecord()` and `isPlainObject()` are module functions. (3) H5: the test of FINDING-78 counts the live instances of an error class of its own with `v8.queryObjects()` instead of calling `gc()` and reading a `WeakRef`; it fails without the release in `supersedeOperations()`. (4) Docs: "Initial lazy step" (both copies of `defining-wizards.md`), the restore contract of the API reference (both copies), the JSDoc of `restore()`, the migration guide and `.changeset/entry-gate-and-plain-data.md`. No existing library test changed except the FINDING-78 test that H5 replaced; no walkthrough, marker or pin changed.

- **Review round 6, 2026-12-04: the last pass, over `2269020` alone.** FINDING-86 to FINDING-88. The fixes of round 5 had not been reviewed; this pass read that commit only, ran what it suspected, and fixed what was High or Medium. Two of its three findings were introduced by round 5 itself. (1) The check of the copy that `restore()` installs (FINDING-85) compared its prototype with this realm's `Object.prototype`: where `structuredClone` answers from another realm (a test runner that runs the code in a vm context with the function of the process: Vitest's vm pools, and Jest's node environment is built the same way) every copy failed it, so no restore worked and the persistence plugin cleared every draft as corrupt. `prepareRestore()` now checks the copy with `isPlainObject()`, the realm-aware check of the payload's own `data` (86). (2) The replay published its own promise before `onEnter` was called (FINDING-83), so a hook that awaited a `validate()` it had just started waited for itself, and the operation that replayed the entry never ended. `replayInitialEntry()` publishes a settled placeholder while the call that enters the hook is on the stack, as it did up to `dbfb957` and as it does on `main`: FINDING-83 is reversed (87). (3) What is left of that is older than this branch and needs a decision: a replayed `onEnter` that awaits an operation which does wait for the replay (a `goNext()`, or anything started after the hook's first `await`) hangs, on `main` as well. Not fixed; "Initial lazy step" (both copies of `defining-wizards.md`) now says that the hook must not await such an operation, and the question is decision 23 (88). Docs: that paragraph and `.changeset/entry-gate-and-plain-data.md` (the sentence about FINDING-83 is gone). One assertion of a round 5 test went (the copy of a foreign record has "this realm's" prototype: not so in a vm pool), and the test of FINDING-83 is replaced by the one of FINDING-87; no walkthrough, marker or pin changed. Noted, not changed: the FINDING-78 test (`v8.queryObjects()`) passes in the default pool only, which is the one this repository uses.

- **FINDING-88, 2026-12-04: no operation waits for the replayed entry (decision 23, (a)).** In `packages/core/src/machine/wizard-machine.ts` the replay of a first step's entry that a failed load skipped is no longer published for other operations to wait for: `initialEntryReplay` and `inFlightInitialEntryReplay()` are gone, with the three places that waited (`prepareSteps()`, `loadPreparedSteps()`, and `navigateToStep()` before `onLeave`) and the placeholder of FINDING-87. `replayInitialEntry()` returns the promise that the operation which starts the replay waits for, and runs the replay under the identity of the first step's entry (`initialEntry`) through its gate (`entryTurn()`), in place of a gate of its own (session, live wizard, on the initial step). A hook that awaits an operation it starts can no longer wait for itself, and the replay ends with a move that leaves the step, also when the user comes back before the hook settles. The change takes out more of the machine than it adds. Docs: "Initial lazy step" (both copies of `defining-wizards.md`), a section of the migration guide, `.changeset/entry-gate-and-plain-data.md`. Tests: the block "operations started during the initial-entry replay run next to it" in `packages/core/tests/lazy-steps.test.ts` (three tests that asserted the waiting now assert the opposite, and four are new: one of them replaces the test of a `goNext()` inside the hook). No walkthrough, marker or pin changed. This change has not been reviewed by anyone but its author.

- **Review of the fix of FINDING-88, 2026-12-04.** An independent reviewer read `512723a` alone and ran what it suspected, with the machine altered on purpose to see which wrong behaviours the tests catch. No hang, double entry, announcement on the wrong step or leaked lock. One defect, FINDING-89: the validation that replays the entry took its run number when it began, so a validation that ran during the replayed hook counted as newer, and the verdict of the one whose validator ran last, after the hook, was thrown away. `runValidation()` now gives a run that waited a new number when it calls its validator. Corrected with it: the docs said without condition that the hook may await an operation it starts ("Initial lazy step" in both copies of `defining-wizards.md`, the migration guide, the changeset): a navigation from the hook is refused as busy when a navigation started the replay, which they now say, with the rule about the verdict and the failure of a hook after its step was left, which is not reported; and `.agents/skills/wizard-library/references/architecture_and_changes.md` still described the wait that was removed. Two gaps in the tests that the altered machines showed are closed: the replay next to an original entry that still asks the guards (the shared identity), and a move away that is kept. Not covered by a test of their own: `submit()`, `destroy()` and `cancel()` during the replay and `canSubmit()` as its starter, which the reviewer ran and found correct.

- **The maintainer's review of the decisions, 2026-12-04.** The behaviour decisions of this log were put to the maintainer in three groups: the eleven that agents had taken on their own during the fixes and the review rounds, the eighteen that had been taken on the reviewer's recommendation without a question each (items 1 to 21 without 2, 4 and 9), and the restructurings the simplification review had proposed. Kept as they are: listeners are observers; the completion boundary (decision A); the refusing operation owns the verdict it acts on (decision C); a move is `"done"` once it has been announced; a stored draft that `restore()` refuses is cleared; the three rules of the first step's entry; the final loading notification of `destroy()`; StrictMode as documented (FINDING-75); the notifications of a restore onto an unloaded lazy step (FINDING-69); and all eighteen. Changed, by two new decisions: **24**, a patch of `onSubmit` is explicit (`patchData()`), which revises decision B; **25**, `restore()` installs a copy of the data and checks the copy, which replaces the checks of the payload's prototype (FINDING-72, FINDING-79) and keeps what FINDING-85 and FINDING-86 are about. The restructuring of the operations' re-checks (one checkpoint in place of about 28 blocks) is left for after the release.

## Revision of the closing pass

An independent reviewer audited this log and the harness on 2026-12-02. Their conclusions were checked against the code and the reproductions before anything was changed; where a re-run added to an entry or disagreed with it, the entry says so in a paragraph that starts with "**Revised.**".

- **FINDING-3 is split.** It keeps the binding's wrong `true` after a superseded move. The lock that stays with the abandoned operation is **FINDING-35**, a defect of the core with its own fix. All 19 markers named the result and stay with FINDING-3; the assertions of the lock were unmarked and are now named for FINDING-35.
- **FINDING-34 is wider than it said.** No race is needed: `await machine.destroy(); await machine.submit()` completes a one-step wizard and calls `onSubmit` and `onComplete`. After `destroy()` every method of the machine goes on working; only the plugins are gone. Pinned on the machine and through actions that a React component kept.
- **FINDING-36 is new**: a wizard that replaces another in the same task starts without the draft its predecessor still had pending, and overwrites it.
- **Reclassified as contract gaps** that need a decision before they can be called defects: 4, 9, 12, 13 and 32. What their entries call "expected" is the choice of the scenario's author, not something the documentation promises. The evidence stays; the judgement is under "Decisions needed", and their markers encode option (a) of the decision named there.
- **Raised to Medium**: 16 (the JSDoc of `WizardProgress` and the API reference promise 100% on completion; the third text the review counted is a comment in the source) and 20 (the documented Solid quick-start UI cannot finish an async ending).
- **Corrected**: 5 (the trigger), 8 (which data reaches `onComplete`), 10 (the flag is cleared by overlapping calls as well as set), 21 (what a rollback cannot undo), 27 (the validation is deliberate; the defect is the contract), 28 (two orders, two events, four acceptance tests). The entries of 28 and 31 had lost their output, their effect on the catalog and their suggested fix in the merge: both reproductions were run again and the entries are complete.
- **New sections**: the reviewer's recommendation under each decision and six decisions that were missing; "Proposed fix order"; a complete index of what is asserted as it is, per finding; "API friction".
- **Every `it.fails` is gone.** The 11 of them are ordinary tests with `expectKnownMismatch`, and eight pins were added: the guard half of 5, five for 34 (three on the machine and two in React; two of the five were plain tests of today's behaviour before) and two for 36. 19 pins for 10 findings.

## Triage

One row per finding, most severe first. **Severity** is what a user of the library suffers: *High* for data that is lost, submitted twice or submitted when it should not be, for a wizard that ends up in a state its application is told it is not in, and for unhandled rejections; *Medium* for a wrong state that is shown or returned without anybody being told; *Low* for cosmetic, documentation and type issues. **Affected**: "all" means `WizardMachine` and with it every binding. **Confidence**: "verified" means I ran the reproduction myself and the walkthroughs or tests named in the last column fail as announced on every run; anything narrower is said.

| # | Package(s) | Kind | Affected | Severity and user impact | Confidence | Pinned by |
|---|---|---|---|---|---|---|
| 34 (fixed) | core, bindings | Defect | all | **High.** `destroy()` stops nothing but the plugins. A wizard that is unmounted while it validates goes on to run `onSubmit` and `onComplete`: the order is placed after the user left the page. An action that outlives its component (a ref, a toast) still submits. | verified on the machine, through the actions of `@wizardkit/state`, and in React plain and StrictMode; Vue, Svelte and Solid destroy the same way and were not tried | **Fixed.** Tests: `packages/core/tests/destroy-terminal.test.ts`, `packages/state/tests/destroyed-actions.test.ts`, `tests/destroyed.test.*` in the four bindings. The five pins are plain assertions now |
| 23 (fixed) | core | Defect | all | **High.** A wizard that is being cancelled still submits: `onComplete` runs for a user who cancelled. A second click on Cancel sends the cleanup request twice. | verified | **Fixed.** Tests: `packages/core/tests/cancel-lock.test.ts`. The two markers are gone; `reset-while-cancelling` is rewritten for decision 7 |
| 8 (fixed) | core | Defect or docs (decision 4) | all | **High.** What is typed while Next or Finish is working is committed and reaches `onSubmit` and `onComplete` without ever having been validated. | verified; whether it is a defect is a decision | **Fixed.** Tests: `packages/core/tests/data-changed-operations.test.ts`, `packages/state/tests/validation-coherence.test.ts`. Six walkthroughs state the drop (`dropped: true`, with the marker of FINDING-3 for the runners) |
| 36 (fixed) | core (persistence plugin), bindings | Defect | any binding on a remount in one task (a new `key`, a route change); bare machines built back to back | **High.** What was typed inside the debounce window (300 ms by default) is not in the wizard that replaces the first one, and that wizard's first save overwrites it in the storage. | verified on bare machines and in React plain and StrictMode; with the fix, tried in Vue, Svelte (both APIs) and Solid as well | **Fixed.** Tests: `packages/core/tests/persistence-remount.test.ts`, `packages/state/tests/plugin-remount.test.ts`, `tests/plugin-remount.test.*` in the four bindings. The two pins are plain tests; the showcase has two tests for "Restart" inside the debounce window |
| 29 (fixed) | core, react | Defect | React under StrictMode; any binding on a synchronous remount with shared plugin objects | **High.** The persistence plugin silently stops saving and the draft is lost on reload; the analytics plugin reports a drop-off for a wizard that is open. | verified on bare machines and in the React runner; with the fix, the keyed-remount route with shared plugin objects was tried in every binding (React builds the new wizard before it destroys the old one; Vue, Svelte and Solid the other way round) | **Fixed.** Tests: `packages/core/tests/plugin-lifecycle.test.ts`, `packages/state/tests/plugin-remount.test.ts`, `tests/plugin-remount.test.*` in the four bindings. The marker is gone (`resumed-session` runs to its end under StrictMode); the two pins are plain tests |
| 21 (fixed) | core, state, bindings | Defect or docs (decisions 2 and 20) | all | **High.** A move that fails in the `onEnter` of its target is reported as not made, and the wizard has moved: the user can finish from a half-entered step, and `onLeave` runs for a step that never finished entering. | verified | **Fixed.** Tests: `packages/core/tests/enter-rollback.test.ts`, `packages/state/tests/navigation-outcome.test.ts`. The two markers are gone; `url-synced / blocked-navigation` and `blocked-then-onwards`, which asserted the bug unmarked, are rewritten, and the showcase workaround is removed |
| 5 (fixed) | core | Defect | all | **High.** An `async` resolver or guard that rejects is an unhandled rejection whenever the snapshot is read after a change: a Node process exits, an error tracker fills up. Everything built with `andGuards` / `orGuards` / `notGuard` is affected. | verified, resolver and guard, with the trigger corrected | **Fixed.** Tests: `packages/core/tests/speculative-evaluation.test.ts`, `packages/core/tests/transitions.test.ts` (the combinators), `packages/state/tests/speculative-evaluation.test.ts`. The two pins are plain assertions (no unhandled rejection, and the exact list of reports) |
| 35 (fixed) | core | Defect (decision 6) | all | **High.** After a reset, a cancel or a restore superseded a navigation, the wizard refuses every move as "busy" with no flag on and nothing in `onError`, until the abandoned call returns, and for good if it never does. | verified | **Fixed.** Tests: `packages/core/tests/superseded-operations.test.ts`. The five steps and the dedicated test assert a free machine now |
| 39 (fixed) | core, state | Defect | all | **High.** A callback of the application that resets, cancels or destroys the wizard while the wizard is calling it is half obeyed: the move it interrupted still arrives on the next step (on a destroyed wizard, or into the history of the session after it), `onComplete` fires with the data of the reset wizard, the validators of `validateAll()` go on after `destroy()`, a `cancel()` returned from its own handler never ends, and a move the first listener of a reset starts shows no loading flag. | verified by the reviewer and again by the script in the entry, all ten sub-items (one of the two forms of sub-item 9 did not reproduce) | **Fixed.** Tests: `packages/core/tests/session-boundaries.test.ts`, `completion-boundary.test.ts`, `onsubmit-patch.test.ts`, `validation-coherence.test.ts`; `packages/state/tests/loading-ownership.test.ts`, `session-boundaries.test.ts`. Never had a marker: found by review, not by a scenario |
| 17 (fixed) | core, bindings | Defect (decision 1) | all | **High.** Back on a finished wizard walks it backwards, runs the hooks of its steps again (a draft is saved, the URL changes) and leaves the user on a step whose Next can never work. | verified (six independent reports) | **Fixed.** Tests: `packages/core/tests/completed-wizard.test.ts`, `packages/state/tests/navigation-outcome.test.ts`. The seven markers are gone; the seven steps assert the banner and the slice |
| 3 (fixed) | state, bindings | Defect (decision 12) | bindings | **Medium.** After a reset or a cancel during Next or Finish, and since the fix of FINDING-8 after a change of the data during it, the application is told `true` for a move that was dropped: `if (await submit())` takes an abandoned submit for a completed one. | verified | **Fixed.** Tests: `packages/core/tests/navigation-outcome.test.ts`, `packages/state/tests/navigation-outcome.test.ts`. The 29 markers are gone and the pin is a plain assertion |
| 2 (fixed) | state, bindings | Defect or docs (decision 12) | bindings | **Medium.** `if (await goNext())` takes a vetoed move for a move that was made. | verified | **Fixed.** Tests: `packages/core/tests/navigation-outcome.test.ts`, `packages/state/tests/navigation-outcome.test.ts`. The 12 markers are gone |
| 22 (fixed) | core | Defect (decision 15) | all | **Medium.** An error of the session before a reset (a 401) is shown in the new session and reported to plugins against the new session's step and data. | verified | **Fixed.** Tests: `packages/core/tests/superseded-operations.test.ts`. The markers of `flight-check-in / expired-session-hooks` are gone; its four steps carry the marker of FINDING-3 now |
| 7 (fixed) | core | Defect | all | **Medium.** The errors of the step the user left are shown on the step they are on, or a late "valid" wipes the errors and the "error" mark of the current step. | verified (three independent reports) | **Fixed.** Tests: `packages/core/tests/validation-coherence.test.ts`, `packages/state/tests/validation-coherence.test.ts`. The four markers are gone |
| 6 (fixed) | core | Defect | all | **Medium.** A field shows "taken" for a name it no longer holds, or a late "valid" for another name clears the error of a name that is taken. | verified | **Fixed.** Tests: `packages/core/tests/validation-coherence.test.ts`, `packages/state/tests/validation-coherence.test.ts`. The four markers are gone |
| 9 (fixed) | core | Contract gap (decision 5) | all | **Medium.** After a check that failed with an exception the validation slice still says "valid": `await validate(); if (isValid) …` takes a failed check for a passed one. | verified; the expected state is the author's choice | **Fixed.** Tests: `packages/core/tests/validation-coherence.test.ts`, `packages/state/tests/validation-coherence.test.ts`. The four markers are gone; `flight-check-in / lookup-timeout`, its dedicated test and `fifty-steps / skip-lifecycle-jump` are rewritten |
| 30 (fixed) | core | Defect (decision 19) | all | **Medium.** A plugin or a field watcher that keeps what it was last told ends up with data the wizard never settled in (a total of 2100 while the data holds 2160). | verified | **Fixed.** Tests: `packages/core/tests/data-change-order.test.ts`, `packages/state/tests/plugin-remount.test.ts`. The two markers are gone; the two pins are three plain tests |
| 28 (fixed) | core | Defect (decision 21) | all | **Medium.** After a resumed session the analytics report is on the wrong step and books the time to the wrong step, in either order of the two plugins. | verified, both orders | **Fixed.** Tests: `packages/core/tests/restore-plugins.test.ts` (the four acceptance tests: both orders, after the reload and after the reset; an asynchronous load in both orders; the hook). The two markers of `onboarding-funnel / resumed-session` are gone, and `resumed-session-persistence-last` runs the other order |
| 18 (fixed) | state, bindings | Defect | bindings, not the machine | **Medium.** A Back button that is enabled on the first step and a step list with a closed step, for as long as a slow resolver of another step takes. | verified, by the script and in all six binding runners | **Fixed.** Tests: `packages/state/tests/navigation-slice.test.ts`. The marker is gone; `eligibility-screener / left-the-step-while-rules-load` asserts `canGoPrevious` now |
| 27 (fixed) | core, docs | Defect or docs (decision 9) | all | **Medium.** After a reload the user is shown "required" errors on a step they have only just arrived on; `serialize()` → `restore()` → `serialize()` is not a round trip. The validation is deliberate code; the API reference and the recipe promise the opposite. | verified | **Fixed.** Tests: `packages/core/tests/restore-state.test.ts`, `packages/state/tests/restore.test.ts`, and a test per binding. The marker of `job-application / reload-mid-flow` and the pin in `scenarios/tests/server-draft.test.ts` are gone; the showcase workaround is removed |
| 26 (fixed) | core | Defect or docs (decision 14) | all | **Medium.** A draft whose write was cut off fails on every page load until the first save of the new wizard overwrites it. | verified | **Fixed.** Tests: `packages/core/tests/persistence-load-failures.test.ts`. The marker of `job-application / corrupt-draft` and the pin in `scenarios/tests/job-application.test.ts` are gone; the showcase workaround is removed |
| 24 (fixed) | state, bindings | Defect | bindings, not the machine | **Medium.** The UI looks idle while a cancel is still waiting for its handler. | verified, by the script and in all six binding runners | **Fixed.** Tests: `packages/state/tests/cancel-loading.test.ts`. The marker of `workspace-onboarding / busy-while-cancelling` is gone |
| 4 (fixed) | core, state, bindings | Contract gap (decision 16) | all | **Medium.** No spinner can be shown while the first step is entered, and a "loading" state built on `onStepEnter` never ends after a restored draft. Nothing documents what "ready" is. | verified | **Fixed.** Tests: `packages/core/tests/entry-readiness.test.ts`, `packages/state/tests/entry-readiness.test.ts`, `tests/entry-readiness.test.*` in the four bindings. The probes `gated-entry` and `lazy-entry`, `entry-fails-after-reset` and `server-draft / draft-arrives-late` assert `isEntering`; the harness counts it among the library's busy flags |
| 10 (fixed) | core | Defect | all | **Medium.** A refused move is missing from `onError` when another validation threw meanwhile, and one thrown validator can be reported twice: an application that counts refusals there miscounts. | verified, both directions | **Fixed.** Tests: `packages/core/tests/validation-coherence.test.ts`, both directions. The two markers are gone |
| 15 (fixed) | core | Defect | all | **Medium.** A finished survey shows 91% and "pristine" steps that its last answer closed. | verified | **Fixed.** Tests: `packages/core/tests/completion-progress.test.ts`. The two markers are gone; both steps also assert the binding's `availableSteps` now |
| 16 (fixed) | core, docs | Defect or docs (decision 8) | all | **Medium** (raised from Low). A progress bar below 100% on a finished wizard, whenever a step was jumped over, left by Back or `goTo`, or never reached. The JSDoc of `WizardProgress` and the API reference promise 100 without a condition (a third text, in the source, says the same). | verified (three independent reports) | **Fixed.** Tests: `packages/core/tests/completion-progress.test.ts`. The six markers are gone; the six steps keep their `statuses`, which state the counts |
| 20 (fixed) | docs | Docs | whoever copied the Solid quick start | **Medium** (raised from Low). The documented buttons leave no way to finish a wizard whose end is found asynchronously: the quick start of a binding ships a dead end. | verified | **Fixed** in the docs (both copies of the Solid guide, the Solid README, and the dead-end Next buttons of the older `docs/` guides). Nothing can pin a docs example |
| 32 (fixed) | core | Contract gap (decision 11) | all | **Medium.** A review page shows red steps under a summary that says everything is valid. The documentation says nothing about a second call. | verified; the expected status is the author's choice | **Fixed.** Tests: `packages/core/tests/validate-all-marks.test.ts`. The marker is gone; `product-configurator / trade-in-joins-the-review` is rewritten, and `skip-logic-survey / validate-all`, `fifty-steps / validate-all`, `validate-all-failed-chunk` and `review-and-edit / edit-breaks-an-earlier-section` assert the marks coming off |
| 12 (fixed) | core | Contract gap (decision 3) | all | **Medium.** Of two form-level errors the user is shown one, and learns of the other after fixing the first. No text says what two errors under one key become. | verified; the expected message is the author's choice | **Fixed.** Tests: `packages/core/tests/validators.test.ts`. The marker of `feedback-form / two-form-level-errors` is gone |
| 13 (fixed) | core | Contract gap (decisions 3 and 17) | all | **Medium.** Of two broken rules of one field the user is shown the last; issues of a nested object collapse into one key. | verified; the expected message is the author's choice | **Fixed.** Tests: `packages/core/tests/validators.test.ts`. The markers of `schema-registration / *-schema-messages` are gone; the plain tests in `scenarios/tests/schema-registration.test.ts` assert the joined messages and `general` |
| 25 (fixed) | core, docs | Defect or docs (decision 10) | machine only | **Medium.** `if ((await machine.validate()).valid)` goes on with a wizard that was reset meanwhile, against the guide. | verified | **Fixed.** Tests: `packages/core/tests/validation-coherence.test.ts`. The pin is three plain tests (reset, cancel, restore) |
| 38 (fixed) | core, bindings | Contract gap (decision 22) | all | **Medium.** `validateAll()` rejects when one `enabled` guard throws or rejects, where a validator that throws is counted as an invalid step: a review page that calls it without a `catch` gets an unhandled rejection and no summary, and nothing reaches `onError`. No text says what a failing guard does to it. | verified by the script in the entry; found by the fix of group 3, not fixed there | **Fixed.** Tests: `packages/core/tests/validate-all.test.ts`, `packages/core/tests/speculative-evaluation.test.ts`, `packages/state/tests/entry-readiness.test.ts`. Never had a marker |
| 40 (fixed) | core | Defect | all | **Medium.** A field that an `updateData` updater writes itself is committed, announced, and then overwritten by what the updater returns, without a notification: the data holds one value and every listener and watcher was last told another. | verified by the script in the entry; found by the review follow-up for groups 1 and 2 | **Fixed** with FINDING-30. Tests: `packages/core/tests/data-change-order.test.ts`. Never had a marker |
| 19 (fixed) | core | Defect | machine only (no binding exposes `clearHistory()`) | **Low.** After `clearHistory()` the progress counts steps that a guard has closed, until the next navigation. | verified (two independent reports) | **Fixed.** Tests: `packages/core/tests/clear-history.test.ts`. The two pins are plain tests, each with a second one for the guards being asked again |
| 11 (fixed) | docs | Docs | Valibot users | **Low.** The documented `mapIssueToField` puts every issue under `"[object Object]"`; `formatMessage` is documented nowhere. | verified | **Fixed** in the API reference (both copies) and the JSDoc; the documented mapping is tested in `packages/core/tests/validators.test.ts` |
| 31 (fixed) | core | Defect or docs | all | **Low.** An error tracker registered as a plugin never learns that a teardown failed. | verified | **Fixed.** Tests: `packages/core/tests/plugin-lifecycle.test.ts`. The pin is two plain tests |
| 33 (fixed) | core, docs | Types and docs | TypeScript users | **Low.** `RouterContext`, `LoggerContext` and `ApiContext` do not compile as a wizard context, and the reference lists other members than the source. | verified with `tsc` | **Fixed.** Tests: `packages/core/tests/types.test.ts` |
| 14 (fixed) | core | Defect | all | **Low.** A second `{field}` in a message template is shown as it stands. | verified | **Fixed.** Tests: `packages/core/tests/validators.test.ts` |
| 1 (fixed) | core | Docs | TypeScript users | **Low.** The JSDoc of `WizardData` shows an `interface` as wizard data; it does not compile. | verified with `tsc` | **Fixed.** Tests: `packages/core/tests/types.test.ts` |
| 37 (fixed) | core | Defect | all | **Low.** A plugin hook nobody awaits (`onInit`, `onDataChange`, `onReset`, `onComplete`) that fails after a reset is reported with the step and the data of the session after it, and after `destroy()` it still reaches `onError`. | verified by the script in the entry; found by the fix of group 1 | **Fixed.** Tests: `packages/core/tests/plugin-lifecycle.test.ts`. Never had a marker; two steps of `paywall-step` state the new order of a hook that throws |
| 50 (fixed) | react | Defect | React: a transition to a component that suspends, a discarded or throwing render, React 18 StrictMode's first render | **High.** A render React never commits takes the plugin objects from the wizard on screen: its edits reach no persistence or analytics plugin, silently. | verified in React plain and StrictMode, `useWizard` and `WizardProvider`; found by the review of group 4 | **Fixed.** Tests: `packages/react/tests/plugin-commit.test.tsx` |
| 45 (fixed) | core (storage adapters, persistence plugin) | Defect | a server without Web Storage, one adapter object for the process | **High.** One request's unsaved draft is the starting state of the next request's wizard. | verified; found by the review of group 4 | **Fixed.** Tests: `packages/core/tests/persistence-records.test.ts` |
| 46 (fixed) | core (persistence plugin) | Defect | an adapter or `beforeSave` that calls the plugin back | **High.** A draft the application cleared is written back by the save it was cleared from. | verified; found by the review of group 4 | **Fixed.** Tests: `packages/core/tests/persistence-records.test.ts` |
| 47 (fixed) | core (persistence plugin) | Defect | two wizards over one record, an asynchronous load | **High.** A late load that finds an expired, foreign, malformed or completed record clears the newer draft another wizard holds. | verified for all four kinds; found by the review of group 4 | **Fixed.** Tests: `packages/core/tests/persistence-records.test.ts` |
| 43 (fixed) | core (plugin host) | Defect | a plugin registered elsewhere from inside its own `destroy()` during a take-over | **High.** Two wizards dispatch into one plugin object; a plugin is initialised twice or torn down in its new life. | verified; found by the review of group 4 | **Fixed.** Tests: `packages/core/tests/plugin-takeover.test.ts` |
| 41 (fixed) | core | Defect | wizards with asynchronous function guards | **Medium.** `clearHistory()` (and the refresh after a navigation) writes a guard answer about data that changed while the guard was deciding. | verified; found by the review of group 3 | **Fixed.** Tests: `packages/core/tests/clear-history.test.ts` |
| 42 (fixed) | core | Defect | all | **Medium.** The cascade cap counted sibling writes and left the write that crossed it unannounced; an `onStateChange` that writes on every call overflowed the stack. | verified; found by the review of group 4 | **Fixed.** Tests: `packages/core/tests/data-change-order.test.ts` |
| 44 (fixed) | core (plugin host) | Defect | a take-over of several plugins in another order | **Medium.** The old wizard tore its plugins down in the new wizard's order, not in the reverse of its own. | verified; found by the review of group 4 | **Fixed.** Tests: `packages/core/tests/plugin-takeover.test.ts` |
| 48 (fixed) | core (persistence plugin) | Defect | a restore callback that builds the next wizard from the same plugin | **Medium.** `plugin.ready` of the next life reports the outcome of the last one. | verified; found by the review of group 4 | **Fixed.** Tests: `packages/core/tests/persistence-records.test.ts` |
| 49 (fixed) | core (storage adapters) | Defect | many distinct keys over one storage | **Low.** An identity object per key is kept for ever. | verified with a GC script; found by the review of group 4 | **Fixed.** Tests: `packages/core/tests/persistence-records.test.ts` (the new identity) |
| 51 (fixed) | core (machine, persistence plugin) | Defect | all with the persistence plugin, or an application that saves `serialize()` | **High.** A move whose target fails in `onEnter` is saved as the draft; a reload puts the user on that step and its `onEnter` never runs. | verified; found by review round 1 | **Fixed.** Tests: `packages/core/tests/persistence-review.test.ts` |
| 52 (fixed) | core (persistence plugin) | Defect | an adapter whose `key` getter registers or removes the plugin | **High.** The data of the wizard whose initialisation was interrupted is saved as the draft of the wizard that owns the plugin. | verified; found by review round 1 | **Fixed.** Tests: `packages/core/tests/persistence-review.test.ts` |
| 57 (fixed) | core (persistence plugin) | Defect | `clearOnComplete` (the default) and a `restore()` after completion | **High.** Every edit after restoring an unfinished draft on a completed wizard is lost, silently. | verified; found by review round 1 | **Fixed.** Tests: `packages/core/tests/persistence-review.test.ts` |
| 61 (fixed) | core, state, bindings | Defect | a `restore()` refused while a navigation, a submit, a cancel or the entry of the first step is pending | **High.** A refused restore abandons the operation in flight (it resolves `"superseded"`) and leaves a history that ends on a step the wizard is not on; a binding turns its loading flags off and on again. | verified; found by review round 2 (D1) | **Fixed.** Tests: `packages/core/tests/restore-refusal.test.ts`, `packages/state/tests/loading-ownership.test.ts`, `packages/state/tests/restore.test.ts` |
| 62 (fixed) | core, persistence plugin | Defect | a payload of `restore()` with a field of the wrong type (a stored draft, a server answer) | **High.** `data: null` or `isValid: "false"` is accepted; the wizard fails later, on the first write, and the stored record is kept. | verified; found by review round 2 (D2) | **Fixed.** Tests: `packages/core/tests/restore-refusal.test.ts` |
| 65 (fixed) | core (persistence plugin) | Defect | `clearOnComplete` (the default), a debounce, a `restore()` of a completed state | **High.** The held-back save writes the completed wizard, with data typed after the restore, as the draft. | verified; found by review round 2 (C1) | **Fixed.** Tests: `packages/core/tests/persistence-review.test.ts` |
| 70 (fixed) | core, bindings | Defect | a first step with an `onEnter` (or a lazy load) that settles while a move away from it is entering its target, and the target fails to enter | **High.** The move is taken back and the wizard is on the first step again, but `isEntering` stays `true` for good and `onStepEnter` of the first step never comes: a spinner built on either never ends. | verified; found by review round 3 (E1) | **Fixed.** Tests: `packages/core/tests/initial-entry-rollback.test.ts` |
| 76 (fixed) | core, bindings | Defect | a first step whose entry settled while a move away from it was entering its target; the move is taken back and a listener of the rollback's state change resets or restores the wizard in a microtask | **High.** `onStepEnter` of the first step fires while the wizard is on the restored step (a lazy first step's `onEnter` starts there): the entry resumed on a state it no longer belonged to. | verified; found by review round 4 (G1) | **Fixed.** Tests: `packages/core/tests/initial-entry-rollback.test.ts` |
| 86 (fixed) | core | Defect | `restore()` (the persistence plugin's included) where `structuredClone` answers from another realm: code run in a vm context with the function of the process (Vitest's vm pools; Jest's node environment is built the same way) | **High.** Every payload is refused with `WizardRestoreError` ("`data` must be a plain object"), and the persistence plugin clears the stored draft as corrupt. Introduced by the fix of FINDING-85. | verified; found by review round 6 | **Fixed.** Tests: `packages/core/tests/restore-refusal.test.ts` |
| 53 (fixed) | core, bindings | Defect | all | **Medium.** A listener that throws leaves the wizard on a step that was never announced (no state change, no `afterTransition`), or fails a move, a submit or a cancel that is otherwise fine. | verified; found by review round 1, with an audit of every listener | **Fixed.** Tests: `packages/core/tests/event-observers.test.ts`, `packages/state/tests/event-observers.test.ts` |
| 54 (fixed) | core, bindings | Defect | all | **Medium.** An announced completion resolves `"superseded"` (a binding `false`) when `onComplete` resets and then throws. | verified; found by review round 1 | **Fixed.** Tests: `packages/core/tests/event-observers.test.ts`, `packages/state/tests/event-observers.test.ts` |
| 55 (fixed) | core (plugin host) | Defect | a plugin re-registered from an earlier plugin's `onInit` | **Medium.** The plugin is initialised twice on one wizard. | verified; found by review round 1 | **Fixed.** Tests: `packages/core/tests/plugin-takeover.test.ts` |
| 56 (fixed) | core (plugin host) | Defect | a plugin removed or taken over while its `beforeTransition` is pending | **Medium.** A plugin that has left the wizard vetoes its move, or fails it with a rejection reported against it. | verified; found by review round 1 | **Fixed.** Tests: `packages/core/tests/plugin-takeover.test.ts` |
| 58 (fixed) | core (analytics plugin) | Defect | `[persistence, analytics]` over a synchronous storage; a plugin added with `use()` | **Medium.** A restored completed wizard is reported as active (and as a drop-off), and backtracks to restored steps are not counted. | verified; found by review round 1 | **Fixed.** Tests: `packages/core/tests/restore-plugins.test.ts` |
| 59 (fixed) | core, bindings | Defect | all | **Medium.** A throwing `onReset` makes `reset()` throw and leaves `isEntering` on for good; the plugins miss the reset. | verified; found by review round 1 | **Fixed.** Tests: `packages/core/tests/event-observers.test.ts`, `packages/state/tests/event-observers.test.ts` |
| 63 (fixed) | core, bindings | Defect | a first step with an `onEnter` or a lazy load that the user leaves before it has settled | **Medium.** `onStepEnter` of the first step arrives after the user has left it (or twice, after a return). | verified; found by review round 2 (D3) | **Fixed.** Tests: `packages/core/tests/initial-entry-left.test.ts` |
| 64 (fixed) | core | Defect | `setStepStatus()` on the current step, then serialize and restore | **Medium.** An explicit `"skipped"` or `"pristine"` of the current step comes back `"active"`: the documented round trip does not hold. | verified; found by review round 2 (D4) | **Fixed.** Tests: `packages/core/tests/restore-refusal.test.ts` |
| 66 (fixed) | core (persistence plugin) | Defect | a persistence plugin attached to a completed wizard | **Medium.** The plugin saves the completed wizard on the next edit. | verified; found by review round 2 (C2) | **Fixed.** Tests: `packages/core/tests/persistence-review.test.ts` |
| 67 (fixed) | core, bindings | Defect | an `onStateChange` that resets, restores or destroys the wizard and then throws | **Medium.** The error of the old session is delivered to the `onError` of the new one. | verified; found by review round 2 (C3) | **Fixed.** Tests: `packages/core/tests/event-observers.test.ts` |
| 71 (fixed) | core, bindings | Defect | a first step whose function `enabled` guards are still deciding when the user leaves it | **Medium.** The entry the user left emits one more state change on the step the wizard moved to (and would report a failure of the guards there); with a target that is still being entered, the state change comes before the move is decided. | verified; found by review round 3 (E2) | **Fixed.** Tests: `packages/core/tests/initial-entry-rollback.test.ts` |
| 74 (fixed) | state, vue, svelte, solid | Defect | a wizard destroyed (its component unmounted) while a navigation, a validation, a submit, a cancel or the entry of the first step is pending | **Medium.** A loading flag stays `true` for good in the refs, stores and signals that outlive the component (a parent, a toast): a spinner that never ends. | verified in Vue, Svelte (both APIs) and Solid; React renders nothing after an unmount and cannot show it; found by review round 3 (F1) | **Fixed.** Tests: `packages/state/tests/destroy-loading.test.ts`, `tests/destroy-loading.test.ts` in Vue, Svelte (both APIs) and Solid |
| 77 (fixed) | core, bindings | Defect | a lazy first step whose skeleton and loaded implementation both have an `onEnter`, left while the skeleton's part is pending | **Medium.** The loaded part of the first step's `onEnter` starts while the wizard is on the step the move went to (and runs also when that move is kept). | verified; found by review round 4 (G2) | **Fixed.** Tests: `packages/core/tests/initial-entry-rollback.test.ts` |
| 82 (fixed) | core, bindings | Defect | an `onEnter` of the first step that resets, restores or destroys the wizard and then throws synchronously (in the constructor's or a `reset()`'s entry, or as the loaded part of a lazy first step) | **Medium.** The entry that was ended announces a state change on the new session (`onStateChange` saw `a, b, b` for a restore onto `b`): the failure path skipped the gate. | verified; found by review round 5 (H1) | **Fixed.** Tests: `packages/core/tests/initial-entry-rollback.test.ts`, `packages/core/tests/lazy-steps.test.ts` |
| 83 (reversed) | core, bindings | Defect | a lazy first step whose first load failed; the entry is replayed by a `validate()`, and its loaded `onEnter` starts another `validate()` (or a `goNext()`) | **Medium.** The second validation runs, and resolves, while the replayed `onEnter` is still pending: it found an already resolved placeholder instead of the replay. | verified; found by review round 5 (H2) | **Reversed by FINDING-87**: the fix made a hook that awaits that validation hang. |
| 84 (fixed) | core | Defect | `restore()` with a payload whose fields are getters or a proxy that answer differently on a later read | **Medium.** A value other than the one that was checked is installed (`data` checked as `{}`, installed as `42`). | verified; found by review round 5 (H3) | **Fixed.** Tests: `packages/core/tests/restore-refusal.test.ts` |
| 87 (fixed) | core, bindings | Defect | a lazy first step whose first load failed; the entry is replayed, and its loaded `onEnter` awaits a `validate()` it starts before its first `await` | **Medium.** The validation waits for the replay, the hook for the validation: neither ends, the operation that replayed the entry never resolves and the wizard stays busy. Introduced by the fix of FINDING-83. | verified; found by review round 6 | **Fixed** (FINDING-83 reversed). Tests: `packages/core/tests/lazy-steps.test.ts` |
| 88 (fixed) | core, bindings | Contract gap | the same replayed `onEnter` awaits an operation that waits for the replay: a `goNext()`, or any operation it starts after its first `await` | **Medium.** The hook and the operation wait for each other: the hook never ends, the operation that replayed the entry never resolves, and the wizard stays busy when that was a navigation. (A `goNext()` of the hook while a `goNext()` replays the entry is refused as busy instead.) The same on `main`. | verified; found by review round 6 | **Fixed**, by decision 23 (a). Tests: `packages/core/tests/lazy-steps.test.ts` |
| 89 (fixed) | core, bindings | Defect | a lazy first step whose first load failed; a `validate()` replays the entry, and a second `validate()` or a `goNext()` validates while the replayed `onEnter` is pending, with a validator whose answer depends on what the hook prepares | **Medium.** The first `validate()` resolves valid, and the state keeps the verdict made during the hook: `isValid: false`, the old errors, the step marked `"error"` after a refused `goNext()`. Introduced by the fix of FINDING-88. | verified; found by the review of `512723a` | **Fixed.** Tests: `packages/core/tests/lazy-steps.test.ts` |
| 69 (fixed) | docs | Docs | a restore onto a lazy step that has not been loaded | **Medium.** The docs promise exactly one `onStateChange`; there are three. | verified; found by review round 2 (D5) | **Fixed.** Pinned by `packages/core/tests/restore-refusal.test.ts` |
| 60 (fixed) | core (persistence plugin) | Defect | a custom adapter in another realm | **Low.** A corrupt record is kept and fails on every load. | verified with Node's `vm`; found by review round 1 | **Fixed.** Tests: `packages/core/tests/persistence-review.test.ts` |
| 68 (fixed) | core, state, bindings | Defect | a listener, hook, loader or adapter that throws a value that cannot be printed (`Object.create(null)`) | **Low.** `reset()` throws a `TypeError`, the persistence plugin's `onInit` throws, the state manager makes an unhandled rejection. | verified; found by review round 2 (C4) | **Fixed.** Tests: `packages/core/tests/error-normalisation.test.ts`, `packages/state/tests/navigation-routing.test.ts` |
| 72 (kept) | core | Defect | `restore()` with `data` that is an instance of a class | **Low.** The instance passes as plain data and is installed as a copy of its own fields: its methods and getters are gone without a word. | verified; found by review round 3 (E3) | **Kept, documented** (decision 25; the refusal of round 3 is gone). Tests: `packages/core/tests/restore-refusal.test.ts` |
| 73 (fixed) | core, state, bindings | Defect | a hook, validator, loader or adapter that throws or rejects with a revoked `Proxy` | **Low.** Making an `Error` of it throws (`instanceof Error` reads its prototype): `reset()` and `validate()` throw a `TypeError`, a load error gets the `TypeError`'s message, the persistence plugin's `ready` never settles. | verified; found by review round 3 (E4) | **Fixed.** Tests: `packages/core/tests/error-normalisation.test.ts`, `packages/state/tests/navigation-routing.test.ts` |
| 78 (fixed) | core | Defect | a `cancel()` whose handler is still pending while an entry of the first step waits for a move to be decided | **Low.** The waiting entry (and what it holds, such as its failure) stays attached to the wizard until a later reset, restore or destroy. | traced; made observable through garbage collection; found by review round 4 (G3) | **Fixed.** Tests: `packages/core/tests/initial-entry-rollback.test.ts` |
| 79 (kept) | core | Defect | `restore()` with `data` whose prototype ends its chain and names `Object` as its constructor without being an `Object.prototype` | **Low.** Accepted as plain data; its inherited fields are dropped without a word. | verified; found by review round 4 (G4) | **Kept, documented** (decision 25; the refusal of round 4 is gone). Tests: `packages/core/tests/restore-refusal.test.ts` |
| 80 (fixed) | core | Defect | `restore()` with plain `data` that has a `Symbol.toStringTag` of its own | **Low.** A plain object is refused with `WizardRestoreError`. | verified; found by review round 4 (G5) | **Fixed.** Tests: `packages/core/tests/restore-refusal.test.ts` |
| 81 (fixed) | core | Defect | a loader, validator or adapter that fails with an `Error` whose `message` getter throws | **Low.** `preloadStep()` and a navigation reject with the getter's error instead of `WizardStepLoadError` (its cause lost); `validateAll()` rejects; the persistence plugin's `ready` never settles; the logging plugin's `onError` throws. | verified; found by review round 4 (G6) | **Fixed.** Tests: `packages/core/tests/error-normalisation.test.ts` |
| 85 (fixed) | core | Defect | `restore()` with `data` that is a built-in object (a `Map`, a `Date`) whose prototype was swapped for `null` or `Object.prototype` | **Low.** Accepted as plain data and installed as the built-in it is (a structured clone keeps it). | verified; found by review round 5 (H4) | **Fixed.** Tests: `packages/core/tests/restore-refusal.test.ts` |
| 75 (kept) | react, docs | Docs | React StrictMode (development builds only) with the analytics plugin | **Low.** One visible mount is reported as two `onInit`s, two step views of the first step and one drop-off after 0 ms (the probe). Intended; the docs did not say clearly that it is development-only nor how to tell the probe. | verified; found by review round 3 (F2) | **Kept, docs clarified.** Pinned by `packages/react/tests/plugins.test.tsx` |

`*` in a walkthrough id stands for `zod` and `valibot`: every walkthrough of `schema-registration` exists once per schema library. A "pin" is a dedicated test with `expectKnownMismatch`.

**Kinds.** *Defect*: the behaviour contradicts what the library documents, or cannot be defended. *Defect or docs*: the code and a text contradict each other, and the decision named says which of them gives way. *Contract gap*: nothing documents the behaviour, the entry's "expected" is its author's choice, and a decision has to come before a fix. *Docs*, *Types and docs*: the code is right and a text, an example or a type is not.

**Numbers.** 89 findings: 24 High, 47 Medium, 18 Low. By kind: 68 defects, 8 defect-or-docs, 7 contract gaps, 5 docs, 1 types-and-docs. At the closing pass 83 walkthrough steps carried a marker (80 in the catalog, 3 in the probes), for 23 findings, and there were 19 pins in dedicated tests, for 10 findings (5, 19, 25, 26, 27, 29, 30, 31, 34, 36). After group 1 of the fixes: 80 steps carry a marker (77 in the catalog, 3 in the probes), for 20 findings (22, 23 and 24 have none left; the four steps of FINDING-22 carry the marker of FINDING-3), and there are 15 pins, for 10 findings (5, 19, 25, 26, 27, 29, 30, 31, 36 and, new, 3); three of them are in React test files and run in both modes. After group 2: 70 steps carry a marker (67 in the catalog, 3 in the probes), for 15 findings (6, 7, 8, 9 and 10 have none left; 14 steps lost theirs, the two steps of FINDING-8 and four steps that asserted it as it was carry the marker of FINDING-3), and there are 14 pins, for 9 findings (the pin of 25 is a plain test). After group 3: 61 steps carry a marker (58 in the catalog, 3 in the probes), for 12 findings (15, 16 and 32 have none left: nine steps lost theirs), and there are 10 pins, for 7 findings (3, 26, 27, 29, 30, 31, 36; the two pins of 5 and the two of 19 are plain tests). After the review follow-up (FINDING-39): the same 61 steps and 10 pins; 39 never had a marker, and its fix changed none (the dropped step of `identity-verification / double-click-during-a-check` keeps the marker of FINDING-3 and asserts more: the patch of the dropped move is not applied). After group 4 (with FINDING-30 and FINDING-40 of group 6): 58 steps carry a marker (55 in the catalog, 3 in the probes), for 10 findings (29 and 30 have none left: three steps lost theirs), and there are 3 pins, for 3 findings (3, 26, 27; the two pins of 29, the two of 30, the one of 31 and the two of 36 are plain tests). After group 5: 7 steps carry a marker, all in the catalog, for 5 findings (12, 13, 26, 27, 28; 2, 3, 17, 18 and 21 have none left: 51 steps lost theirs, 48 in the catalog and the 3 of the probes), and there are 2 pins, for 2 findings (26, 27; the pin of 3 is a plain assertion). After the review follow-up for groups 3 and 4 (FINDING-41 to FINDING-50): the same 7 steps and 2 pins; the ten findings never had a marker, and their fix changed none. After group 6: 3 steps carry a marker, all in the catalog, for 2 findings (12, 13; the four markers of 26, 27 and 28 are gone), and there are no pins (the two pins of 26 and 27 are plain tests). After group 8: **no step carries a marker and no test is a pin**; the three markers of 12 and 13 are gone. Seven findings of group 8 never had either: 1, 11, 14, 20 and 33 cannot be pinned by a scenario, 4 was the absence of something (the probes and `server-draft / draft-arrives-late` assert `isEntering` now), and 38 was found by a fix and is tested in the library. After review round 1 (FINDING-51 to FINDING-60): still no marker and no pin; the ten findings never had one, and their fix changed no walkthrough. After review round 2 (FINDING-61 to FINDING-69): the same; the nine findings never had a marker, and their fix changed no walkthrough. After review round 3 (FINDING-70 to FINDING-75): the same; the six findings never had a marker, and their fix changed no walkthrough. After review round 4 (FINDING-76 to FINDING-81): the same; the six findings never had a marker, and their fix changed no walkthrough. After review round 5 (FINDING-82 to FINDING-85): the same; the four findings never had a marker, and their fix changed no walkthrough. After review round 6, the fix of FINDING-88 and its review (FINDING-86 to FINDING-89): the same; the four findings never had a marker, and their fixes changed no walkthrough. The marker machinery of the harness (`knownIssue`, `expectKnownMismatch`) stays, with its own tests, for the next finding.

**Status.** All 89 are settled, none is open: 85 are fixed, one (83) was fixed in round 5 and reversed in round 6 by the fix of 87, and three are kept as documented behaviour: 75, with its docs clarified, and 72 and 79, which were fixed by a refusal that decision 25 took out again (34, 23, 35, 22, 24: group 1 of the fix order; 8, 6, 7, 10, 25, 9: group 2; 5, 15, 16, 19, 32: groups 3 and 7; 39: the review follow-up for groups 1 and 2; 29, 36, 31, 37: group 4; 30, 40: the re-entrant half of group 6, done with group 4; 2, 3, 21, 17, 18: group 5; 41 to 50: the review follow-up for groups 3 and 4; 26, 28, 27: group 6; 20, 11, 33, 1, 14, 12, 13, 4, 38: group 8; 51 to 60: review round 1; 61 to 69: review round 2; 70 to 75: review round 3; 76 to 81: review round 4; 82 to 85: review round 5; 86 and 87: review round 6; 88: by decision 23, after that round; 89: the review of that fix; see "Fixes" at the top). Every decision is taken ("Decisions needed" is empty), and the maintainer has reviewed them all (decisions 24 and 25 came of that). What is still documented as it is, without being a finding, is under "Asserted as it is" ("Documented or undocumented behaviour that is no finding") and "Observations".

## Decisions needed

Places where an author had to guess the intended behaviour and wrote the walkthrough for one answer. Every item is decided and fixed: they are under "Decisions taken", below this section, with their numbers (1 to 21, 22, which was added for FINDING-38, and 23, which review round 6 added for FINDING-88). Nothing is left to decide.

## Decisions taken

Moved here from "Decisions needed" when their fix was made, with the numbers they had there. Each keeps what was written before the decision; the first paragraph says what was decided and what it changed in the catalog.

### 1. What Back means on a completed wizard (FINDING-17)

**Decided (2026-12-03, fixed in group 5).** (a): `goPrevious()` and `goBack()` are refused on a completed wizard like every other move ("Wizard is already completed", reported to `onError`, before any hook runs), and the navigation slice reports `canGoPrevious: false` and no stale `canGoNext: true` (both `false` on a completed wizard, also after a later write of the data); `snapshot.canGoBack` is `false` there as well. In the catalog the seven markers are gone, and the three steps without a banner expectation got one; all seven assert the slice.

- **(a) Refused**, like `goNext()`, `goTo()` and `submit()`: "Wizard is already completed".
- **(b) Back reopens the wizard**: `isCompleted` becomes `false` with the move, so the user can correct an answer and finish again.
- **(c) A finished wizard can be reviewed in both directions**: Back and Next both move, nothing completes twice.

**Encoded: (a)**, in seven steps (`{ do: "previous", refused: true }`, the wizard stays on its last step; four of them also expect the banner). With (a) the markers go and nothing else changes; the three steps without a banner expectation may get one. With (b) or (c) the seven steps are rewritten, not only unmarked: the move goes through, and `completed`, the step and (for `url-synced`) the path have other expected values. Five of the seven are the last step of their walkthrough; the `reset` of `payment-confirmation / paid-is-final` and the `cancel` of `workspace-onboarding / after-completion` hold under every option. Under (b) the hooks question returns: should `onLeave` of the last step run again?

**Reviewer's recommendation (not a decision):** (a). Refuse Back while the wizard is completed, and update the navigation slice with it: `canGoPrevious` must be `false` on a completed wizard, or a button bound to it stays enabled for a move that is refused.

### 2. A move whose target fails in its `onEnter` (FINDING-21)

**Decided (2026-12-03, fixed in group 5).** (a), with the reviewer's two additions: the move is rolled back (status, history, visited list, validation state; the data keeps what was written meanwhile), refused, and the same click is a real retry; the source-side hooks (validator, `onSubmit`, `beforeTransition`, `onLeave`, `onStepLeave`) have run and run again on the retry, which the guides document. A rollback happens only while the operation still owns the session: a `reset()` during the `onEnter` keeps what it made. This reverses the code comment "FIX F4". In the catalog the two markers are gone, and `url-synced / blocked-navigation` and `blocked-then-onwards`, which asserted (b) as it was without being listed, are rewritten.

- **(a) Refused and rolled back**: history, statuses and `currentStepId` as before, so `false` and the rejection mean what the guides say, and a retry is the same click.
- **(b) The move stands and is reported as made**: a binding resolves `true`, the error goes to `onError` only, and the guides say what a failed `onEnter` leaves behind.

**Encoded: (a)**, in `appointment-booking / times-fail-to-load` and `time-taken-meanwhile` (`refused: true`, the wizard on the step it came from). With (a) the markers go. With (b) the two steps lose `refused` and their expectation is turned round (`step: "slot"`, `statuses.date: "completed"`); the rest of both walkthroughs stays, because the steps after them return with a `goTo` that is a no-op when the wizard is already there.

**Reviewer's recommendation (not a decision):** (a), with two additions. A refusal must leave a source state from which the same click is a real retry, and the contract must say which hooks of the source have already run by then and will run again: the validator, `onSubmit`, the plugins' `beforeTransition` and `onLeave` all run before the target's `onEnter` (verified, see the entry). A rollback restores the wizard's state and cannot take back what those hooks did outside it. See also item 20.

### 3. Several errors under one key (FINDING-12, FINDING-13)

**Decided (2026-12-03, fixed in group 8).** (a), with the order spelt out as the reviewer recommended: the string API stays, and every message under a key is kept, joined with `"; "`: in the order of the validators for `combineValidators` (not the order they answer in: they run side by side), in the order of the issues for a schema. A message that is already there for the key is not added a second time (two `requiredFields` that both cover a field give its message once); that is the one choice the decision left open. The collector is `ErrorMessages` in `packages/core/src/machine/validators.ts`, used by both functions. In the catalog the three markers are gone; `two-form-level-errors` keeps the rest of its story (the user fixes one rule and is refused with the other).
- **(a) Joined with `"; "`**, which is what `createStandardSchemaValidator` already does for form-level issues.
- **(b) The first one wins.**
- **(c) The last one wins, as today, and the docs say so**, with the advice to give form-level validators distinct keys.

**Encoded: (a)**, in `feedback-form / two-form-level-errors` (`combineValidators`) and `schema-registration / *-schema-messages` (two issues of one field). The form is the author's choice, taken from the library's own precedent. With (a) the markers go. With (b) or (c) the expected message of those three steps changes, and with (c) the markers go too. The rest of `two-form-level-errors` holds either way: the user fixes what was asked for and is refused again with the message that was withheld. For nested issue paths (FINDING-13) there is nothing to rewrite: only plain tests state today's mapping.

**Reviewer's recommendation (not a decision):** keep the string API (`Record<string, string>`) and preserve every message under a key, in a deterministic order: the order of the validators for `combineValidators`, the order of the issues for a schema. That is (a) with the order spelt out. Decide the identity of a nested field separately (item 17).

### 4. Data that changes while a validator, a resolver or a plugin is deciding (FINDING-8)

**Decided (2026-12-03, fixed in group 2).** (a), in the form the reviewer recommended: the operation remembers a revision of the data when its validator is called and is dropped, without a retry, at the first step it reaches after the data changed: before `onSubmit`, before each plugin's `beforeTransition`, before `onLeave`, before the step is left, before and after `onComplete` (a change during `onComplete` leaves the wizard not completed). `WizardMachine` resolves as for a superseded operation. In the catalog the three walkthroughs that asserted (b) are rewritten, with a second click that goes through on the data as it is then: `flight-check-in / edit-during-lookup`, `eligibility-screener / answer-changed-while-rules-load` and `paywall-step / untick-during-licence-check`; so is `identity-verification / double-click-during-a-check` (an edit during `onSubmit`), which nobody had listed. `schema-registration / *-typing-during-next` says `dropped: true` where it said `refused: true`, and goes on for three more steps. All six dropped steps carry the marker of FINDING-3 for the runners, because a binding takes a call that resolved for a move that was made. `paywall-step / downgrade-during-licence-check` needed no change: its plugin vetoes, and a veto is what the move ends with. `eligibility-screener / rules-arrive-for-an-old-answer` was checked and needed none: no navigation is in flight while its answers change.


- **(a) The move must not go on with data nobody validated**: it is refused, or dropped, or the validation runs again.
- **(b) As today, documented**: a navigation is decided on the data it started with, and an application disables its inputs while `isNavigating` / `isSubmitting` is on.

**The catalog encodes both.** `schema-registration / *-typing-during-next` is written for (a) (`refused: true`, `step: "account"`, marker `{ result: "ok", step: "password" }`). `flight-check-in / edit-during-lookup`, `eligibility-screener / answer-changed-while-rules-load` and `paywall-step / untick-during-licence-check` assert (b) as it is, without a marker. I did not make them agree: which of them is wrong is this decision. With (a) the three as-is walkthroughs are rewritten (and `eligibility-screener / rules-arrive-for-an-old-answer` checked), and if the fix drops the move silently the schema step needs `dropped: true` instead of `refused: true`. With (b) the schema walkthrough is rewritten as it is and loses its marker.

**Reviewer's recommendation (not a decision):** (a), in this form: capture a revision of the data when the operation starts, and drop the operation before its next irreversible effect (`onSubmit`, `onLeave`, `onComplete`) if the data has changed since. Do not retry automatically: a retry could replay work that was already paid for (a validator that charges, an `onSubmit` that reserves). Note what the entry now records: today even "the move is decided on the data it started with" is not what happens, because `onSubmit` and `onComplete` receive the later data.

**Revised (2026-12-03, review follow-up, FINDING-39).** Two parts of this decision were changed by the maintainer after the review of the fix. *The completion:* a change during `onComplete` no longer drops anything. Calling the completion handler is the point of no return: the validated payload is captured before the call and handed to the handler, the plugins and the `onComplete` event, and when the handler has answered the wizard is completed, whatever was typed meanwhile (decision A in the entry of FINDING-39). The drop had left a wizard open whose handler had run, to run it again on the next submit. *A hook's own write:* `onSubmit` may return a patch of the data, which the machine applies as the operation's own write once it has made sure that the validated data still holds (decision B there); a write with `updateField()` from any hook still drops the operation. And one correction of the wording: the operation is dropped "at its next step" means when the code it is waiting for returns. A change of the data frees nothing by itself; the texts that said "the wizard is free at once" for this case were wrong and are corrected. A request of a dropped operation that *fails* is dropped with it (FINDING-39.4).

### 5. The validation slice after a validator threw (FINDING-9)

**Decided (2026-12-03, fixed in group 2).** (a): the state holds what `validate()` resolves, `isValid: false` and `{ general: "Validation error occurred" }`, and the exception still goes to `onError`. `onValidation` fires for that verdict as for any other. The same was done for the other validation that cannot be made, `validate()` on a lazy step whose load fails (`{ general: "Failed to load step" }`): it was the same disagreement between the result and the state, on the path the code called "mirroring the thrown-validator path". In the catalog the four schema steps lost their markers; `flight-check-in / lookup-timeout` and the dedicated test of that scenario are rewritten (`isValid: false`, the general error, and a second attempt that clears it), and so is one step of `fifty-steps / skip-lifecycle-jump`, which asserted the failed load as it was.


- **(a) The state gets what `validate()` returns**: `isValid: false`, `errors: { general: "Validation error occurred" }`.
- **(b) As today, documented**: the slice keeps the verdict of the validation before, and an application listens to `onError`.

**The catalog encodes both.** `schema-registration / *-service-error-on-next` and `*-service-error-on-validate` are written for (a), with markers. `flight-check-in / lookup-timeout` and `scenarios/tests/flight-check-in.test.ts` assert (b): the step is `"error"`, `isValid` is `true`, there are no errors. With (a) the flight walkthrough and test change; with (b) the four schema steps are rewritten and lose their markers.

**Reviewer's recommendation (not a decision):** (a). Publish the failed verdict in the state, `isValid: false` with the general error that `validate()` already returns, and keep the exception itself in `onError`. The state and the return value of one call should not disagree.

### 6. A machine that stays busy after `reset()` (FINDING-35)

**Decided (2026-12-03, fixed in group 1).** (a): `reset()`, `cancel()` and `restore()` free the machine at once, and each operation owns its own lock, so the late end of obsolete work can neither release nor hold the lock of newer work. In the catalog the five steps listed under FINDING-35 assert `isBusy: false`, `flight-check-in / session-timeout-during-lookup` moves the new session to its next step while the old lookup is still open, and the dedicated test is rewritten ("resolves the abandoned goNext(), and the reset frees the machine at once", plus one for a lookup that never returns).

After a `reset()`, `cancel()` or `restore()` superseded a navigation, the machine refuses every move as "busy" until the abandoned call's own code returns, while a binding shows no busy flag and `onError` hears nothing.

- **(a) The reset frees the machine** (`isTransitioning` is released; the generation check already keeps the abandoned call from writing).
- **(b) The machine stays busy and says so**: a flag stays on until the abandoned call has returned.

**Encoded: neither; today's behaviour is asserted as it is**, without a marker, in `flight-check-in / session-timeout-during-lookup` (after the reset a `next` is `refused` with no banner and `loading.isNavigating: false`) and in the dedicated test of the scenario (`reason: "busy"`, `machine.isBusy === true`). With (a) that step fails on the day of the fix and becomes a plain `next` to the passenger step. With (b) every expectation `loading: { isNavigating: false }` right after a reset during a pending action changes: the probe `superseded-navigation`, `loan-application / reset-while-scoring`, the `reset-while-…` walkthroughs of `flight-check-in`, and the headless `isBusy: true` next to them stays.

**Reviewer's recommendation (not a decision):** (a). Release the lock of the old generation at once, and let each operation own its own lock, so that an abandoned call that returns late cannot release, or keep, the lock of the session after it. With (a) the five steps and the dedicated test listed under FINDING-35 change on the day of the fix.

### 7. A second `cancel()`, and a `reset()`, while a cancel is pending (FINDING-23)

**Decided (2026-12-03, fixed in group 1).** A second `cancel()` joins the first (the same promise, the handlers run once); navigation and `submit()` are refused as busy while a cancel is pending; an explicit `reset()` (or a `restore()`) during a pending cancel supersedes the cancel's own reset. In the catalog `cancel-twice` and `finish-while-cancelling` lost their markers and assert more (`isBusy`, the events, a third cancel, two more refused moves); `reset-while-cancelling` is rewritten: what is typed after the reset stays, and a navigation of the new session that is in flight when the cancel's handler answers keeps its lock and its flag.

- A second `cancel()`: **(a) joins the first** (returns its promise), or **(b) is refused**.
- A `reset()` during a pending cancel: today it resets at once, and whatever is typed afterwards is wiped when the cancel finishes. This follows the documented order ("awaits the handler, then resets") and **may be intended**.

**Encoded: (a)** for the second cancel: `workspace-onboarding / cancel-twice` awaits both as "went through" and marks only the number of discard requests. With (b) that `await` needs `refused: true`. The `reset` case is asserted as it is in `reset-while-cancelling`; if a fix makes the cancel hold the busy lock, that walkthrough changes with it. `finish-while-cancelling` expects the Finish during a pending cancel to be `refused`; a fix that queues it instead needs another expectation.

**Reviewer's recommendation (not a decision):** a repeated `cancel()` joins the first (a). An explicit `reset()` supersedes the pending clean-up of a cancel, so that nothing typed after the reset is wiped when the cancel finishes; that changes `reset-while-cancelling`, which asserts today's wipe. Finish is refused while a cancel owns the session, which is what `finish-while-cancelling` expects.

### 8. 100% on a finished wizard (FINDING-16, and FINDING-15)

**Decided (2026-12-03, fixed in group 3).** (a), in the form the reviewer recommended: `progress.percentage` is 100 on a completed wizard, and the other fields stay what the statuses say (`completedSteps` is not raised to `enabledSteps`, a step that was jumped over or left by Back keeps "pristine" / "visited"). FINDING-15 is fixed with it and separately: completing asks the function guards about the final data, before `definition.onComplete`, and applies the answers in the state change of the completion. What each field of `WizardProgress` means on a completed wizard is written down in its JSDoc and in the API reference. Two questions that came with the decision are answered without a change: an unfinished wizard may still report 100 (every enabled step completed while the user is back on one of them; `isCompleted` is what says "finished", and the texts say so), and `isLastStep` is computed on a completed wizard as on any other. In the catalog the six markers of FINDING-16 and the two of FINDING-15 are gone; the eight steps assert the statuses next to `progress: 100`, and the two of FINDING-15 the binding's `availableSteps` as well.

- **(a) Behaviour**: a completed wizard reports 100, as three texts promise.
- **(b) Docs**: the percentage counts steps left by `goNext()`, and a wizard that ended early or after a jump keeps what it had reached.

**Encoded: (a)**, in six steps that assert `progress: 100`. With (a) the markers go. With (b) each of the six expectations becomes the number its marker announces today (25, 50, 40, 50, 75, 25) and the markers go. FINDING-15 is separate: its two steps also expect the closed steps to be `"skipped"`, which (a) alone does not give.

**Reviewer's recommendation (not a decision):** (a): `percentage` is 100 on a completed wizard, as documented. Keep the raw counts meaningful (`completedSteps` stays the number of steps that were completed, it is not forced up to `enabledSteps`), and refresh the guards on completion as a separate change (FINDING-15).

### 9. What `restore()` does to the validation state (FINDING-27)

**Decided (2026-12-03, fixed in group 6).** (a): `restore()` restores the validation state as serialized and does not validate on its own; it emits exactly one `onStateChange`, and serialize → restore → serialize is a round trip. This reverses "FIX 11". What FIX 11 protected against, a stale `isValid: true` on data that is not valid, lets nothing through without it: `goNext()`, `goTo()`, `submit()` and `canSubmit()` validate the step before they act, whatever `isValid` says (tested in `restore-state.test.ts`), and an application that wants the verdict on screen calls `validate()` after the restore. The option of `restore()` the reviewer mentioned was not added. One thing the validation did on the side is kept another way: it started the load of a lazy step restored before it was loaded; `restore()` now starts that load itself, without validating. The catalog encoded (a): the marker of `reload-mid-flow` and the pin are gone.

- **(a) The snapshot's `isValid` and `validationErrors` come back as they were stored.**
- **(b) The restored step is validated, as today, and the API reference and the persistence recipe say so** (with the event count corrected to two).

**Encoded: (a)**, in `job-application / reload-mid-flow` (`isValid: true`, `errors: []` after the reload) and in a pin of `server-draft` (`expectKnownMismatch`). With (b) that step expects the two errors and `isValid: false`, and the test is rewritten. The other reloads of the catalog happen on valid steps or do not assert `errors`.

**Reviewer's recommendation (not a decision):** (a): `restore()` preserves the serialized validation state, and revalidation is something an application asks for, with `validate()` after the restore or an option of `restore()`. The validation in `restore()` is deliberate code ("FIX 11" in its source, against a stale `isValid: true` on invalid data), so (a) removes a behaviour somebody wanted: the option keeps it available.

### 10. The result of a superseded `validate()` (FINDING-25)

**Decided (2026-12-03, fixed in group 2).** (a): the documented result, on every path and for `reset()`, `cancel()`, `restore()` and `destroy()` alike. The pin is three plain tests in `scenarios/tests/flight-check-in.test.ts` (one per superseder), and "writes nothing when a superseded validate() comes back" asserts the whole result where it asserted `valid: false`.


**(a)** the documented `{ valid: false, errors: { general: "Validation error occurred" } }`, or **(b)** the validator's own result, unwritten, with the sentence in `defining-wizards.md` changed. **Encoded: (a)**, in one pin (`expectKnownMismatch` in `scenarios/tests/flight-check-in.test.ts`). With (b) the test is rewritten.

**Reviewer's recommendation (not a decision):** (a): return the documented superseded result, and return it consistently for a reset, a cancel and a restore.

### 11. What a second `validateAll({ updateStatuses: true })` does to an `"error"` mark (FINDING-32)

**Decided (2026-12-03, fixed in group 3).** (a), narrowed to what the option owns, as the reviewer recommended. A run takes off the marks an earlier run put on steps that are valid now or no longer validated, and gives each step the status it would have had without the mark: the status the mark replaced ("completed", "visited", "pristine", for the current step "active" or "completed"), corrected by what the run knows about the guard, as a navigation would apply it (a step that is disabled now is "skipped", never the current step; a step that was "skipped" under the mark and is enabled now is "pristine"). A mark stops being `validateAll`'s own as soon as anything else writes the status of the step: entering or leaving it, a guard refresh, `setStepStatus()`, a validation gate that renews the "error"; `reset()`, `restore()` and `clearHistory()` forget the marks. `validate()` on the current step gives the step back what the mark replaced as well. Not taken: a mark that came with a `restore()`d state is not owned (the serialized state does not say who put it), and a navigation treats a mark like any other "error" status (entering a marked step makes it "active", also when it had been "completed": the observation "Only Next completes a step" stands). In the catalog the marker is gone, `trade-in-joins-the-review` asserts "skipped" at once where it asserted the stale mark, and four more walkthroughs assert marks coming off (see the entry).

**(a)** it takes the mark off every step it found valid or disabled, or **(b)** the option only ever adds marks, documented. **Encoded: (a), narrowly**: one step expects the *current* step to be `"active"` again, the one case with an exact expectation. What status another step gets back (`"visited"`, `"pristine"`, `"skipped"`) is not encoded anywhere, and `product-configurator / trade-in-joins-the-review` asserts the disabled-step form as it is.

**Reviewer's recommendation (not a decision):** (a), narrowed to what the option owns: clear an `"error"` mark that a validation put there when the step now passes or has become disabled, and give the step back the status it had underneath (`"completed"`, `"visited"`, `"pristine"`, `"skipped"`), not a fixed one. A mark that `setStepStatus()` put there is the application's.

### 12. Vetoed and superseded moves in a binding (FINDING-2, FINDING-3)

**Decided (2026-12-03, fixed in group 5).** (a), by an explicit outcome from the core, as the reviewer recommended: the machine's navigation methods and `submit()` resolve `NavigationOutcome` (`"done" | "vetoed" | "superseded" | "outdated"`; "refused" stays a rejection), and a binding resolves `true` for `"done"` only. The smallest API change that keeps `Promise<void>` consumers working: the value is new, awaiting code is unaffected, and only a `Promise<void>` type annotation has to change. A move or a completion that has been announced (its `onStateChange` delivered) is `"done"` whatever ends the session afterwards. In the catalog the 41 markers are gone (12 for a veto, 29 for a move that was superseded or dropped); the vanilla runner's `moved()` maps the outcome, and the headless driver checks it.

**(a)** a binding resolves `false` for a move that was vetoed or superseded, or **(b)** `true` stays and the guides add both to the documented cases. **Encoded: (a)**, as `dropped: true` on 31 steps with markers for the `dom` environment (41 since the fixes of groups 1 and 2: 12 for a veto, 29 for a move that was superseded or dropped for its data). With (b) `dropped` loses its meaning for the runners: the interpreter's rule for it changes in one place (`judge()` in `run-walkthrough.ts`) and the markers go. The vanilla runner's `moved()` helper follows whichever is chosen.

**Reviewer's recommendation (not a decision):** (a): `false` for a veto and for a supersession, and by way of an explicit outcome that the core returns to the wrapper (moved, vetoed, superseded, refused), not by comparing `currentStepId` before and after.

### 13. A wizard that is destroyed while it submits (FINDING-34)

**Decided (2026-12-03, fixed in group 1).** Terminal, (a) for the operations in flight. For calls made afterwards, per method: the commands (`goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep`, `submit`, `cancel`) reject with the new `WizardDestroyedError`, without user code and without `onError`; the questions are answered "no" without running a validator (`validate()` resolves the result of a superseded validation, `validateAll()` a summary with `valid: false` and no steps, `canSubmit()` `false`); the synchronous methods (`updateData`, `updateField`, `setData`, `reset`, `restore`, `setStepStatus`, `clearHistory`) do nothing; `preloadStep()` resolves; reads keep answering. Why the validations do not reject: under React StrictMode an effect runs once more with the actions of the manager the probe destroyed, and an effect that calls `validateAll()` (the product-configurator showcase has one) would raise an unhandled rejection on every mount. Why `cancel()` does: `definition.onCancel` did not run, and a cancel in the cleanup of an effect, which worked in 1.x on the half-dead machine, would otherwise lose its server-side half without a sign. A submit that had reached `definition.onComplete` is not interrupted (the request is out), and its completion is not committed. The five pins are plain assertions; the line `expect(outcome).toBe("resolved")` became a rejection with `WizardDestroyedError`.

**(a)** every await of a navigation, a submit and a validation treats "destroyed" like "superseded", or **(b)** a submit that has reached `definition.onComplete` is allowed to finish and is stopped only before it (after the validator, after `onSubmit`). The author leaves this open. **Encoded: (a)**, since the closing pass: five pins expect a destroyed machine to do nothing more (no `onComplete`, not completed, no move, no data), one of them through actions a React component kept. With (b) the pin for the race (`destroy()` while `submit()` validates) keeps its expectation, because (b) still stops after the validator; a submit that had already reached `onComplete` is not pinned by anything.

**Reviewer's recommendation (not a decision):** destruction is terminal: for every call made after it, and for the continuations of calls that were in flight (after each await, as the lazy-load sites already do). Document that a request the wizard had already dispatched may still complete on the server: the wizard can stop itself, not the network.

### 14. Which failed loads clear a stored draft (FINDING-26)

**Decided (2026-12-03, fixed in group 6).** Exactly the encoded rule: a stored record is cleared only when it is known to be corrupt, and the built-in adapters signal invalid JSON as corruption (they throw a `WizardRestoreError`, which they did before); a rejected or failed load for any other reason keeps the draft. The plugin takes a `WizardRestoreError` (by class, or by name for an adapter built against another copy of the library) for "corrupt", from `load()` and from its own checks of the value (a malformed envelope, a state `restore()` refuses); any other failure, also one thrown while the plugin looks at a loaded value, keeps the record. `corrupt-draft` lost its marker and asserts one more page load that finds nothing; `server-draft / load-fails` holds as it was.

The suggested fix clears the record when `load()` throws a `WizardRestoreError` and for no other error. **Encoded: exactly that**: `job-application / corrupt-draft` expects the non-JSON record to be gone, and `server-draft / load-fails` expects a draft on a server to survive a failed GET. A fix that clears on every load error breaks the second.

**Reviewer's recommendation (not a decision):** exactly that. Clear only bytes that are known to be corrupt; keep a draft through an offline, an authorization or any other transient failure of the load.

### 15. A late error of a superseded operation (FINDING-22)

**Decided (2026-12-03, fixed in group 1).** (a): silent. Not delivered to `onError`, to plugin `onError` or to a banner, and the machine's promise resolves. The reviewer's second half (diagnostics with the context of the session that failed) was not taken: an application that wants the error reports it from the hook. The four steps keep `dropped: true` and `banner: null` and lost the markers of FINDING-22; see FINDING-3 for the marker they carry instead.

**(a)** silent: the promise resolves, nobody is told, as for a superseded validator; or **(b)** reported, but against the session it belongs to. **Encoded: (a)** (`dropped: true`, `banner: null`). With (b) the four steps need a new expectation and a way to see the report.

**Reviewer's recommendation (not a decision):** both, by audience. The current UI state hears nothing of a stale session (a), and diagnostics may still get the error, with the context it came from: the step, the data and the session of the operation that failed, not those of the session that replaced it.

### 16. When a wizard is ready (FINDING-4)

**Decided (2026-12-03, fixed in group 8).** (a), a flag, in the most conservative form: `snapshot.isEntering` in the machine and `isEntering` in every binding's loading slice. It is on from the start of the entry that begins a session (the constructor, `reset()`, the reset of a `cancel()`) until that entry has ended (`onEnter` settled after the load of a lazy first step and the refresh of function guards, `onStepEnter` fired, or the entry failed or was skipped), and the state change that ends the entry says `false`. It is not a lock: nothing is refused, `isBusy` stays `false`, and code that navigates right after construction works as before (tested on the machine and through a binding). An entry with nothing to wait for (no `onEnter`, no lazy load, no function guard) never turns it on, so wizards without asynchronous entries see no new notification of the loading channel. A move that leaves the first step during the entry turns it off on the step it arrives on. **`restore()` during the entry** is defined as what it already did, now documented and visible: it drops the entry (the `onEnter` that was called runs to its end, `onStepEnter` is not fired for it, a failure it ends with is not reported, the restored step is not entered) and its one state change says `isEntering: false`, so a spinner built on the flag ends there; this is what the persistence plugin does in `onInit`. One state change was added: an entry that fails emits `onStateChange` (with the flag off) before its error is reported, where it emitted none. No design had to break existing behaviour. Not done: a promise (`machine.ready`, option (b)); the validation that `restore()` used to start is gone since group 6, so it needs no flag; the navigation slice of a binding still has none (the harness keeps watching the scenario's code for it). The probes `gated-entry`, `lazy-entry`, `entry-fails-after-reset` and `server-draft / draft-arrives-late` assert the flag.
Nothing says when the first step has been entered: after the constructor, after a `reset()`, after a `cancel()`, after a `restore()`. The library has no flag and no promise for it, and the bindings report nothing when the entry ends.

- **(a) A flag**: `isEntering`, or `isNavigating` turned on for the entry of the initial step, in the machine and in the loading slice.
- **(b) A promise**: `machine.ready`, as the persistence plugin has one for its restore.
- **(c) Documented as it is**: the first step is shown before its `onEnter` has ended, and an application that needs to know tracks it in its own `onEnter`.

**Encoded: nothing.** No step asserts a flag that does not exist. The harness works around the gap for every scenario (`trackWork()`), and two rules for scenario authors follow from it: the options of the first step must not depend on its own `onEnter`, and nothing is asserted about a wizard while it is built. With (a) or (b) the probe `gated-entry` and `server-draft / draft-arrives-late` get a real expectation in place of `busy: ["onEnter:…"]` alone. The reviewer named this decision as missing and gave no recommendation.

### 17. Where a nested schema issue goes (FINDING-13)

**Decided (2026-12-03, fixed in group 8).** (a): the default stays "the first segment of the path is the field" (a Valibot `{ key }` segment counts by its key); the messages that meet under one key are joined (item 3); a `mapIssueToField` that returns `undefined` (or `""`) files the issue under `general` and no longer falls back to the default. All three are documented in the JSDoc, the API reference and `defining-wizards.md`, with a mapping for dotted paths that works for both libraries. The plain tests in `scenarios/tests/schema-registration.test.ts` assert the joined messages under the four keys, and that `mapIssueToField: () => undefined` puts all seven issues under `general`.
`createStandardSchemaValidator` files an issue under the first segment of its path, so `address.city` and `address.zip` share the key `address`. What the default should be, and what `mapIssueToField` may override:

- **(a) The first segment**, as today, documented, with the messages of one key preserved (item 3).
- **(b) The dotted path** (`"address.city"`), which a form library can map onto its fields.
- Either way: does a `mapIssueToField` that returns `undefined` drop the issue, or fall back to the default?

**Encoded: nothing to rewrite.** Plain tests in `scenarios/tests/schema-registration.test.ts` state today's mapping (seven issues under four keys) and change with (b). The harness cannot fill a nested property, so no walkthrough has a nested object. The reviewer named this decision as missing and gave no recommendation.

### 18. A plugin object across an overlapping teardown and start (FINDING-29, FINDING-36)

**Decided (2026-12-03, fixed in group 4).** Destroying a machine must not disturb a machine that was created afterwards with the same plugin objects, also when a `destroy()` is asynchronous; a pending persistence save must not be lost or resurrected across a same-task remount. What that became:

- *What a plugin is.* A plugin object serves **one wizard at a time**; its life on a wizard is `onInit` … `destroy`. The hooks carry no word about which wizard is calling (only `onInit` gets the machine), so sharing one object between two wizards at once cannot be supported without changing every hook. It is not refused either: React leaves wizards behind that nobody destroys (the first render of a StrictMode mount under React 18, a render that is discarded), and a refusal would throw there. A wizard that registers a plugin object which is still attached to another wizard **takes it over**: the other wizard calls the plugin's `destroy()` and goes on without it. A plugin therefore always sees `onInit`, hooks, `destroy`, `onInit`, … in that order.
- *Order.* `machine.destroy()` and `removePlugin()` have called `destroy()` when they return (reverse registration order); the promise waits for what those calls returned. That settles the sequence of the reproduction (destroy, then build). The take-over settles the other one, which nobody had tried: on a keyed remount React builds the new wizard while it renders and destroys the old one afterwards, so no ordering of `destroy()` alone could have helped there.
- *An asynchronous `destroy()`.* The host cannot keep a `destroy()` that has returned a promise from resuming after the next `onInit`. The rule for a plugin is documented (after its first `await`, a `destroy()` uses only what it captured before it), and the built-in plugins follow it: the persistence plugin keeps everything it knows about a wizard in a session per `onInit`, so the write of a teardown is the draft of the wizard that was torn down, and the analytics plugin's teardown is synchronous.
- *One plugin per wizard over one record (36).* Both halves of the question: `destroy()` writes synchronously where the adapter is synchronous, **and** a plugin that loads a record starts from what another plugin of the same record still holds back, or waits for a write of it that is in flight. The second half is needed for React's order, in which the old wizard has not been destroyed when the new one loads. Nothing is written for the new wizard's load (it happens while React renders): the held-back snapshot is read, and its write stays with the wizard that held it back. Which plugins share a record is said by `WizardPersistenceAdapter.key`, new and optional; the built-in adapters set it for the same storage object and key. A held-back write is dropped when another wizard schedules a newer write of the record ("not resurrected").

In the catalog the marker of FINDING-29 and the four pins of the two findings are gone, `price-calculator` registers its persistence plugin first (as `onboarding-funnel` does), and the README rules that told authors to register it last are rewritten.

**As it stood before the decision:**

A binding cannot await `destroy()` in the cleanup of an effect, so the next wizard is built while the teardown of the last one is still under way. What the library promises there:

- **Shared plugin objects** (FINDING-29): is a plugin object allowed to serve two machines in a row, as the plugin guide's module-level `const plugins = [...]` suggests? If yes, in which order does it see `destroy` and the next `onInit`, and does that hold for a `destroy()` that returns a promise?
- **One plugin per wizard over a shared resource** (FINDING-36): must a teardown have reached the resource (the storage) before the next wizard reads it? Either `destroy()` does its last write synchronously where the adapter is synchronous, or the next load waits for the write that is pending for the same key.

**Encoded:** for FINDING-29 the documented `onInit`, `destroy`, `onInit` for every plugin (two pins and one marked step). For FINDING-36 that the second wizard finds the draft (two pins). A decision that a plugin object belongs to one wizard only turns FINDING-29 into a documentation fix and leaves FINDING-36 as it is. The reviewer named this decision as missing and gave no recommendation.

### 19. The order of data notifications when a listener writes (FINDING-30)

**Decided (2026-12-03, fixed with group 4).** (a): listeners, field watchers and plugins hear data changes in the order they were made, each with the data as of that change; a write made from inside a notification is delivered after the current notification has reached everyone. The write itself (the data, the data revision, `onStateChange`) is immediate, so a dependent field still counts as part of the write that caused it for an operation that is deciding. For "has reached everyone" to include the plugins, every plugin's `onDataChange` is now called synchronously (it used to be awaited plugin by plugin). A write from the `onStateChange` of a write is queued the same way. FINDING-40 is decided with it: the write of an `updateData` updater is made when the updater returns and announced against the data as it is then, so a field the updater takes back is among `changedFields`. In the catalog the two markers and the two pins are gone; the expected lists were written for (a) and did not change.

**As it stood before the decision:**

`onDataChange` may write data, which is how a dependent field is kept. The machine then notifies depth-first: the plugins and the watchers hear the inner write before the outer one, and the last notification carries data that is already out of date.

- **(a) In the order of the writes**: a write made inside a notification is queued and delivered after the notification that is under way, so every listener hears the changes in the order they were made and the last one carries the settled data.
- **(b) One notification per settled change**: the chain is coalesced, and listeners hear the first "before" and the last "after" once.
- **(c) As today, documented**: a listener reads `machine.snapshot` and ignores the arguments.

**Encoded: (a)**, in `price-calculator / plugin-hears-every-change` (two marked steps) and two pins for the field watchers. With (b) the expected lists shrink to one entry per edit and both are rewritten. The reviewer named this decision as missing and gave no recommendation.

### 20. A step whose `onEnter` failed, before the retry (FINDING-21)

**Decided (2026-12-03, with item 2, in group 5).** The rollback: the user is back on the source step, which is interactive as before; Next there runs the validator, `onSubmit` and `onLeave` again (documented), Back leaves it like any other step. No `reenter()` is needed. The showcase's invented retry is removed.

Whatever item 2 decides, there is a moment after the failure in which the user can act. May they fill the target step, press Next on it, go Back from it?

- With a **rollback** (item 2 (a)) the question is about the source step: the wizard is back there, `onLeave` of the source has run, and a second Next runs the validator, `onSubmit` and `onLeave` again.
- With **the move standing** (item 2 (b)) the question is about the target: it is shown without what its `onEnter` was to load. Is it interactive, is Next refused until a retry of the entry succeeded, and how does an application ask for that retry (there is no `reenter()`)?

**Encoded:** the rollback, and nothing about the interval: after the two marked steps the walkthroughs return with a `goTo` that is a no-op wherever the wizard is. The hand-written React example had to invent the rest (it keeps "the step that failed to enter" in a ref and offers its own retry). The reviewer named this decision as missing and gave no recommendation.

### 21. How a plugin learns of a restore (FINDING-28)

**Decided (2026-12-03, fixed in group 6).** (a), a hook: `WizardPlugin.onRestore(state)`, dispatched by `restore()` whoever called it, after its `onStateChange`, through `PluginHost.notifyAll` like `onReset`. A plugin whose `onInit` has not been called yet is not told (an earlier plugin restored from its own `onInit`): its `onInit` finds the restored state. The analytics plugin restarts its session on the restored step in `onRestore` and, in `onReset`, on the step the machine is on (the initial one), so its report follows a restored session in either order and a `reset()` afterwards restarts on the real initial step. The four acceptance tests are in `packages/core/tests/restore-plugins.test.ts`; in the catalog the two markers of `resumed-session` are gone and `resumed-session-persistence-last` runs the other order through every runner.

`restore()` dispatches no plugin hook, and `onReset` carries no argument, so the analytics plugin cannot tell where the wizard is after either, and what it reports depends on whether it was registered before or after the persistence plugin.

- **(a) A hook**: `onRestore(state)` for every plugin, dispatched by `restore()` whoever called it.
- **(b) The plugin reads the machine**: on every hook it gets, the analytics plugin takes `snapshot.currentStepId` for the truth and corrects itself.
- **(c) An order**: documented, "persistence first", with the reset case fixed separately.

**Encoded:** the result, not the mechanism: `onboarding-funnel / resumed-session` expects the report to be on the wizard's step after the reload and after the reset, with the persistence plugin registered first. No walkthrough has the other order. The acceptance tests a fix needs are four: each order, after a restore and after a reset. The reviewer named this decision as missing and gave no recommendation.

### 22. What a failing `enabled` guard does to `validateAll()` (FINDING-38)

**Decided (2026-12-03, fixed in group 8).** (a): the step counts as invalid, with the guard's message under `errors._error`, as a throwing validator does; its validator is not called, a lazy step behind it is not loaded, nothing reaches `onError` or a plugin, and the call resolves its summary on the machine and through the binding action (`isValidating` off). With `updateStatuses: true` the step is marked `"error"` like any invalid step, and the mark comes off as a mark of the option does once the guard answers again. The call still rejects when the context's signal was aborted. `packages/core/tests/speculative-evaluation.test.ts` now calls `validateAll({ updateStatuses: true })` in its cases with a failing guard and checks that it reports nothing more.

The options are in the entry of FINDING-38: (a) the step counts as invalid, (b) the step is left out and the failure reported, (c) the call rejects, documented. Nothing in the catalog encoded any of them.

### 23. A replayed `onEnter` that awaits an operation of its own wizard (FINDING-88)

**Decided (2026-12-04, by the maintainer, after review round 6).** (a): only the operation that replays the entry waits for it. The replay goes by the identity and the gate of the first step's entry, so a move that leaves the step ends it and a move that is taken back gives it back. What changed is in the entry of FINDING-88. No walkthrough of the catalog changed: none replays the entry of a lazy first step whose load failed.

Since WIZ-013 (on `main`) every operation that uses the initial step while its skipped entry is being replayed waits for the replay, so that the step is not validated or left before it has been entered. An operation that the replayed hook starts is one of them, and a hook that awaits it waits for itself. The machine cannot tell who started an operation once the hook has passed its first `await`.

- **(a) Only the operation that replays the entry waits for it.** Operations started meanwhile run next to the hook, as they do during the entry made by the constructor or a `reset()`, where a `validate()` or a `goNext()` does not wait for `onEnter` either (checked: with a first step whose `onEnter` is pending, `validate()` runs the validator and `goNext()` runs `onLeave` and moves, and `onStepEnter` of the first step never fires). No hook can wait for itself. It changes a behaviour that is released and documented ("Initial lazy step"), and the tests under "concurrent operations wait for the initial-entry replay" in `packages/core/tests/lazy-steps.test.ts`.
- **(b) As today, documented.** What review round 6 left in place: "Initial lazy step" says that the hook must not await an operation of the wizard that it starts itself. A `validate()` that the hook starts before its first `await` does not wait (FINDING-87), which is the released behaviour and is not promised.

### 24. What makes a return value of `onSubmit` a patch (decision B, revised)

**Decided (2026-12-04, by the maintainer).** Explicit: only a value made by the new `patchData(fields)` is a patch. Anything else an `onSubmit` returns is ignored, a plain object too, as every return value was in 1.x. Decision B had made any returned plain object a patch; an `onSubmit` written as `(data) => api.save(data)` would then, after the upgrade, silently overwrite fields of the data with the server's response body, and the compiler does not catch a response whose fields the data has.

What changed: `packages/core/src/machine/data-patch.ts` (new) holds `patchData()`, the type `DataPatch<T>` and the mark, a registered symbol, so that two copies of the package agree on it; `SubmitHandler<T>` returns `void | DataPatch<T>`; `patchData()` throws a `TypeError` for anything but an object of fields; a composed hook (skeleton and loaded `onSubmit`) merges the fields of both patches as before. Everything else of decision B stands: when the patch is applied, that it is the operation's own write, that the step is not validated again. Exported from `@wizardkit/core`. Tests: `packages/core/tests/onsubmit-patch.test.ts` (the patches are made with `patchData()`; a plain object and a promise of one are among the return values that are ignored; "patchData() (decision 24)"). In the catalog `identity-verification` and the async probe return their patches with `patchData()`; no walkthrough changed. Docs: `SubmitHandler` in the API reference, "Storing what `onSubmit` produced" in `defining-wizards.md`, `core-concepts.md` (both copies of each), the migration guide and `.changeset/session-boundaries-patch-and-completion.md`.

### 25. What `restore()` accepts as `data` (FINDING-72, FINDING-79, FINDING-85, FINDING-86)

**Decided (2026-12-04, by the maintainer).** The simple contract: the wizard installs a structured clone of `data`, and the clone must be a plain record. The payload's own prototype is not looked at. An instance of a class is therefore installed as a plain object with its own fields, and inherited fields are not copied: this is documented behaviour now, where FINDING-72 and FINDING-79 had made it a refusal. A `Map`, a `Date`, an array or a primitive is refused as before, because the clone keeps what they are (FINDING-85), whichever realm made the clone (FINDING-86). The checks of the types of the other fields, read-once (FINDING-84) and "a refused restore changes nothing" (FINDING-61) stand.

Why: the refusal of class instances needed code that tells an `Object.prototype` of another realm from a forged one (`isPlainObject()`, `INTRINSIC_OBJECT_SOURCE`), grew over five review rounds, and produced a High defect of its own (FINDING-86). What changed: that code is gone; `prepareRestore()` checks the clone with `isRecord()`. Tests: `packages/core/tests/restore-refusal.test.ts` ("restore() installs a copy of the data, which must be a record": a class instance and data with another prototype are installed as their own fields; the three tests of forged prototypes are gone; the tests of FINDING-80, 84, 85 and 86 pass unchanged). Docs: the JSDoc of `restore()`, the restore contract of the API reference (both copies), the migration guide and three changesets.

## Proposed fix order

The reviewer's order, grouped by root cause, so that one change to the core does not have to be made three times. It was checked against the code; where that check added something, the item says so in a note.

1. **Done (2026-12-03): destruction, cancellation and supersession around side effects**: 34, 23, 35, 22, and 24 with them (the note under group 5 said it follows from 23). One mechanism decides whether a continuation may still act: the generation counter, the `isTransitioning` lock and `isDestroyed`. Today `destroy()` does not bump the generation and is checked at the load sites only (34), `cancel()` takes no lock (23), `reset()` does not release the one it supersedes (35), and the error of an abandoned operation is reported into the session after it (22). Decisions 6, 7, 13 and 15 first.
2. **Done (2026-12-03): coherent validation and submission**: 8, 6, 7, 10, 25, then 9 after decision 5. All of them are in `runValidation()` and its callers. The fix tracks four things separately that one generation number stands for today: the operation, the step it was started on, the session, and a revision of the data. *Note:* 10 is the same shape in miniature, one field of the machine (`validateAlreadyReported`) written by every validation in flight; it should become part of the result of the call in this change, not a patch of its own. *Done that way:* the record is `op.validation.reported`, kept on the operation the validation belongs to. *Note for group 5:* a move that is dropped for its data ends with the internal outcome `"outdated"`, next to `"vetoed"` and `"superseded"`; a binding has to resolve `false` for all three.
3. **Done (2026-12-03): speculative promise handling**: 5. `resolveNextStepSync()` and `evaluateGuardSync()` drop the promise of a resolver or a guard they only wanted to peek at. *Note:* the two pins on bare machines are the only tests that can see the fix; no walkthrough changes, because the harness handles those promises itself. *Done with group 7, in one change:* the peek is kept per step and data and reports what it finds once; see the entry of FINDING-5 for the rule and for what was not done (the awaited resolution is not memoised, and a binding's navigation slice still asks, and reports, on its own).
4. **Done (2026-12-03): plugin ownership across teardown and remount**: 29, 31, 36, and 37 with them. `PluginHost.destroyAll()` empties its list first and then awaits one `destroy()` after the other. *Note:* 36 belongs to this group by its cause (a teardown that overlaps the next start, which a binding cannot await) and not by its fix: calling every `destroy()` synchronously repairs 29 and leaves 36, because the persistence plugin's own flush is asynchronous even over a synchronous adapter (`plugin.flush()` writes a microtask later). 36 needs a change in `plugins/persistence.ts` as well. Decision 18 first.
5. **Done (2026-12-03): navigation outcome and availability**: 2, 3, 21, 17, 18 (24 was fixed with group 1). The bindings need the outcome of a navigation from the core (decision 12), not the mere fact that a promise fulfilled; 21 and 17 are about what the core commits and refuses; 18 and 24 are the slices of `WizardStateManager`. *Note:* what the loading slice should show during a cancel (24) followed from whether a cancel owns the session, which was group 1 (23): it does, and 24 was fixed there. *Note for this group:* the machine has an internal outcome for every navigation and submit since group 1 (`OperationOutcome`: `"done"`, `"vetoed"`, `"superseded"`), returned by `runOperation()` and dropped by the public methods; decision 12 can surface it.
   *Note from the review follow-up (FINDING-39):* commit status and session ownership are two things, and an operation carries both now. `op.committed` is set at the point of no return (`"move"`: in `navigateToStep()`, in one block with the history, the statuses, the current step and the visited list; `"completion"`: in `complete()`, right before the handler is called); `isSuperseded(op)` says whether the session is still the operation's. Before the commit an outdated revision drops the move; after it a later edit must not erase the move, while a new session still stops every further delivery. A failed `onEnter` (21) may take the committed state back only while the same operation still owns it. `runOperation()` returns one outcome by one precedence: superseded, outdated, vetoed, done.
   *Done that way:* the outcome is public (`NavigationOutcome`), the rollback goes by `op.committed` and `isSuperseded(op)`, and one line was added to the precedence: an operation whose move or completion has been announced is `"done"`. The navigation slice is latest-wins in the manager, and the slice reports a completed wizard as one that refuses every move. *Note for group 6:* `restore()` and `reset()` notify the navigation channel as before; a restored completed state now has `canGoBack: false`.
6. **Done (2026-12-03): persistence and observer semantics**: 26, 28, then 27 after decision 9. Decisions 14 and 21 first. **Done with group 4 (2026-12-03):** 30 and 40, the re-entrant writes, by decision 19. *Note for this group:* plugin hooks that are not part of a navigation are called synchronously for every plugin now (`PluginHost.notifyAll`), and a hook for `restore()` (decision 21) should be dispatched the same way; the persistence plugin keeps its state in a session per `onInit` (`Session` in `plugins/persistence.ts`), which is where a change for decision 14 goes.
   *Done that way:* decision 14 narrowed *whether* a failed load clears at all (`isCorrupt()`), the revision check of FINDING-47 still decides *when*; the hook is `onRestore`, dispatched through `notifyAll` to the plugins whose life has begun; `restore()` validates nothing and loads a lazy step itself. *Note for group 8:* `restore()` during the entry of the first step (FINDING-4, decision 16) is untouched; a restore now emits one `onStateChange` and then `onRestore` to the plugins, and, for a lazy step not yet loaded, the `isLoadingStep` flips of its load.
7. **Done (2026-12-03): status and progress derivation**: 15, 19, 16, then 32 after decision 11. One function recalculates the skipped statuses and one computes the progress; 15 and 19 are two callers that do not ask the guards again (completion, `clearHistory()`).
8. **Done (2026-12-03): examples, types and small validator behaviour**: 20 first (a documented quick start that cannot finish), then 11, 33, 1, 14, and 12, 13 and 4 once decisions 3, 17 and 16 have given them a contract; 38 with them, by decision 22. *Done that way:* one message collector for `combineValidators` and the schema validator; `isEntering` as a flag on the snapshot and in the loading slice, set only for an entry that waits, with `restore()` during the entry defined as the drop it already was; the context helpers as type aliases, which keeps `Required<ApiContext>` and `WizardContext & RouterContext` compiling (interfaces extending `WizardContext` would have made `debug` and `signal` required there).

Every fix removes the markers and replaces the pins of its findings. What else changes with it is in the next section.

## Asserted as it is

Assertions that state today's behaviour **without** a marker or a pin, in walkthroughs, dedicated tests, the probes and the tests of the React showcase. They are green today and turn red when the finding named is fixed (or when its decision goes the other way), so each fix has to visit them. One list per finding; a finding that is not listed has none. The workarounds of the hand-written React examples (`examples/react-examples/src/showcase`) are listed with them, because they are removed with the fix.

| Finding | Asserted as it is, without a marker | Workarounds in the React showcase |
|---|---|---|
| — | Nothing is left: every finding's assertions have been rewritten with its fix. | — |

Rewritten with their fix, and no longer in this index: 23, 34 and 35 (group 1), 8 and 9 (group 2), 19 and 32 (group 3), 29 (group 4), 2, 3, 17 and 21 (group 5), 26 and 27 (group 6), 4 and 13 (group 8). For 4 the probe `gated-entry` asserts `isEntering: true` while the entry waits (headless and in the loading slice of every runner) and `false` once it has ended, `lazy-entry` and `entry-fails-after-reset` assert it too, and `server-draft / draft-arrives-late` asserts `isEntering: false` next to the four other flags: the first step has been entered, and a draft on its way is no entry. Two self-tests of the harness that expected only `busy` for a wizard that never finishes entering now also expect the flag. For 13 the plain tests of `schema-registration.test.ts` assert the joined messages under the four keys and, for `mapIssueToField: () => undefined`, all seven issues under `general` (they asserted the fall-back to the first segment). The steps and tests they listed state the fixed behaviour now; which ones they were is in the entries. For 8 the workaround of the showcase stays as a feature: `shared/use-field.ts` still locks every input while `isNavigating` or `isSubmitting` is on, because a keystroke in that moment now costs the user the click, and the three showcase tests still assert the lock; the comments no longer name a finding. For 32 the showcase keeps drawing the marks of its stepper from the summary of a dry run, as a choice and no longer as a workaround: a step is repaired there by jumping to it from the review and back, entering a step that is marked "error" makes it "active", and a completed step would come back from its repair as "visited" ("not started" in that stepper). The comment in `product-configurator/index.tsx` says so and no longer names the finding. For 5 two rules of `examples/scenarios/README.md` asserted the defect as it was and are rewritten: "a resolver or a guard that fails throws synchronously" is no rule any more, and the banner after a move away from a step whose resolver throws is empty in every environment (`payment-confirmation / no-acquirer-for-the-card` and `no-acquirer-async-routing` assert `banner: null` there). For 29 the test that asserted the whole order of the calls is rewritten for the documented order, with a second one for the order of a React commit; `price-calculator` registers its persistence plugin first, `paywall-step`'s paywall plugin lets go of the machine view in `destroy` (it kept it because a late `destroy` would have taken the view of the live wizard away), and the two README rules are rewritten. Two things were asserted as they were for no finding and changed with the fix of group 4: `paywall-step / crm-fails-on-data-change` and `crm-fails-on-reset` expected the audit log to hear the error of the failing plugin *before* the change or the reset itself, and now expect it after, as `crm-fails-on-complete` always did (see FINDING-37); and the product-configurator showcase marked its own writes with a flag around `updateData`, which no longer works (see FINDING-30). For 2 and 3 the vanilla runner's `moved()` maps the machine's outcome as the bindings do. For 17 the four showcase screens keep a completed wizard without navigation, as a choice; their comments no longer name the finding. For 21 the index was incomplete: besides the showcase (whose workaround and four tests are rewritten), `url-synced / blocked-navigation` and `blocked-then-onwards` asserted the wizard on the half-entered step without a marker; both are rewritten for the rollback. For 26 the test "fails again on every page load while the record stays" is "fails once: the next page loads find nothing", the showcase's `draft-tracker.ts` no longer removes the record itself, and its test "starts clean over a draft that cannot be read, and removes it" now waits for the plugin to remove it. For 27 the showcase's `ErrorsShown` (in `wizard.ts` and `index.tsx`) is gone, the comment of "asks before it continues a draft after a reload" says why the restored step shows no message, and a new showcase test reloads a refused step and finds its message again.

### Documented or undocumented behaviour that is no finding

Each of these walkthroughs states behaviour without a marker, so it turns red if the behaviour is changed for another reason:

| Behaviour | Asserted by |
|---|---|
| `goPrevious()` can land on the step it started from, firing `leave` and `enter` for the same step | `support-triage / back-to-the-same-step`, `skip-logic-survey / answer-changed-mid-survey` |
| `events.onCancel` is not fired when `definition.onCancel` threw | `workspace-onboarding / cancel-fails` (headless `events`) |
| The `onSubmit` event is fired only for a step that has an `onSubmit` handler | the `events` of `eligibility-screener` and `support-triage` |
| `goTo()` validates the step it leaves and never submits it; the step becomes `"visited"` | `identity-verification / step-list-skips-the-checks`, `payment-confirmation / amount-changed-after-confirmation`, `feedback-form / two-form-level-errors` |
| An aborted signal refuses every navigation without `onError`; `validate()` and `validateAll()` reject | `identity-verification / session-expires` |
| A draft that arrives late is dropped and then overwritten by what was typed | `server-draft / typing-before-the-draft-arrives` |
| A reload during `onComplete` leads to a second submission | `job-application / reload-during-submit` |
| 100% on a wizard that is not finished | `loan-application` (five walkthroughs), `appointment-booking / new-date-new-times` |

## API friction

Not bugs. Things the author of the four hand-written React examples (`examples/react-examples/src/showcase`) had to work around, reported by that author. "Verified" means checked for this log on 2026-12-02 against the built packages or the sources; the rest is as reported.

| What is missing or awkward | What an application does today | Checked |
|---|---|---|
| **`isLastStep` and `canGoNext` on a step whose next step is guarded by the current answer.** With the answer still empty the guarded step is closed, so the slice says `isLastStep: true` and `canGoNext: false`. The button of the docs then reads "Finish", and its `disabled={!canGoNext}` blocks the very click that would show "required". | Never disables Next; decides the label itself. | Verified with `createMachineAndManager`: a two-step wizard whose second step is `enabled: (d) => d.plan === "pro"` gives `{ canGoNext: false, isLastStep: true }` with `plan: ""`. The slice is also a task behind the machine: right after `updateField("plan", "pro")` it still says `isLastStep: true` while `snapshot.progress.isLastStep` is already `false`. |
| **Nothing says "entering the next step", or where the wizard is going.** `isNavigating` is on for the validation, the `onLeave` and the `onEnter` alike. A `pendingStepId` would let a UI show the target with a spinner. | Shows one spinner for everything, or tracks the target in the application. | Verified: the loading slice has `isValidating`, `isSubmitting`, `isNavigating`, `isLoadingStep` and nothing else. |
| **No current step to read after `await goNext()`.** The action resolves a boolean; the step it arrived on is in the next render. | Reads the step in an effect, or compares in the next render. | Verified: `goNext()` resolves `true` / `false`, and no action of a binding returns or exposes the state (`getMachine()` exists on the manager only). |
| **The persistence plugin has no `onSaved` and no `onCleared`**, so "saved" cannot be shown, and **no way to decline a restore** short of `restoreOnInit: false`. | Wraps the storage to see the writes; restores always and asks afterwards, resetting on "discard". | Verified: the configuration has `beforeSave`, `onRestored`, `onRestoreSkipped`, `onRestoreError`, `onSaveError` and no other callback. |
| **`WizardProvider.onDataChange` cannot reach the actions.** It is a prop of the provider, so it is defined above it, where `useWizardActions()` does not work; a dependent field needs `updateData`. | Does without the provider where a field depends on another: one `useWizard()` at the top, passed down as a prop (`appointment-booking/index.tsx`, `product-configurator/index.tsx`). | Verified by the signature `(prevData, nextData, changedFields)`: no actions, no machine. |
| **The provider hooks expose neither the definition nor the context.** `useWizardData()` gives the current step's definition (`currentStep`) and nothing else of either. | Imports the definition and builds the context in the module that renders the provider, and hands on what a child needs. | As reported; that `useWizardData()` returns `currentStep` is checked in use (`job-application/index.tsx`). |
| **`availableSteps` is `[]` on the first render and `canGoPrevious` is stale for a tick.** | Renders the step list from the definition until the slice has arrived. | Verified: the first navigation snapshot of a new manager has `availableSteps: []`; on a wizard restored onto its second step it also has `canGoPrevious: false`, and `true` a task later. Related to FINDING-18. |
| **Validation errors cannot be cleared, and a single field cannot be validated on change.** An error stays next to a field that has been corrected until the next Next. | Hides an error itself once its field has changed (`shared/use-field.ts`). | Verified: the actions are `updateData`, `setData`, `updateField`, `validate`, `validateAll`, `canSubmit`, `submit`, `reset`, `cancel`, `serialize`, `restore`, `goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep`, `preloadStep`. |
| **`useWizardField(wizard, field)` returns a new setter whenever the wizard changes.** | Wraps it, or uses the provider form of the hook. | Verified in the source (`packages/react/src/use-wizard-granular.tsx`), not by a test: the setter is `useCallback(…, [wizard, field])`, and `useWizard()` returns a new object whenever any slice changes, so on every keystroke. It is not "every render": a render with an unchanged wizard keeps the setter. The provider form depends on `updateField` and is stable. |

## Findings

In the order of their ids. The triage table above is the order of importance.

---

## FINDING-1: `WizardData` JSDoc promises that an interface works

**Status: fixed** (2026-12-03, group 8). The JSDoc of `WizardData` in `packages/core/src/types/base.ts` shows a type alias, says why an interface is refused (no implicit index signature, TS2344) and names `extends Record<string, unknown>` for one; the API reference has a `WizardData` entry that says the same (both copies). Tests: `packages/core/tests/types.test.ts` ("wizard data declared as the JSDoc of WizardData shows": a type alias satisfies it, an interface only with `extends Record<string, unknown>`).

**Found in:** stage 1.1, while typing the scenario contract. No walkthrough is affected.

**What I did.** Declared scenario data as an `interface` and passed it to the library, as the JSDoc of `WizardData` in `packages/core/src/types/base.ts` shows:

```ts
/**
 * Any object type with string keys is allowed - no need to extend Record<string, unknown>.
 *
 * @example
 * // Just define a regular interface - it works!
 * interface MyFormData {
 *   name: string;
 *   email: string;
 * }
 */
export type WizardData = { [key: string]: unknown };
```

**What happened.** The code does not compile:

```
error TS2344: Type 'MyFormData' does not satisfy the constraint 'WizardData'.
  Index signature for type 'string' is missing in type 'MyFormData'.
```

**What I expected.** Either the example compiles, or the comment tells the reader to use a `type` alias or `extends Record<string, unknown>`.

TypeScript gives an implicit index signature to a type alias of an object literal type, and not to an interface. The repository already works around this in two ways: `examples/solid-examples/src/wizard/types.ts` uses a type alias and explains why, and `examples/react-examples/src/state-persistence-example.tsx` uses `interface CheckoutData extends Record<string, unknown>`. `AGENTS.md` says wizard data must extend `Record<string, unknown>`. Only the JSDoc says otherwise.

**Reproduction.**

```ts
import { createWizard } from "@wizardkit/core";

interface MyFormData {
	name: string;
	email: string;
}

createWizard<MyFormData>("signup"); // TS2344
```

Replacing `interface MyFormData { … }` with `type MyFormData = { … }` compiles.

**Effect on the catalog.** Scenario data types are type aliases. The README of `examples/scenarios` states the rule.

**Suggested fix.** Correct the JSDoc example to a type alias and name the `extends Record<string, unknown>` alternative for interfaces.

**Verified.** Re-checked on 2026-12-02 with `tsc --noEmit` in `examples/scenarios`: `error TS2344: Type 'MyFormData' does not satisfy the constraint 'WizardData'. Index signature for type 'string' is missing in type 'MyFormData'.` The context helper types have the same defect, see FINDING-33.

---

## FINDING-2: a binding's navigation resolves `true` after a plugin veto

**Status: fixed** (2026-12-03, group 5, decision 12). The machine reports the outcome explicitly: `goNext()`, `goPrevious()`, `goBack()`, `goTo()`, `goToStep()` and `submit()` of `WizardMachine` resolve the new exported type `NavigationOutcome` (`"done" | "vetoed" | "superseded" | "outdated"`, the internal `OperationOutcome` of groups 1 and 2, made public; `packages/core/src/machine/wizard-machine.ts`), and `settled()` in `packages/state/src/actions.ts` resolves `true` for `"done"` only. This was the smallest change that keeps `await machine.goNext()` working: the methods return a value where they returned `undefined`, and only a type annotation that says `Promise<void>` (a helper `() => Promise<void>`, a subclass) has to change. Tests: `packages/core/tests/navigation-outcome.test.ts` ("FINDING-2: a vetoed move resolves vetoed": every kind of navigation, an asynchronous veto, and the Next on the last step, which completes and asks no plugin), `packages/state/tests/navigation-outcome.test.ts` (every action of a binding resolves `false` and nothing is reported). The 12 markers are gone (10 steps of `paywall-step` and the two steps of the probe `plugin-veto`); the vanilla runner's `moved()` maps the outcome the same way; the headless driver now checks the outcome too (a `dropped` step must resolve something other than `"done"`, a plain step `"done"`), so every `dropped` step asserts more headless than before. The harness tests of `dom-driver.test.ts` that used this bug as their example of a marker now reproduce it with a patched reference runner and a placeholder `FINDING-0`.

**Found in:** stage 1.2, while writing the runner probe (`examples/scenarios/src/testing/probe-scenario.ts`). The two vetoed moves of the probe walkthrough `plugin-veto` carry the `knownIssue` marker.

**What I did.** Registered a plugin whose `beforeTransition` returns `false` and called the binding's `goNext()`.

**What happened.** The promise resolved `true`. The wizard stayed on its step. `onError` was not called.

**What I expected.** `false`. The JSDoc of `WizardBindingActions.goNext` in `packages/state/src/actions.ts` says:

> It resolves `true` when the wizard moved (or completed) and `false` when it did not

The React, Vue, Svelte and Solid integration guides and `migrating-to-v2.md` repeat that sentence. None of them lists a veto among the cases. An app that follows the guide (`if (await goNext()) { /* the wizard moved */ }`) takes a vetoed move for a completed one.

The plugin guide (`packages/docs/guide/plugins.md`, "Veto Semantics") says that a vetoed navigation "resolves rather than rejects". That sentence describes `WizardMachine`, whose methods return `Promise<void>`, and it is correct there. The two texts do not contradict each other: a veto can be silent (no error) and still be reported as a move that was not made. The binding wrapper loses the difference, because it maps "the machine's promise resolved" to `true`:

```ts
// packages/state/src/actions.ts
const settled = (operation: Promise<void>): Promise<boolean> =>
	operation.then(
		() => true,
		() => false,
	);
```

**Reproduction.** Against the built packages, from `packages/react`:

```ts
import { createWizard } from "@wizardkit/core";
import { createMachineAndManager, createWizardActions } from "@wizardkit/state";

const definition = createWizard("veto")
	.step("a", (step) => step.next("b"))
	.step("b", (step) => step)
	.build();
const { manager } = createMachineAndManager({
	definition,
	context: {},
	initialData: {},
	getCallbacks: () => ({}),
	plugins: [{ name: "veto", beforeTransition: () => false }],
});
const actions = createWizardActions(manager, () => {});

console.log(await actions.goNext()); // true
console.log(manager.getMachine().snapshot.currentStepId); // "a"
```

The same holds for `goPrevious()`, `goTo()`, `goBack()` and `goToStep()`: they share `settled()`.

**Effect on the catalog.** A walkthrough states a vetoed move with `dropped: true`:

```ts
{ do: "next", dropped: true, expect: { step: "form", banner: null } }
```

`dropped` is the one ending that differs between the environments. On `WizardMachine` the call must resolve, as the plugin guide says. In a runner the binding must report a move that was not made, which is `false`. The step also asserts what is true everywhere: the wizard stays, and no banner and no validation error appear.

The probe walkthrough `plugin-veto` does this for `goNext()` and for `goTo()`. Both steps carry the marker shown at the top of this document, limited to the runners. They fail as announced in all five runners and in the vanilla reference runner, which adapts `WizardMachine` the way the bindings do. Headless the marker does nothing and the steps pass.

Scenario 18 (`paywall-step`) confirms it for a real plugin: ten vetoed moves in seven walkthroughs carry the marker (`paywall-blocks-next`, `paywall-blocks-back`, `paywall-blocks-goto`, `licence-check-double-click`, `downgrade-during-licence-check`, `reload-destroys-the-plugins`, `crm-fails-on-init`), for `goNext()`, `goPrevious()` and `goTo()`, with a synchronous veto and with one that comes after an asynchronous licence check. `paywall-blocks-next` also shows what a veto does not undo: each vetoed Next has validated the step and run its `onSubmit` (the draft is saved once per click).

The workaround for the missing sub-wizard (`nested-wizard`) meets it from another side: an outer wizard cannot hold back a move while the inner one submits by vetoing it, because the binding would report the vetoed move as made.

**Suggested fix.** Either make the bindings resolve `false` when the move was vetoed (the machine has to tell the wrapper, for example by returning whether the navigation was committed), or keep the behaviour and add the veto to the documented cases, with the advice to compare `currentStepId` when a plugin can veto. If the bindings change, remove the two markers. The vanilla runner in `examples/scenarios/tests/fixtures/vanilla-runner.ts` needs the same rule in its `moved()` helper, or its own two steps start to fail.

**Verified.** Re-run on 2026-12-02 against the built packages: `true`, then `a`.

---

## FINDING-3: a binding's navigation resolves `true` after a reset superseded it

**Status: fixed** (2026-12-03, group 5, decision 12), with FINDING-2 and by the same change: a superseded move resolves `"superseded"`, one dropped for its data `"outdated"`, and a binding resolves `false` for both. One rule was added on the way, and it revises the precedence group 1 and the review follow-up had written down (FINDING-39.10): **the announcement is the line.** Once the state change that announces the move or the completion has been delivered (`op.announced`, set after `notifyStateChange()` in `navigateToStep()` and in `complete()`), the operation is `"done"`, also when a listener of that state change, of `onComplete` or a plugin's `afterTransition` ends the session afterwards; only the deliveries after that point are skipped, as before. Without it a binding resolved `false` for a submit that had completed and whose `onComplete` listener reset or unmounted the wizard (the two-hook nested wizard of `react-examples/tests/nested-wizard.test.tsx` does exactly that), and an application that read `false` as "not submitted" would have placed the order again. The test "a move that was made and then reset from the state change that announced it" in `packages/core/tests/session-boundaries.test.ts` expected `"superseded"` and expects `"done"` now; a reset from `onStepEnter`, which comes before the announcement, is still `"superseded"`. Tests: `packages/core/tests/navigation-outcome.test.ts` (a `reset()`, `cancel()`, `restore()` and `destroy()` in every awaited phase of `goNext()` and of a `submit()` on the last step, `goPrevious()` and `goTo()` in three phases, a late failure, `"outdated"` in five phases and for `goTo()` and `submit()`, `"done"` after the announcement), `packages/state/tests/navigation-outcome.test.ts` and the dropped moves of `packages/state/tests/validation-coherence.test.ts`, which now assert `false`. The precedence tests of `session-boundaries.test.ts` read the public result instead of the private `runOperation`. In the catalog the 29 markers are gone (28 steps in 25 walkthroughs and the probe `superseded-navigation`); the pin in `react-examples/tests/scenario-runner.test.tsx` is a plain assertion (`["1:previous:refused", "2:reset:ok"]`).

**Found in:** stage 1.3, by the reviewer of the pilot. The probe walkthrough `superseded-navigation` (`examples/scenarios/src/testing/probe-async-scenario.ts`) carries the `knownIssue` marker.

**What I did.** A two-step wizard whose first step has a validator that answers when the test says so. Called the binding's `goNext()`, waited until the validator was running, called `reset()`, then let the validator answer `{ valid: true }`.

**Revised.** This entry used to hold two things. It keeps the first, the binding's result. The second, a machine that stays busy after the reset and refuses every move without a reason, has another cause and another fix and is **FINDING-35** now. Every marker that named FINDING-3 announces the result (`observed: { result: "ok" }`) and stays here; the unmarked assertions of the lock are listed under FINDING-35. The reproduction below shows both and was run again for the split: the output is unchanged.

**What happened.** The promise of the superseded `goNext()` resolved `true`. The wizard was on its first step and not completed.

**What I expected.** `false` from the superseded call, by the sentence quoted under finding 2: "`true` when the wizard moved (or completed) and `false` when it did not".

The cause is the one of finding 2. `reset()` bumps the machine's generation, the abandoned transition notices it and returns without committing, so the promise of `machine.goNext()` fulfils. That is the documented behaviour of the machine: a superseded operation resumes as a silent no-op. `settled()` in `packages/state/src/actions.ts` maps "fulfilled" to `true`. No plugin is involved.

**Reproduction.** Against the built packages, from `packages/state`, with `node --input-type=module`:

```ts
import { createWizard } from "@wizardkit/core";
import { createMachineAndManager, createWizardActions } from "@wizardkit/state";

let validationStarted;
const started = new Promise((resolve) => (validationStarted = resolve));
let answer;
const definition = createWizard("superseded")
	.step("a", (step) =>
		step.next("b").validate(() => {
			validationStarted();
			return new Promise((resolve) => (answer = resolve));
		}),
	)
	.step("b", (step) => step)
	.build();
const errors = [];
const { manager } = createMachineAndManager({
	definition,
	context: {},
	initialData: {},
	getCallbacks: () => ({ onError: (error) => errors.push(error.message) }),
});
const actions = createWizardActions(manager, () => {});
const machine = manager.getMachine();

const moved = actions.goNext();
await started;
actions.reset();
console.log(manager.getLoadingSnapshot().isNavigating, machine.isBusy); // false true (FINDING-35)
console.log(await actions.goNext()); // false: "busy", and nobody is told (FINDING-35)
answer({ valid: true });
console.log(await moved); // true (this finding)
console.log(machine.snapshot.currentStepId, machine.snapshot.isCompleted); // "a" false
console.log(errors); // []
```

`cancel()` supersedes a navigation the same way. `goPrevious()`, `goTo()`, `goBack()`, `goToStep()` and `submit()` share `settled()`.

**Effect on the catalog.** The probe walkthrough `superseded-navigation` starts `next` and leaves it pending, resets, opens the gate of the validator and collects the action with `{ do: "await", pending: "moving", dropped: true }`. The step is marked for the runners with `observed: { result: "ok" }`. Headless the call resolves, which is what `dropped` asks of the machine. The walkthrough also asserts `loading.isNavigating: false` after the reset, which is documented.

It does not assert the silent refusal that follows the reset: that is FINDING-35.

**Confirmed in many more places.** Nineteen steps in nineteen walkthroughs (eighteen of the catalog and one of the probe) carry the marker now, each for the runners with `observed: { result: "ok" }`. Between them they cover a `reset()` and a `cancel()` during every awaited part of a navigation and of `submit()`:

| Superseded during | By `reset()` | By `cancel()` |
|---|---|---|
| a validator | `flight-check-in / session-timeout-during-lookup`, `stale-answers-do-not-leak`, `expired-session-lookup`; probe `superseded-navigation` | `flight-check-in / cancel-during-seat-check`, `cancel-outruns-seat-check` |
| `onSubmit` | `flight-check-in / reset-while-holding-seat` | `flight-check-in / cancel-while-holding-seat` |
| an async resolver | `loan-application / reset-while-scoring` | |
| a plugin's async `beforeTransition` | `paywall-step / reset-during-licence-check` | |
| `onLeave` | `flight-check-in / reset-while-storing-document`, `expired-session-hooks` (since the fix of FINDING-22, like the three below), `workspace-onboarding / reset-during-save` | |
| the load of a lazy target | `fifty-steps / reset-while-loading` | |
| the target's `onEnter` | `flight-check-in / reset-while-loading-seats` | `appointment-booking / cancel-while-reserving` |
| `onComplete` inside `submit()` / `goNext()` | `flight-check-in / reset-while-issuing`, `payment-confirmation / reset-while-paying`, `eligibility-screener / reset-while-the-decision-is-saved` | `workspace-onboarding / cancel-during-create` |

What the session after the reset is not told, in every one of them: no validation error, no "error" status, no banner (unless the abandoned hook rejects, which is FINDING-22), and no `onStepLeave` / `onSubmit` / `onStepEnter` / `onComplete` event of the abandoned navigation.

**The request of the abandoned operation still goes out.** `reset()` and `cancel()` drop the wizard's interest in a request, not the request: the airline stores a travel document, holds a seat and issues a boarding pass for sessions that are over, and in `payment-confirmation / reset-while-paying` the capture goes through after the reset, so the wizard that paid is an empty form whose `submit()` said `true`. See "Requests that outlive the operation that sent them" under Observations.

**Revised (2026-12-03, with the fix of group 1).** Four more steps carry the marker, in a twentieth walkthrough: the four `await` steps of `flight-check-in / expired-session-hooks` (a reset during `onLeave`, the target's `onEnter`, `onSubmit` and `onComplete`, each followed by the late failure of the request). Until FINDING-22 was fixed the machine rejected there, and a binding resolves `false` for a rejection, which hid this finding on those steps. The machine resolves now, and the binding reports `true`: `observed: { result: "ok" }`, for the `dom` environment, as on the other nineteen. Nothing was changed in the marker of any other step.

The same fix made it show in one more place, which is pinned: `examples/react-examples/tests/scenario-runner.test.tsx`, "FINDING-3: a Back that a Reset supersedes in the same task is logged as a move that was made" (expected `["1:previous:refused", "2:reset:ok"]`, observed `["1:previous:ok", "2:reset:ok"]`). Back on the first step followed by Reset in one task used to end with "No previous step available", reported into the session after the reset (FINDING-22); the Back is superseded without a word now, and the binding takes the call that resolved for a move that was made.

The reproduction above has to be read differently since then: its second line prints `false false` (the reset frees the machine), and its third line, the `goNext()` of the new session, is no longer refused as busy: it starts a validation of its own, which the script never answers, so the script stops there. Without that line it prints `false false`, `true`, `a false`, `[]`, and the `true` is this finding (run on 2026-12-03 against the packages built with the fix of group 1).

**Revised (2026-12-03, with the fix of group 2).** Six more steps carry the marker, in six more walkthroughs: 29 steps in 26 walkthroughs. Since FINDING-8 was fixed, a navigation or a submit whose data changed while it was being decided is dropped, and the machine resolves for it as for a superseded one; a binding reports `true`. The steps are the `await` of the move in `schema-registration / zod-typing-during-next` and `valibot-typing-during-next` (which carried the marker of FINDING-8, with `result: "ok"` among its observations), `flight-check-in / edit-during-lookup`, `eligibility-screener / answer-changed-while-rules-load`, `paywall-step / untick-during-licence-check` and `identity-verification / double-click-during-a-check` (which asserted the move as it was made). Their marker reads "FINDING-3: a binding's navigation resolves true after the move was dropped", `environments: ["dom"]`, `observed: { result: "ok" }`.

For the fix of this finding: the machine knows the outcome since group 1. `runOperation()` returns `"done"`, `"vetoed"`, `"superseded"` or, since group 2, `"outdated"` (dropped for its data) for every navigation and submit, and the public methods drop it.

**Suggested fix.** The same as for finding 2, in the same place (`settled()` in `packages/state/src/actions.ts`): let the machine tell its caller whether a navigation was committed, and resolve `false` when it was vetoed or superseded. See decision 12.

**Verified.** Re-run on 2026-12-02 against the built packages, and once more for the split: `false true`, `false`, `true`, `a false`, `[]`.

---

## FINDING-4: nothing says that the wizard is still entering its first step

**Status: fixed** (2026-12-03, group 8, decision 16). `snapshot.isEntering` (`WizardState.isEntering`) in `packages/core/src/machine/wizard-machine.ts`: `enteringGen` is set by `initializeFirstStep()` (and by `reset()`, before its own state change) when the entry has something to wait for (`entryWillWait()`: an `onEnter`, a lazy load, function guards), and cleared right before the state change that ends the entry, also when it fails (which now emits that state change before the error is reported) or is abandoned; the getter also asks that the session and the step are still the entry's and the machine is alive. A flag, not a lock. `restore()` during the entry drops it, as it already did, and its one state change says `false` (documented in its JSDoc and in `defining-wizards.md`, "When the wizard is ready"). `WizardStateManager` mirrors it into `LoadingState.isEntering` (not a `TrackedLoadingFlag`), and React, Vue, Svelte (store and runes) and Solid expose it. Tests: `packages/core/tests/entry-readiness.test.ts` (construction, reset, cancel, failure, no `onEnter`, a move right after construction, destroy, lazy load and its failure, guard refresh, not serialized, `restore()` during the entry in four forms, a reset during the entry, the plugin facade), `packages/state/tests/entry-readiness.test.ts` (the loading slice, its notifications, restore, a plugin that restores in `onInit`, no lock), `tests/entry-readiness.test.*` in the four bindings. The probes and `server-draft / draft-arrives-late` assert the flag; the harness counts it among the library's busy flags and the runners render it (`data-is-entering`). The other two gaps the entry names: the validation `restore()` started is gone since group 6; the navigation slice of a binding still has no flag, and the harness keeps watching the scenario's code for it.

**Found in:** stage 1.3, while deciding when a walkthrough may look at a wizard. No step carries a marker: there is nothing to assert against, only something missing. The probe walkthrough `gated-entry` records the state of things.

**Revised: a contract gap, not a defect.** Nothing in the documentation says what an application may know about the entry of the first step, so there is no promise this behaviour breaks. What is missing is a decision: decision 16 ("When a wizard is ready") lists the options. The evidence below stands as it was.

**What I did.** Gave the first step an `onEnter` that takes time (it loads something) and looked at the wizard while it ran: right after the wizard was built, and again after `reset()`.

**What happened.** Nothing told the two moments apart from a wizard at rest. `loading.isValidating`, `isSubmitting`, `isNavigating` and `isLoadingStep` were `false`, and so was `machine.isBusy`. The only sign is that `onStepEnter` has not fired yet.

**What I expected.** A flag a UI can show a spinner from, as `isNavigating` is for the `onEnter` of every other step. The first step is entered by `initializeFirstStep()`, which is fire-and-forget and holds no flag. The same is true of two more pieces of background work:

- `restore()` validates the restored step with `void this.validate()`. `isValidating` is only raised by the binding's own `validate()` action.
- The bindings derive `canGoNext`, `canGoPrevious`, `isLastStep` and `availableSteps` asynchronously (`WizardStateManager.computeNavigationStateAsync()`), and nothing says whether the values on screen are the settled ones.

A UI can build the missing flag for the entry from `onStepEnter`, `onReset` and `onError`. That breaks with `restore()`, which supersedes a pending entry silently: `onEnter` has been called, `onStepEnter` never fires, and no other event takes its place. The persistence plugin restores in `onInit`, that is, exactly while the first step is being entered. A "loading" indicator built on `onStepEnter` would spin forever after a page reload with a stored draft.

**Reproduction.** Against the built packages, from `packages/state`, with `node --input-type=module`:

```ts
import { createWizard } from "@wizardkit/core";
import { createMachineAndManager } from "@wizardkit/state";

let finishEntering;
const definition = createWizard("entering")
	.step("a", (step) =>
		step.next("b").onEnter(() => new Promise((resolve) => (finishEntering = resolve))),
	)
	.step("b", (step) => step)
	.build();
const events = [];
const { manager } = createMachineAndManager({
	definition,
	context: {},
	initialData: {},
	getCallbacks: () => ({ onStepEnter: (stepId) => events.push(`enter:${stepId}`) }),
});
const machine = manager.getMachine();
const look = () =>
	console.log(JSON.stringify(manager.getLoadingSnapshot()), machine.isBusy, events);
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

await tick();
look(); // every flag false, isBusy false, [] : onEnter is still running
finishEntering();
await tick();
look(); // the same flags, ["enter:a"]

machine.reset();
await tick();
look(); // the same flags again while onEnter runs for the second time
```

And the entry that `restore()` drops:

```ts
// …the same wizard, built with initialData: { name: "" }…

// What the persistence plugin does in onInit when a draft is stored.
machine.restore({ ...machine.serialize(), data: { name: "Ada" } });
finishEntering();
await tick();
console.log(events); // []: onEnter ran, and onStepEnter never fires
```

**Effect on the catalog.** A walkthrough may only look at a wizard that has stopped working, and the library cannot say when that is. The harness therefore does not ask the library alone. It wraps every function of a scenario's definition (`examples/scenarios/src/work.ts`) and counts a function as running from the moment it returns a promise until that promise settles. A wizard is idle when no action is unsettled, none of the scenario's code is running and the library's own flags are off. This covers the entry, the validation after `restore()` and the navigation slice, and it does not depend on `onStepEnter`.

The wrapper observes: it returns what the function returned, the promise itself and not a copy, so a synchronous guard stays synchronous and the library's timing is unchanged. The one exception is the loader of a lazy step, whose result has to be wrapped as well.

The rule has a blind spot, which is why this is a finding and not only a harness detail: work the library waits for that is not code of the definition. The asynchronous `load()` of a persistence adapter is the case in the catalog. A walkthrough has to state such a condition itself, with `expect.fixture`.

The probe walkthrough `gated-entry` asserts the state of things: with the entry pending, `busy` is `["onEnter:intro"]`, the four loading flags are `false` in every runner and `isBusy` is `false` headless. If the library gains a flag, that step fails and says which one.

**Suggested fix.** Hold a flag while `initializeFirstStep()` runs: `isNavigating` would do, or a new `isEntering`. Raise `isValidating` for the validation `restore()` starts. For the dropped entry, either enter the restored step, or document that `restore()` cancels the pending entry and fire an event a UI can react to.

**More of the same gap.** `server-draft / draft-arrives-late` asserts that `isBusy` and the four loading flags are off while the asynchronous `load()` of a persistence adapter is pending. With such an adapter a draft that arrives after the user has typed is dropped as `"stale"`, and the save that was held back during the load then overwrites the stored draft with the few characters typed (`server-draft / typing-before-the-draft-arrives`). The guide's advice (`await plugin.ready` before enabling interaction) is the only protection, and nothing in a binding's state says that a draft is on its way.

**Verified.** Re-run on 2026-12-02 against the built packages: all four flags `false` and `isBusy` `false` on every look; `[]` for the entry that `restore()` drops.

---

## FINDING-5: a rejecting async resolver or guard is an unhandled rejection on every state change

**Status: fixed** (2026-12-03, group 3). The progress calculation asks through one function, `peekNextStep()` in `packages/core/src/machine/wizard-machine.ts`, and three rules hold there. *Nothing is left unhandled:* a promise that `resolveNextStepSync()` cannot wait for is handed to the peek, which attaches a handler. *A failure is reported once, for the state it was found in:* a callback that throws and a promise that rejects are the same failure and go to `onError` (plugins: phase `"transition"`), outside the call stack of the read, at most once per peek, and only while the wizard is still on that step with that data object and has not been destroyed; a rejection that arrives later is dropped, as the late error of a superseded operation is (decision 15). *Once per step and data:* the answer is kept while the wizard is on the same step with the same data object, so a read after a write that changed neither (a validation verdict, a status, the completion) calls no user code again. That replaces the cache per state version and the "reported once per state version" of FIX F2, and with it the report a binding made "once more" during a `goTo()` that left the step. The navigation that needs the answer asks again and reports its own failure, as before.

Why a rejection is reported and not only swallowed: a callback that throws was reported already, the catalog relies on that report headless, and a guard written as `async` should not behave differently from the same guard written as a plain function. Measured after the fix, for a resolver that throws and for one that rejects alike (the count of `onError` calls): no read `0`, one read `1`, a second read of the same state `1`, a change and a read `2`, `goNext()` refused `3`, a read after the refusal `3` (it was `4`); through `createMachineAndManager()`: mounted `2`, one change `4`, a `validate()` after it `4`. No unhandled rejection in any of them.

**What was not done, and why.** (1) The awaited resolution (`getNextStepId()`, `resolveNextStep()`) is not memoised and does not share the peek's call: a resolver may ask a server, so a memo would hand out a stale answer, and would pin a transient failure, until the data changes, and a navigation must ask at the time it navigates. Only the synchronous peek is kept, by its inputs. An async resolver is therefore still called by the peek and by a binding's navigation slice: through `WizardStateManager`, "the step is shown `2`, after typing three characters `8`, after Next `9`" (it was `10`: the read after the verdict of the Next no longer asks). (2) `WizardStateManager` is unchanged. Its background computation asks the transitions and the guards on its own and reports what fails there, so in a binding a failing resolver is reported twice for a change of the data, once by the machine and once by the slice (before: twice for one that throws; once, plus an unhandled rejection, for one that rejects). One reporter for both needs the machine to own that computation, which is the subject of group 5 (FINDING-18).

The guard half is gone at its root as well: `andGuards`, `orGuards` and `notGuard` are as synchronous as their parts (`packages/core/src/machine/transitions.ts`), so a guard that throws inside a combinator of plain functions throws, and is caught and reported like a plain one.

Tests: `packages/core/tests/speculative-evaluation.test.ts` (every way a transition or the next step's guard can fail, thrown and rejected; once per step and data; dropped after a data change, a move, `reset()`, `cancel()`, `restore()`, `destroy()`; how often user code is called), `packages/core/tests/transitions.test.ts` ("stay synchronous while their parts are"), `packages/state/tests/speculative-evaluation.test.ts` (through the manager: no unhandled rejection while typing, the counts above, nothing during a `goTo()`). The two pins are plain tests: "leaves no rejection unhandled, however often the page reads the progress" in `scenarios/tests/payment-confirmation.test.ts` and "leaves nothing unhandled on a page that reads the progress after every change, and reports the guard once per state" in `scenarios/tests/insurance-quote.test.ts`; the tests next to them that asserted one report (`[NO_ACQUIRER]`) assert two, the read and the navigation. In `examples/scenarios/README.md` the rule "a resolver or a guard that fails throws synchronously" is replaced by what happens now, the section on what `trackWork()` hides says that it would hide a regression (the pins and the library tests are what can see one), and the vanilla reference runner computes its navigation flags only when something they depend on has changed, as the manager does (it started a computation on every state change, the verdict of a `goTo()` included, which reported the failing resolver during the move).

**Found in:** stage 1.3, while walking the catalog for scenario 12 (`payment-confirmation`, "throwing resolver"). Extended to guards by author B (`insurance-quote`). No walkthrough step can carry a marker: an unhandled rejection is not a mismatch of a step.

**Revised: the trigger, stated precisely.** The rejection is dropped **when the synchronous progress calculation inspects a rejecting async transition or guard**, and that calculation runs when `machine.snapshot` is read for a state it has not been computed for yet. It is not "every state change":

- a bare machine whose snapshot nobody reads has no unhandled rejection at all, whatever changes (`0` in the check below, and in `scenarios/tests/insurance-quote.test.ts`, "leaves nothing unhandled on a machine whose snapshot nobody reads");
- one read of the snapshot after a change gives one; two more reads of the same state give none; a change and another read give one more;
- the navigation that needs the answer (`goNext()`) awaits it and reports the failure, with nothing left unhandled.

A binding reads the snapshot on every ordinary update, which is why an application sees one per keystroke. Checked on 2026-12-02 from `packages/state` with a three-step wizard whose second step has `nextResolver(async () => { throw … })`: no read `0`, one read `1`, two more reads of the same state `0`, a change and a read `1`, `goNext()` itself `0`.

**What I did.** Gave a step an `async` `nextResolver` that throws, and changed a field while the wizard was on that step. Later the same with an `enabled` guard that rejects, on the step the current step leads to.

**What happened.** Node reported an unhandled promise rejection with the resolver's error for every state change that is followed by a read of the snapshot. `onError` was not called. Vitest fails a run that has one, and Node exits with code 1 outside a test runner. A binding reads the snapshot itself on every state change, so there typing one character is enough.

**What I expected.** Nothing at all until the wizard navigates. `goNext()` then reports the error through `onError` and rejects, which it does.

`WizardMachine.snapshot` computes `progress`, and for `progress.isLastStep` it tries to resolve the next step synchronously (`resolveNextStepSync()` in `packages/core/src/machine/wizard-machine.ts`). It calls the resolver, sees a promise, answers "unknown" and lets the promise go. A resolver that throws synchronously is caught there and recorded; one that returns a rejected promise is not. The guard of the step the resolver leads to is called by the same code (`evaluateGuardSync()`) and dropped in the same way.

**The original reproduction did not reproduce as written.** The script logged in stage 1.3 changed a field and never read `machine.snapshot`; its comment promised `1 []` after `updateField`. Re-run on 2026-12-02 it printed `0 []`, `0 []`, `0 ["The payment provider is down"]`: the progress is computed when the snapshot is read, and that script read nothing. The defect is real, the script was wrong about when it shows. The corrected script reads the snapshot, as any UI does, and also goes through the manager every binding wraps.

**Reproduction.** Against the built packages, from `packages/state`, with `node --input-type=module`:

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";
import { createMachineAndManager, createWizardActions } from "@wizardkit/state";

const unhandled = [];
process.on("unhandledRejection", (reason) => unhandled.push(reason.message));
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const build = () =>
	createWizard("resolver")
		.step("a", (step) =>
			step.nextResolver(async () => {
				throw new Error("The payment provider is down");
			}),
		)
		.step("b", (step) => step)
		.build();

// 1. The machine alone, as an application without a binding uses it.
{
	const errors = [];
	const machine = new WizardMachine(build(), {}, { amount: 0 }, {
		onError: (error) => errors.push(error.message),
	});
	await tick();
	console.log("machine, built, nobody looked:   ", unhandled.length, errors);
	machine.updateField("amount", 1);
	await tick();
	console.log("machine, a change, nobody looked:", unhandled.length, errors);
	machine.snapshot; // what any UI does to render
	await tick();
	console.log("machine, one snapshot read:      ", unhandled.length, errors);
	machine.updateField("amount", 2);
	machine.snapshot;
	await tick();
	console.log("machine, a change and a read:    ", unhandled.length, errors);
	await machine.goNext().catch(() => {});
	await tick();
	console.log("machine, goNext() refused:       ", unhandled.length, errors);
}

// 2. Through the manager every binding wraps: it reads the snapshot itself.
{
	unhandled.length = 0;
	const errors = [];
	const { manager } = createMachineAndManager({
		definition: build(),
		context: {},
		initialData: { amount: 0 },
		getCallbacks: () => ({ onError: (error) => errors.push(error.message) }),
	});
	const actions = createWizardActions(manager, () => {});
	await tick();
	console.log("binding, mounted:                ", unhandled.length, errors.length);
	actions.updateField("amount", 1);
	await tick();
	console.log("binding, typed one character:    ", unhandled.length, errors.length);
	actions.updateField("amount", 2);
	actions.updateField("amount", 3);
	await tick();
	console.log("binding, typed two more:         ", unhandled.length, errors.length);
}
```

```
machine, built, nobody looked:    0 []
machine, a change, nobody looked: 0 []
machine, one snapshot read:       1 []
machine, a change and a read:     2 []
machine, goNext() refused:        2 [ 'The payment provider is down' ]
binding, mounted:                 1 1
binding, typed one character:     2 2
binding, typed two more:          4 4
```

Without the `unhandledRejection` listener the script ends at the first snapshot read with the resolver's stack trace.

**Guards.** The stage 1.3 entry said: "An `enabled` guard that rejects was tried, as a plain `async` function and built with `andGuards`: it is reported through `onError` and leaves no unhandled rejection." That holds while the guard is evaluated by a navigation or by `refreshGuardStatuses()`. It does not hold for the guard of the step the current step leads to, which `resolveNextStepSync()` calls too. And `andGuards`, `orGuards` and `notGuard` return an `async` function whatever their parts are, so a guard that throws synchronously inside a combinator rejects: the advice "throw synchronously" cannot be followed for it.

```ts
import { andGuards, createWizard, WizardMachine } from "@wizardkit/core";

const unhandled = [];
process.on("unhandledRejection", (reason) => unhandled.push(reason.message));
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

const rulesMissing = () => {
	throw new Error("Underwriting rules are unavailable");
};
const run = async (label, guard) => {
	unhandled.length = 0;
	const errors = [];
	const definition = createWizard("guard")
		.step("a", (step) => step.next("b"))
		.step("b", (step) => step.enabled(guard).next("c"))
		.step("c", (step) => step)
		.build();
	const machine = new WizardMachine(definition, {}, { n: 0 }, {
		onError: (error) => errors.push(error.message),
	});
	await tick();
	console.log(label, "built:              unhandled", unhandled.length, "onError", errors.length);
	machine.snapshot;
	await tick();
	console.log(label, "snapshot read:      unhandled", unhandled.length, "onError", errors.length);
	machine.updateField("n", 1);
	machine.snapshot;
	await tick();
	console.log(label, "change + snapshot:  unhandled", unhandled.length, "onError", errors.length);
};
await run("sync guard that throws |", rulesMissing);
await run("andGuards(ok, throws)  |", andGuards(() => true, rulesMissing));
await run("async guard that throws|", async () => rulesMissing());
```

```
sync guard that throws | built:              unhandled 0 onError 1
sync guard that throws | snapshot read:      unhandled 0 onError 2
sync guard that throws | change + snapshot:  unhandled 0 onError 3
andGuards(ok, throws)  | built:              unhandled 0 onError 1
andGuards(ok, throws)  | snapshot read:      unhandled 1 onError 1
andGuards(ok, throws)  | change + snapshot:  unhandled 2 onError 1
async guard that throws| built:              unhandled 0 onError 1
async guard that throws| snapshot read:      unhandled 1 onError 1
async guard that throws| change + snapshot:  unhandled 2 onError 1
```

A binding reads the snapshot on every state change, so there every change on the step before the guarded one leaves one. The same wizard through `createMachineAndManager()`, with `andGuards(ok, throws)`, as author B measured it (not re-run by me in this form):

```
mounted:      unhandled 1 onError 2
three changes: unhandled 4 onError 5
```

**The harness hides this finding from every walkthrough.** `trackWork()` (`examples/scenarios/src/work.ts`) observes every promise a function of the definition returns with `result.then(onDone, onDone)`, which is a rejection handler. The promise the machine drops is therefore handled, headless and in every runner, and the console stays quiet. Two walkthroughs have such code and pass everywhere: `payment-confirmation / no-acquirer-async-routing` (an `async` resolver that rejects) and `insurance-quote / rules-unavailable` (a guard that throws inside `andGuards(…, orGuards(…))`). An application has no such wrapper and gets the unhandled rejections of the scripts above from the same definitions. The stage 1.3 sentence "a scenario cannot have an `async` resolver that rejects: its walkthroughs would fail in every environment" was wrong for this reason.

**Pinned by.** Two pins on bare machines built from the scenarios, each with the reasons of the rejections as the recorded value, so that a different count is a different result:

- the resolver half, `examples/scenarios/tests/payment-confirmation.test.ts`, "FINDING-5: the rejections of the resolver that the progress calculation drops are unhandled": expected `[]`, observed two rejections with the resolver's message (one edit and one refused Next, two reads of a new state);
- the guard half, new in the closing pass, `examples/scenarios/tests/insurance-quote.test.ts`, "FINDING-5: the rejections of the guard that the progress calculation drops are unhandled": the guard `andGuards(insuresLife, orGuards(reachesExamAge, smokes))` of `insurance-quote` with the underwriting rules unavailable, on a machine whose snapshot is read after every change, as a page does. Expected `[]`, observed three rejections with "The underwriting rules for life insurance are unavailable".

Next to each: the same run through `trackWork()` leaves none, and for the guard the same run without a read of the snapshot leaves none either.

**Suggested fix.** In `resolveNextStepSync()` and in `evaluateGuardSync()`, attach a no-op rejection handler to a promise that is dropped (`void promise.catch(() => {})`): the navigation that needs the answer calls the resolver or the guard again and reports the failure.

**Verified.** Both scripts re-run on 2026-12-02 against the built packages; the outputs above are what they printed.

---

## FINDING-6: a validation overtaken by a newer one of the same step still writes its result

**Status: fixed** (2026-12-03, group 2). The validation state has an owner: `validationRun` in `packages/core/src/machine/wizard-machine.ts`, the number of the latest `runValidation()`. A standalone `validate()` writes its answer (and fires `onValidation`) only while its run is still the latest; otherwise it resolves what its validator answered and writes nothing. The validation of a navigation or a submit writes whenever the data is still what its validator was given (see FINDING-8): the operation holds the lock, the step cannot have changed, and the verdict it acts on is what the state must show, also when a `validate()` started after it. An overtaken validation whose validator throws is still reported. Tests: `packages/core/tests/validation-coherence.test.ts`, "a validation overtaken by a newer one of the same step" (two and three validations out of order, a late "valid" after a refusal, a late exception, a move that validated later), and `packages/state/tests/validation-coherence.test.ts` for the validation slice of a binding. In the catalog the four markers are gone (`schema-registration / *-stale-answer-overwrites-newer`, `*-stale-pass-hides-an-error`); the second walkthrough also asserts that the late "valid" leaves no banner.

**Revised (2026-12-03, review follow-up, FINDING-39, decision C).** "The latest validation writes" decides between `validate()` calls. The validation of a navigation or a submit is the documented exception: it publishes the verdict it acts on whenever the data is still what it validated, also when a `validate()` started after it answered first, so that a refused move always shows why. The implementation was this already; the API reference, the guides and the changesets had promised "and by no other" and are corrected. Tests: `packages/core/tests/validation-coherence.test.ts`, "the validation of an operation and a newer validate() about the same data".

**Reported as:** FINDING-A1, variations 1 and 2 (author A, `schema-registration`). Variation 3 of that report is FINDING-7.

**What I did.** A step whose validator asks a service whether a username is free, one gate per name.

1. `validate()` for "ada" (taken), then the name changed to "grace", then `validate()` again. The second answer arrives first.
2. `validate()` for "grace", the name changed to "ada", `goNext()` (refused: "ada" is taken). Then the answer for "grace" arrives.

**What happened.**

1. The older answer replaced the newer one: `isValid: false` and "ada is already taken" for a field that holds "grace".
2. The older answer replaced the refusal: `isValid: true`, no errors, and the step's status went from `"error"` back to `"active"`, for a name that is taken.

**What I expected.** The answer to a question nobody is asking any more is dropped. The library already does that for `reset()`, `cancel()` and `restore()`: "that call is superseded and still resolves, without writing its result into state" (`packages/docs/guide/solid-integration.md`, "Error handling"). `isValid` is documented as "Is current step valid?" (`react-integration.md`), and the status table of `core-concepts.md` says `error ──(validate() passes)──▶ active`, which presumes the validation was about the step's data.

`runValidation()` in `packages/core/src/machine/wizard-machine.ts` captures `this.generation` before it awaits the validator and writes unless the generation changed. Only `reset()`, `cancel()` and `restore()` change it. A second `runValidation()` does not.

**One defect or two?** FINDING-6 and FINDING-7 are the same missing check at the same place, the lines after `await validator(...)` in `runValidation()`, for two conditions that need two different tests:

| Condition | Needs | Closes |
|---|---|---|
| a newer validation of the same step has started (this finding) | a sequence number per `runValidation()` | `*-stale-answer-overwrites-newer`, `*-stale-pass-hides-an-error`, and `*-stale-answer-on-next-step` (there the `goNext()` that left the step validated after the stale call) |
| the wizard is on another step (FINDING-7) | the step id the validation started for, compared after the `await` (the variable exists: `currentStepId`) | `*-stale-answer-on-next-step`, `flight-check-in / validate-then-back`, `fifty-steps / leave-while-validating` |

Neither check alone closes all six walkthroughs: a Back does not validate, so no newer validation exists in `validate-then-back`, and two validations of one step never change the step. They are logged as two findings so that each marker can go when its condition is handled. One fix that does both ("write only when this is still the latest validation of the step the wizard is on") closes both.

**Reproduction.** From `packages/state`. The script runs all three variations of the original report; the third is FINDING-7.

```ts
import { createWizard } from "@wizardkit/core";
import { createMachineAndManager, createWizardActions } from "@wizardkit/state";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function build() {
	const waiting = new Map();
	const answer = (name) => waiting.get(name)();
	const definition = createWizard("stale")
		.step("account", (step) =>
			step.next("password").validate(async (data) => {
				const name = data.username;
				await new Promise((resolve) => waiting.set(name, resolve));
				return name === "ada"
					? { valid: false, errors: { username: '"ada" is already taken' } }
					: { valid: true };
			}),
		)
		.step("password", (step) => step)
		.build();
	const { manager } = createMachineAndManager({
		definition,
		context: {},
		initialData: { username: "" },
		getCallbacks: () => ({}),
	});
	const actions = createWizardActions(manager, () => {});
	const look = (label) => {
		const state = manager.getStateSnapshot();
		console.log(
			`${label}:`,
			JSON.stringify({
				step: state.currentStepId,
				username: state.data.username,
				...manager.getValidationSnapshot(),
				status: state.stepStatuses.account,
			}),
		);
	};
	return { actions, answer, look };
}

console.log("1. Two validations of one step, answered out of order");
{
	const { actions, answer, look } = build();
	await tick();
	actions.updateField("username", "ada");
	const first = actions.validate();
	actions.updateField("username", "grace");
	const second = actions.validate();
	await tick();
	answer("grace");
	await second;
	look("   the newer answer");
	answer("ada");
	await first;
	look("   the older answer");
}

console.log('2. A late "valid" for another name clears the error and the mark');
{
	const { actions, answer, look } = build();
	await tick();
	actions.updateField("username", "grace");
	const first = actions.validate();
	actions.updateField("username", "ada");
	const refused = actions.goNext();
	await tick();
	answer("ada");
	console.log("   goNext() resolved", await refused);
	look("   after the refused move");
	answer("grace");
	await first;
	look("   the older answer");
}

console.log("3. A validation answered after the step was left");
{
	const { actions, answer, look } = build();
	await tick();
	actions.updateField("username", "ada");
	const stale = actions.validate();
	actions.updateField("username", "grace");
	const moved = actions.goNext();
	await tick();
	answer("grace");
	console.log("   goNext() resolved", await moved);
	look("   on the next step");
	answer("ada");
	await stale;
	look("   the older answer");
}
```

```
1. Two validations of one step, answered out of order
   the newer answer: {"step":"account","username":"grace","isValid":true,"status":"active"}
   the older answer: {"step":"account","username":"grace","isValid":false,"validationErrors":{"username":"\"ada\" is already taken"},"status":"active"}
2. A late "valid" for another name clears the error and the mark
   goNext() resolved false
   after the refused move: {"step":"account","username":"ada","isValid":false,"validationErrors":{"username":"\"ada\" is already taken"},"status":"error"}
   the older answer: {"step":"account","username":"ada","isValid":true,"status":"active"}
3. A validation answered after the step was left
   goNext() resolved true
   on the next step: {"step":"password","username":"grace","isValid":true,"status":"completed"}
   the older answer: {"step":"password","username":"grace","isValid":false,"validationErrors":{"username":"\"ada\" is already taken"},"status":"completed"}
```

**Affected.** `WizardMachine`, the vanilla reference runner and all five runners (React also under StrictMode), identically: the markers have no scope.

**Pinned by.** `schema-registration / zod-stale-answer-overwrites-newer`, `valibot-stale-answer-overwrites-newer` (`observed: { isValid: false, errors: { username: '"ada" is already taken' } }`) and `zod-stale-pass-hides-an-error`, `valibot-stale-pass-hides-an-error` (`observed: { isValid: true, errors: {}, "statuses.account": "active" }`). Each walkthrough then goes on with steps that hold with and without the bug: a `next` validates again, so the wrong verdict lasts until then.

**Suggested fix.** Give every `runValidation()` a sequence number and write only when it is still the latest.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-7: a validation that ends after the wizard has moved on writes its result onto the new step

**Status: fixed** (2026-12-03, group 2). The same owner as for FINDING-6: a move that is committed bumps `validationRun` (`navigateToStep()`, at the commit that resets `isValid` and `validationErrors` for the step it arrives on), so a validation of the step that was left is overtaken and writes nothing, in either direction of the damage. It resolves what its validator answered; an exception is still reported. A step that was left and entered again does not get the late answer either. Tests: `packages/core/tests/validation-coherence.test.ts`, "a validation that ends after the wizard has moved": after `goPrevious()`, `goBack()`, `goTo()` with and without lifecycle, the late "valid" over a refused step, leaving and coming back, a late exception, and `validate()` and `goPrevious()` waiting for the same lazy chunk; `packages/state/tests/validation-coherence.test.ts` for a binding. In the catalog the four markers are gone (`fifty-steps / leave-while-validating`, `flight-check-in / validate-then-back`, `schema-registration / *-stale-answer-on-next-step`); `leave-while-validating` goes on for two steps and finds, by a `next` on the step, what the abandoned validation had found. The re-target that the JSDoc of `validate()` documents (the wizard moves **during the load** of a lazy step: the new current step is validated instead) is unchanged.

**Reported as:** FINDING-H1 (author H, `fifty-steps`), FINDING-E4 (author E, `flight-check-in`) and variation 3 of FINDING-A1 (author A, `schema-registration`), independently. The text and the reproductions are author H's, who has both directions of the damage and a form that needs no slow validator.

**What I did.** Called `validate()` on a step whose validator takes time, and moved to another step with `goPrevious()` before the validator answered. `validate()` is not a navigation: it does not take the busy lock, so the wizard lets the user leave. In the scenario nothing is slow on purpose: the step is lazy, `validate()` and `goPrevious()` both wait for its chunk, and when the chunk arrives the composed validator (`combineValidators`, which is `async`) needs a few microtasks more than the navigation.

**What happened.** The wizard was on the step it had moved to and showed the validation result of the step it had left:

- an invalid result put `isValid: false` and the other step's `validationErrors` onto the new step;
- a valid result did the opposite damage: it set `isValid: true`, removed the `validationErrors` of the new step and turned its `"error"` status back into `"active"`, although that step had just failed its own validation.

`onValidation` fired with the result as well.

**What I expected.** The result of a validation belongs to the step that was validated. Once the wizard is on another step, a late answer must not be written to the state (the promise may still resolve with it). That is what the machine already does in the two neighbouring cases:

- `reset()` / `cancel()` / `restore()` during the awaited validator: "Return the computed result but do NOT clobber the fresh state or emit against it" (`runValidation()` in `packages/core/src/machine/wizard-machine.ts`, FIX F6);
- a move during the *load* of a lazy step, in the JSDoc of `validate()`: "If the user moves to another step while that load is pending, the step they left is not validated: the result is the validation of the NEW current step."

`runValidation()` compares only the generation after `await validator(...)`. A navigation does not bump the generation, and the code then reads `this.state.currentStepId` again for the `"error"` → `"active"` reset, so it works on whatever step is current by then.

A realistic way to get there without lazy steps: a field-level check on blur (`validate()` with a validator that asks a server, as in scenario 3), and a user who presses Back while it is running.

**Reproduction.** Against the built packages, from `packages/state`, with `node --input-type=module`. The validator of `b` answers when the script says so:

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";

let answer;
const definition = createWizard("stale-validation")
	.step("a", (step) => step.next("b"))
	.step("b", (step) =>
		step.validate(() => new Promise((resolve) => (answer = resolve))),
	)
	.build();
const machine = new WizardMachine(definition, {}, { name: "" });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

await machine.goNext(); // on "b"
const checking = machine.validate(); // b's validator is running
await tick();
await machine.goPrevious(); // the user goes back to "a" meanwhile
console.log(machine.snapshot.currentStepId, machine.snapshot.isValid, machine.snapshot.validationErrors);
answer({ valid: false, errors: { name: "Name is required on step b" } });
await checking;
await tick();
const { currentStepId, isValid, validationErrors, stepStatuses } = machine.snapshot;
console.log(currentStepId, isValid, validationErrors, stepStatuses);
```

Output:

```
a true undefined
a false { name: 'Name is required on step b' } { a: 'completed', b: 'visited' }
```

The second effect, a late *valid* answer that wipes the errors of the step the wizard is on:

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";

let answer;
const definition = createWizard("stale-validation")
	.step("a", (step) => step.next("b").required("name"))
	.step("b", (step) =>
		step.validate(() => new Promise((resolve) => (answer = resolve))),
	)
	.build();
const machine = new WizardMachine(definition, {}, { name: "Ada" });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const look = () => {
	const { currentStepId, isValid, validationErrors, stepStatuses } = machine.snapshot;
	console.log(currentStepId, isValid, validationErrors, stepStatuses);
};

await machine.goNext(); // on "b"
const checking = machine.validate(); // the validator of "b" is running
await tick();
await machine.goPrevious(); // back on "a" meanwhile
machine.updateField("name", "");
await machine.goNext().catch(() => {}); // refused: "a" is invalid now
look();
answer({ valid: true }); // "b" was fine
await checking;
await tick();
look();
```

Output:

```
a false { name: 'name is required' } { a: 'error', b: 'visited' }
a true undefined { a: 'active', b: 'visited' }
```

And the form the scenario meets, with no slow validator at all: a lazy step, `validate()` and `goPrevious()` waiting for the same chunk.

```ts
import { combineValidators, createValidator, createWizard, requiredFields, WizardMachine } from "@wizardkit/core";

let arrive;
const definition = createWizard("leave-while-validating")
	.step("a", (step) => step.next("b"))
	.step("b", (step) =>
		step.lazy(
			() =>
				new Promise((resolve) => {
					arrive = () =>
						resolve({
							validate: combineValidators(
								requiredFields("name"),
								createValidator((data) => data.name !== "x", "not x", "name"),
							),
						});
				}),
		),
	)
	.build();
const machine = new WizardMachine(definition, {}, { name: "" });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

await machine.goTo("b", { skipLifecycle: true }); // on "b", its chunk not loaded
const checking = machine.validate(); // waits for the chunk of "b"
const leaving = machine.goPrevious(); // waits for the same chunk
await tick();
arrive();
await leaving;
console.log("validate() resolved", await checking);
await tick();
const { currentStepId, isValid, validationErrors } = machine.snapshot;
console.log({ currentStepId, isValid, validationErrors });
```

Output:

```
validate() resolved { valid: false, errors: { name: 'name is required' } }
{
  currentStepId: 'a',
  isValid: false,
  validationErrors: { name: 'name is required' }
}
```

With a plain synchronous validator (`requiredFields("name")` alone) the same script ends clean (`isValid: true`, no errors), because the validation then writes before the navigation commits and the commit clears it. So the outcome depends on how many microtasks the validator takes.

Author A's variation (a `validate()` answered after a `goNext()` left the step) is the third block of the reproduction under FINDING-6: the password step shows `isValid: false` and an error with the key `username`. Author E's (a seat check answered after Back) prints:

```
back on the passenger step: step passengers, isValid true, errors undefined
the seat check answered: step passengers, isValid false, errors {"seat":"Seat 14C has just been taken"}
```

**Where it shows.** `WizardMachine` headless, the vanilla reference runner and all five runners (React plain and StrictMode, Vue, Svelte runes, Svelte store, Solid): the marked steps fail identically everywhere. A runner renders the stray error outside the fields (contract rule 12).

**Pinned by.** Each step expects the step the wizard is on to be as valid as it was, and the marker announces both the errors and `isValid`:

- `fifty-steps / leave-while-validating`: `observed: { isValid: false, errors: ["q30"] }`;
- `flight-check-in / validate-then-back`: `observed: { isValid: false, errors: { seat: "Seat 14C has just been taken. Choose another one." } }`;
- `schema-registration / zod-stale-answer-on-next-step`, `valibot-stale-answer-on-next-step`: `observed: { isValid: false, errors: { username: '"ada" is already taken' } }`.

The second direction (a late *valid* answer that wipes the errors and the `"error"` status of the step the wizard is on) has no walkthrough; the second script above is its only record.

**Relation to FINDING-6.** The same place in `runValidation()`, another condition: see the table there.

**Suggested fix.** In `runValidation()`, remember the step id the validator was started for and, after the `await`, treat "the wizard is on another step" like "superseded": return the result, write nothing, emit nothing. (Re-targeting to the new step, as the load path does, is the other option, but a validation nobody asked for on the new step would show errors on a step the user has only just entered.)

**Verified.** All three scripts of author H and the script of author E re-run on 2026-12-02 against the built packages: the outputs above are what they printed, character for character.

---

## FINDING-8: navigation and `submit()` go on with data that was never validated

**Status: fixed** (2026-12-03, group 2, decision 4). An operation that validates (`goNext`, `goTo` without `skipValidation`, `submit`) remembers the revision of the data its validator was given: `dataRevision` in `packages/core/src/machine/wizard-machine.ts`, bumped by every `updateField` / `updateData` / `setData` that changes a top-level field (what `onDataChange` reports), and kept as `op.validation.dataRevision` on the `Operation` of group 1. After every `await` up to the commit the operation asks `droppedAs(op)`, which answers `"superseded"` as before or, new, `"outdated"`; it then stops with that as its internal outcome. Every await was decided the same way, because each of them is followed by user code with side effects or by the commit: a change during the validator (the verdict is not written, an invalid one does not mark the step or get reported, an exception is reported), during `onSubmit`, an async resolver, the guard of `goTo()`, the load of a lazy target, a plugin's `beforeTransition` (the plugins after it are not asked; a veto stays a veto), the replay of a pending initial entry, `onLeave`, and `onComplete` (the wizard is not completed, no `onComplete` event, no plugin `onComplete`). A change during the `onEnter` of the target comes after the commit and drops nothing. `goPrevious`, `goBack` and `goTo` with `skipValidation` validate nothing and are never outdated. The revision is taken at the call of the validator, so a change during the load of a lazy current step is simply what the validator sees, and a dependent field written by an `onDataChange` listener (synchronously, inside the write before it) is part of the data. No automatic retry. Tests: `packages/core/tests/data-changed-operations.test.ts` (every phase of `goNext()`, `goTo()`, `goNext()` and `submit()` on the last step; what is not dropped; an invalid and a throwing validator; a veto; dependent fields; no-op writes; a hook that writes; a change during `onComplete`), `packages/state/tests/validation-coherence.test.ts` (through the actions of a binding). In the catalog: see decision 4 under "Decisions taken". What a binding resolves for a dropped move is FINDING-3.

**Revised (2026-12-03, review follow-up, FINDING-39, decisions A and B).** A change during `onComplete` no longer drops the completion: the payload is captured before the handler is called, and once the handler has answered the wizard is completed. `onSubmit` may return a patch of the data, which is the operation's own write and drops nothing. A request of a dropped operation that fails is dropped with it instead of being reported. And the drop happens when the code the operation is waiting for returns: a change does not free a wizard that is waiting for a hook, as some texts of this fix had said. See the entry of FINDING-39.

**Reported as:** FINDING-A2 (author A, `schema-registration`), as a defect. Authors E, C and G met the same behaviour, did not call it a defect and wrote it down as an observation, with walkthroughs that assert it **as it is**. Kind: behaviour or docs; see "Decisions needed", where this is the clearest case of the catalog encoding two answers.

**What I did.** Pressed Next with a free name, changed the name to a taken one while the service was thinking, then let the service answer.

**What happened.** `goNext()` resolved `true` (the machine: fulfilled). The wizard was on the next step with the taken name in its data and the step marked `"completed"`. The same on a last step: `submit()` completed the wizard, and `onComplete` received the name that was never validated.

**What I expected.** The step is not left with data nobody validated: the move is refused, or the validation runs again. `recipes/react-hook-form-zod.md` puts the contract in one sentence: "`validateWithSchema` blocks `goNext()` until the step's data passes its schema." `core-concepts.md` calls `completed` "Successfully submitted via `goNext()`".

An app can avoid this by disabling its inputs while `isNavigating` or `isSubmitting` is on. Nothing in the guides says it must, and the generic runner of the catalog never disables a control.

`goNext()`, `goTo()` and `submit()` call `runValidation()`, which reads `this.state.data` once, and then continue with `this.state.data` as it is afterwards.

**Reproduction.** From `packages/state`:

```js
import { createWizard } from "@wizardkit/core";
import { createMachineAndManager, createWizardActions } from "@wizardkit/state";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function build(steps) {
	const waiting = new Map();
	const completed = [];
	const validate = async (data) => {
		const name = data.username;
		await new Promise((resolve) => waiting.set(name, resolve));
		return name === "ada"
			? { valid: false, errors: { username: '"ada" is already taken' } }
			: { valid: true };
	};
	const builder = createWizard("typing");
	if (steps === 2) {
		builder
			.step("account", (step) => step.next("password").validate(validate))
			.step("password", (step) => step);
	} else {
		builder.step("account", (step) => step.validate(validate));
	}
	const definition = builder
		.onComplete((data) => {
			completed.push(data.username);
		})
		.build();
	const { manager } = createMachineAndManager({
		definition,
		context: {},
		initialData: { username: "" },
		getCallbacks: () => ({}),
	});
	return {
		actions: createWizardActions(manager, () => {}),
		answer: (name) => waiting.get(name)(),
		manager,
		completed,
	};
}

console.log("1. goNext() while the user keeps typing");
{
	const { actions, answer, manager } = build(2);
	await tick();
	actions.updateField("username", "grace");
	const moved = actions.goNext(); // validates "grace"
	await tick();
	actions.updateField("username", "ada"); // taken, and never validated
	answer("grace");
	console.log("   goNext() resolved", await moved);
	const state = manager.getStateSnapshot();
	console.log("  ", JSON.stringify({ step: state.currentStepId, username: state.data.username, status: state.stepStatuses.account }));
}

console.log("2. submit() on the last step while the user keeps typing");
{
	const { actions, answer, manager, completed } = build(1);
	await tick();
	actions.updateField("username", "grace");
	const submitted = actions.submit();
	await tick();
	actions.updateField("username", "ada");
	answer("grace");
	console.log("   submit() resolved", await submitted);
	console.log("  ", JSON.stringify({ isCompleted: manager.getStateSnapshot().isCompleted, onCompleteGot: completed }));
}
```

```
1. goNext() while the user keeps typing
   goNext() resolved true
   {"step":"password","username":"ada","status":"completed"}
2. submit() on the last step while the user keeps typing
   submit() resolved true
   {"isCompleted":true,"onCompleteGot":["ada"]}
```

**Effect on the catalog.** `schema-registration`, walkthrough `*-typing-during-next`: `next` is left pending behind the gate of the name, the name is changed with `fill`, the gate is released, and the action is collected with `refused: true` and `step: "account"`. The walkthrough ends there, because nothing after that step holds in both worlds. If the fix drops the move silently instead of refusing it, the step needs `dropped: true`.

**The same in other places.** Not only a validator opens the window. Every awaited part of a navigation does, and the three other reports show a different consequence each:

- *A validator* (author E, `flight-check-in / edit-during-lookup`): the booking `QK7M2P` is looked up, the reference is changed to one that does not exist, the lookup answers "found", and the wizard is on the passenger step with the unknown reference and the booking step "completed".
- *An async resolver* (author C, `eligibility-screener / answer-changed-while-rules-load`): the resolver decides on the data of the moment it was called, `onComplete` gets the data as it is when it runs. The wizard ends early because 2000 was above the limit and reports an income of 1500, which is below it. From `packages/state`, re-run on 2026-12-02:

  ```ts
  import { createWizard, WizardMachine } from "@wizardkit/core";
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
  let answer;
  const completedWith = [];
  const definition = createWizard("race")
  	.step("household", (s) => s.nextResolver(async (data) => {
  		const limit = await new Promise((resolve) => (answer = resolve));
  		return data.income > limit ? null : "contact";
  	}))
  	.step("contact", (s) => s)
  	.onComplete((data) => { completedWith.push(data.income); })
  	.build();
  const machine = new WizardMachine(definition, {}, { income: 2000 });
  await tick();
  const moving = machine.goNext();
  await tick();
  machine.updateField("income", 1500); // corrected while the limit is looked up
  answer(1800);
  await moving;
  console.log("O4", machine.snapshot.currentStepId, machine.snapshot.isCompleted, "onComplete saw income", completedWith);
  ```

  ```
  O4 household true onComplete saw income [ 1500 ]
  ```
- *A plugin's async `beforeTransition`* (author G, `paywall-step / untick-during-licence-check`): the target of a navigation and its `enabled` guard are resolved before the plugins are asked. The data changes while the licence check runs, and the wizard still lands on the resolved target, although its guard is false by then: status `"active"` on a step the binding's `availableSteps` does not list. A related trap for plugin authors: `event.data` of a transition is the data the move started with, so a plugin that decides after an `await` has to read `machine.snapshot.data` (`downgrade-during-licence-check`).

`updateField()` is accepted while a navigation is in flight, and nothing in the guides says an application must disable its inputs while `isNavigating` or `isSubmitting` is on. The generic runner never disables a control (contract rule 4), which is how the walkthroughs get there.

**Pinned by.** `schema-registration / zod-typing-during-next`, `valibot-typing-during-next`: the awaited `next` is expected `refused` with `step: "account"`; the marker announces `{ result: "ok", step: "password" }`. The three walkthroughs named above assert today's behaviour without a marker and would have to be rewritten if this is fixed.

**Suggested fix.** Remember the `data` reference the validation started with. When it has changed by the time the validator returns, validate again or refuse the move.

**Revised: which data reaches the hooks.** Option (b) of decision 4 reads "a navigation is decided on the data it started with". That is not what happens today either. The validator judges the data the operation started with; everything after it reads the data again. Checked on 2026-12-02 on a one-step wizard whose validator waits, with the name changed from `"valid"` to `""` during the wait:

```
validated "valid" | onSubmit got "" | onComplete got "" | completed true | data {"name":""}
```

So the choice is not between "validated data" and "the data it started with": today the hooks and `onComplete` receive **the later data**, which no validator has seen. A fix that only documents (b) would have to say that, and one that implements "decided on the initial data" has to hand the hooks the data that was validated. This is why the reviewer's recommendation is a revision check before each irreversible effect.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character. The resolver script is quoted from author C's notes and was re-run the same day.

---

## FINDING-9: a validator that throws leaves the old verdict in the state

**Status: fixed** (2026-12-03, group 2, decision 5). `runValidation()` writes the failed verdict it returns: `isValid: false`, `validationErrors: { general: "Validation error occurred" }`, under the same rule as any other answer (the latest run, or the operation's own data), and fires `onValidation` with it. The exception goes to `onError` first, once. A refused `goNext()` / `goTo()` / `submit()` therefore leaves the failed verdict next to the `"error"` mark. The neighbour was fixed with it: `validate()` on a lazy step whose load fails writes its `{ general: "Failed to load step" }` (it used to return it over an untouched state, "mirroring the thrown-validator path"). An `onValidation` listener that throws no longer passes for a validator that threw: it is reported and the verdict stands. Tests: `packages/core/tests/validation-coherence.test.ts`, "a validator that throws"; `packages/state/tests/validation-coherence.test.ts`. In the catalog: see decision 5 under "Decisions taken".

**Reported as:** FINDING-A3 (author A, `schema-registration`), as "behaviour or docs". Author E met the same in `flight-check-in`, took it for intended (the code says so) and asserted it as it is. See "Decisions needed".

**Revised: a contract gap, not a defect.** No text says what the validation slice holds after a validator threw. `validate()` documents its return value, and the code keeps the old verdict on purpose. "The state gets what `validate()` returns" is the choice of this entry's author, option (a) of decision 5; another author asserted the opposite as it is. The four markers encode option (a).

**What I did.** Let the username service fail (the validator throws), once during `validate()` and once during `goNext()`.

**What happened.** `machine.validate()` resolved `{ valid: false, errors: { general: "Validation error occurred" } }`, and the error went to `onError`. The state was not touched:

- after a failed check on a step that had been valid, `isValid` was still `true` and there were no errors, also after the refused `goNext()`, with the step's status at `"error"`;
- after a failed check that followed an invalid one, the page still said "ada is already taken" next to the field that held "grace".

A binding's `validate()` returns nothing, so the validation slice is the only place an app can read the outcome, and the slice says the opposite of what happened.

**What I expected.** `isValid: false` and the errors `validate()` returned. `solid-integration.md`, "Error handling": "`validate` resolves even on an invalid step — the result is reported through `isValid` / `validationErrors`, not through rejection." The guides recommend `await actions.validate(); if (validation.isValid) { await navigation.goNext(); }` (`react-integration.md`, "Validate Before Navigation"), which takes a failed check for a passed one.

The comment in `runValidation()` shows that skipping the write is deliberate ("yields an invalid result WITHOUT a state write or onValidation — mirroring the thrown-validator path"). No guide documents it. `defining-wizards.md` documents the same result object only for a validation superseded by `reset()`.

**Reproduction.** From `packages/state`:

```js
import { createWizard } from "@wizardkit/core";
import { createMachineAndManager, createWizardActions } from "@wizardkit/state";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

let serviceIsDown = false;
const definition = createWizard("thrown")
	.step("account", (step) =>
		step.next("password").validate(async (data) => {
			if (serviceIsDown) {
				throw new Error("The username service is unavailable");
			}
			return data.username === "ada"
				? { valid: false, errors: { username: '"ada" is already taken' } }
				: { valid: true };
		}),
	)
	.step("password", (step) => step)
	.build();
const errors = [];
const { manager } = createMachineAndManager({
	definition,
	context: {},
	initialData: { username: "grace" },
	getCallbacks: () => ({ onError: (error) => errors.push(`${error.name}: ${error.message}`) }),
});
const actions = createWizardActions(manager, () => {});
const machine = manager.getMachine();
const look = (label) =>
	console.log(
		`${label}:`,
		JSON.stringify({ ...manager.getValidationSnapshot(), status: manager.getStateSnapshot().stepStatuses.account }),
	);
await tick();

serviceIsDown = true;
console.log("machine.validate() resolves", JSON.stringify(await machine.validate()));
look("after validate()");
console.log("goNext() resolved", await actions.goNext());
look("after the refused goNext()");

serviceIsDown = false;
actions.updateField("username", "ada");
await actions.validate();
look('after validating "ada"');
actions.updateField("username", "grace");
serviceIsDown = true;
await actions.validate();
look('after the failed check of "grace"');
console.log(errors);
```

```
machine.validate() resolves {"valid":false,"errors":{"general":"Validation error occurred"}}
after validate(): {"isValid":true,"status":"active"}
goNext() resolved false
after the refused goNext(): {"isValid":true,"status":"error"}
after validating "ada": {"isValid":false,"validationErrors":{"username":"\"ada\" is already taken"},"status":"error"}
after the failed check of "grace": {"isValid":false,"validationErrors":{"username":"\"ada\" is already taken"},"status":"error"}
[
  'Error: The username service is unavailable',
  'Error: The username service is unavailable',
  'Error: The username service is unavailable'
]
```

**Effect on the catalog.** `schema-registration`, walkthroughs `*-service-error-on-next` and `*-service-error-on-validate` (option `failChecks`). The failing step expects the banner with the service's message, `isValid: false` and `errors: { general: "Validation error occurred" }`. Both walkthroughs end with an attempt that goes through.

**Asserted as it is elsewhere.** `flight-check-in / lookup-timeout` and `examples/scenarios/tests/flight-check-in.test.ts` state today's result: `goNext()` rejects with `WizardValidationError({ general: "Validation error occurred" })`, the step is marked `"error"`, the validator's own error goes to `onError` once, and the state keeps `isValid: true` and no validation errors, so a binding shows a banner and no field error. A step that is `"error"` with `isValid: true` is what a user of the validation slice trips over.

**Pinned by.** `schema-registration / zod-service-error-on-next`, `valibot-service-error-on-next` (`observed: { isValid: true, errors: {} }`) and `zod-service-error-on-validate`, `valibot-service-error-on-validate` (`observed: { errors: { username: '"ada" is already taken' } }`; `isValid` is `false` there before and after, so it is not part of the mismatch).

**Suggested fix.** Write the result `validate()` returns into the state in the catch branch as well, or document that a thrown validator leaves the validation slice as it was and tell apps to listen to `onError`.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-10: a refused move is not reported when another validation threw meanwhile

**Status: fixed** (2026-12-03, group 2). The machine-wide `validateAlreadyReported` is gone. Whether a failure was reported where it arose is recorded per call, on the operation the validation belongs to (`op.validation.reported`, written by `runValidation(op)` and read by `settleValidation(op)`, the one place where `goNext()`, `goTo()` and `submit()` turn an invalid verdict into a refusal). A standalone `validate()` has no such record and needs none. Both directions are closed: a refused move is reported although another `validate()` threw meanwhile, and a validator that throws is reported once whenever another `validate()` starts. Tests: `packages/core/tests/validation-coherence.test.ts`, "overlapping validations and what is reported", for `goNext()`, `goTo()` and `submit()`, the second direction with the other call starting 0 to 5 microtasks after the throw. In the catalog the two markers of `schema-registration / *-refusal-reported-next-to-a-failed-check` are gone, and the `validate` step in the middle asserts the failed verdict of FINDING-9.

**Reported as:** FINDING-A4 (author A, `schema-registration`).

**What I did.** Started `goNext()` on a step whose validator was waiting for the service (the answer will be "taken"). While it waited, called `validate()`, and that call's validator threw. Then let the first answer arrive.

**What happened.** `goNext()` rejected with `WizardValidationError`, and `onError` never received it. It had received only the error of the other call.

**What I expected.** `onError` receives the validation failure of the move. `react-integration.md`: "`onError` also receives validation failures, as a `WizardValidationError`." An app that counts refused moves in `onError` misses this one.

`validateAlreadyReported` is one field of the machine. `runValidation()` of the `validate()` call sets it when its validator throws, and the `goNext()` that resumes later reads `true` and skips its own report. The flag belongs to one validation and is shared by all that are in flight.

**Reproduction.** From `packages/state`:

```js
import { createWizard, WizardMachine } from "@wizardkit/core";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

let calls = 0;
let answer;
const definition = createWizard("reported")
	.step("account", (step) =>
		step.next("password").validate(async () => {
			calls += 1;
			if (calls === 2) {
				throw new Error("The username service is unavailable");
			}
			await new Promise((resolve) => (answer = resolve));
			return { valid: false, errors: { username: '"ada" is already taken' } };
		}),
	)
	.step("password", (step) => step)
	.build();

async function run(overlap) {
	calls = overlap ? 0 : 2;
	const reported = [];
	const machine = new WizardMachine(definition, {}, { username: "ada" }, {
		onError: (error) => reported.push(error.name),
	});
	await tick();
	const moved = machine.goNext().catch((error) => error.name);
	await tick();
	if (overlap) {
		await machine.validate(); // the second call: it throws
	}
	answer();
	console.log(overlap ? "with a failed validate() meanwhile:" : "alone:", "goNext() rejected with", await moved, "- onError got", JSON.stringify(reported));
}

await run(false);
await run(true);
```

```
alone: goNext() rejected with WizardValidationError - onError got ["WizardValidationError"]
with a failed validate() meanwhile: goNext() rejected with WizardValidationError - onError got ["Error"]
```

**Effect on the catalog.** `schema-registration`, walkthrough `*-refusal-reported-next-to-a-failed-check`. The last step expects `events: ["error:Error", "error:WizardValidationError"]` and is marked for the headless environment with `{ events: ["error:Error"] }`. A runner has no element that shows what `onError` received besides the banner, and a validation failure is not a banner error, so in the runners the step asserts only what the page shows. The bindings pass the machine's `onError` through, so they are affected in the same way.

**Suggested fix.** Return "already reported" from `runValidation()` together with its result instead of keeping it in a field.

**Pinned by.** `schema-registration / zod-refusal-reported-next-to-a-failed-check`, `valibot-refusal-reported-next-to-a-failed-check`, last step, `environments: ["machine"]`, `observed: { events: ["error:Error"] }`. A runner has no element for what `onError` received besides the banner, so the bindings are affected and not pinned.

**Revised: the flag is machine-wide, and overlapping calls write it both ways.** `validateAlreadyReported` is cleared at the start of every `runValidation()` and set when that call's validator throws or its step fails to load; the navigations read it after their own awaited validation. The reproduction above is one direction: a later call **sets** it, and the move that resumes skips its report. The other direction is real too: a later call **clears** it between the moment a thrown validator was reported and the moment its navigation looks, and the same failure is reported twice. Checked on 2026-12-02 from `packages/state`, a `validate()` started right after the validator of a pending `goNext()` threw:

```
validate() started 0 microtasks after the validator threw: goNext() WizardValidationError - onError got ["Error","WizardValidationError"]
validate() started 1 microtasks after the validator threw: goNext() WizardValidationError - onError got ["Error"]
```

One report is right; the first line has two for one failure. Nothing pins this direction: it depends on the microtask in which the second call starts. A fix that returns "already reported" with the result of the call, as suggested, removes both.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-11: the documented `mapIssueToField` breaks with Valibot, and `formatMessage` is not documented

**Status: fixed** (2026-12-03, group 8). The API reference of `createStandardSchemaValidator` (both copies) documents where an issue goes by default (the first path segment, Zod keys and Valibot `{ key }` segments alike; `general` without a path), that several messages under a key are joined, what `mapIssueToField` returns (`undefined` → `general`, decision 17), `formatMessage`, and shows a mapping that normalises both kinds of segment; `StandardSchemaValidatorOptions` has JSDoc. No helper was exported: the normalisation is one line. The root README's example (`issue.path?.[0]?.toString()`) is replaced as well. Tests: the documented mapping is a case of `packages/core/tests/validators.test.ts`.

**Reported as:** FINDING-A5 (author A, `schema-registration`). Docs only.

**What I did.** Copied the example for `createStandardSchemaValidator` from `packages/docs/guide/api/core.md` and used it with a Valibot schema. The section is headed "Wrap Standard Schema validators (Valibot, ArkType, etc.)".

```ts
const custom = createStandardSchemaValidator(mySchema, {
  mapIssueToField: (issue) => issue.path?.[0]?.toString(),
});
```

**What happened.** Every issue landed under the key `"[object Object]"`, so one message was left for the whole step. With Zod the example works.

**What I expected.** The example works with the library the section names first. A segment of a Standard Schema path is a property key or an object `{ key }`. Zod reports keys, Valibot reports objects. The library's own default handles both (`extractFieldFromIssue()` in `validators.ts`), the example does not, and a user who needs `mapIssueToField` (for nested paths, see FINDING-13) has to write the normalisation by hand. `schema-registration/definition.ts` has it as `requestPath()`.

The same section lists `StandardSchemaValidatorOptions` with `mapIssueToField` only. The option `formatMessage` exists and is documented nowhere.

**Reproduction.** From `examples/scenarios` (Zod 4.6.7, Valibot 1.5.0):

```js
import { createStandardSchemaValidator } from "@wizardkit/core";
import * as v from "valibot";
import { z } from "zod";

const zodSchema = z.object({
	email: z.email("Enter a valid email address"),
	password: z.string().min(8, "Use at least 8 characters"),
});
const valibotSchema = v.object({
	email: v.pipe(v.string(), v.email("Enter a valid email address")),
	password: v.pipe(v.string(), v.minLength(8, "Use at least 8 characters")),
});
const data = { email: "grace@", password: "short" };

for (const [name, schema] of [["zod", zodSchema], ["valibot", valibotSchema]]) {
	// The example of packages/docs/guide/api/core.md.
	const custom = createStandardSchemaValidator(schema, {
		mapIssueToField: (issue) => issue.path?.[0]?.toString(),
	});
	console.log(name, "with the documented mapIssueToField:", JSON.stringify(await custom(data, {})));
	console.log(name, "without options:", JSON.stringify(await createStandardSchemaValidator(schema)(data, {})));
}
```

```
zod with the documented mapIssueToField: {"valid":false,"errors":{"email":"Enter a valid email address","password":"Use at least 8 characters"}}
zod without options: {"valid":false,"errors":{"email":"Enter a valid email address","password":"Use at least 8 characters"}}
valibot with the documented mapIssueToField: {"valid":false,"errors":{"[object Object]":"Use at least 8 characters"}}
valibot without options: {"valid":false,"errors":{"email":"Enter a valid email address","password":"Use at least 8 characters"}}
```

**Effect on the catalog.** None: the scenario normalises the segments itself, and its walkthroughs run with both libraries.

**Suggested fix.** Correct the example, document `formatMessage`, and consider exporting a helper that returns the path of an issue as plain keys.

**Pinned by.** Nothing. `examples/scenarios/tests/schema-registration.test.ts` covers the default path mapping (FINDING-13), not the documented example.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-12: `combineValidators` loses one of two errors with the same key

**Status: fixed** (2026-12-03, group 8, decision 3). `combineValidators` in `packages/core/src/machine/validators.ts` collects the errors with `ErrorMessages`: every message under a key is kept, joined with `"; "` in the order of the validators, and a message already there for the key is not repeated. Documented in the JSDoc, the API reference and `defining-wizards.md`. Tests: `packages/core/tests/validators.test.ts` (two form-level errors in either order, the order of the validators when the first answers last, no repetition, a passing validator's errors ignored). The marker of `feedback-form / two-form-level-errors` is gone.

**Reported as:** FINDING-A6 (author A, `feedback-form`), as "behaviour or docs". The expected form of the fix is the author's choice, see "Decisions needed".

**Revised: a contract gap, not a defect.** No text says what becomes of two errors under one key, or of two issues of one field. Joining them is what this entry's author chose, from the library's own precedent for form-level schema issues: option (a) of decision 3. The marker encodes that option.

**What I did.** Combined two validators made with `createValidator(predicate, message)`, without a field name. Each reports its error under the key `"general"`.

**What happened.** When both fail, the result holds one message, the last. The first is gone, and the user learns of it only after fixing the other and being refused again.

**What I expected.** No message is dropped without a word. The API reference says of `combineValidators` only "Combine multiple validators (all must pass)", and `defining-wizards.md` says of the same function "their errors are merged". `createStandardSchemaValidator`, in the same file, joins several form-level messages with `"; "`.

`combineValidators` merges with `Object.assign`, so the same happens for two errors on one field. A scenario author can keep two rules for one field from failing together. Two form-level rules cannot be told apart unless each is given a key of its own, and the default key is the one `createValidator` chooses.

**Reproduction.** From `examples/scenarios`:

```js
import { combineValidators, createStandardSchemaValidator, createValidator } from "@wizardkit/core";
import { z } from "zod";

const needsRatingOrComment = createValidator(
	(data) => data.rating !== null || data.comment !== "",
	"Give a rating or write a comment",
);
const needsReplyForBlocker = createValidator(
	(data) => data.severity !== "blocker" || data.wantsReply,
	"We need to reach you about a blocker: allow a reply",
);
const data = { rating: null, comment: "", severity: "blocker", wantsReply: false };

console.log("each alone:", JSON.stringify(needsRatingOrComment(data, {})), JSON.stringify(needsReplyForBlocker(data, {})));
console.log("combineValidators:", JSON.stringify(await combineValidators(needsRatingOrComment, needsReplyForBlocker)(data, {})));

// The same two rules as form-level issues of a schema.
const schema = z
	.object({ rating: z.number().nullable(), comment: z.string(), severity: z.string(), wantsReply: z.boolean() })
	.refine((d) => d.rating !== null || d.comment !== "", "Give a rating or write a comment")
	.refine((d) => d.severity !== "blocker" || d.wantsReply, "We need to reach you about a blocker: allow a reply");
console.log("createStandardSchemaValidator:", JSON.stringify(await createStandardSchemaValidator(schema)(data, {})));
```

```
each alone: {"valid":false,"errors":{"general":"Give a rating or write a comment"}} {"valid":false,"errors":{"general":"We need to reach you about a blocker: allow a reply"}}
combineValidators: {"valid":false,"errors":{"general":"We need to reach you about a blocker: allow a reply"}}
createStandardSchemaValidator: {"valid":false,"errors":{"general":"Give a rating or write a comment; We need to reach you about a blocker: allow a reply"}}
```

**Effect on the catalog.** `feedback-form` has two form-level rules, on two steps: "a rating or a comment" and "a blocker needs a way to reply". The review step combines the validators of all steps. In the walkthrough `two-form-level-errors` both rules are broken on the review step. The step expects both messages in the form the schema validator would give them, joined with `"; "`, and the marker announces the one that is left. The walkthrough goes on to show the consequence, which holds with and without the bug: the user fixes what was asked for and is refused again with the message that was withheld.

The expected form is my choice, taken from the library's own precedent. If the fix reports the messages in another way, the expectation of that one step changes with it.

**Suggested fix.** Join messages that meet under one key, as the schema validator does for `"general"`, or document that the last validator wins and that form-level validators need distinct keys.

**Pinned by.** `feedback-form / two-form-level-errors`: the step expects both messages joined with `"; "`, the marker announces the one that is left.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-13: the schema validator keeps the last issue of a field and the first segment of a path

**Status: fixed** (2026-12-03, group 8, decisions 3 and 17). `createStandardSchemaValidator` uses the same collector: the messages of the issues under one key are joined with `"; "` in the order the schema reported them, the default key stays the first path segment, and a `mapIssueToField` that returns `undefined` (or `""`) files the issue under `general` instead of falling back to the default. Documented in the JSDoc, the API reference and `defining-wizards.md`. Tests: `packages/core/tests/validators.test.ts` (two issues of one field, nested Zod and Valibot paths, issues without a path, `undefined` from the mapping, the documented dotted mapping). The two markers of `schema-registration / *-schema-messages` are gone, and the plain tests of `scenarios/tests/schema-registration.test.ts` assert the joined messages and the `general` filing.

**Reported as:** FINDING-A7 (author A, `schema-registration`), as "behaviour or docs". The expected form of the fix is the author's choice, see "Decisions needed".

**Revised: a contract gap, not a defect.** No text says what becomes of two errors under one key, or of two issues of one field. Joining them is what this entry's author chose, from the library's own precedent for form-level schema issues: option (a) of decisions 3 and 17. The marker encodes that option.

**What I did.** Validated an empty password against `string().min(8, …).regex(/\d/, …)` with Zod and with Valibot, and a nested object with two invalid properties.

**What happened.** Both libraries report every broken rule. Of two issues on one field the wizard shows the second ("Include at least one digit" for an empty field). Of the two issues inside `address` it shows one, under the key `"address"`. Four issues, two messages.

**What I expected.** The same care the function takes of form-level issues, which it joins with `"; "`. For nested paths: a key that tells the properties apart, or a sentence in the docs that says the first segment is the key and `mapIssueToField` is needed for anything deeper. Neither behaviour is documented.

A `mapIssueToField` that returns `undefined` falls back to the default key, so it cannot make an issue form-level either.

**Reproduction.** From `examples/scenarios`:

```js
import { createStandardSchemaValidator } from "@wizardkit/core";
import * as v from "valibot";
import { z } from "zod";

const zodSchema = z.object({
	password: z.string().min(8, "Use at least 8 characters").regex(/\d/, "Include at least one digit"),
	address: z.object({
		city: z.string().min(1, "Enter the city"),
		postalCode: z.string().min(1, "Enter the postal code"),
	}),
});
const valibotSchema = v.object({
	password: v.pipe(v.string(), v.minLength(8, "Use at least 8 characters"), v.regex(/\d/, "Include at least one digit")),
	address: v.object({
		city: v.pipe(v.string(), v.minLength(1, "Enter the city")),
		postalCode: v.pipe(v.string(), v.minLength(1, "Enter the postal code")),
	}),
});
const data = { password: "", address: { city: "", postalCode: "" } };

for (const [name, schema] of [["zod", zodSchema], ["valibot", valibotSchema]]) {
	const raw = await schema["~standard"].validate(data);
	console.log(name, "issues:", raw.issues.length, "->", JSON.stringify(await createStandardSchemaValidator(schema)(data, {})));
}
```

```
zod issues: 4 -> {"valid":false,"errors":{"password":"Include at least one digit","address":"Enter the postal code"}}
valibot issues: 4 -> {"valid":false,"errors":{"password":"Include at least one digit","address":"Enter the postal code"}}
```

**Effect on the catalog.** `schema-registration`, walkthrough `*-schema-messages`: one step submits an empty password and expects both messages joined with `"; "`, the form the function uses for `"general"`. The marker announces the one that is left. Every other step of the scenario breaks one rule per field at a time. As in FINDING-12, the expected form is my choice.

The nested paths are covered by `examples/scenarios/tests/schema-registration.test.ts`, which states what happens today (seven issues of the nested request under four keys). No field of the generic renderer can write a nested property, so no walkthrough can.

**Suggested fix.** Decide and document: the first issue of a field, or all of them joined. For nested paths, document the rule, and let `mapIssueToField` return something that means "form-level".

**Pinned by.** `schema-registration / zod-schema-messages`, `valibot-schema-messages` (`observed: { errors: { password: "Include at least one digit" } }`). The nested paths: `examples/scenarios/tests/schema-registration.test.ts`, which states what happens today (seven issues under four keys), in plain tests.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-14: `requiredFields` fills in only the first `{field}`

**Status: fixed** (2026-12-03, group 8). `requiredFields` replaces every `{field}` (`replaceAll`, with a function so that a `$` in a field name is inserted as it is). Tests: `packages/core/tests/validators.test.ts`.

**Reported as:** FINDING-A8 (author A, `feedback-form`).

**What I did.** `requiredFields("email", { defaultMessage: "{field} is required. Enter your {field}." })`.

**What happened.** `"email is required. Enter your {field}."`

**What I expected.** Both placeholders replaced. `RequiredFieldsOptions.defaultMessage` is documented as "Default message template. Use {field} as placeholder". The implementation calls `String.prototype.replace` with a string pattern, which replaces one occurrence.

**Reproduction.** From `examples/scenarios`:

```js
import { requiredFields } from "@wizardkit/core";

const validate = requiredFields("email", {
	defaultMessage: "{field} is required. Enter your {field}.",
});
console.log(JSON.stringify(validate({ email: "" }, {})));
console.log(JSON.stringify(requiredFields("name")({ name: "   " }, {})));
```

```
{"valid":false,"errors":{"email":"email is required. Enter your {field}."}}
{"valid":true}
```

The second line belongs to the observation below about blanks.

**Effect on the catalog.** None. `feedback-form` uses a template with one placeholder.

**Suggested fix.** `replaceAll`.

**Pinned by.** Nothing: `feedback-form` uses a template with one placeholder.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-15: completing the wizard does not re-evaluate the guards

**Status: fixed** (2026-12-03, group 3, decision 8). `complete()` in `packages/core/src/machine/wizard-machine.ts` asks every `enabled` guard about the data the operation validated (`askGuards()`), **before** `definition.onComplete`, and applies the answers (`mergeGuardAnswers()`) in the one state write that sets `isCompleted`: a step whose guard says no is "skipped", a "skipped" step whose guard says yes is "pristine", the step the wizard completes on is "completed". The guards are asked first so that nothing awaits between the handler and the commit: a change of the data, a `reset()` or a `destroy()` while they answer drops the operation before `onComplete` has run. A guard that throws or rejects there does not fail the completion and leaves its step as it was; it is reported once (phase `"transition"`), after `events.onComplete`. An older refresh that is still waiting for its guards cannot overwrite these statuses. Wizards without function guards complete as before, with no extra `await`.

Tests: `packages/core/tests/completion-progress.test.ts`, "completing the wizard asks the guards again (FINDING-15)" (by `submit()` and by `goNext()`, with asynchronous guards and combinators, a step the final answers open, a guard that fails, an `onComplete` that fails) and "completing while the guards are being asked" (a data change, `reset()`, `restore()`, `destroy()` and `cancel()` meanwhile; a late answer of an older refresh). The two markers are gone; `solo-user-no-follow-up` and `early-finish` assert the statuses and the binding's `availableSteps` on their last step.

**Reported as:** FINDING-B1 (author B, `skip-logic-survey`). Related to FINDING-16 and distinct from it: here every step has the guard the docs ask for, the guards say no, and the statuses are stale.

**Found in:** `skip-logic-survey`, walkthroughs `solo-user-no-follow-up` and `early-finish`. The completing step of each carries the marker.

**What I did.** A survey with finish rules: "may we write to you?" answered "no" ends the survey, and the email question after it is not asked. Every question has an `enabled` guard that says whether it is on the respondent's route. The respondent arrives on the question, answers "no" and presses the button, which reads "Finish" by then (`progress.isLastStep` is true: the synchronous resolution already knows that the guards of the remaining steps say no).

**What happened.** The wizard completes. The steps the last answer closed keep the status they had when the wizard last navigated, "pristine", and the progress counts them: 91% in one walkthrough (10 of 11), 50% in the other (4 of 8). `getAvailableSteps()` on the same machine does not list them.

**What I expected.** The closed steps "skipped" and 100%. Three texts say so:

- `core-concepts.md`, "Step Status Tracking": `skipped` is "Disabled by its `enabled` guard", and "Function (sync or async) `enabled` guards are re-evaluated at **navigation time**: right after the initial step is entered […] and after every committed `goNext` / `goPrevious` / `goTo`". The `goNext()` that completes a wizard is a committed one. The same paragraph: "so the wizard still reaches 100% on completion".
- `WizardProgress` in `packages/core/src/types/step.ts`: "On completion the final step is marked "completed", so a finished wizard reports `percentage === 100`."
- `api/core.md`: "`percentage` […] (100 once completed)".

`complete()` in `wizard-machine.ts` writes `isCompleted` and the status of the final step and notifies. `refreshGuardStatuses()` is only called by `navigateToStep()` and `initializeFirstStep()`.

This is not FINDING-16: here every step has the guard the docs ask for, and the guards say no. The statuses are stale.

**Reproduction.**

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
// A survey that ends early: nothing more is asked of somebody who answers "no-need".
const asksMore = (data) => data.reason !== "no-need";
const definition = createWizard("early-finish")
	.step("reason", (step) => step.next("details"))
	.step("details", (step) => step.enabled(asksMore).next("contact"))
	.step("contact", (step) => step.enabled(asksMore))
	.build();
const machine = new WizardMachine(definition, {}, { reason: "" });

await tick();
machine.updateField("reason", "no-need");
console.log(machine.snapshot.progress.isLastStep); // true: the guards are known to say no
await machine.submit();
const { isCompleted, stepStatuses, progress } = machine.snapshot;
console.log(isCompleted, JSON.stringify(stepStatuses), progress.percentage);
console.log(await machine.getAvailableSteps());
```

```
true
true {"reason":"completed","details":"pristine","contact":"pristine"} 33
[ 'reason' ]
```

`goNext()` instead of `submit()` gives the same result, and so do guards built with `andGuards` (then `isLastStep` is `false` before the last move, see the observation on combinators).

**Affected.** `WizardMachine`, so headless and all five runners. The marker has no `environments`.

**Effect on the catalog.** The two completing steps assert `progress: 100` and the closed questions as `"skipped"`, and carry

```ts
knownIssue: {
	finding: "FINDING-15: completing the wizard does not re-evaluate the enabled guards",
	observed: { progress: 91, "statuses.email": "pristine" },
	// early-finish: { progress: 50, "statuses.comeBack": "pristine", "statuses.email": "pristine" }
}
```

`skip-logic-survey / validate-all` ends on the same question with the same answer and reaches 100% without a marker: there the answer was given before the wizard last navigated, so the guards had been asked. The difference between the two walkthroughs is the finding.

**Suggested fix.** Call `refreshGuardStatuses()` in `complete()` before the state write (the final step is the current step and is never skipped), so that the one notification of the completion carries fresh statuses.

**Pinned by.** `skip-logic-survey / solo-user-no-follow-up` (`observed: { progress: 91, "statuses.email": "pristine" }`) and `early-finish` (`observed: { progress: 50, "statuses.comeBack": "pristine", "statuses.email": "pristine" }`).

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-16: a finished wizard reports less than 100% when an enabled step was never completed

**Status: fixed** (2026-12-03, group 3, decision 8). `computeProgress()` in `packages/core/src/machine/wizard-machine.ts` reports `percentage: 100` whenever `isCompleted` is `true`. Nothing else changes: `completedSteps` counts the enabled steps whose status is "completed" and is not raised to `enabledSteps`, and no status is rewritten on completion but the last step's (and what the guards say, FINDING-15). What every field of `WizardProgress` means on a completed wizard is in its JSDoc (`packages/core/src/types/step.ts`), in `packages/docs/guide/api/core.md` and in `core-concepts.md`, "Step Status Tracking". Decided with it and left as it is: `percentage` can be 100 on a wizard that is not finished (the observation "100% on a wizard that is not finished"), and the texts say that `isCompleted`, not the percentage, tells that a wizard is finished.

Tests: `packages/core/tests/completion-progress.test.ts`, "a completed wizard reports 100% (FINDING-16)": the three routes of this entry with their counts, a restored completed state, statuses changed afterwards, `reset()`, and the converse. The six markers are gone; each of the six steps asserts the statuses that keep the counts honest next to `progress: 100`.

**Revised: Medium, not Low.** Three texts promise 100% on completion without a condition, quoted below. Two of them are public: the JSDoc of `WizardProgress`, which ships in the type declarations, and the API reference. The third is the JSDoc of the private `complete()` in the source, so "three public texts", as the review put it, is one too many; two are enough. A progress bar is the first thing an application binds to this number, and it shows less than 100% on a finished wizard after any jump, any Back and any early exit.

**Reported as:** FINDING-C1 (author C, `eligibility-screener`, `support-triage`), FINDING-B2 (author B, `insurance-quote`) and FINDING-H2 (author H, `review-and-edit`), independently. Kind: docs or behaviour, all three say so. The text is author C's; the reproductions of the other two add routes to the same result.

**What I did.** Ended a wizard on a step that has no next step while other enabled steps had never been completed. Two ways lead there, both documented:

1. An early exit. `goNext()` (or `submit()`) on a step whose transition finds no next step completes the wizard. The steps after it have no guard, so they stay enabled and "pristine".
2. `goTo()` over steps. It validates the step it leaves and asks the guard of its target, and nothing in between. The steps it jumped over stay "pristine", and the step it left is "visited", not "completed".

3. A step that was completed and lost the mark (author H). A step left with `goTo()` or `goPrevious()` becomes "visited" unless it is "completed" at that moment; a refused jump out of a completed step makes it "error", entering it again "active", and the jump that then succeeds "visited". Nothing makes it "completed" again. A completed step that a guard locked for a while comes back as "pristine".

**What happened.** `isCompleted` is `true` and `progress.percentage` is what had been reached: 33 in the reproduction, 25 and 50 in the screener, 40 in the troubleshooter.

**What I expected.** 100. Three places say so without a condition:

- `WizardProgress` in `packages/core/src/types/step.ts`: "On completion the final step is marked "completed", so a finished wizard reports `percentage === 100`."
- `packages/docs/guide/api/core.md`, `WizardProgress`: "`percentage: number; // 0–100, completedSteps / enabledSteps * 100, rounded (100 once completed)`".
- The JSDoc of `complete()` in `wizard-machine.ts`: "the current (final) step marked "completed" (so a finished wizard reports `progress.percentage === 100`)".

`core-concepts.md` ("Step Status Tracking") shows that 100% depends on the unreached steps being "skipped" by a guard. That holds for a branch. An early exit is decided by a transition, and for an async one (a rule lookup) there is no guard to write short of repeating the lookup in the guard of every later step.

**Reproduction.**

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";

const definition = createWizard("screener")
	.step("residency", (step) =>
		// Living abroad ends the wizard: no branch matches, so there is no next step.
		step.nextWhen([{ when: (data) => data.residency !== "abroad", to: "household" }]),
	)
	.step("household", (step) => step.next("contact"))
	.step("contact", (step) => step)
	.build();
const machine = new WizardMachine(definition, {}, { residency: "abroad" });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

await tick();
console.log(machine.snapshot.progress.isLastStep); // true: the button reads "Finish"
await machine.goNext();
const { isCompleted, stepStatuses, progress } = machine.snapshot;
console.log(isCompleted, JSON.stringify(stepStatuses));
console.log(progress.completedSteps, progress.enabledSteps, progress.percentage);
```

```
true
true {"residency":"completed","household":"pristine","contact":"pristine"}
1 3 33
```

A transition that passes over a step, and a jump (author B):

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const report = (label, machine) => {
	const { isCompleted, stepStatuses, progress } = machine.snapshot;
	console.log(label, isCompleted, JSON.stringify(stepStatuses), progress.percentage);
};

// A transition that jumps over a step.
{
	const definition = createWizard("skip-rule")
		.step("q1", (step) =>
			step.nextWhen([
				{ when: (data) => data.q1 === "no", to: "q3" },
				{ when: () => true, to: "q2" },
			]),
		)
		.step("q2", (step) => step.next("q3"))
		.step("q3", (step) => step)
		.build();
	const machine = new WizardMachine(definition, {}, { q1: "no" });
	await tick();
	await machine.goNext();
	await machine.goNext();
	report("nextWhen:", machine);
}
// goTo over a step.
{
	const definition = createWizard("jump")
		.step("a", (step) => step.next("b"))
		.step("b", (step) => step.next("c"))
		.step("c", (step) => step)
		.build();
	const machine = new WizardMachine(definition, {}, {});
	await tick();
	await machine.goTo("c");
	await machine.submit();
	report("goTo:    ", machine);
}
```

```
nextWhen: true {"q1":"completed","q2":"pristine","q3":"completed"} 67
goTo:     true {"a":"visited","b":"pristine","c":"completed"} 33
```

An edit round trip from the last step (author H):

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";

const definition = createWizard("finished")
	.step("a", (step) => step.next("b"))
	.step("b", (step) => step.next("c").required("name"))
	.step("c", (step) => step)
	.build();
const look = (machine) => {
	const { isCompleted, stepStatuses, progress } = machine.snapshot;
	console.log(isCompleted, stepStatuses, `${progress.completedSteps}/${progress.enabledSteps}`, `${progress.percentage}%`);
};

// The user jumps to the last step from the step list and finishes.
const jumped = new WizardMachine(definition, {}, { name: "Ada" });
await jumped.goTo("c");
await jumped.submit();
look(jumped);

// The user walks to the end, opens step "b" again from the step list, makes a
// mistake there, is refused once, corrects it, jumps back and finishes.
const edited = new WizardMachine(definition, {}, { name: "Ada" });
await edited.goNext();
await edited.goNext();
await edited.goTo("b");
edited.updateField("name", "");
await edited.goTo("c").catch(() => {}); // refused: "b" is invalid, status "error"
edited.updateField("name", "Ada King");
await edited.goTo("c");
await edited.submit();
look(edited);

// goNext() all the way.
const walked = new WizardMachine(definition, {}, { name: "Ada" });
await walked.goNext();
await walked.goNext();
await walked.submit();
look(walked);
```

```
true { a: 'visited', b: 'pristine', c: 'completed' } 1/3 33%
true { a: 'completed', b: 'visited', c: 'completed' } 2/3 67%
true { a: 'completed', b: 'completed', c: 'completed' } 3/3 100%
```

**Affected.** `WizardMachine`, so headless and all five runners, identically. The markers have no scope.

**Pinned by.** Six completing steps assert `progress: 100`:

| Walkthrough | Route | `observed` |
|---|---|---|
| `eligibility-screener / lives-abroad` | early exit | `{ progress: 25 }` |
| `eligibility-screener / income-above-limit` | early exit, async | `{ progress: 50 }` |
| `support-triage / jump-over-questions` | `goTo` over steps | `{ progress: 40 }` |
| `insurance-quote / jump-to-quote` | `goTo` over a step | `{ progress: 50 }` |
| `review-and-edit / edit-from-review` | a completed step that became "visited" | `{ progress: 75 }` |
| `review-and-edit / forced-past-a-broken-section` | completed steps that a guard locked | `{ progress: 25 }` |

The other walkthroughs that end early do not state `progress` on their last step. `examples/scenarios/tests/review-and-edit.test.ts` shows what an application on `WizardMachine` can do about it (`setStepStatus(step, "completed")`); a binding cannot, none exposes `setStepStatus`. The first case is why `skip-logic-survey` and `checkout` give every step a guard next to the transitions that do the skipping: without the guards a skipped question stays "pristine" and nobody would ever reach 100%.

**Suggested fix.** Either the behaviour or the sentence. Behaviour: report 100 for a completed wizard (`percentage` is already special-cased by the status write in `complete()`), or mark every enabled step "completed" when the wizard completes, or let a validation that passes on the way out of a step mark it "completed" as `goNext()` does. Docs: drop "100 once completed" from the three texts and say that the percentage counts steps left by `goNext()`, so a wizard that ends early or after a jump keeps the percentage it had reached.

**Verified.** All three scripts re-run on 2026-12-02 against the built packages: the outputs above are what they printed, character for character.

---

## FINDING-17: `goPrevious()` and `goBack()` move a completed wizard, and nothing moves it forward again

**Status: fixed** (2026-12-03, group 5, decision 1). `goPrevious()` and `goBack()` start with the check the other moves have and reject with "Wizard is already completed" before any guard or hook runs (reported to `onError` like the other refusals, so the banner shows it); `snapshot.canGoBack` is `false` on a completed wizard (written by `complete()`, and computed so by `restore()`); `WizardStateManager` reports `canGoPrevious: false` and `canGoNext: false` on a completed wizard, at once and after every later computation, also when the data is written after the end (the navigation channel is now notified when `isCompleted` changes). `getNextStepId()` / `getPreviousStepId()` still describe the graph, as documented. Tests: `packages/core/tests/completed-wizard.test.ts` (the six moves refused with no hook, guard or event; `canGoBack` after completion and after a restore of a completed state; `reset()`; Back during the submit is busy), `packages/state/tests/navigation-outcome.test.ts` ("FINDING-17: a completed wizard"). The seven markers are gone, and the seven steps assert more: all of them the banner and the slice (`navigation: { canGoPrevious: false, canGoNext: false }`); `payment-confirmation`, `job-application` and `url-synced` got the banner they had left open. The four showcase notes keep their completed screens without navigation, as a choice (a completed wizard refuses every move); the comments no longer name a finding.

**Reported as:** FINDING-C2 (author C), FINDING-B3 (B), FINDING-D2 (D), FINDING-E5 (E), FINDING-F4 (F) and FINDING-H4 (H): six authors, seven scenarios, independently. The text and the reproduction are author C's, which has the machine, a binding, `goBack()` and both readings of what Back should mean. What Back should do on a completed wizard is open: see "Decisions needed".

**What I did.** Completed a wizard and pressed Back.

**What happened.** `goPrevious()` went to the previous step of the history, and so did `goBack(1)`. `isCompleted` stayed `true`. From there `goNext()` rejects with "Wizard is already completed", as do `goTo()` and `submit()`: the wizard is completed, stands on an earlier step and takes no step forward. Only `reset()` gets it out.

In a binding `goPrevious()` resolves `true`. Its navigation slice then says `canGoNext: true, isLastStep: false` for the step it went back to, so a UI offers "Next", and that click resolves `false` with the error in `onError`.

**What I expected.** The same answer from every navigation method. `goNext()`, `goTo()` and `submit()` start with

```ts
if (this.state.isCompleted) {
	throw new WizardNavigationError("Wizard is already completed");
}
```

and `goPrevious()` and `goBack()` have no such check. The docs do not say what Back does on a completed wizard. Two readings are consistent, and the library implements neither: Back is refused like every other move, or Back reopens the wizard (`isCompleted: false`) so the user can correct an answer and finish again. The second is what a user who presses Back on a result page wants: in the screener, to correct the income that made them "not eligible".

**Reproduction.**

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";
import { createMachineAndManager, createWizardActions } from "@wizardkit/state";

const build = () =>
	createWizard("finished")
		.step("a", (step) => step.next("b"))
		.step("b", (step) => step.next("c"))
		.step("c", (step) => step)
		.build();
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const outcome = (promise) =>
	promise.then(
		() => "resolved",
		(error) => `rejected: ${error.message}`,
	);

// WizardMachine
const machine = new WizardMachine(build(), {}, {});
await tick();
await machine.goNext();
await machine.goNext();
await machine.submit();
console.log(machine.snapshot.currentStepId, machine.snapshot.isCompleted); // c true
console.log(await outcome(machine.goNext())); // rejected
console.log(await outcome(machine.goTo("a"))); // rejected
console.log(await outcome(machine.submit())); // rejected
console.log(await outcome(machine.goPrevious())); // resolved
console.log(machine.snapshot.currentStepId, machine.snapshot.isCompleted, machine.history);
console.log(await outcome(machine.goBack(1))); // resolved
console.log(machine.snapshot.currentStepId, machine.snapshot.isCompleted, machine.history);
console.log(await outcome(machine.goNext())); // rejected: the wizard cannot return to its end

// A binding
const errors = [];
const { manager } = createMachineAndManager({
	definition: build(),
	context: {},
	initialData: {},
	getCallbacks: () => ({ onError: (error) => errors.push(error.message) }),
});
const actions = createWizardActions(manager, () => {});
await tick();
await actions.goNext();
await actions.goNext();
await actions.submit();
await tick();
const nav = () => {
	const { canGoPrevious, canGoNext, isLastStep } = manager.getNavigationSnapshot();
	return JSON.stringify({ canGoPrevious, canGoNext, isLastStep });
};
console.log(manager.getStateSnapshot().isCompleted, nav());
console.log(await actions.goPrevious(), manager.getStateSnapshot().currentStepId, manager.getStateSnapshot().isCompleted);
await tick();
console.log(nav());
console.log(await actions.goNext(), errors);
```

```
c true
rejected: Wizard is already completed
rejected: Wizard is already completed
rejected: Wizard is already completed
resolved
b true [ 'a', 'b' ]
resolved
a true [ 'a' ]
rejected: Wizard is already completed
true {"canGoPrevious":true,"canGoNext":false,"isLastStep":true}
true b true
{"canGoPrevious":true,"canGoNext":true,"isLastStep":false}
false [ 'Wizard is already completed' ]
```

**What else moves with it.** Each of the other reports saw a consequence of its own, all re-run on 2026-12-02:

- The hooks of the steps run. In `workspace-onboarding` the `onLeave` of the last step saves a draft of a workspace that already exists (author E: `[ 'workspace created', 'draft saved' ]`); in `url-synced` the `onEnter` of the step before pushes its URL, so the address bar leaves the page the finished wizard had navigated to (author H: `entered: [ 'a', 'b', 'a' ]`).
- `progress.isLastStep` is `false` on the step the wizard went back to, so the primary button reads "Next" again, and that button is refused (author D: `true method completed=true isLastStep=false 100%`).
- The persistence plugin saves the move like any other: with `clearOnComplete: false` a reload brings back a completed wizard on an earlier step (author F, `job-application`).
- A binding's `canGoPrevious` is `true` on a completed wizard, and after the Back its `canGoNext` is `true` for a click that can only be refused (authors C and H).
- `goBack(1)` does the same (authors B and C ran it; author E had only read it in the source).

**Affected.** `WizardMachine` and every binding: headless, the vanilla reference runner and all five runners fail the marked steps in the same way. The markers have no scope.

**Pinned by.** Seven steps, each `{ do: "previous", refused: true }` on the completed wizard with the wizard expected to stay on its last step:

| Walkthrough | `observed` | After the marked step |
|---|---|---|
| `support-triage / back-from-a-finished-session` | `{ result: "ok", banner: null, step: … }` | last step |
| `eligibility-screener / back-from-the-decision` | `{ result: "ok", banner: null, step: "residency" }` | last step |
| `insurance-quote / finished-quote` | `{ result: "ok", step: "vehicle", banner: null }` | last step |
| `payment-confirmation / paid-is-final` | `{ result: "ok", step: "method", isLastStep: false }` | a `reset`, which passes either way |
| `workspace-onboarding / after-completion` | `{ result: "ok", step: "integrations", banner: null }` | a `cancel`, which ends in the same state either way |
| `job-application / kept-after-completion` | `{ result: "ok", step: "documents" }` | last step |
| `url-synced / finished-wizard-stays-put` | `{ result: "ok", step: "plan", "fixture.path": "/signup/plan" }` | last step |

Four of them also assert the banner "Wizard is already completed" for the refused Back; `payment-confirmation`, `job-application` and `url-synced` leave the banner open, because what a fixed `goPrevious()` reports is not known.

**Suggested fix.** Decide what Back means on a completed wizard and make `goPrevious()` and `goBack()` do it: either the `isCompleted` check the other three methods have, or a write of `isCompleted: false` together with the move. Document the choice next to `onComplete`.

**Verified.** The scripts of all six reports re-run on 2026-12-02 against the built packages; each printed what its author had pasted, character for character. No two of them disagree.

---

## FINDING-18: the navigation slice waits for a computation of a step the wizard has left

**Status: fixed** (2026-12-03, group 5). `computeNavigationStateAsync()` in `packages/state/src/manager.ts` no longer queues: every request starts a computation with a number (`navigationRun`), and an answer of a computation that is not the latest is dropped, as is its failure (latest wins, what the vanilla runner did). The three questions are committed together when all have answered; when one is still waiting a task after another answered, what has answered is committed without it (the second suggestion of the entry), so a slow `next` resolver holds up only `canGoNext` and `isLastStep`. An answer for a step the wizard is no longer on asks again. Tests: `packages/state/tests/navigation-slice.test.ts` (the slice of the step with the pending resolver, the fresh first step after a reset while the bureau is asked and after the late answer, Back, the latest answer winning, an older failure not reported). The marker of `loan-application / stale-navigation-after-reset` is gone; `eligibility-screener / left-the-step-while-rules-load` now asserts `canGoPrevious: false` on the first step while the lookup of the second is open (it left it out because of this finding). A cost the fix accepts: a resolver and the guards are asked once per change of the data also while an older question is pending, where the queue asked once more after it.

**Reported as:** FINDING-B4 (author B, `loan-application`). Author C describes the same mechanism as an observation ("one slow lookup holds up a binding's navigation flags for every later step", `eligibility-screener`).

**What I did.** A step whose `next` is an asynchronous resolver that asks a credit bureau. The wizard arrives on that step: the binding resolves the next step in the background, for `canGoNext` and `isLastStep`, and the bureau takes its time. Then, before the bureau has answered, the wizard is reset.

**What happened.** The wizard is on its first step with fresh data. `isFirstStep` is `true`, and `canGoPrevious` and `availableSteps` are still those of the step before the reset: a Back button that is enabled on the first step, and a step list with a step whose guard now says no. They stay that way until the bureau answers the question of the abandoned step, however long that takes.

The same holds without a reset, on the step with the resolver itself: its `canGoPrevious` and `availableSteps` are the ones of the step the wizard came from for as long as the resolver is pending. In the reproduction `canGoPrevious` is `false` on the second step while `goPrevious()` works.

**What I expected.** Flags for the step the wizard is on. `canGoPrevious` and `availableSteps` do not depend on the resolver at all. The guides say (`svelte-integration.md`, "Navigation flags: a synchronous seed, then the async result"; the Solid guide has the same): "The authoritative values land once `getNextStepId()` / `getPreviousStepId()` / `getAvailableSteps()` resolve, one microtask later. […] after a step change they keep their previous values." "One microtask" is true of a synchronous graph only, and "their previous values" does not say that a computation for another step, of a wizard state that no longer exists, is waited for first.

`WizardStateManager.computeNavigationStateAsync()` awaits the three questions with one `Promise.all` and runs one computation at a time: a request that arrives meanwhile only sets `navigationDirty`. The result of the stale computation is dropped when it arrives, and only then is the current step computed.

**Reproduction.**

```ts
import { createWizard } from "@wizardkit/core";
import { createMachineAndManager, createWizardActions } from "@wizardkit/state";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
let answer;
const definition = createWizard("stale")
	.step("intro", (step) => step.next("review"))
	.step("review", (step) =>
		// A scoring service that takes its time.
		step.nextResolver(() => new Promise((resolve) => (answer = resolve))),
	)
	.step("offer", (step) => step.enabled((data) => data.approved))
	.build();
const { manager } = createMachineAndManager({
	definition,
	context: {},
	initialData: { approved: true },
	getCallbacks: () => ({}),
});
const actions = createWizardActions(manager, () => {});
const look = (label) => {
	const { canGoPrevious, isFirstStep, availableSteps } =
		manager.getNavigationSnapshot();
	console.log(
		label,
		manager.getStateSnapshot().currentStepId,
		JSON.stringify({ isFirstStep, canGoPrevious, availableSteps }),
	);
};

await tick();
look("mounted:             ");
await actions.goNext();
await tick();
look("the service is asked:"); // canGoPrevious is still the one of "intro"
console.log("goPrevious() works:  ", await actions.goPrevious());
await tick();
actions.reset({ approved: false });
await tick();
look("after reset:         "); // "offer" is disabled now, and still listed
answer("offer");
await tick();
look("after the answer:    ");
```

```
mounted:              intro {"isFirstStep":true,"canGoPrevious":false,"availableSteps":["intro","review","offer"]}
the service is asked: review {"isFirstStep":false,"canGoPrevious":false,"availableSteps":["intro","review","offer"]}
goPrevious() works:   true
after reset:          intro {"isFirstStep":true,"canGoPrevious":false,"availableSteps":["intro","review","offer"]}
after the answer:     intro {"isFirstStep":true,"canGoPrevious":false,"availableSteps":["intro","review"]}
```

**Author C's view of it.** Without a reset: while a resolver of the second step waits for its service, the user goes back to the first step, and the flags of that step are not computed. `canGoPrevious` stays `true` on the first step for as long as the lookup of the second step takes, and a click on Back resolves `false` (as author C measured it; quoted, not re-run by me in this form):

```
O5 on the first step, lookup of the second pending: {"isFirstStep":true,"canGoPrevious":true}
O5 goPrevious -> false
O5 lookup answered: {"isFirstStep":true,"canGoPrevious":false}
```

`eligibility-screener / left-the-step-while-rules-load` goes through this and asserts only what every runner shows: the seeded flags while the lookup is open, and all flags once it is answered.

**Affected.** All six runners on a real binding (React plain and StrictMode, Vue, Svelte runes and store, Solid): they share `WizardStateManager`. Not `WizardMachine` (it has no slice), and not the vanilla reference runner of `examples/scenarios`, which starts a computation on every change and lets the latest win. That difference is deliberate, see the note on the vanilla runner in `examples/scenarios/README.md`.

**Pinned by.** `loan-application / stale-navigation-after-reset`, a registered walkthrough since the marker can name runners: the `reset` step expects the slice of a fresh first step and carries

```ts
knownIssue: {
	finding: "FINDING-18: the navigation slice waits for a computation of a step the wizard has left",
	runners: ["bindings"],
	observed: {
		"navigation.canGoPrevious": true,
		"navigation.availableSteps": ["loan", "employment", "employer", "consent", "review"],
	},
}
```

The vanilla runner and the headless run must pass the step, and do. The two steps after it (the gate is released, the slice is asserted again) hold with and without the bug. Before the marker could be scoped this was four dedicated tests, one per example app, that ran the unregistered walkthrough and compared its failure; they are deleted.

**Suggested fix.** Do not queue: give every computation a number, start one on every request and drop a result that is not the latest (what the reference runner does). Or at least compute `getPreviousStepId()` and `getAvailableSteps()` apart from `getNextStepId()`, so that a slow resolver holds up nothing but the two flags it decides.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-19: `clearHistory()` forgets which steps a function guard disables

**Amended** (2026-12-03, review follow-up for groups 3 and 4). The refresh throws away answers about data that changed while a guard was deciding and asks again (FINDING-41).

**Status: fixed** (2026-12-03, group 3). Both halves of the suggested fix. `clearHistory()` keeps "skipped" for a step with a function guard that was "skipped" (never the current step), so the one state change of the call already has the closed steps closed; and it then asks the function guards again with the current data, as the entry of the first step does after `reset()` (`refreshGuardsInPlace()`), and announces a second state change only if an answer differs. A navigation that starts meanwhile overtakes that refresh, a `reset()` / `cancel()` / `restore()` / `destroy()` ends it, and a guard that fails is reported once. A status set by hand on a step without a guard is still reset. Wizards without function guards behave as before.

Tests: `packages/core/tests/clear-history.test.ts`. The two pins are plain tests ("keeps the steps off the trail closed" in `scenarios/tests/support-triage.test.ts`, "keeps a step that its guard disables out of the progress" in `scenarios/tests/review-and-edit.test.ts`), each with a second test for the guards being asked again; the test that asserted the defect as it was ("what clearHistory() leaves of the skipped step is put right by the next navigation") is replaced by the second of them.

**Reported as:** FINDING-C3 (author C, `support-triage`) and FINDING-H3 (author H, `review-and-edit`), independently, both in dedicated tests.

**What I did.** Called `clearHistory()` on a wizard whose branch steps have function `enabled` guards, in the middle of a branch.

**What happened.** Every step whose guard is false went from "skipped" to "pristine". `progress.enabledSteps` and `enabledStepIds` grew by those steps, and `percentage` fell accordingly. The next navigation asks the guards and marks them "skipped" again.

**What I expected.** The closed steps stay "skipped". The JSDoc of `clearHistory()` says it "Resets all step statuses to their initial values", and the initial value of a step with a false function guard is "skipped": that is what the constructor and `reset()` arrive at, because both ask the guards right after they write the statuses (`initializeFirstStep()` → `refreshGuardStatuses()`). `clearHistory()` calls `initializeStepStatuses()`, which only knows static `enabled: false`, and stops there.

`core-concepts.md` lists when function guards are re-evaluated (after the initial step is entered, after `reset()`, after every committed navigation) and says "A data change alone does not re-run them". `clearHistory()` is not in the list, and it does more than not re-run them: it erases their last result.

**Reproduction.**

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";

const definition = createWizard("clear")
	.step("plan", (step) =>
		step.nextWhen([
			{ when: (data) => data.plan === "pro", to: "billing" },
			{ when: () => true, to: "done" },
		]),
	)
	.step("billing", (step) => step.enabled((data) => data.plan === "pro").next("done"))
	.step("done", (step) => step)
	.build();
const machine = new WizardMachine(definition, {}, { plan: "free" });
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const look = (label) => {
	const { stepStatuses, progress } = machine.snapshot;
	console.log(label, JSON.stringify(stepStatuses), progress.enabledSteps, JSON.stringify(progress.enabledStepIds));
};

await tick();
look("constructed  ");
machine.clearHistory();
await tick();
look("clearHistory ");
machine.reset();
await tick();
look("reset        ");
machine.clearHistory();
await machine.goNext();
look("goNext       ");
```

```
constructed   {"plan":"active","billing":"skipped","done":"pristine"} 2 ["plan","done"]
clearHistory  {"plan":"active","billing":"pristine","done":"pristine"} 3 ["plan","billing","done"]
reset         {"plan":"active","billing":"skipped","done":"pristine"} 2 ["plan","done"]
goNext        {"plan":"completed","billing":"skipped","done":"active"} 2 ["plan","done"]
```

The second report's script shows the same on a linear wizard and puts it next to what `clearHistory()` is documented to do (the "completed" → "pristine" of the third line is documented, the `b` in it is the finding):

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";

const definition = createWizard("clear-history")
	.step("a", (step) => step.next("b"))
	.step("b", (step) => step.next("c").enabled((data) => data.wantsExtras))
	.step("c", (step) => step)
	.build();
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const look = (label, machine) => {
	const { stepStatuses, progress } = machine.snapshot;
	console.log(label, stepStatuses, `${progress.completedSteps}/${progress.enabledSteps}`, `${progress.percentage}%`);
};

const machine = new WizardMachine(definition, {}, { wantsExtras: false });
await tick();
look("new machine     ", machine);
await machine.goNext(); // a → c, "b" is skipped
look("after goNext()  ", machine);
machine.clearHistory();
await tick();
look("clearHistory()  ", machine);
machine.reset();
await tick();
look("reset()         ", machine);
```

```
new machine      { a: 'active', b: 'skipped', c: 'pristine' } 0/2 0%
after goNext()   { a: 'completed', b: 'skipped', c: 'active' } 1/2 50%
clearHistory()   { a: 'pristine', b: 'pristine', c: 'active' } 0/3 0%
reset()          { a: 'active', b: 'skipped', c: 'pristine' } 0/2 0%
```

**Affected.** `WizardMachine`. The bindings do not expose `clearHistory()` as an action (an app reaches it through the machine), so no walkthrough can show it.

**Suggested fix.** Let `clearHistory()` keep the "skipped" status of steps with a function guard (only reset the others), or refresh the guards after it the way `reset()` does.

**Pinned by.** Two pins: `examples/scenarios/tests/support-triage.test.ts` ("FINDING-19: after clearHistory() the steps off the trail are open again": expected the branch `"skipped"` and five enabled steps, observed `"pristine"` and all thirteen) and `examples/scenarios/tests/review-and-edit.test.ts` ("FINDING-19: after clearHistory() a step that its guard disables counts in the progress": expected `{ guarantor: "skipped", enabledSteps: 4 }`, observed `{ guarantor: "pristine", enabledSteps: 5 }`). The second has a plain test next to it for what the next navigation repairs.

**Verified.** Both scripts re-run on 2026-12-02 against the built packages: the outputs above are what they printed, character for character.

---

## FINDING-20: the Solid quick start leaves no button to finish an async ending

**Status: fixed** (2026-12-03, group 8). The Solid quick start (`packages/docs/guide/solid-integration.md` and `docs/solid-integration.md`) has one primary button: `goNext()`, disabled only on `isNavigating`, labelled from `wizard.isLastStep`; the "Navigation flags" note says why `progress.isLastStep` and `canGoNext` must not drive it. The Solid README labelled its button from `progress.isLastStep` and now uses `wizard.isLastStep`. The older `docs/` copies of the React, Vue, Svelte and getting-started guides disabled Next on `!canGoNext`, a dead end on every last step; they are corrected the same way. Not changed: the hand-written example apps (`solid-examples/src/BasicExample.tsx`, `svelte-examples/src/RunesExample.svelte` and others) still switch to a separate Submit button on `progress.isLastStep`; their graphs end synchronously. Nothing can pin a docs example.

**Revised: Medium, not Low.** The example is the quick start of a binding. A reader who copies it and gives a step an async ending has a wizard that cannot be finished, with no error anywhere.

**Reported as:** FINDING-C4 (author C, `eligibility-screener`). Docs only: every flag has its documented value, the example combines them wrongly.

**Found in:** `eligibility-screener`, while asserting `progress.isLastStep` next to `navigation.isLastStep` and `canGoNext`. No step carries a marker: every flag has its documented value. The docs example combines them wrongly.

**What I did.** Read the buttons of the quick start in `packages/docs/guide/solid-integration.md` against a step whose end is only found asynchronously (an async `nextResolver` that returns `null`, or a static `next` to a step closed by an async guard):

```tsx
<Show
	when={wizard.progress.isLastStep}
	fallback={
		<button
			onClick={() => wizard.goNext()}
			disabled={!wizard.canGoNext || wizard.isNavigating}
		>
			Next
		</button>
	}
>
	<button onClick={() => wizard.actions.submit()} disabled={wizard.isSubmitting}>
		Submit
	</button>
</Show>
```

**What happened.** On such a step `progress.isLastStep` is `false` (the conservative synchronous answer, as documented), so the fallback is rendered: "Next". The binding has resolved the next step in the background and found none, so `canGoNext` is `false` (documented as well: "a next step exists"). "Next" is disabled, "Submit" is not rendered, and the user cannot finish. `goNext()` would have completed the wizard.

**What I expected.** An example that works on every graph the guide describes. The other three guides do: React and Vue disable "Next" only on `isNavigating` and label it from `navigation.isLastStep`, with the comment "On the last step goNext() completes the wizard; canGoNext is false there." The Svelte guide says "canGoNext is false there, so don't disable on it."

**Reproduction.** The flags the example reads, from the manager every binding wraps:

```ts
import { createWizard } from "@wizardkit/core";
import { createMachineAndManager, createWizardActions } from "@wizardkit/state";

const LIMIT = 1800;
const definition = createWizard("screener")
	.step("household", (step) =>
		// The limit comes from a service, so the resolver is async.
		step.nextResolver(async (data) => (data.income > LIMIT ? null : "contact")),
	)
	.step("contact", (step) => step)
	.build();
const { manager } = createMachineAndManager({
	definition,
	context: {},
	initialData: { income: 2000 },
	getCallbacks: () => ({}),
});
const actions = createWizardActions(manager, () => {});
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

await tick();
// What the Solid quick start renders from:
const lastStep = manager.getStateSnapshot().progress.isLastStep; // <Show when={wizard.progress.isLastStep}>
const { canGoNext, isLastStep } = manager.getNavigationSnapshot();
console.log({ "progress.isLastStep": lastStep, canGoNext, "navigation.isLastStep": isLastStep });
console.log(lastStep ? "Submit button" : `Next button, disabled=${!canGoNext}`);
// The button that is not offered would have finished the wizard:
console.log(await actions.goNext(), manager.getStateSnapshot().isCompleted);
```

```
{
  'progress.isLastStep': false,
  canGoNext: false,
  'navigation.isLastStep': true
}
Next button, disabled=true
true true
```

In the Solid runner of the example app the walkthroughs `income-above-limit`, `eligible-without-a-fund` and `slow-rules-then-out` assert exactly this pair on the Solid binding: `isLastStep: false` and `navigation: { isLastStep: true, canGoNext: false }`. They pass because the runner follows the runner contract (the primary button is never disabled).

**Affected.** The Solid guide only. Any app that copied its buttons, in any framework, on a wizard with an async resolver or an async guard at its end.

**Suggested fix.** Write the Solid quick start like the others: one primary button, disabled only on `isNavigating`, labelled from `wizard.isLastStep`, calling `goNext()`.

**Pinned by.** Nothing, and nothing can: the walkthroughs `eligibility-screener / income-above-limit`, `eligible-without-a-fund` and `slow-rules-then-out` assert the pair of flags the example trips over (`isLastStep: false`, `navigation: { isLastStep: true, canGoNext: false }`) on the Solid binding and pass, because the runner never disables its primary button.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-21: a navigation that fails in the `onEnter` of its target is refused, and the wizard has moved

**Status: fixed** (2026-12-03, group 5, decisions 2 and 20). `navigateToStep()` records what its commit changes (`MoveRecord`: the state, the history, whether the target had been visited, the pending entry of the initial step and the `"error"` marks of `validateAll`), and a target whose `onEnter` throws is taken back (`rollBackMove()`) while the operation still owns the session: the wizard is on the step it left with its statuses, history, visited list and validation state, the data keeps what was written meanwhile, a validation of the target still in flight is overtaken (`validationRun`), one `onStateChange` announces it, the error is reported once (phase `"transition"`) and the call rejects. `op.committed` stays, so typing during the `onEnter` does not turn the failure into a silent drop. A session that ended during the `onEnter` keeps what it made: nothing is taken back and nothing is reported. The source side (validator, `onSubmit`, `beforeTransition`, `onLeave`, `onStepLeave`) has run and runs again on the retry: documented in the JSDoc of `goNext()`, in `defining-wizards.md` ("When a navigation does not happen"), `core-concepts.md`, the API reference ("A target that fails to enter") and the migration guide. This reverses "FIX F4". Tests: `packages/core/tests/enter-rollback.test.ts` (the counts the entry asked for: validator, `onSubmit`, `beforeTransition`, `onLeave`, `onEnter` once per click, and the retry is a real move, not a completion; `goPrevious()` puts the popped history back; `goTo()`, `goBack()`, `skipLifecycle`; a lazy target; data typed and written during the `onEnter`; a `validate()` of the target; a `validateAll` mark; a `reset()`, `cancel()`, `restore()`, `destroy()` during the `onEnter`), `packages/state/tests/navigation-outcome.test.ts`, and the Vue integration test "a throwing onEnter takes the move back", which asserted the old behaviour. Two existing core tests encoded FIX F4 and were rewritten (`lifecycle-errors.test.ts`, `analytics-integration.test.ts`); the analytics plugin needs no change (its `onError` resync finds the wizard where it already is). The two markers are gone. Two walkthroughs that asserted the old behaviour **without a marker** and were missing from the "Asserted as it is" index were rewritten for the rollback: `url-synced / blocked-navigation` and `blocked-then-onwards` (a router that refuses the URL in `onEnter`: the wizard stays on the team step, and the same click goes on; the browser and the wizard keep one history). The showcase workaround is removed: `appointment-booking` keeps no "step that failed to enter", a failed load leaves the wizard on the step before with the banner, and Continue (or Back from the details) tries again; its four tests are rewritten.

**Reported as:** FINDING-D1 (author D, `appointment-booking`), as "behaviour or docs". Which of two fixes is taken decides what the marked steps must say: see "Decisions needed".

**Found in:** scenario 10 (`appointment-booking`), walkthroughs `times-fail-to-load` and `time-taken-meanwhile`. One step in each carries the `knownIssue` marker, in both environments.

**What I did.** A step loads what it shows in its `onEnter`, as the guide suggests (`packages/docs/guide/core-concepts.md`, "onEnter": "Load data from API"). The request fails, so the hook rejects. In the scenario: the list of free times of the slot step, and the provisional reservation the confirm step makes.

**What happened.**

- `machine.goNext()` rejected with the hook's error, and `onError` got it once. A binding's `goNext()` resolved `false`.
- The wizard was on the target step anyway: `currentStepId` is the target, the step that was left is `"completed"`, the target is `"active"`, the history has the target.
- `onStepLeave` fired for the step that was left. `onStepEnter` did not fire for the target, and the plugins' `afterTransition` did not either.
- The step is shown without what its `onEnter` was to load. In the scenario the select of the slot step has no options, and the step's validator says "No times are free on this day", which is not true.
- Nothing runs `onEnter` again while the wizard stays there. The user has to leave the step and come back. Leaving it runs its `onLeave` and fires `onStepLeave`, for a step that never finished entering. A step that acquires something in `onEnter` and releases it in `onLeave` (the reservation of the confirm step) gets the release without the acquisition.
- From the confirm step of the scenario the user can press Finish at once: the wizard is on its last step, without the reservation that step exists to make.

**What I expected.** One of two things, and the documentation says which. The JSDoc of `WizardBindingActions.goNext` in `packages/state/src/actions.ts`, the four integration guides and `migrating-to-v2.md` all say:

> It resolves `true` when the wizard moved (or completed) and `false` when it did not

and list "something threw (`onComplete`, a hook, a resolver, a lazy step load)" among the cases of `false`. For a throwing `onLeave`, `onSubmit`, resolver, `onComplete` and a failed load that is true: the wizard stays where it was. For a throwing `onEnter` the wizard moved and the answer is `false`. An application that follows the guide (`if (await goNext()) { /* the wizard moved */ }`) is wrong about where the wizard is.

For `WizardMachine` nothing public describes the case. The behaviour is deliberate in the code: the comment on `navigateToStep()` in `packages/core/src/machine/wizard-machine.ts` (FIX F4) says "if `onEnter` throws, the machine remains on the target step (the state was already committed before `onEnter`) … No rollback". The lazy-step section of `defining-wizards.md` describes the neighbouring case the other way round: "When the **target** step fails to load in `goNext()`, the wizard stays on the current step".

**Reproduction.**

```js
import { createWizard, WizardMachine } from "@wizardkit/core";
import { createMachineAndManager, createWizardActions } from "@wizardkit/state";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const calls = [];
let slotsAreDown = true;
const build = () =>
	createWizard("booking")
		.step("date", (step) => step.next("slot"))
		.step("slot", (step) =>
			step
				.next("contact")
				.onEnter(async () => {
					calls.push("onEnter:slot");
					if (slotsAreDown) throw new Error("The free times could not be loaded");
				})
				.onLeave(() => {
					calls.push("onLeave:slot");
				}),
		)
		.step("contact", (step) => step)
		.build();

// A binding.
const errors = [];
const events = [];
const { manager } = createMachineAndManager({
	definition: build(),
	context: {},
	initialData: {},
	getCallbacks: () => ({
		onError: (error) => errors.push(error.message),
		onStepEnter: (stepId) => events.push(`enter:${stepId}`),
		onStepLeave: (stepId) => events.push(`leave:${stepId}`),
	}),
});
const actions = createWizardActions(manager, () => {});
const machine = manager.getMachine();
await tick();

console.log(await actions.goNext()); // false: "the wizard did not move"
console.log(machine.snapshot.currentStepId, manager.getStateSnapshot().currentStepId); // slot slot
console.log(JSON.stringify(machine.snapshot.stepStatuses), machine.history);
console.log(errors, events); // left "date", entered nothing

slotsAreDown = false;
console.log(await actions.goNext()); // true: on to "contact", the times were never loaded
console.log(machine.snapshot.currentStepId, calls, events);

// The machine alone.
slotsAreDown = true;
const alone = new WizardMachine(build(), {}, {});
await tick();
console.log(await alone.goNext().then(() => "resolved", (error) => `rejected: ${error.message}`));
console.log(alone.snapshot.currentStepId, alone.history);
```

Output:

```
false
slot slot
{"date":"completed","slot":"active","contact":"pristine"} [ 'date', 'slot' ]
[ 'The free times could not be loaded' ] [ 'enter:date', 'leave:date' ]
true
contact [ 'onEnter:slot', 'onLeave:slot' ] [ 'enter:date', 'leave:date', 'leave:slot', 'enter:contact' ]
rejected: The free times could not be loaded
slot [ 'date', 'slot' ]
```

The second `goNext()` leaves the slot step without its `onEnter` having been tried again: `calls` has one `onEnter:slot` and one `onLeave:slot`, and the events have `leave:slot` without an `enter:slot`.

**Affected.** `WizardMachine` and, through `settled()` in `packages/state/src/actions.ts`, all four bindings: the two marked steps fail in the same way headless and in all five runners (React also under StrictMode). `goPrevious()` and `goTo()` go through the same `navigateToStep()`.

**Effect on the catalog.** The marked steps state the refusal as the documentation describes it: `refused: true`, the wizard on the step it came from, that step `"active"` and the target as it was. The marker announces what is found instead:

```ts
knownIssue: {
	finding: "FINDING-21: a navigation that fails in the onEnter of its target is refused, and the wizard is on the target step all the same",
	observed: { step: "slot", "statuses.date": "completed", "statuses.slot": "active" },
}
```

The banner, the recorded requests and the events of the same step are asserted next to it and hold. The steps after a marked one are written so that they pass wherever the wizard is: they return with `goTo(step, { skipValidation: true })`, which is a no-op on the step the wizard is already on, and go forward again. If the fix makes the navigation report a move instead of rolling back, the two steps need `refused` removed and their expectation turned round; the rest of both walkthroughs stays.

**Suggested fix.** Either roll the navigation back when `onEnter` throws (history, statuses and `currentStepId` as before, so that `false` and the rejection mean what the documentation says and a retry is the same click), or keep the move, resolve `true` in the bindings and report the error only through `onError`. In both cases say in the guides what a failed `onEnter` leaves behind, and that `onLeave` of that step will run without a completed `onEnter`.

**Pinned by.** `appointment-booking / times-fail-to-load` and `time-taken-meanwhile`, one step each, no scope. The steps after a marked one return with `goTo(step, { skipValidation: true })`, a no-op when the wizard is already there, so they pass wherever the wizard is.

**Revised: what a rollback cannot undo, and the retry contract a fix needs.** By the time the target's `onEnter` fails, the source side of the move has run. Checked on 2026-12-02 on a two-step wizard, in this order:

```
first try: rejected: times failed to load | on slot | history ["date","slot"]
  validate:date, onSubmit:date, plugin beforeTransition, onLeave:date, event onStepLeave(date), onEnter:slot
the same click again: resolved | on slot | completed true
```

A rollback (decision 2 (a)) puts back `currentStepId`, the history and the statuses. It cannot take back what `onSubmit` and `onLeave` of the source did outside the wizard: a request that was sent, a reservation that was released. And once the wizard is back on the source, the retry is the same click, which runs the validator, `onSubmit`, `beforeTransition` and `onLeave` **again**. So the fix has to come with a contract, one of:

- the source-side hooks are documented as "may run more than once per move", and the guides say they must be idempotent;
- a refused entry leaves the wizard in a state from which the retry repeats only the target's `onEnter` (a "pending entry" the application can retry, see decision 20).

**Test idea for the fix.** Count the calls, do not only look at where the wizard is: a step with `onSubmit` and `onLeave` that record, a target whose `onEnter` fails once. After the failed move and one retry, assert the counts the contract promises (`onSubmit` 1 or 2, `onLeave` 1 or 2, `onEnter` 2, `onStepLeave` events to match), and that the second Next on the source is a real move and not a completion. Today the second click completes the wizard from the half-entered step, as the last line above shows.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-22: a superseded operation reports the error of the request it abandoned

**Status: fixed** (2026-12-03, group 1, decision 15). A superseded operation reports nothing and its promise resolves, whatever its request does afterwards. `runOperation()` in `packages/core/src/machine/wizard-machine.ts` (which replaces `withTransition()` and the hand-written lock of `submit()`) swallows an error of an operation whose session is over; so do the `catch` of the first step's entry and `runCancel()`. A refusal the operation was about to raise ("No previous step available" after a reset in the same task) is dropped the same way, a throwing guard found by the guard refresh is not reported once the session ended during `afterTransition`, and a plugin's `beforeTransition` / `afterTransition` of a superseded navigation is neither continued with the next plugin nor reported (`PluginHost.dispatchBeforeTransition` / `dispatchAfterTransition` take an `isSuperseded` callback). Tests: `packages/core/tests/superseded-operations.test.ts`, "a superseded operation whose request fails late": every awaited part of `goNext()`, `submit()`, `goTo()` and `goPrevious()`, superseded by `reset()`, `cancel()`, `restore()` and `destroy()`. In the catalog the two markers per step of `flight-check-in / expired-session-hooks` are gone, the steps assert the events, `isBusy` and the loading flags as well, and they carry the marker of FINDING-3 (see there). What is left of this family is FINDING-37: plugin hooks nobody awaits.

**Reported as:** FINDING-E1 (author E, `flight-check-in`).

**What I did.** A session times out while a request of the wizard is on its way: `goNext()` (or `submit()`) is waiting for a hook, the application calls `reset()`, and the server then rejects the request because its session is over (a 401). Tried for the request in a validator, in `onSubmit`, `onLeave`, the target step's `onEnter` and `onComplete`.

**What happened.** For the validator: nothing, which is right. For the other four: the error of the abandoned request is delivered to `onError` (a binding shows it in the new session), to every plugin's `onError` with the step and the data of the **new** session, and the machine's promise rejects.

**What I expected.** A superseded operation is a silent no-op. The JSDoc of `WizardMachine.restore()` says so for all of them: "a pending transition (e.g. `goNext()` awaiting `onLeave`), a pending `validate()`, and the constructor's / `reset()`'s pending initial-step `onEnter` resume as silent no-ops instead of committing over (or emitting against) the restored state". `onError` and the plugin `onError` are emitted against the new state. The validator path does it right (`runValidation()` checks the generation in its `catch`). `withTransition()`, the `catch` of `submit()` and the `catch` around `onEnter` in `navigateToStep()` call `handleError()` without looking at `isTransitionStale()`.

A request that fails because the session ended is the most likely thing to happen to a request that was in flight when the session ended, so this is the common case, not a corner.

**Reproduction.**

```js
import { createWizard } from "@wizardkit/core";
import { createMachineAndManager, createWizardActions } from "@wizardkit/state";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function run(hook) {
	let request;
	const pending = () => new Promise((_resolve, reject) => (request = { reject }));
	const builder = createWizard(`stale-${hook}`)
		.step("a", (step) => {
			step.next("b");
			if (hook === "validate") step.validate(pending);
			if (hook === "onSubmit") step.onSubmit(pending);
			if (hook === "onLeave") step.onLeave(pending);
		})
		.step("b", (step) => {
			if (hook === "onEnter") step.onEnter(pending);
		});
	if (hook === "onComplete") builder.onComplete(pending);
	const errors = [];
	const pluginErrors = [];
	const { manager } = createMachineAndManager({
		definition: builder.build(),
		context: {},
		initialData: { name: "old session" },
		getCallbacks: () => ({ onError: (error) => errors.push(error.message) }),
		plugins: [
			{
				name: "spy",
				onError: (error, ctx) =>
					void pluginErrors.push(`${ctx.phase} on "${ctx.stepId}" with ${JSON.stringify(ctx.data)}`),
			},
		],
	});
	const actions = createWizardActions(manager, () => {});
	const machine = manager.getMachine();
	await tick();
	if (hook === "onComplete") await actions.goNext();

	// Headless, to see what the machine's own promise does.
	const moving = (hook === "onComplete" ? machine.submit() : machine.goNext()).then(
		() => "resolved",
		(error) => `rejected: ${error.message}`,
	);
	await tick();
	actions.reset();
	actions.updateField("name", "new session");
	await tick();
	request.reject(new Error("401: the session has expired"));
	console.log(
		`${hook.padEnd(10)} machine: ${await moving} | onError: ${JSON.stringify(errors)} | plugin onError: ${JSON.stringify(pluginErrors)}`,
	);
}

for (const hook of ["validate", "onSubmit", "onLeave", "onEnter", "onComplete"]) {
	await run(hook);
}
```

```
validate   machine: resolved | onError: [] | plugin onError: []
onSubmit   machine: rejected: 401: the session has expired | onError: ["401: the session has expired"] | plugin onError: ["transition on \"a\" with {\"name\":\"new session\"}"]
onLeave    machine: rejected: 401: the session has expired | onError: ["401: the session has expired"] | plugin onError: ["transition on \"a\" with {\"name\":\"new session\"}"]
onEnter    machine: rejected: 401: the session has expired | onError: ["401: the session has expired"] | plugin onError: ["transition on \"a\" with {\"name\":\"new session\"}"]
onComplete machine: rejected: 401: the session has expired | onError: ["401: the session has expired"] | plugin onError: ["submit on \"a\" with {\"name\":\"new session\"}"]
```

`cancel()` supersedes the same way. An async resolver was not tried (FINDING-5 gets in the way).

**Affected.** `WizardMachine` and, through it, all five runners and the reference runner in plain DOM. The two environments show it differently:

- headless the abandoned `goNext()` rejects, where a dropped move must resolve;
- a binding resolves `false` for a rejection, which happens to be what it owes a dropped move, so only the banner gives it away. Because of this, FINDING-3 does not show on these steps.

**Pinned by.** `flight-check-in / expired-session-hooks`: four steps (a reset during `onLeave`, the target's `onEnter`, `onSubmit` and `onComplete`, each followed by the late 401), every one with one marker per environment:

```ts
knownIssue: [
	{ finding: "FINDING-22: …", environments: ["machine"], observed: { result: "refused", banner: "Your session has expired. Start the check-in again." } },
	{ finding: "FINDING-22: …", environments: ["dom"], observed: { banner: "Your session has expired. Start the check-in again." } },
]
```

Before a step could carry several markers this was two walkthroughs that differed in nothing but the marker (`expired-session-hooks` and `expired-session-hooks-in-a-runner`); they are one again. `flight-check-in / expired-session-lookup` is the validator case, which is silent as it should be.

**Suggested fix.** In the three `catch` blocks, skip `handleError()` and return (resolve) when the transition is stale, as `runValidation()` does.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-23: `cancel()` takes no lock

**Status: fixed** (2026-12-03, group 1, decision 7). `cancel()` is an operation that owns the wizard: it supersedes what is in flight, takes the lock, and holds it until it has reset. Navigation and `submit()` are refused as busy meanwhile (message "The wizard is being cancelled", reason `"busy"`, not reported, like every busy refusal). A second `cancel()` returns the promise of the first. A `reset()`, a `restore()` or a `destroy()` during a pending cancel supersedes it: the handler that has not started is not called, the cancel does not reset, a late failure of its handler is not reported, and its promise resolves. Point 3 of this entry was decided as a defect, not as the documented order. Tests: `packages/core/tests/cancel-lock.test.ts`. In the catalog: `finish-while-cancelling` and `cancel-twice` lost their markers and assert more; `reset-while-cancelling` is rewritten ("A reset calls off a cancel that is under way"); `cancel-discards-draft`, `flight-check-in / cancel-during-seat-check` and `cancel-outruns-seat-check` assert the lock of the cancel.

**Revised (2026-12-03, review follow-up, FINDING-39.6).** A `cancel()` made by one of the cancel's own handlers while it is being called does not join: it would be handed the promise that waits for that handler, and `onCancel: () => machine.cancel()` never ended. It resolves at once and does nothing. A join from anywhere else is unchanged.

**Reported as:** FINDING-E2 (author E, `workspace-onboarding`). Point 3 follows the documented order and may be intended; the author says so.

**Found in:** scenario 13, walkthroughs `finish-while-cancelling` and `cancel-twice` (one marked step each, both environments), and `reset-while-cancelling` (no marker, see below).

**What I did.** Gave the definition an `onCancel` that takes a moment (the server discards a draft), called `cancel()`, and used the wizard before the handler had answered.

**What happened.**

1. `machine.isBusy` is `false` during the cancel. `goNext()` validates and moves; on the last step `submit()` runs `onComplete` and completes the wizard. When the handler answers, `cancel()` resets the completed wizard. The workspace was created for a user who had cancelled.
2. A second `cancel()` calls `definition.onCancel` and `events.onCancel` again: two discard requests, two resets.
3. A `reset()` during the pending cancel resets at once. Whatever the user types afterwards is wiped when the cancel finishes and resets again.

**What I expected.** At least 1 and 2 not to happen. The guide (`react-integration.md`, "Reset & Cancel") says `cancel()` is used "to abandon the wizard. It awaits the optional `definition.onCancel` handler (where you can run server-side cleanup, e.g. delete a draft) and then resets." A wizard that is being abandoned should not complete. Navigation and `submit()` are serialised by a busy lock for exactly this kind of race ("prevents a double-click or a `submit()`/`goNext()` race from invoking `onSubmit` twice", JSDoc of `submit()`), and `cancel()` is outside it in both directions: it neither waits for a navigation nor keeps one out. A binding even shows `isNavigating: true` for the duration of `cancel()`, and the documented answer to "another navigation is in flight" is a refusal.

Point 3 follows the documented order ("awaits the handler, then resets") and may be intended. It is listed because it comes from the same missing lock, and because a UI cannot tell: after the `reset()` a binding shows no busy flag (see FINDING-24).

**Reproduction.**

```js
import { createWizard, WizardMachine } from "@wizardkit/core";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function build() {
	const discards = [];
	const created = [];
	const definition = createWizard("cancel")
		.step("name", (step) => step.next("finish").required("name"))
		.step("finish", (step) => step)
		.onComplete((data) => void created.push(data.name))
		// The server takes a moment to discard the draft.
		.onCancel(() => new Promise((resolve) => discards.push(resolve)))
		.build();
	const events = [];
	const machine = new WizardMachine(definition, {}, { name: "" }, {
		onStepEnter: (stepId) => events.push(`enter:${stepId}`),
		onComplete: () => events.push("complete"),
		onCancel: () => void events.push("cancel"),
		onReset: () => events.push("reset"),
	});
	return { machine, discards, created, events };
}

{
	const { machine, discards, created, events } = build();
	await tick();
	machine.updateField("name", "Acme");
	const cancelling = machine.cancel();
	await tick();
	console.log("cancel pending: isBusy", machine.isBusy);
	await machine.goNext();
	await machine.submit();
	console.log(
		"while cancelling: step", machine.snapshot.currentStepId,
		"completed", machine.snapshot.isCompleted, "created", created, "events", events.join(","),
	);
	discards[0]();
	await cancelling;
	await tick();
	console.log("cancel done: step", machine.snapshot.currentStepId, "completed", machine.snapshot.isCompleted, "created", created);
}
{
	const { machine, discards, events } = build();
	await tick();
	const first = machine.cancel();
	const second = machine.cancel();
	await tick();
	console.log("two clicks on Cancel: the handler ran", discards.length, "times");
	for (const done of discards) done();
	await Promise.all([first, second]);
	await tick();
	console.log("events", events.join(","));
}
{
	const { machine, discards } = build();
	await tick();
	const cancelling = machine.cancel();
	await tick();
	machine.reset();
	machine.updateField("name", "Typed after the reset");
	discards[0]();
	await cancelling;
	console.log("reset, typed, then the cancel finished: name =", JSON.stringify(machine.snapshot.data.name));
}
```

```
cancel pending: isBusy false
while cancelling: step finish completed true created [ 'Acme' ] events enter:name,enter:finish,complete
cancel done: step name completed false created [ 'Acme' ]
two clicks on Cancel: the handler ran 2 times
events enter:name,cancel,cancel,reset,enter:name,reset,enter:name
reset, typed, then the cancel finished: name = ""
```

**Affected.** `WizardMachine`, all five runners and the reference runner.

**Effect on the catalog.**

- `finish-while-cancelling`: Finish pressed during a pending cancel is written as `refused`, with `completed: false` and nothing created. Marker, both environments: `observed: { result: "ok", completed: true, "fixture.created": ["Acme Robotics"] }`.
- `cancel-twice`: the second click is expected to leave one discard request. Marker: `observed: { "fixture.discardRequests": 2 }`. The walkthrough then awaits both cancels as "went through". If a fix refuses the second one instead of joining it to the first, that `await` needs `refused: true`.
- `reset-while-cancelling` asserts point 3 as it is (the typed name is gone after the cancel finishes), without a marker, since it is the documented order.

**Suggested fix.** Let `cancel()` hold the busy lock while its handlers run (navigation and `submit()` are then refused as busy), and make a `cancel()` during a pending one return the promise of the first.

**Pinned by.** `workspace-onboarding / finish-while-cancelling` (`observed: { result: "ok", completed: true, "fixture.created": ["Acme Robotics"] }`) and `cancel-twice` (`observed: { "fixture.discardRequests": 2 }`), no scope. `reset-while-cancelling` asserts point 3 as it is. How a fix treats the second `cancel()` (join or refuse) decides one `await` of `cancel-twice`: see "Decisions needed".

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-24: `isNavigating` turns off while `cancel()` is still waiting

**Status: fixed** (2026-12-03, group 1, with FINDING-23). `WizardStateManager.runCancel()` holds a counted reference on `isNavigating` for as long as the machine's `cancel()` is pending, recognises a second call that joined the pending cancel (the machine hands back the same promise) and changes no flag for it, and leaves the flags alone when a reset or a restore superseded the cancel meanwhile (it used to force every flag off when its handler answered, also the flag of a navigation the new session had started). Tests: `packages/state/tests/cancel-loading.test.ts`. In the catalog the marker of `workspace-onboarding / busy-while-cancelling` is gone and the walkthrough asserts more (the refused Next is not validated, a `validate` during the cancel leaves the flag on); `reset-while-cancelling` covers the superseded cancel in every runner. The vanilla reference runner got the same two rules in its own code.

**Revised (2026-12-03, review follow-up, FINDING-39.5).** The end of `runCancel()` no longer forces every flag off: that took the flag of a move the cancel's own reset had started (through `onReset`). The references of the cancel's session are retired at the reset it ends with, and the end of the cancel gives back only its own. When a cancel starts, `isValidating` and `isSubmitting` of the work it supersedes go off at once. Tests: `packages/state/tests/loading-ownership.test.ts`.

**Reported as:** FINDING-E3 (author E, `workspace-onboarding`).

**What I did.** Called a binding's `cancel()` with a cancel handler that takes a moment, then `goNext()` on a step that fails validation.

**What happened.** `isNavigating` was `true` after `cancel()` started and `false` as soon as the refused `goNext()` had settled, with the cancel handler still running.

**What I expected.** `true` until `cancel()` settles. `WizardStateManager.runCancel()` documents "Sets isNavigating + notifies "loading", awaits the machine's cancel() […], then clears the loading flags", and its own comment states the intent: "one settling while the cancel handlers run must not clear the isNavigating flag cancel() is holding".

`runCancel()` sets the flag with `setLoadingState({ isNavigating: true })` and takes no reference in `loadingCounts`. The next `trackLoading("isNavigating", …)` counts 0 → 1 → 0 and turns the flag off. The comment only covers operations that were in flight **before** the cancel (their epoch is discarded), not one that starts during it, and FINDING-23 is why one can.

A `reset()` during the pending cancel does the same through `forceLoadingOff()`.

**Reproduction.**

```js
import { createWizard } from "@wizardkit/core";
import { createMachineAndManager, createWizardActions } from "@wizardkit/state";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

let discarded;
const definition = createWizard("flag")
	.step("name", (step) => step.next("finish").required("name"))
	.step("finish", (step) => step)
	.onCancel(() => new Promise((resolve) => (discarded = resolve)))
	.build();
const { manager } = createMachineAndManager({
	definition,
	context: {},
	initialData: { name: "" },
	getCallbacks: () => ({ onError: () => {} }),
});
const actions = createWizardActions(manager, () => {});
const isNavigating = () => manager.getLoadingSnapshot().isNavigating;
await tick();

const cancelling = actions.cancel();
await tick();
console.log("cancel pending:", isNavigating()); // true
console.log("goNext ->", await actions.goNext()); // false: "name" is required
console.log("cancel still pending:", isNavigating()); // false
discarded();
await cancelling;
console.log("cancel done:", isNavigating()); // false
```

```
cancel pending: true
goNext -> false
cancel still pending: false
cancel done: false
```

**Affected.** All six runners on a real binding (React also under StrictMode). Not `WizardMachine` (it has no such flag), and not the reference runner in plain DOM, which counts the cancel as a call in flight.

**Pinned by.** `workspace-onboarding / busy-while-cancelling`, a registered walkthrough since the marker can name runners. The refused `next` during the pending cancel expects `loading: { isNavigating: true }` and carries `runners: ["bindings"]`, `observed: { "loading.isNavigating": false }`. It asserts nothing about why the `next` is refused, so it holds with and without a fix of FINDING-23. The vanilla runner must pass the step, and does. Before the marker could be scoped the walkthrough ran from a dedicated test in each of the four example apps; those files are deleted.

**Suggested fix.** In `runCancel()`, hold the flag through `trackLoading("isNavigating", () => this.machine.cancel())` after discarding the old references, or increment `loadingCounts.isNavigating` for the duration.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-25: a superseded `validate()` resolves the validator's answer

**Status: fixed** (2026-12-03, group 2, decision 10). `runValidation()` returns `{ valid: false, errors: { general: "Validation error occurred" } }` (a new object per call) whenever its session is over: after the load of a lazy step, after the validator answered and after it threw, for `reset()`, `cancel()`, `restore()` and `destroy()`. Nothing is written and nothing is reported, as before. Tests: `packages/core/tests/validation-coherence.test.ts`, "a validation superseded by reset(), cancel(), restore() or destroy()" (each of the four, with a validator that answers valid, invalid and with an exception). The pin is gone: `examples/scenarios/tests/flight-check-in.test.ts` has three plain tests in its place.

**Revised (2026-12-03, review follow-up, FINDING-39).** The same holds when the session ends from inside the announcement of the verdict (an `onValidation` or `onStateChange` listener that resets or destroys), and `validateAll()` follows: a run that is superseded stops and resolves `{ valid: false, steps: [], firstInvalidStepId: null, invalidStepIds: [] }`.

**Reported as:** FINDING-E6 (author E, `flight-check-in`), as "docs or behaviour".

**Found in:** scenario 14, dedicated test `examples/scenarios/tests/flight-check-in.test.ts` (a pin, named after this finding). No walkthrough can see it: a binding's `validate()` resolves nothing.

**What I did.** Called `machine.validate()`, then `reset()` (and, separately, `cancel()`) while the validator was running, then let the validator answer `{ valid: true }`.

**What happened.** The promise resolved `{ valid: true }`. The state was not written, which is right.

**What I expected.** `defining-wizards.md`, "Validation": "A `validate()` superseded by `reset()` / `cancel()` / `restore()` resolves `{ valid: false, errors: { general: "Validation error occurred" } }`." That is true only when the supersede happens during the load of a lazy step or when the validator throws. Code that follows the sentence (`if ((await machine.validate()).valid) { … }`) goes on with a wizard that was reset.

**Reproduction.**

```js
import { createWizard, WizardMachine } from "@wizardkit/core";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

let answer;
const definition = createWizard("superseded-validate")
	.step("a", (step) =>
		step.next("b").validate(() => new Promise((resolve) => (answer = resolve))),
	)
	.step("b", (step) => step)
	.build();
const machine = new WizardMachine(definition, {}, {});
await tick();

for (const supersede of ["reset", "cancel"]) {
	const checking = machine.validate();
	await tick();
	if (supersede === "reset") machine.reset();
	if (supersede === "cancel") await machine.cancel();
	answer({ valid: true });
	console.log(`superseded by ${supersede}():`, JSON.stringify(await checking));
}
```

```
superseded by reset(): {"valid":true}
superseded by cancel(): {"valid":true}
```

`restore()` was not run: it starts a validation of its own, which the script above cannot tell from the first.

**Affected.** `WizardMachine` only. The bindings' `validate()` returns nothing.

**Suggested fix.** Return the documented result in the `if (this.generation !== gen)` branch after the validator, or change the sentence in the guide to "resolves the validator's own result without writing it".

**Pinned by.** `examples/scenarios/tests/flight-check-in.test.ts`, "FINDING-25: a superseded validate() resolves the validator's answer, not the documented result": expected `{ valid: false, errors: { general: "Validation error occurred" } }`, observed `{ valid: true }`. The test first checks that the lookup was in flight when the reset came. No walkthrough can see it: a binding's `validate()` resolves nothing.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-26: a stored record that is not JSON is never cleared

**Status: fixed** (2026-12-03, group 6, decision 14). A stored record is cleared after a failed load only when the failure says it is corrupt: a `WizardRestoreError` (`isCorrupt()` in `packages/core/src/plugins/persistence.ts`, by class or by name). `failLoad()` now clears for it (a `load()` that throws or rejects; the built-in adapters throw one for a value that is not JSON, as they did), and the `catch` of `applyLoaded()` clears only for it (a malformed envelope, a state `machine.restore()` refuses, as before), so a value that cannot be looked at for another reason keeps the record. Any other failure of `load()` keeps the draft (`server-draft / load-fails` holds). The revision check of FINDING-47 still applies: a write scheduled while the load was out is not cleared, and the late failure of a superseded `onInit` clears nothing. Tests: `packages/core/tests/persistence-load-failures.test.ts` (both built-in adapters, the next load finds nothing; an asynchronous `WizardRestoreError`; a write while the load was out; a superseded load; a sync throw, rejections of other kinds and an unreadable value keep the record; the two cases that were cleared already still are; the first save overwrites a kept record). In the catalog: the marker of `job-application / corrupt-draft` is gone and the walkthrough asserts one more page load, which finds nothing (`skipped:empty`); the pin in `scenarios/tests/job-application.test.ts` is a plain test, and "fails again on every page load while the record stays" is "fails once: the next page loads find nothing"; the showcase's draft tracker no longer removes the record itself. Docs: the plugin guide (adapters, "Failures are swallowed"), the API reference, the persistence recipe, the migration guide.

**Reported as:** FINDING-F1 (author F, `job-application`), as "behaviour or docs".

**Found in:** `job-application`, walkthrough `corrupt-draft` (first step, marked, both environments). Also `examples/scenarios/tests/job-application.test.ts`, "FINDING-26: a record that is not JSON is still stored after the load that failed on it" (a pin).

**What I did.** Put a string that is not JSON under the key of `localStorageAdapter` (a write that was cut off) and built the wizard with `createPersistencePlugin`.

**What happened.** `onRestoreError` was called with `WizardRestoreError: Stored wizard snapshot at "…" is not valid JSON`, `ready` resolved `{ status: "failed" }` and the wizard started clean. The record stayed in the storage. Every later page load failed the same way, until the first save of the new wizard overwrote the record.

**What I expected.** The record to be removed. `packages/docs/guide/plugins.md`, "Semantics":

> **Failures are swallowed.** A corrupt, stale or unknown-step record is reported via `onRestoreError`, the record is cleared so it cannot re-fail on every mount, and the wizard starts clean.

That holds for a record that parses but is not a snapshot, and for a snapshot `machine.restore()` rejects: `applyLoaded()` calls `hardClear()` in its `catch`. It does not hold when `adapter.load()` itself throws, which is what the built-in adapters do for invalid JSON. `onInit` in `packages/core/src/plugins/persistence.ts` reports the error and returns:

```ts
try {
	loaded = adapter.load();
} catch (err) {
	reportRestoreError(err, undefined);
	settleOnce({ status: "failed", error: toError(err) });
	return;
}
```

**Reproduction.**

```ts
import {
	createPersistencePlugin,
	createWizard,
	localStorageAdapter,
	WizardMachine,
} from "@wizardkit/core";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const items = new Map();
const storage = {
	getItem: (key) => items.get(key) ?? null,
	setItem: (key, value) => void items.set(key, value),
	removeItem: (key) => void items.delete(key),
};
const definition = createWizard("job")
	.step("personal", (step) => step.next("review"))
	.step("review", (step) => step)
	.build();

async function open(label) {
	const errors = [];
	const plugin = createPersistencePlugin({
		adapter: localStorageAdapter("draft", { storage }),
		onRestoreError: (error) => errors.push(error.message),
	});
	const machine = new WizardMachine(definition, {}, { name: "" }, {}, [plugin]);
	const outcome = await plugin.ready;
	await tick();
	console.log(label, outcome.status, errors, "stored:", storage.getItem("draft"));
	await machine.destroy();
}

// A record that is JSON but not a snapshot: reported and cleared.
storage.setItem("draft", JSON.stringify({ theme: "dark" }));
await open("malformed, 1st load:");
await open("malformed, 2nd load:");

// A record that is not JSON: reported, and still there on every later load.
storage.setItem("draft", '{"envelope":1,"version":1,"sav');
await open("not JSON, 1st load:");
await open("not JSON, 2nd load:");
await open("not JSON, 3rd load:");
```

```
malformed, 1st load: failed [ 'Persisted wizard snapshot envelope is malformed' ] stored: null
malformed, 2nd load: skipped [] stored: null
not JSON, 1st load: failed [ 'Stored wizard snapshot at "draft" is not valid JSON' ] stored: {"envelope":1,"version":1,"sav
not JSON, 2nd load: failed [ 'Stored wizard snapshot at "draft" is not valid JSON' ] stored: {"envelope":1,"version":1,"sav
not JSON, 3rd load: failed [ 'Stored wizard snapshot at "draft" is not valid JSON' ] stored: {"envelope":1,"version":1,"sav
```

**Affected.** `WizardMachine` and all five runners (the plugin is the same everywhere).

**Effect on the catalog.** `corrupt-draft` asserts `fixture: { localKeys: [] }` on its first step and carries the marker with `observed: { "fixture.localKeys": ["wizard:job-application"] }`. The walkthroughs `foreign-data` and `unknown-step-draft` assert the same for the two cases that are cleared, without a marker.

**Suggested fix.** Clear the record when `load()` throws a `WizardRestoreError`. Do not clear on any other error: a custom adapter rejects when the network is down, and that must not delete a draft on a server. The scenario `server-draft` asserts exactly that in `load-fails` (the server keeps the draft after a failed GET). If the plugin is left as it is, change the sentence in the guide.

**Pinned by.** `job-application / corrupt-draft`, first step, no scope (`observed: { "fixture.localKeys": ["wizard:job-application"] }`), and `examples/scenarios/tests/job-application.test.ts`, "FINDING-26: a record that is not JSON is still stored after the load that failed on it" (expected no key, observed the draft key), with a plain test for "fails again on every page load while the record stays".

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-27: `restore()` validates the restored step and shows its errors

**Status: fixed** (2026-12-03, group 6, decision 9, which reverses "FIX 11"). `restore()` in `packages/core/src/machine/wizard-machine.ts` no longer ends with a fire-and-forget `validate()`: `isValid`, `validationErrors` and the step statuses come back as serialized, the restore emits exactly one `onStateChange`, and `serialize()` → `restore()` → `serialize()` is a round trip. FIX 11 guarded against a stale `isValid: true` on data that is not valid; that lets nothing through, because `goNext()`, `goTo()`, `submit()` and `canSubmit()` validate the step themselves (tested), and an application that wants the verdict calls `validate()`. The validation also started, on the side, the load of a lazy step that was restored before it was loaded; `restore()` now starts that load itself (`prepareSteps`, foreground: `isLoadingStep`, a failure reported once with phase `"load"`) without validating. Tests: `packages/core/tests/restore-state.test.ts` (one state change, no validator, `isValid: true` kept; a refused step comes back with its errors and its `"error"`; the round trip; Next, `goTo`, `canSubmit` and `submit` still validate; `validate()` afterwards; a `validate()` in flight is superseded; a listener that resets), `packages/state/tests/restore.test.ts` (the validation slice is published once, as serialized), and one per binding: `packages/react/tests/use-wizard-integration.test.tsx`, `packages/vue/tests/use-wizard-state-wiring.test.ts` (rewritten: it asserted the re-validation), `packages/svelte/tests/channels.test.ts`, `packages/solid/tests/actions.test.ts` (no flushes needed any more). Two core tests changed with it: `lazy-steps.test.ts` counts one validator call where it counted the restore's as well, and `state-persistence.test.ts` (M-b) keeps its assertion with a new title. In the catalog: the marker of `job-application / reload-mid-flow` and the pin in `scenarios/tests/server-draft.test.ts` are gone (the pin is a plain test that also checks that Next still validates); the showcase's `ErrorsShown` is removed, and a new showcase test reloads a refused step and finds its message. Docs: the API reference, the Svelte and Solid guides ("`restore()` emits once"), the Svelte README, the recipe, the migration guide.

**Reported as:** FINDING-F2 (author F, `job-application`, `server-draft`), as "behaviour or docs": the validation is deliberate code. See "Decisions needed". Related to FINDING-4, which notes that this validation raises no flag.

**Found in:** `job-application`, walkthrough `reload-mid-flow` (the first `remount`, marked, both environments). Also `examples/scenarios/tests/server-draft.test.ts`, "FINDING-27: restore() validates the restored step and publishes the verdict" (a pin).

**Revised: the validation is deliberate; the defect is the contract.** `restore()` ends with a fire-and-forget `validate()`, commented in the source as a fix ("FIX 11: re-validate the restored current step so a stale isValid:true on actually-invalid data is corrected"). The code does what its author meant. What is wrong is that two public texts promise the opposite: the API reference ("emits one `onStateChange` event") and the persistence recipe ("the user lands on the step they left"), and that `WizardSerializedState` carries `isValid` and `validationErrors` which a restore then overwrites. So this is not "restore() has a bug" but "the library has two contracts for a restore": decision 9.

**What I did.** Filled the first step, pressed Next and arrived on the second step, whose fields are required and still empty. Nothing is wrong on screen: `isValid` is `true` and there are no validation errors. Reloaded the page (the persistence plugin restores the draft), or by hand: `serialize()`, a new machine, `restore()`.

**What happened.** The second step came back with `isValid: false` and a validation error for every required field. The user is told "title is required" on a step they have not tried to leave. `restore()` emitted `onStateChange` twice, and `serialize()` no longer returned what had been restored.

**What I expected.** The step as it was before the reload. The snapshot that was restored says `isValid: true` and has no `validationErrors`; both are part of `WizardSerializedState`, so the library stores them in order to bring them back. The recipe (`packages/docs/recipes/persist-progress.md`) promises: "the user lands on the step they left, with their data and history". The API reference (`packages/docs/guide/api/core.md`, "Persist and Restore State") says:

> `restore()` validates that serialized step IDs still exist in the wizard definition. It emits one `onStateChange` event and does not replay step lifecycle hooks.

The cause is deliberate code, not an accident, which is why this may be a documentation issue: `restore()` ends with `void this.validate().catch(() => {})` ("FIX 11: re-validate the restored current step so a stale isValid:true on actually-invalid data is corrected"). `validate()` writes `validationErrors` and `isValid` and notifies.

**Reproduction.**

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const definition = () =>
	createWizard("job")
		.step("personal", (step) => step.next("experience").required("name"))
		.step("experience", (step) => step.next("review").required("title"))
		.step("review", (step) => step)
		.build();
const look = (machine) => {
	const { currentStepId, isValid, validationErrors } = machine.snapshot;
	return JSON.stringify({ currentStepId, isValid, validationErrors });
};

// The user fills the first step and arrives on the second one.
const before = new WizardMachine(definition(), {}, { name: "", title: "" });
before.updateField("name", "Ada");
await before.goNext();
await tick();
console.log("before the reload:", look(before));
const saved = JSON.parse(JSON.stringify(before.serialize()));
console.log("saved:", JSON.stringify({ isValid: saved.isValid, validationErrors: saved.validationErrors }));

// The page is reloaded and the snapshot restored.
let changes = 0;
const after = new WizardMachine(definition(), {}, { name: "", title: "" }, {
	onStateChange: () => (changes += 1),
});
await tick();
changes = 0;
after.restore(saved);
console.log("right after restore():", look(after), "onStateChange:", changes);
await tick();
console.log("a moment later:", look(after), "onStateChange:", changes);
console.log(
	"serialize() returns what was restored:",
	JSON.stringify(after.serialize()) === JSON.stringify(saved),
);
```

```
before the reload: {"currentStepId":"experience","isValid":true}
saved: {"isValid":true}
right after restore(): {"currentStepId":"experience","isValid":true} onStateChange: 1
a moment later: {"currentStepId":"experience","isValid":false,"validationErrors":{"title":"title is required"}} onStateChange: 2
serialize() returns what was restored: false
```

**Affected.** `WizardMachine` and all five runners: the persistence plugin restores through `machine.restore()`, and so does `actions.restore()` of every binding.

**Effect on the catalog.** The first `remount` of `reload-mid-flow` asserts `isValid: true` and `errors: []` and carries the marker. The other reloads of the catalog happen on steps that are valid, or do not assert `errors`, so that a fix either way leaves them alone. `reload-keeps-error-status` reloads a step that was refused before: there the errors were on screen already, and the walkthrough asserts the status `"error"`, not the list of errors.

**Suggested fix.** Either restore `isValid` and `validationErrors` as they are in the snapshot and leave validation to the next `validate()` / navigation, or keep the validation and say so in the API reference and the recipe ("after a restore the current step is validated and its errors are shown"), with the event count corrected.

**Pinned by.** `job-application / reload-mid-flow`, the first `remount`, no scope: the step expects `isValid: true` and `errors: []` and the marker announces `{ isValid: false, errors: ["currentTitle", "yearsOfExperience"] }`. And `examples/scenarios/tests/server-draft.test.ts`, "FINDING-27: restore() validates the restored step and publishes the verdict": expected one state change, `isValid: true`, no errors and a round trip; observed two state changes, `isValid: false`, the two "required" errors and no round trip.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-28: the analytics report does not follow a restored session

**Status: fixed** (2026-12-03, group 6, decision 21). `WizardPlugin.onRestore(state)` is new (`packages/core/src/plugins/types.ts`). `restore()` dispatches it after its `onStateChange`, while its session lasts, through `PluginHost.dispatchRestore()`, which is `notifyAll` like `onReset`: every plugin synchronously, in registration order, a failure reported with phase `"lifecycle"` unless the session is over. A plugin whose life has not begun (`dispatchInit()` has not reached it; the host marks each registration as it does) is not told: that is a plugin after the persistence plugin while the latter restores from its `onInit`, and its `onInit` finds the restored state. `createAnalyticsPlugin` restarts its session on the restored step in `onRestore` (`onStepView` for it, the restored visited steps counted as viewed, a completed state taken as finished) and, in `onReset`, on the step the machine is on, not on the step its `onInit` found; `createLoggingPlugin` logs `restore @ step "…"`; the persistence plugin takes a restore for "moved on", so a late load does not overwrite a restore of the application's own. Tests: `packages/core/tests/restore-plugins.test.ts`: the four acceptance tests the entry asked for (persistence first and analytics first, each after the reload and after the reset, with timings and callbacks), an asynchronous load in both orders, the order and the payload of the hook, a plugin not yet initialised, failures, a plugin that resets from it, a refused payload and a destroyed wizard, the logging line, a restore by the application for the analytics and the persistence plugin. In the catalog: the two markers of `onboarding-funnel / resumed-session` are gone, and a new walkthrough, `resumed-session-persistence-last` (option `persistenceLast`), runs the other order in every runner, asserting the report (its callbacks and log differ under React StrictMode, where the plugins are initialised twice on the restored wizard). Docs: the plugin guide (hook table, notifications, analytics semantics), the API reference, the migration guide.

**Reported as:** FINDING-F3 (author F, `onboarding-funnel`).

**Found in:** `onboarding-funnel`, walkthrough `resumed-session` (the `reset` and the `next` after it, marked). The walkthrough runs headless and in every runner.

**What I did.** Registered `createPersistencePlugin` and `createAnalyticsPlugin` on one wizard, which is what an onboarding funnel that can be resumed needs. Went to the third step, reloaded, then pressed Reset and went on.

**What happened.** It depends on the order of the two plugins, and neither order is right.

- **Persistence first.** After the reload the report is on the restored step, as it should be. After `reset()` the wizard is on the first step and the report is on the restored step again: `currentStep: "goals"`, and the time the user then spends on the first step is booked to `goals`. The next transition repairs `currentStep`, but `onStepComplete` is not called for the first step and its time stays in the wrong bucket.
- **Analytics first.** After the reload the wizard is on `goals` and the report says `currentStep: "welcome"`. The time spent on the restored step is booked to `welcome`.

**What I expected.** `AnalyticsReport.currentStep` to be the step the wizard is on, and the plugin guide's rule for a reset (`packages/docs/guide/plugins.md`, "Semantics"):

> **Reset.** Resetting the wizard restarts the analytics session in place (timings, backtracks, and `completed` are cleared and the initial step's timer restarts).

The plugin has no way to know. `restore()` dispatches no plugin hook, and `onReset` receives nothing, so the plugin restarts on "the initial step (captured in onInit)", which is `machine.snapshot.currentStepId` at that moment: the restored step when the persistence plugin ran before it.

**Reproduction.**

```ts
import {
	createAnalyticsPlugin,
	createPersistencePlugin,
	createWizard,
	localStorageAdapter,
	WizardMachine,
} from "@wizardkit/core";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const definition = () =>
	createWizard("funnel")
		.step("welcome", (step) => step.next("role"))
		.step("role", (step) => step.next("goals"))
		.step("goals", (step) => step)
		.build();

for (const order of ["persistence first", "analytics first"]) {
	const items = new Map();
	const storage = {
		getItem: (key) => items.get(key) ?? null,
		setItem: (key, value) => void items.set(key, value),
		removeItem: (key) => void items.delete(key),
	};
	let now = 0;
	const open = () => {
		const persistence = createPersistencePlugin({
			adapter: localStorageAdapter("progress", { storage }),
			debounceMs: 0,
		});
		const analytics = createAnalyticsPlugin({ now: () => now });
		const machine = new WizardMachine(
			definition(),
			{},
			{ name: "" },
			{},
			order === "persistence first"
				? [persistence, analytics]
				: [analytics, persistence],
		);
		const report = () => {
			const { currentStep, stepTimings } = analytics.getReport();
			return `wizard on "${machine.snapshot.currentStepId}", report on "${currentStep}", timings ${JSON.stringify(stepTimings)}`;
		};
		return { machine, report };
	};

	console.log(`--- ${order}`);
	const first = open();
	await first.machine.goNext();
	await first.machine.goNext();
	await tick();
	await first.machine.destroy();

	// The page is reloaded: the wizard is restored on "goals".
	now = 10_000;
	const second = open();
	await tick();
	now = 14_000; // four seconds on "goals"
	console.log("after the reload:", second.report());

	second.machine.reset();
	await tick();
	now = 17_000; // three seconds on "welcome"
	console.log("after reset():   ", second.report());

	await second.machine.goNext();
	console.log("after goNext():  ", second.report());
	await second.machine.destroy();
}
```

```
--- persistence first
after the reload: wizard on "goals", report on "goals", timings {"goals":4000}
after reset():    wizard on "welcome", report on "goals", timings {"goals":3000}
after goNext():   wizard on "role", report on "role", timings {"goals":3000,"role":0}
--- analytics first
after the reload: wizard on "goals", report on "welcome", timings {"welcome":4000}
after reset():    wizard on "welcome", report on "welcome", timings {"welcome":3000}
after goNext():   wizard on "role", report on "role", timings {"welcome":3000,"role":0}
```

**Revised.** This entry had lost its output, its effect on the catalog and its suggested fix when the reports were merged. The script was run again on 2026-12-02 against the built packages, from `packages/react`; the output above is what it printed. It bears out the two bullets of "What happened": with the persistence plugin first the report is right after the reload and wrong after the reset; with the analytics plugin first it is wrong after the reload and right after the reset. In both orders the three seconds on `welcome` after the reset are booked without an `onStepComplete` for it.

**Effect on the catalog.** `onboarding-funnel` registers the persistence plugin first, because the analytics plugin has to start on the restored step, and so shows the reset case: two steps of `resumed-session` are marked. No walkthrough has the other order. The order is also what makes the same walkthrough stop under React StrictMode, for another reason (FINDING-29).

**Suggested fix.** Tell the plugins about a restore instead of leaving them to find out: an `onRestore` hook dispatched by `restore()`, or an analytics plugin that takes `snapshot.currentStepId` for the truth on every hook it gets (decision 21). Because the result depends on the order of the plugins, a fix needs **four** acceptance tests, not one: each order (persistence first, analytics first), after a restore and after a reset. A fix that is tested in one order only can pass and leave the other as it is.

**Pinned by.** `onboarding-funnel / resumed-session`, the `reset` (`observed: { "fixture.currentStep": "goals", "fixture.stepTimings": { goals: 0 } }`) and the `next` after it, no scope. The walkthrough runs in every runner now; under React StrictMode it ends at its third step for another reason (FINDING-29), before it reaches these two.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-29: on a synchronous remount, plugins are destroyed after they were initialised again

**Amended** (2026-12-03, review follow-up for groups 3 and 4). The take-over is re-entrant-safe and keeps the losing wizard's order (FINDING-43, FINDING-44), and React no longer registers plugins while rendering: they are attached at the commit (FINDING-50), so "React leaves wizards behind that nobody destroys" no longer costs the wizard on screen its plugins. The keyed remount still takes the plugins over (layout effect of the new wizard before the passive cleanup of the old one).

**Status: fixed** (2026-12-03, group 4, decision 18). In `packages/core/src/plugins/plugin-host.ts` a plugin's life on a wizard is `onInit` … `destroy`, and the hosts never let two lives of one plugin object overlap. (1) `destroyAll()` calls every `destroy()` before it returns, in reverse registration order, and only awaits what they returned; `machine.destroy()` and a binding's cleanup therefore leave every plugin torn down although nothing waits for them. (2) A module-level registry knows which host each plugin object is attached to; a host that registers a plugin object which is still attached to another host **takes it over**, the other host calling the plugin's `destroy()` first (`surrender`). (2) is what the reproduction did not cover and the keyed remount needs: React renders the new component, and builds its wizard, *before* the cleanup of the old one runs, so there the second `onInit` precedes the first `destroy()` whatever `destroyAll()` does. Vue, Svelte and Solid take the old wizard down first. Two live wizards sharing one plugin object at once is not supported and not refused (React leaves wizards behind that nobody destroys: the first render of a StrictMode mount under React 18, a discarded render): the wizard built last has the plugin, the other goes on without it; documented. An asynchronous `destroy()` that resumes after the next `onInit` cannot be stopped by a host: the rule for plugin authors is documented (use after the first `await` only what was captured before it), and the built-in plugins follow it. `createPersistencePlugin` keeps everything it knows about a wizard in a session per `onInit` (`plugins/persistence.ts`), so a teardown that is still writing writes the draft of the wizard it belongs to and drops nothing of the next; `createAnalyticsPlugin` and `createLoggingPlugin` have a synchronous `destroy()` and needed no change beyond their comments. Tests: `packages/core/tests/plugin-lifecycle.test.ts` ("a wizard that is destroyed and built again in the same task", "a destroy() that is still working when the plugin is initialised again", "a plugin object that is registered on a second wizard while the first is alive": the order for three plugins, both orders of build and destroy, the three built-in plugins in each position, the take-over, a refused registration, `removePlugin()` and `use()` again), `packages/state/tests/plugin-remount.test.ts`, and `tests/plugin-remount.test.*` in React (plain and StrictMode, `useWizard` and `WizardProvider`), Vue (`useWizard` and `WizardProvider`), Svelte (stores and runes) and Solid, each with a keyed remount of one set of plugin objects. In the catalog: the marker of `onboarding-funnel / resumed-session` is gone and the walkthrough runs to its end under React StrictMode (its two markers of FINDING-28 hold there as announced, unchanged); the test that asserted the wrong order as it was and the pin in `scenarios/tests/onboarding-funnel.test.ts` are plain tests, with one more for the order of a React commit and one for the analytics report; the pin in `react-examples/tests/paywall-step.test.tsx` is a plain test of the whole order, next to a new one for a keyed remount; `price-calculator` registers its persistence plugin first; the paywall plugin lets go of the machine view in `destroy`; the two README rules about registering a stateful plugin last are rewritten.

**Reported as:** FINDING-F5 (author F, `onboarding-funnel`) and FINDING-G4 (author G, `paywall-step`), independently, with the same cause, the same fix and the same broken plugin. The text is author F's; author G's script shows the bare order of the hooks.

**What I did.** Gave a wizard more than one plugin, the persistence plugin first, and mounted it with `useWizard` under React StrictMode. Typed and pressed Next.

**What happened.** Nothing was written to the storage, neither for the keystrokes nor for the step change, and no error was reported. Without StrictMode the same wizard saves.

**What I expected.** The sequence the binding documents for a plugin under StrictMode, after which the plugin works. `UseWizardOptions.plugins` in `packages/react/src/use-wizard.tsx`:

> `onInit` may run for a manager that is later discarded/recreated under React StrictMode or concurrent rendering, so `onInit` must be idempotent and any resource it acquires must be released in `destroy()`.

The stage 1.3 observation recorded the sequence as `onInit`, `destroy`, `onInit` and noted that "the persistence plugin of the library handles it". That is true for the plugin that was registered **last**, and for no other. `PluginHost.destroyAll()` awaits each plugin in turn:

```ts
for (const plugin of reversed) {
	await this.runIsolated(() => plugin.destroy?.(), "lifecycle");
}
```

The first `destroy()` (of the last plugin) runs inside the call. Every further one runs a microtask later. `useWizard` cannot wait for `manager.destroy()` in an effect cleanup and builds the second manager in the same task, from the same plugin objects. So every plugin but the last sees `onInit`, `onInit`, `destroy`: the `destroy` that was meant for the first machine arrives after the plugin has set itself up for the second.

- `createPersistencePlugin`: `destroy()` sets `destroyed = true`, and `schedule()` returns early from then on. The wizard on screen is never saved.
- `createAnalyticsPlugin`: `destroy()` calls `onDropOff` and closes the timer of the session that has just begun. A drop-off is reported for a wizard the user is looking at.
- `createLoggingPlugin`: the `destroy` line is logged after the second `init` line.

The catalog's two other persistence scenarios do not show it, because the persistence plugin is their only plugin. The funnel without `resume` does not show it either: its analytics plugin happens to be registered last, and the fixture drops the logging plugin's late `destroy` line.

StrictMode is not the only way to get here. The plugin guide tells React and Vue users to define `plugins` outside the component (`const plugins = [createLoggingPlugin({ level: "debug" })];` at module level). Unmounting such a wizard and mounting it again in the same task (a `key` change, a route change) hands the same plugin objects to a new machine while the old one is being destroyed. That was not tried in a binding; the reproduction below is exactly that sequence on bare machines.

**Reproduction.**

```ts
import {
	createAnalyticsPlugin,
	createPersistencePlugin,
	createWizard,
	localStorageAdapter,
	WizardMachine,
} from "@wizardkit/core";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const items = new Map();
const storage = {
	getItem: (key) => items.get(key) ?? null,
	setItem: (key, value) => void items.set(key, value),
	removeItem: (key) => void items.delete(key),
};
const definition = createWizard("funnel")
	.step("welcome", (step) => step.next("role"))
	.step("role", (step) => step)
	.build();

const calls = [];
const persistence = createPersistencePlugin({
	adapter: localStorageAdapter("draft", { storage }),
	debounceMs: 0,
});
const spy = (name, plugin) => ({
	...plugin,
	onInit: (machine) => {
		calls.push(`${name}.onInit`);
		return plugin.onInit?.(machine);
	},
	destroy: () => {
		calls.push(`${name}.destroy`);
		return plugin.destroy?.();
	},
});
let now = 0;
const dropOffs = [];
const analytics = createAnalyticsPlugin({
	now: () => now,
	onDropOff: (stepId, ms) => dropOffs.push(`${stepId}:${ms}`),
});
// One plugin array for both managers, as `useWizard({ plugins })` has it.
const plugins = [spy("persistence", persistence), spy("analytics", analytics), { name: "last" }];

// What useWizard does under React StrictMode: build, destroy without
// awaiting (an effect cleanup cannot wait), build again in the same task.
const first = new WizardMachine(definition, {}, { name: "" }, {}, plugins);
void first.destroy();
const second = new WizardMachine(definition, {}, { name: "" }, {}, plugins);
await tick();
console.log(calls.join(", "));

second.updateField("name", "Ada");
await second.goNext();
await tick();
console.log("on step:", second.snapshot.currentStepId, "stored:", storage.getItem("draft"));

now = 5000;
console.log("drop-offs:", dropOffs, "time on role:", analytics.getReport().stepTimings.role);
```

```
persistence.onInit, analytics.onInit, persistence.onInit, analytics.onInit, analytics.destroy, persistence.destroy
on step: role stored: null
drop-offs: [ 'welcome:0' ] time on role: 5000
```

The order alone, with three plugins that only record their calls (author G), and what it does to the persistence plugin in either position:

```ts
import { createPersistencePlugin, createWizard, WizardMachine } from "@wizardkit/core";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const definition = createWizard("remount")
	.step("a", (step) => step.next("b"))
	.step("b", (step) => step)
	.build();

// 1. The order of the hooks.
const calls = [];
const plugin = (name) => ({
	name,
	onInit: () => calls.push(`${name}.onInit`),
	destroy: () => calls.push(`${name}.destroy`),
});
const plugins = [plugin("a"), plugin("b"), plugin("c")];

const first = new WizardMachine(definition, {}, {}, {}, plugins);
// What an unmount does: a cleanup function cannot await.
void first.destroy();
// What the remount does, in the same task (React StrictMode, a keyed remount).
const second = new WizardMachine(definition, {}, {}, {}, plugins);
await tick();
console.log(calls.join(" "));

// 2. What it does to a plugin: the persistence plugin stops saving.
for (const order of ["persistence last", "persistence first"]) {
	let stored = null;
	const persistence = createPersistencePlugin({
		debounceMs: 0,
		adapter: {
			load: () => stored,
			save: (snapshot) => { stored = snapshot; },
			clear: () => { stored = null; },
		},
	});
	const other = { name: "other" };
	const list = order === "persistence last" ? [other, persistence] : [persistence, other];
	const mounted = new WizardMachine(definition, {}, { name: "" }, {}, list);
	void mounted.destroy();
	const remounted = new WizardMachine(definition, {}, { name: "" }, {}, list);
	await tick();
	remounted.updateField("name", "Ada");
	await remounted.goNext();
	await tick();
	console.log(`${order}: stored step =`, stored?.state.currentStepId ?? null);
}
```

```
a.onInit b.onInit c.onInit c.destroy a.onInit b.onInit c.onInit b.destroy a.destroy
persistence last: stored step = b
persistence first: stored step = null
```

In the React runner under StrictMode the same three plugins record `a.onInit b.onInit c.onInit c.destroy a.onInit b.onInit c.onInit b.destroy a.destroy`.

**This corrects an observation of stage 1.3.** "Under React StrictMode one plugin object sees `onInit`, `destroy`, `onInit`" and "the persistence plugin of the library handles it" are true for the plugin registered **last** and for no other. The test behind them had a single plugin, and a single plugin is always the last one.

**Affected.** `@wizardkit/core` (`PluginHost.destroyAll()`), showing in `@wizardkit/react` under StrictMode with two or more plugins of which a stateful one is not the last. StrictMode is a development mode, so by this route the data loss is a development-only one. The other route is not: any binding does the same when a wizard is unmounted and mounted again in one task with plugin objects that are shared, for example a keyed remount or a route change with the module-level `const plugins = [...]` that the plugin guide recommends for React and Vue. **That route was not tried in a binding** by either author or by me; the scripts above are exactly that sequence on bare machines. The Vue, Svelte and Solid runners build new plugin objects for every mount and pass.

**Pinned by.**

- `onboarding-funnel / resumed-session`, registered for every runner since a marker can name one. Its third step (`next`, `fixture: { savedStep: "role" }`) carries `runners: ["react-strict"]`, `observed: { "fixture.savedStep": null }`, `stops: true`: nothing after it can be written for a funnel that stores nothing, so the walkthrough ends there in that one runner and runs to its end in the other seven.
- `examples/scenarios/tests/onboarding-funnel.test.ts`: the order of the calls on bare machines (a plain test), and the pin "FINDING-29: the progress of the second machine is not saved": the move itself is asserted plainly, then the saved step is expected `"role"` and observed `null`.
- `examples/react-examples/tests/paywall-step.test.tsx`, the pin "FINDING-29: StrictMode destroys every plugin but the last after it initialised it again": expected `onInit`, `destroy`, `onInit` for all three plugins, observed `onInit`, `onInit`, `destroy` for `usage-meter` and `paywall` and the documented order for `audit-log`, the one registered last.

Effect on scenario authors: under StrictMode a scenario with more than one plugin registers `createPersistencePlugin` last (the runner probe happens to, `price-calculator` does it on purpose). `job-application` and `server-draft` have the persistence plugin as their only plugin.

**Suggested fix.** Call every plugin's `destroy()` synchronously in `destroyAll()`, in reverse order, and await the returned promises afterwards (the way `dispatchComplete()` already invokes `onComplete` for the same reason: a teardown must not pre-empt a later plugin). Or give each `onInit` a token and let a plugin ignore a `destroy` that belongs to an older one, which is what the persistence plugin already does for its asynchronous load (`initSeq`) and does not do for `destroy()`.

**Verified.** Both scripts re-run on 2026-12-02 against the built packages: the outputs above are what they printed, character for character. The React order of the three plugins is asserted by the React test named above on every run.

---

## FINDING-30: plugins and field watchers hear a cascade in reverse order, the last time with stale data

**Amended** (2026-12-03, review follow-up for groups 3 and 4). The cap of 1000 deliveries is replaced by a causal depth of 100, checked before a write is committed (FINDING-42).

**Status: fixed** (2026-12-03, with group 4, decision 19 (a)). `writeData()` in `packages/core/src/machine/wizard-machine.ts` commits a write at once (the data, the data revision, `onStateChange`) and queues its data change before anything is announced; `deliverDataChanges()` announces the queue oldest first, each change to `events.onDataChange`, the watchers of its fields and the plugins with the `prev` and `next` of that change, and does nothing when an announcement is already under way further up the stack. A write from inside an announcement (the `onStateChange` of the write itself included) is therefore announced after the one it was made in has reached everyone, and everything has been announced when the outermost write returns, which keeps a dependent field "part of the write" for an operation that is deciding (`applyOperationPatch` and the validation-coherence tests rely on it). For "everyone" to include the plugins, `PluginHost.dispatchDataChange()` calls every plugin synchronously (it awaited plugin by plugin; a slow first plugin could also reorder what the second one heard). A change of a session that is over is dropped from the queue. Listeners that answer every change with another one never settle: where the nested calls overflowed the stack, the queue gives up after 1000 changes in one go and reports the loop (phase `"data"`). Tests: `packages/core/tests/data-change-order.test.ts` (the cascade of the guide for all three kinds of recipient; the data each is handed; a write from a watcher, from a plugin, from `onStateChange`, with `setData()` and `updateData()`; a listener that throws; the write being immediate; an `onSubmit` patch with a derived field; reset and destroy from a listener; the loop), `packages/state/tests/plugin-remount.test.ts` (through the wiring of a binding). In the catalog: the two markers of `price-calculator / plugin-hears-every-change` are gone (the expected lists were written for this order), and the two pins are three plain tests. **One showcase had to change:** `react-examples/src/showcase/product-configurator` marked its own writes with a flag around `updateData()` (`cascading`), which relied on the nested announcement arriving inside that call; it remembers the object it wrote instead (`nextData` of an `updateData` is the object the updater returned). The migration guide has this case.

**Reported as:** FINDING-G1 (author G, `price-calculator`).

**Found in:** scenario 19, `price-calculator`. The walkthrough `plugin-hears-every-change` carries the marker on two steps, in both environments. `examples/scenarios/tests/price-calculator.test.ts` has two pins for the field watchers.

**What I did.** Wrote a dependent field from `onDataChange`, the way the guide shows (`packages/docs/guide/core-concepts.md`, "Reacting to data changes"; the React and Vue guides repeat it):

```ts
onDataChange: (prev, next, changedFields) => {
	if (changedFields.includes("plan")) {
		// Recompute a dependent field when the plan changes.
		machine.updateField("price", PRICES[next.plan]);
	}
},
```

and listened to the same changes with a plugin (`onDataChange`) and with `watchField`.

**What happened.** The machine's own `onDataChange` is called in the order of the writes. Plugins and watchers are told in reverse: first about the dependent field, last about the field the user changed. The last call a plugin gets hands it `nextData` from before the dependent fields were written, and the last call of a watcher on a field that the cascade wrote twice carries the value of the first write.

**What I expected.** The order in which the changes were made, and a last notification that describes the data as it is. The guide says of the plugin hook: "It fires after any data mutation (`updateField` / `updateData` / `setData`) that changes at least one top-level field". A plugin that keeps what it was last told (a mirror, a history, an analytics event with the current total) ends up with a state the wizard never settled in. The persistence plugin is not affected: it serializes the machine when it writes.

The cause is in `emitDataChange()` (`packages/core/src/machine/wizard-machine.ts`). It calls (1) `events.onDataChange`, (2) the field watchers, (3) the plugins. A write inside (1) runs a complete nested `emitDataChange()`, with its own (2) and (3), before the outer call gets to its (2) and (3).

**Reproduction.**

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";

const PRICES = { basic: 10, pro: 30 };
const definition = createWizard("cascade").step("a", (step) => step).build();
const log = [];
const machine = new WizardMachine(
	definition,
	{},
	{ plan: "basic", seats: 2, price: 10, total: 20 },
	{
		// The cascade of the guide: a dependent field is written in onDataChange.
		onDataChange: (previous, next, changedFields) => {
			log.push(`events.onDataChange ${JSON.stringify(changedFields)}`);
			if (changedFields.includes("plan")) {
				machine.updateField("price", PRICES[next.plan]);
			}
			if (changedFields.includes("price")) {
				machine.updateField("total", next.price * next.seats);
			}
		},
	},
	[
		{
			name: "history",
			onDataChange: (previous, next, changedFields) => {
				log.push(`plugin.onDataChange ${JSON.stringify(changedFields)} next.total=${next.total}`);
			},
		},
	],
);
for (const field of ["plan", "price", "total"]) {
	machine.watchField(field, (value, old) => log.push(`watchField(${field}) ${old} -> ${value}`));
}

machine.updateField("plan", "pro");
await new Promise((resolve) => setTimeout(resolve, 0));
console.log(log.join("\n"));
console.log("data:", JSON.stringify(machine.snapshot.data));
```

```
events.onDataChange ["plan"]
events.onDataChange ["price"]
events.onDataChange ["total"]
watchField(total) 20 -> 60
plugin.onDataChange ["total"] next.total=60
watchField(price) 10 -> 30
plugin.onDataChange ["price"] next.total=20
watchField(plan) basic -> pro
plugin.onDataChange ["plan"] next.total=20
data: {"plan":"pro","seats":2,"price":30,"total":60}
```

The plugin is told last that the plan changed and that the total is 20. The data says 60.

**Where it shows.** Headless and in all five runners, identically: the bindings pass `onDataChange` straight through to the machine. In `price-calculator` one edit of the quantity writes the subtotal, then the tax and the total, then the total once more. The plugin of the scenario records `"<changed fields> | total <nextData.total>"`:

```
expected ["quantity | total 1800","subtotal | total 1800","tax,total | total 2100","total | total 2160"]
got      ["total | total 2160","tax,total | total 2100","subtotal | total 1800","quantity | total 1800"]
```

A watcher of `total` is called with `[2160, 2100]` and then with `[2100, 1800]`: a subscriber that shows the last value it was given shows 2100 while the data holds 2160.

**Suggested fix.** Queue the notifications: while an `emitDataChange()` is running, a nested one appends its watcher and plugin calls to a queue that the outermost call drains in order. Or call the watchers and plugins before `events.onDataChange`.

**Pinned by.** `price-calculator / plugin-hears-every-change`, two steps, no scope, and two pins for the field watchers in `examples/scenarios/tests/price-calculator.test.ts`: "FINDING-30: the watchers hear the writes of one edit in reverse order" (expected `quantity, subtotal, tax, total, total`, observed `total, tax, total, subtotal, quantity`) and "FINDING-30: the last call of a watcher carries a value the data no longer holds" (expected `[2100, 1800]` then `[2160, 2100]`, observed the two in the other order). Both first assert that the data itself ends up right.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-31: a `destroy()` failure during `machine.destroy()` reaches no plugin's `onError`

**Status: fixed** (2026-12-03, group 4). `PluginHost.destroyAll()` no longer empties its list first: a plugin leaves the list as its own `destroy()` is called, and `dispatchError()` calls every plugin that is still in it synchronously (it awaited plugin by plugin, so all but the first would have been told after their own teardown). A `destroy()` that throws during `machine.destroy()` therefore reaches `events.onError` and the `onError` of the plugins registered before the failing one, which are torn down after it, with phase `"lifecycle"` and the step and data the wizard was destroyed with; the plugins registered after it are gone and hear nothing. A `destroy()` that *rejects* later reaches `events.onError` only: every plugin has been torn down by then. `removePlugin()` is unchanged. Tests: `packages/core/tests/plugin-lifecycle.test.ts`, "a destroy() that fails while the machine is destroyed". In the catalog the pin in `scenarios/tests/paywall-step.test.ts` is two plain tests: the audit log, registered before the CRM plugin, hears of the failure before it is destroyed itself; registered after it, it hears nothing.

**Reported as:** FINDING-G2 (author G, `paywall-step`), as "behaviour or docs".

**Found in:** scenario 18, `paywall-step`, while writing the dedicated test for "a plugin that throws in each hook". `examples/scenarios/tests/paywall-step.test.ts` has a pin for it, next to the passing test for `removePlugin()`.

**What I did.** Registered an error-reporting plugin (one with `onError`) and, after it, a plugin whose `destroy()` throws. Called `machine.destroy()`. The reporter is registered first, so it is destroyed last: it is alive when the other plugin fails.

**What happened.** The error reached `events.onError`. No plugin's `onError` was called. With `machine.removePlugin("faulty")` instead, the reporter's `onError` is called with phase `"lifecycle"`.

**What I expected.** The reporter hears it. The plugin guide (`packages/docs/guide/plugins.md`, "Error Phases") describes `ErrorContext.phase`, the argument of a plugin's `onError`, and lists under `"lifecycle"`: "A plugin `onInit` / `onComplete` / `onReset` / `destroy` failure". The hook table says of `onError`: "When any hook or validation throws".

`PluginHost.destroyAll()` sets `destroyed = true` and empties its plugin list before it calls the first `destroy()`. `dispatchError()` then finds no plugin, and `isLive()` would refuse each of them anyway. An error tracker registered as a plugin never learns that a teardown failed.

**Reproduction.**

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const definition = createWizard("teardown")
	.step("a", (step) => step.next("b"))
	.step("b", (step) => step)
	.build();
const log = [];
const reporter = {
	name: "error-reporter",
	onError: (error, ctx) => log.push(`reporter.onError ${ctx.phase}: ${error.message}`),
	destroy: () => log.push("reporter.destroy"),
};
const faulty = {
	name: "faulty",
	destroy: () => {
		log.push("faulty.destroy");
		throw new Error("The socket was already closed");
	},
};
// The reporter is registered first, so it is destroyed last: it is still
// alive when the other plugin's destroy() throws.
const machine = new WizardMachine(definition, {}, {}, {
	onError: (error) => log.push(`events.onError: ${error.message}`),
}, [reporter, faulty]);
await tick();
await machine.destroy();
await tick();
console.log(log.join("\n"));

console.log("--- removePlugin");
const log2 = [];
const machine2 = new WizardMachine(definition, {}, {}, {
	onError: (error) => log2.push(`events.onError: ${error.message}`),
}, [
	{ name: "error-reporter", onError: (error, ctx) => log2.push(`reporter.onError ${ctx.phase}: ${error.message}`) },
	{ name: "faulty", destroy: () => { throw new Error("The socket was already closed"); } },
]);
await machine2.removePlugin("faulty");
await tick();
console.log(log2.join("\n"));
```

```
faulty.destroy
events.onError: The socket was already closed
reporter.destroy
--- removePlugin
events.onError: The socket was already closed
reporter.onError lifecycle: The socket was already closed
```

**Revised.** This entry had lost the second half of its output, its effect on the catalog and its suggested fix when the reports were merged. The script was run again on 2026-12-02 against the built packages, from `packages/react`; the output above is what it printed. `machine.destroy()` tells the application and no plugin; `removePlugin()` tells both.

**Effect on the catalog.** `paywall-step` has an audit-log plugin that records every error it is told about, and a CRM plugin that can be made to fail in each hook. The walkthroughs cover the failures a runner can cause; the teardown is in the dedicated test.

**Suggested fix.** In `PluginHost.destroyAll()`, keep the plugins that have not been destroyed yet in the list while the others are torn down (take each one out as its own `destroy()` is called), so that `dispatchError()` still reaches them. Or document that a failure during `machine.destroy()` reaches `events.onError` only. This is the same function as FINDING-29: one change should settle the order of the calls and who hears a failure.

**Pinned by.** `examples/scenarios/tests/paywall-step.test.ts`, "FINDING-31: no plugin hears of a failing destroy when the machine is destroyed; the machine's onError does": the application's `onError` is asserted plainly, then the audit log is expected to hold the failure and observed empty. Next to it the passing test for `removePlugin()`.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-32: `validateAll({ updateStatuses: true })` never takes an `"error"` mark off

**Status: fixed** (2026-12-03, group 3, decision 11). The machine remembers the marks `validateAll({ updateStatuses: true })` puts, each with the status it replaced (`errorMarks` in `packages/core/src/machine/wizard-machine.ts`). A run takes off every mark that is still its own on a step it found valid or did not validate (`clearedErrorMarks()`), in the same single state write that marks the invalid steps, and the step gets the status it would have had without the mark: what the mark replaced, corrected by the guard as a navigation would apply it. For the four cases of the decision: a step that was "completed" is "completed" again and the progress returns; a step nobody has visited is "pristine"; the current step gets back "active" (or "completed", when the user is back on a completed step); a step that is disabled now is "skipped" at once, without a navigation, unless it is the current step, which keeps what it had. A step whose mark had replaced a stale "skipped" and that is enabled now is "pristine".

Ownership ends with any other write of the step's status: the `state` setter drops a mark whose step is no longer "error", `setStepStatusInternal()` drops one that a validation gate or `setStepStatus()` renews, and `reset()`, `restore()` and `clearHistory()` forget all of them. So an "error" from a refused `goNext()`, from `setStepStatus()` or from a restored state stays, as the reviewer asked. `validate()` on the current step restores what the mark replaced as well (it used to write "active"). Not done: the marks are not serialized, so after a `restore()` they are the restored state's and a later run leaves them (entering the step still takes them off); and entering or leaving a marked step treats the mark like any other "error".

Tests: `packages/core/tests/validate-all-marks.test.ts`. In the catalog the marker of `review-finds-untouched-steps` is gone and the step asserts every status; `trade-in-joins-the-review` asserts "skipped" and the progress at once where it asserted the stale mark, and marks the step again when the box is ticked again; `skip-logic-survey / validate-all` has two more runs on the way (a question the last answer took off the route is "skipped" at once); `fifty-steps / validate-all` and `validate-all-failed-chunk` assert the mark of an answered question and of a chunk that loads on the second try coming off; `review-and-edit / edit-breaks-an-earlier-section` asserts a completed section marked, "completed" again when it is corrected, and the locked review "skipped" meanwhile. The showcase keeps its stepper on the summary, for the reason given under "Asserted as it is".

**Reported as:** FINDING-G3 (author G, `product-configurator`), as "behaviour or docs": the documentation says nothing about a second call.

**Revised: a contract gap, not a defect.** The documentation of `validateAll({ updateStatuses: true })` says what the call marks and nothing about a second call. That a later call takes the mark off a step it finds valid is this entry's choice, option (a) of decision 11, and the one marked step encodes it.

**Found in:** scenario 20, `product-configurator`. The walkthrough `review-finds-untouched-steps` carries the marker on one step, in both environments. `trade-in-joins-the-review` asserts the second form (a disabled step) as it is, with a comment.

**What I did.** Called `validateAll({ updateStatuses: true })` on a wizard with invalid steps, corrected the data, and called it again.

**What happened.** The second summary says `valid: true` and lists no invalid step. The statuses still say `"error"` for every step the first call marked. The mark goes when the step is entered by a navigation, or, for the current step, when `validate()` or a navigation validates it.

The same happens to a step with a function `enabled` guard. While its guard is true, `validateAll` validates it and marks it. When the guard has become false, the next call leaves it out of the summary and leaves the mark where it is, so a step that is off the path is shown as `"error"` and counted in `progress.enabledSteps` until the wizard navigates.

**What I expected.** After a `validateAll({ updateStatuses: true })` that reports a step valid, that step is not `"error"`. A review page that renders the statuses shows red steps under a summary that says everything is fine, and the only way to clear them is to walk through each step.

This is not a contradiction of the documentation, which only says that "invalid steps are marked `"error"`" (`core-concepts.md`, "Validating All Steps"; JSDoc of `validateAll`). It says nothing about what a second call does, and `validate()` sets a precedent: "A passing validation clears a stale "error" status on the current step". The marker therefore sits on the one case with an exact expectation: the current step, which was `"active"` before it was marked and is `"active"` again after `validate()`.

**Reproduction.**

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";

const definition = createWizard("review")
	.step("model", (step) => step.next("specs").required("model"))
	.step("specs", (step) => step.next("review").required("chip"))
	.step("review", (step) => step)
	.build();
const machine = new WizardMachine(definition, {}, { model: "", chip: "" });
await new Promise((resolve) => setTimeout(resolve, 0));
const look = (label, summary) =>
	console.log(label, JSON.stringify(summary.invalidStepIds), JSON.stringify(machine.snapshot.stepStatuses));

look("empty      ", await machine.validateAll({ updateStatuses: true }));
machine.updateField("model", "air");
machine.updateField("chip", "m3");
const summary = await machine.validateAll({ updateStatuses: true });
look("filled     ", summary);
console.log("valid:", summary.valid);
await machine.validate();
look("validate() ", summary);
```

```
empty       ["model","specs"] {"model":"error","specs":"error","review":"pristine"}
filled      [] {"model":"error","specs":"error","review":"pristine"}
valid: true
validate()  [] {"model":"active","specs":"error","review":"pristine"}
```

**Where it shows.** Headless and in all five runners, identically.

**Suggested fix.** With `updateStatuses: true`, take `"error"` off every step the run found valid or disabled. The status it had before the mark is lost, so the machine would have to remember it, or derive it: `"active"` for the current step, `"visited"` for a step in `visitedSteps`, `"pristine"` otherwise, `"skipped"` for a disabled one. Or document that the option only adds marks.

**Pinned by.** `product-configurator / review-finds-untouched-steps`, one step, no scope, on the one case with an exact expectation (the current step, `"active"` again). `trade-in-joins-the-review` asserts the disabled-step form as it is, with a comment.

**Verified.** Re-run on 2026-12-02 against the built packages (`pnpm build` on this branch, library sources untouched since 3890741): the script printed the output shown above, character for character.

---

## FINDING-33: the context helper types do not work as a context, and the API reference describes other types

**Status: fixed** (2026-12-03, group 8). `RouterContext`, `LoggerContext` and `ApiContext` in `packages/core/src/types/context.ts` are object type aliases: a value of one of them, or of an intersection, is a `WizardContext`. Type aliases rather than interfaces that extend `WizardContext`, because the latter would have made `debug` and `signal` required in `Required<ApiContext>` and broken `WizardContext & Required<ApiContext>`, which the catalog itself uses. `RouterContext["router"]`'s `navigate` and `back` return `SyncOrAsync<void>`. The API reference (both copies) lists the members of the source, `ExtendContext` as the alias it is, and how to combine the helpers. `url-synced` uses `RouterContext` directly now. Tests: `packages/core/tests/types.test.ts` ("the context helper types").

**Reported as:** FINDING-H5 (author H, `url-synced`). Types and docs. The same root as FINDING-1: an interface has no implicit index signature.

**Found in:** scenario 22 (`url-synced`), while typing the wizard context with `RouterContext`. No walkthrough is affected.

**What I did.** Typed a context with `RouterContext` and passed it to the wizard, as "Context utilities" in `packages/docs/guide/api/core.md` suggests (`interface RouterContext extends WizardContext`).

**What happened.** It does not compile, for the reason of FINDING-1: the exported helper is an interface that does *not* extend `WizardContext`, and an interface has no implicit index signature.

```
error TS2345: Argument of type 'RouterContext' is not assignable to parameter of type 'WizardContext'.
error TS2345: Argument of type 'LoggerContext' is not assignable to parameter of type 'WizardContext'.
error TS2345: Argument of type 'ApiContext' is not assignable to parameter of type 'WizardContext'.
```

The members differ from the reference as well:

| Helper | `packages/docs/guide/api/core.md` | `packages/core/src/types/context.ts` |
|---|---|---|
| `RouterContext` | `extends WizardContext`; `router?: { navigate: (path: string) => void \| Promise<void> }` | no `extends`; `router?: { navigate: (path: string) => void; back: () => void }` |
| `LoggerContext` | `extends WizardContext`; `logger?: { log(msg), error(msg) }` | no `extends`; `logger?: { log(message, ...args), error(message, error?), debug(message, ...args) }` |
| `ApiContext` | `extends WizardContext`; `api?: { [key: string]: (...args: any[]) => Promise<any> }` | no `extends`; `api?: { fetch: <T>(url: string, options?: RequestInit) => Promise<T> }` |
| `ExtendContext` | `interface ExtendContext extends WizardContext { [key: string]: unknown }` | `type ExtendContext<Base extends WizardContext, Extra> = Base & Extra` |

So a router written from the reference (no `back`) does not satisfy the exported type, and the guides call `await ctx.router.navigate(...)` (`core-concepts.md`) on a method the type says returns `void`.

**Reproduction.** A file in `examples/scenarios`, checked with `pnpm exec tsc --noEmit -p tsconfig.json`:

```ts
import {
	type ApiContext,
	createWizard,
	type ExtendContext,
	type LoggerContext,
	type RouterContext,
	type WizardContext,
	WizardMachine,
} from "@wizardkit/core";

const definition = createWizard<{ name: string }>("ctx")
	.step("a", (step) => step)
	.build();

const routerContext: RouterContext = {
	router: { navigate: () => {}, back: () => {} },
};
export const one = new WizardMachine(definition, routerContext, { name: "" }); // TS2345

const loggerContext: LoggerContext = {};
export const two = new WizardMachine(definition, loggerContext, { name: "" }); // TS2345

const apiContext: ApiContext = {};
export const three = new WizardMachine(definition, apiContext, { name: "" }); // TS2345

const extended: ExtendContext<WizardContext, RouterContext> = routerContext; // TS2322
export const four = new WizardMachine(definition, extended, { name: "" });

// The documented RouterContext has no `back`.
export const withoutBack: RouterContext = { router: { navigate: () => {} } }; // TS2741
```

Output (the file was `tests/url-synced-context.dev.test.ts`, deleted afterwards):

```
(19,50): error TS2345: Argument of type 'RouterContext' is not assignable to parameter of type 'WizardContext'.
(22,50): error TS2345: Argument of type 'LoggerContext' is not assignable to parameter of type 'WizardContext'.
(25,52): error TS2345: Argument of type 'ApiContext' is not assignable to parameter of type 'WizardContext'.
(28,7): error TS2322: Type 'RouterContext' is not assignable to type 'ExtendContext<WizardContext, RouterContext>'.
(36,45): error TS2741: Property 'back' is missing in type '{ navigate: () => void; }' but required in type '{ navigate: (path: string) => void; back: () => void; }'.
```

**Effect on the catalog.** The scenario declares its own router type and intersects: `interface StepRouter extends NonNullable<RouterContext["router"]>` (which also lets `navigate` and `back` return a promise) and `type UrlSyncedContext = WizardContext & { router: StepRouter }`.

**Suggested fix.** Make the helpers what the reference says they are (`extends WizardContext`, or type aliases), decide whether `navigate` may be awaited, and bring the reference and the source to one set of members.

**Pinned by.** Nothing. The scenario declares its own router type and intersects with `WizardContext`.

**Verified.** Re-checked on 2026-12-02 with `tsc --noEmit` in `examples/scenarios` on the file above: the same five errors (TS2345 three times, TS2322, TS2741), each with "Index signature for type 'string' is missing" where it applies.

---

## FINDING-34: `destroy()` does not stop a wizard: not one that is validating or submitting, and not one that is called afterwards

**Status: fixed** (2026-12-03, group 1, decision 13). `destroy()` ends the session (it bumps the generation and drops the lock) before it tears the plugins down, so every continuation of an operation in flight finds itself superseded and stops: no further hook, no `onComplete`, no event, and its promise resolves. Calls made afterwards are refused at the door: `goNext`, `goPrevious`, `goBack`, `goTo`, `goToStep`, `submit` and `cancel` reject with the new `WizardDestroyedError` (not reported to `onError`); `validate()` and `validateAll()` run no validator and answer "not valid"; `updateData`, `updateField`, `setData`, `reset`, `restore`, `setStepStatus` and `clearHistory` do nothing; `canSubmit()` resolves `false`, `preloadStep()` resolves without loading; reads keep answering. Through a binding, navigation and `submit` of a retained action resolve `false`, and `cancel` rejects (also a `cancel()` in the cleanup of an effect, which runs after the wizard was destroyed: the migration guide says where to call it instead). Tests: `packages/core/tests/destroy-terminal.test.ts` (every method, every awaited part of an operation in flight, the analytics reproduction of this entry), `packages/state/tests/destroyed-actions.test.ts`, and `tests/destroyed.test.*` in `packages/react` (hook and provider, plain and StrictMode), `packages/vue` (composable and provider), `packages/svelte` (stores and runes, through a component that is unmounted) and `packages/solid` (a disposed owner): Vue, Svelte and Solid are tried now. In the catalog the five pins are plain assertions, the host of `examples/scenarios/tests/nested-wizard.test.ts` lost its `machine !== inner` guard, and `examples/scenarios/tests/paywall-step.test.ts`, "asks and tells no plugin anything after destroy()", which walked a destroyed machine past the paywall, asserts the refusal.

**Revised (2026-12-03, review follow-up, FINDING-39).** "Reads keep answering" was too wide: `getNextStepId()`, `getPreviousStepId()`, `getAvailableSteps()` and `canNavigateToStep()` are answered by calling the application's guards and resolvers, and a destroyed machine no longer does that (`null`, `null`, `[]`, `false`); the snapshot asks none either. `destroy()` drops the field watchers, an updater that destroys writes nothing, a lazy load that answers afterwards is not installed, and a `destroy()` from inside a listener stops the operation that called the listener (it used to commit its move on the destroyed machine). The migration wording about `cancel()` in the cleanup of an effect is qualified: what decides is whether the owner has destroyed the wizard by the time the cleanup runs.

**Reported as:** FINDING-H6 (author H, `nested-wizard`). The author marks one part as open to debate: whether a submit whose request is already on its way should still complete.

**Found in:** scenario 24 (`nested-wizard`), the dedicated tests. `examples/scenarios/tests/nested-wizard.test.ts` ("a destroyed inner machine still finishes what it was doing: the host must ignore it") and `examples/react-examples/tests/nested-wizard.test.tsx` ("an inner wizard that is unmounted while it submits still writes its traveller") pin down what happens today.

**Revised: no race is needed.** The entry was written about a wizard that is destroyed *while* it submits. The reviewer of this log ran the plain sequence on a one-step wizard, `await machine.destroy(); await machine.submit()`, and got a completed wizard with `onSubmit` and `onComplete` called. That is confirmed, it is the primary reproduction now, and it widens the finding: `destroy()` destroys the plugins of a machine and nothing else. The race below is one consequence of it.

**Primary reproduction.** Against the built packages, from `packages/react`, with `node --input-type=module`:

```js
import { createWizard, WizardMachine } from "@wizardkit/core";

const calls = [];
const definition = createWizard("one")
	.step("only", (step) => step.onSubmit(() => void calls.push("step.onSubmit")))
	.onComplete(() => void calls.push("definition.onComplete"))
	.build();
const machine = new WizardMachine(definition, {}, { name: "" }, {
	onSubmit: () => calls.push("events.onSubmit"),
	onComplete: () => calls.push("events.onComplete"),
}, [{ name: "witness", onComplete: () => calls.push("plugin.onComplete"), destroy: () => calls.push("plugin.destroy") }]);
await new Promise((resolve) => setTimeout(resolve, 0));

await machine.destroy();
await machine.submit();
console.log({ isDestroyed: machine.isDestroyed, isCompleted: machine.snapshot.isCompleted }, calls);
```

```
{ isDestroyed: true, isCompleted: true } [
  'plugin.destroy',
  'step.onSubmit',
  'events.onSubmit',
  'definition.onComplete',
  'events.onComplete'
]
```

The plugin is gone (`plugin.onComplete` is missing), the wizard is not. `isDestroyed` is documented as "Terminal".

**What every other method does after `destroy()`.** Checked the same day on a two-step wizard with a validator, hooks and a plugin, one fresh destroyed machine per call:

| Call on a destroyed machine | What it did |
|---|---|
| `submit()` | ran `onSubmit`, ran `definition.onComplete`, set `isCompleted`, fired `events.onComplete` |
| `goNext()`, `goTo("b")` | ran the validator, `onLeave` and the target's `onEnter`, moved, fired `onStepEnter` and `onStateChange` |
| `goPrevious()` | refused for its ordinary reason ("No previous step available") and reported it to `onError` |
| `updateField()`, `updateData()`, `setData()` | wrote the data, fired `onStateChange` and `events.onDataChange`, called the field watchers |
| `validate()`, `validateAll()` | ran the validators and returned their result; `validate()` wrote it to the state |
| `reset()`, `reset(data)` | reset the wizard, fired `events.onReset`, entered the first step again |
| `cancel()` | ran `definition.onCancel`, fired `events.onCancel`, reset the wizard |
| `restore(serialize())` | restored and validated the restored step |
| `setStepStatus()`, `clearHistory()` | changed the state, fired `onStateChange` |
| `preloadStep()`, `addPlugin()`, a second `destroy()` | resolved or returned and did nothing visible: a plugin added after the teardown never gets `onInit` |

In every row the plugins heard nothing: no `beforeTransition`, no `onDataChange`, no `onReset`, no `onComplete`. So a destroyed machine is a working machine without its plugins, which is worse than either: a wizard that still submits, and whose persistence and analytics no longer know.

**Through a binding.** A component that is unmounted cannot be clicked, but its actions can be kept: in a ref, in a closure of a toast or a timer, in a parent. With `@wizardkit/state` (`createMachineAndManager`, `createWizardActions`) on the same one-step wizard: after `await manager.destroy()`, `await actions.submit()` resolved `true`, the machine was completed, `onSubmit`, `definition.onComplete` and the `onComplete` callback had run, and no subscriber of the manager was notified. The binding documents `true` as "the wizard completed". In React the same is a test now (below): the actions of an inner wizard, kept across its unmount, submit it and write its traveller into the outer wizard.

**The race, as first reported.**

**What I did.** Destroyed a wizard while its `submit()` was waiting for an asynchronous validator: the outer wizard's Back took down the inner wizard that was in the middle of its last step. In React the same thing is an unmount: `useWizard` calls `manager.destroy()` in its effect cleanup.

**What happened.** The destroyed machine went on when the validator answered: it ran the step's `onSubmit`, ran `definition.onComplete`, set `isCompleted`, emitted `onStateChange` and fired `events.onComplete`. Through the binding the `onComplete` callback of the unmounted component was called, which wrote a traveller into the outer wizard after the user had left the step. With the analytics plugin registered, the same run is reported as a drop-off (from `destroy()`), and the completion that follows is reported to nobody.

**What I expected.** A destroyed wizard that does nothing more, as it already does when it is destroyed during a lazy load. The lazy steps spec (`docs/superpowers/specs/2026-10-06-wiz-013-lazy-steps-design.md`, "`destroy()` during a load — new behaviour"): "After every load await, call sites check `this.isDestroyed` in addition to the generation / `isTransitionStale()` check and return silently (no navigation, no hooks, no emission, no `onError`)." `isDestroyed` is documented as "Terminal". The other awaits of `goNext()` / `submit()` (the validator, `onSubmit`, the resolver, `onLeave`, `onEnter`, `onComplete`) check the generation only, and `destroy()` does not bump it.

Whether an order whose request is already on its way should still be placed is a fair question. What is hard to defend is the part before: the validator answers after the teardown, and only *then* the wizard decides to submit.

**Reproduction of the race.** Against the built packages, from `packages/state`, with `node --input-type=module`. The same wizard is destroyed once while it waits for its validator and once while it waits for its lazy chunk:

```ts
import { createWizard, WizardMachine } from "@wizardkit/core";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function run(label, configure) {
	let release;
	const gate = new Promise((resolve) => (release = resolve));
	const log = [];
	const definition = createWizard("destroyed")
		.step("only", (step) => {
			step.onSubmit(() => void log.push("onSubmit hook"));
			configure(step, gate);
		})
		.onComplete(() => void log.push("definition.onComplete (the order is placed)"))
		.build();
	const machine = new WizardMachine(definition, {}, {}, {
		onComplete: () => log.push("events.onComplete"),
		onStateChange: (state) => log.push(`onStateChange isCompleted=${state.isCompleted}`),
	});
	await tick();
	log.length = 0;

	const submitting = machine.submit();
	await tick();
	await machine.destroy(); // the component that owned the wizard unmounts
	release();
	await submitting;
	await tick();
	console.log(label, { isDestroyed: machine.isDestroyed, isCompleted: machine.snapshot.isCompleted }, log);
}

// The step is waiting for its validator when the wizard is destroyed.
await run("validator:", (step, gate) =>
	step.validate(async () => {
		await gate;
		return { valid: true };
	}),
);
// The step is waiting for its lazy chunk when the wizard is destroyed.
await run("lazy load:", (step, gate) =>
	step.lazy(async () => {
		await gate;
		return {};
	}),
);
```

Output:

```
validator: { isDestroyed: true, isCompleted: true } [
  'onStateChange isCompleted=false',
  'onSubmit hook',
  'definition.onComplete (the order is placed)',
  'onStateChange isCompleted=true',
  'events.onComplete'
]
lazy load: { isDestroyed: true, isCompleted: false } []
```

And what the analytics plugin makes of it:

```ts
import { createAnalyticsPlugin, createWizard, WizardMachine } from "@wizardkit/core";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
let release;
const gate = new Promise((resolve) => (release = resolve));
const log = [];
const definition = createWizard("checkout")
	.step("pay", (step) =>
		step.validate(async () => {
			await gate; // the card is checked by a server
			return { valid: true };
		}),
	)
	.onComplete(() => void log.push("definition.onComplete: the order is placed"))
	.build();
const analytics = createAnalyticsPlugin({
	onWizardComplete: () => log.push("analytics: completed"),
	onDropOff: (stepId) => log.push(`analytics: dropped off on "${stepId}"`),
});
const machine = new WizardMachine(definition, {}, {}, {
	onComplete: () => log.push("events.onComplete"),
}, [analytics]);
await tick();

const submitting = machine.submit(); // the user presses Pay
await tick();
await machine.destroy(); // and leaves the page: the component unmounts
release();
await submitting;
await tick();
console.log({ isDestroyed: machine.isDestroyed, isCompleted: machine.snapshot.isCompleted });
console.log(log);
```

Output:

```
{ isDestroyed: true, isCompleted: true }
[
  'analytics: dropped off on "pay"',
  'definition.onComplete: the order is placed',
  'events.onComplete'
]
```

**Where it shows.** `WizardMachine` headless, the actions of `@wizardkit/state`, and React (`useWizard`, plain and StrictMode) in the dedicated test. The Vue, Svelte and Solid bindings destroy their manager the same way and were not tried.

**Effect on the catalog.** The host of the nested wizard checks `machine !== inner` before it takes a result: every application needs such a guard today. No walkthrough can show any of this, because a driver has no wizard to act on after it disposed of one.

**Suggested fix.** Two parts, and the first was missing from this entry. (1) Make destruction terminal for new calls: every public method of a destroyed machine returns at once, or rejects with a named error, before it runs a validator, a hook or a write; decision 13 says which. (2) For the calls that were in flight, treat `isDestroyed` like a superseded generation at every await of `goNext()` / `goPrevious()` / `goTo()` / `submit()` / `validate()` (the helper `transitionAborted` already combines the two for the load sites), or bump the generation in `destroy()`. If a submit that has reached `definition.onComplete` must not be cut off, stop before it: after the validator and after `onSubmit`. The bindings' `settled()` then has to map "destroyed" to `false` (group 5 of the fix order).

**Pinned by.** Five pins, all expecting a destroyed wizard to do nothing more:

- `examples/scenarios/tests/nested-wizard.test.ts`, on the traveller wizard of the scenario: "FINDING-34: submit() on a destroyed machine completes it and calls onComplete" (expected `{ completed: false, calls: [] }`, observed `{ completed: true, calls: ["complete:Ada"] }`); "FINDING-34: a destroyed machine still navigates, takes data and resets" (expected the step and the name unchanged and no call, observed a move, a write, a reset and five events); and the race, "a destroyed inner machine still finishes what it was doing: the host must ignore it" (expected not completed, observed completed), whose plain assertions state what the host's own guard keeps out.
- `examples/react-examples/tests/nested-wizard.test.tsx`, plain and StrictMode: "FINDING-34: an inner wizard that is unmounted while it submits still writes its traveller" (expected no traveller, observed one) and "FINDING-34: submit() of an unmounted wizard, called through actions that were kept, completes it" (expected `{ result: false, travellers: [] }`, observed `{ result: true, travellers: [Ada] }`).

One plain assertion states today's result of the call itself, `expect(outcome).toBe("resolved")` in the first pin's test: it changes if a destroyed machine is to reject.

**Verified.** Both scripts of the race re-run on 2026-12-02 against the built packages: the outputs above are what they printed, character for character. The primary reproduction, the table of the other methods and the check through `@wizardkit/state` were run on the same day for the closing pass; the pins hold on every run.

---

## FINDING-35: a reset does not release the lock of the navigation it superseded

**Status: fixed** (2026-12-03, group 1, decision 6 (a)). The lock is no longer a flag but a reference to the operation that holds it (`activeOperation`), and the session is the generation that operation started in. `reset()`, `cancel()`, `restore()` and `destroy()` end the session and drop the lock in one place (`supersedeOperations()`); an operation releases the lock only while it still holds it, so the `finally` of abandoned work that returns late cannot release the lock of an operation of the new session. Tests: `packages/core/tests/superseded-operations.test.ts`, "an operation superseded while user code is pending": every awaited part of `goNext()`, `submit()`, `goTo()` and `goPrevious()` × `reset()`, `cancel()`, `restore()`, a request that never returns, and the late end of old work against a newer lock. In the catalog the five steps assert `isBusy: false`, the `next` after the reset of `flight-check-in / session-timeout-during-lookup` goes through (to the passenger step, while the old lookup is open), `cancel-outruns-seat-check` moves the new session before the old seat check answers, and the dedicated test is rewritten.

**Split from FINDING-3** in the closing pass, where it was "the second effect". Found in stage 1.3 by the reviewer of the pilot; shown at length by author E in `flight-check-in`. Kind: defect of the core. Which of two fixes is taken is decision 6.

**What I did.** Started `goNext()` on a step whose validator waits for a service, and called `reset()` while it waited (a session timeout). Then tried to use the new session.

**What happened.** The reset took: the wizard was on its first step with its initial data. But it could not move. Until the validator of the abandoned call answered, every navigation was refused: `machine.goNext()` rejected with `WizardNavigationError`, reason `"busy"`, "Navigation already in progress". Nothing said so: `onError` was not called, and in a binding `loading.isNavigating` was `false` while `machine.isBusy` was `true`. The binding's `goNext()` resolved `false` with no reason anywhere.

When the abandoned request never returns, this never ends. With a validator that does not answer (a request that hangs), checked on 2026-12-02 from `packages/state`:

```
goNext() after reset()             WizardNavigationError (busy): Navigation already in progress | isBusy true
goNext() after a second reset()    WizardNavigationError (busy): Navigation already in progress | isBusy true
goNext() after cancel()            WizardNavigationError (busy): Navigation already in progress | isBusy true
goNext() after restore()           WizardNavigationError (busy): Navigation already in progress | isBusy true
goTo('b', skipValidation)          WizardNavigationError (busy): Navigation already in progress | isBusy true
goPrevious()                       WizardNavigationError (busy): Navigation already in progress | isBusy true
submit()                           WizardNavigationError (busy): Navigation already in progress | isBusy true
```

No second `reset()`, no `cancel()` and no `restore()` frees the wizard. Only a new machine does.

**What I expected.** A wizard that can be used after `reset()`. The reset supersedes the navigation: the guides say a superseded operation "resumes as a silent no-op", and the generation check already keeps it from writing anything. It should not keep the lock either. Failing that, a wizard that says it is busy.

**Why.** `withTransition()` in `packages/core/src/machine/wizard-machine.ts` sets `isTransitioning` and clears it only in the `finally` of the call that set it. `reset()`, `cancel()` and `restore()` bump the generation and leave the lock where it is, so it belongs to an operation that no longer exists until user code of that operation returns. `ensureNotBusy()` rejects every navigation meanwhile, and it throws before the `try` that reports errors, so nothing reaches `onError`. In a binding `WizardStateManager.runReset()` forces the loading flags off, which is why the page looks idle.

**Reproduction.** The script under FINDING-3 shows it in its second and third line (`false true`, then `false`). On the bare machine the same refusal has its reason: `WizardNavigationError: Navigation already in progress (busy)`. The hung-request check above is that script with a validator that never answers.

**Where it shows.** `WizardMachine`, and with it every binding. A superseded validator, `onSubmit`, resolver, `onLeave`, lazy load, `onEnter` or `onComplete` holds the lock alike; the table under FINDING-3 lists a walkthrough for each.

**Effect on the catalog.** No marker: which fix is taken was open, so the authors asserted what happens. These assertions are plain and change on the day of a fix:

- headless `isBusy: true` right after the reset or the cancel, with the loading slice off in the runners: `flight-check-in / session-timeout-during-lookup` (step 3), `reset-while-storing-document` (step 6), `reset-while-issuing` (step 11), `cancel-outruns-seat-check` (step 7), `workspace-onboarding / reset-during-save` (step 3);
- `flight-check-in / session-timeout-during-lookup`, the `next` after the reset: `refused`, no banner, no request sent, `loading.isNavigating: false`. With a fix that frees the machine this step fails ("expected next to be refused, but it went through") and becomes a plain `next` to the passenger step;
- `examples/scenarios/tests/flight-check-in.test.ts`, "resolves the abandoned goNext() and keeps the machine busy until then": `isBusy` is `true` after the reset, and the next `goNext()` rejects with reason `"busy"`.

**Suggested fix.** Release `isTransitioning` in `reset()`, `cancel()` and `restore()`, and make the lock belong to the operation that took it (a token, or the generation it was taken in), so that the `finally` of an abandoned call that returns late does not release the lock of an operation of the new session. This is decision 6 (a) and the reviewer's recommendation. The alternative, (b), keeps the machine busy and shows it: a flag that stays on until the abandoned call has returned, which leaves a hung request as a wizard that is busy for good.

**Pinned by.** Nothing with a marker or a pin, on purpose, until decision 6 is taken: the plain assertions listed above, also under "Asserted as it is".

**Verified.** The script of FINDING-3 re-run on 2026-12-02 against the built packages (`false true`, `false`, `true`, `a false`, `[]`), the reason on the bare machine, and the hung-request check, whose output is above.

---

## FINDING-36: a wizard remounted in the same task starts without the draft its predecessor still had pending

**Amended** (2026-12-03, review follow-up for groups 3 and 4). The record coordination now reserves the record before user code (FINDING-46), keeps it and its write revision while a load is out (FINDING-47), names no record for a built-in adapter without a storage (FINDING-45), keeps no state per key in the built-in adapters (FINDING-49), and settles `ready` per session (FINDING-48). In React the new wizard's plugin loads at the commit, not in render (FINDING-50).

**Status: fixed** (2026-12-03, group 4, decision 18). In `packages/core/src/plugins/persistence.ts`, in three parts. (1) `destroy()`, `flush()` and `clear()` call the adapter **before they return** when no call for the record is in flight: a synchronous storage has been written, an asynchronous one has been sent the request (`writeNow`). Scheduled writes keep their timing (the debounce; one microtask after a transition, a completion or a reset). (2) That alone does not help React, which builds the new wizard while it renders, *before* the cleanup of the old one runs, so the new plugin loads while the old one still holds its save back. The plugins of a page therefore share what they know about a stored record (`storedRecords`): a plugin that loads a record starts from the snapshot another plugin of the same record still holds back (as that plugin would write it, `beforeSave` included), without calling an adapter, and the write stays with the wizard that held it back, at its teardown; nothing is written while React renders. When instead a write of the record is in flight (the teardown of the old wizard over an asynchronous adapter), the load waits for it. No two adapter calls for one record overlap, across plugins. (3) "Not resurrected": the last write that was scheduled for a record wins across wizards, so a held-back save is dropped when another wizard schedules a newer write (a save, the clear of a reset), and the teardown of the old wizard cannot write a draft back that the new one discarded. Which plugins keep the same record is said by the new optional `WizardPersistenceAdapter.key`; without one it is the adapter object. The built-in adapters set it to an identity of their storage **object** and key, not to the key alone: with the key alone, a wizard of one test that was never destroyed handed its unsaved data to the next test's wizard over another fake storage. **What is not achievable**, and is documented: two custom adapter objects without a common `key` are two records to the plugin, and over an asynchronous backend the load of the new wizard and the last save of the old one are then sent side by side, as before. A storage that is wrapped per mount is likewise another storage per mount. Tests: `packages/core/tests/persistence-remount.test.ts` (synchronous and asynchronous storage, both orders of build and destroy, a discarded draft, a newer save, `clear()`, a save scheduled by a transition, another key and another storage, a custom key, a load that is still out, `flush()` / `clear()` / the `pagehide` listener, one plugin object for two wizards in a row), `packages/state/tests/plugin-remount.test.ts`, `tests/plugin-remount.test.*` in the four bindings (a plugin per mount under a new key; unmounting writes at once). In the catalog: the pin in `scenarios/tests/job-application.test.ts` is three plain tests (destroy first; build first; a discarded draft is not written back) and the one in `react-examples/tests/job-application-remount.test.tsx` a plain test, plain and StrictMode. **The showcase's "Restart"**, where the finding came from, is tested in `showcase-job-application.test.tsx` (the example under a new key inside the debounce window: the new wizard asks to resume and holds what was typed; a draft discarded afterwards does not come back) and in `showcase-view.test.tsx` through the button itself. The example's draft tracker wrapped the storage per mount, which made a storage of its own per mount: it now shares one watched view per storage (`draft-tracker.ts`).

**Found in:** the closing pass, by the author of the hand-written React examples (`examples/react-examples/src/showcase/job-application`). Kind: defect of the persistence plugin, showing through every binding. Each wizard has its own, single plugin, so this is not FINDING-29.

**What I did.** Typed into a wizard that keeps a draft with `createPersistencePlugin`, and replaced the wizard before the debounce (300 ms by default) had written what was typed: destroyed the first machine and built the second over the same storage, in one task. In an application that is a `key` that changes, a route that changes, a "start over" that remounts.

**What happened.** The second wizard started empty. The draft of the first was written a microtask after `destroy()` was called, which is after the second plugin's `onInit` had read the storage and found nothing. A task later the storage held the draft and the wizard on screen did not. The first save of the second wizard then wrote its own state over it: what was typed in the first wizard was gone from both.

**What I expected.** The draft. The persistence recipe (`packages/docs/recipes/persist-progress.md`) promises that the user "lands on the step they left, with their data and history", and `destroy()` flushes a pending save for exactly this purpose. With `await machine.destroy()` before the second machine is built it works. A binding cannot do that: the cleanup of an effect cannot wait, and the next component is built in the same commit.

`plugin.flush()` does not help an application either: over a synchronous adapter it also writes a microtask later, so a flush in the cleanup loses the same race.

**Reproduction.** Against the built packages, from `packages/react`, with `node --input-type=module`:

```js
import { createPersistencePlugin, createWizard, localStorageAdapter, WizardMachine } from "@wizardkit/core";
const tick = () => new Promise((r) => setTimeout(r, 0));
const items = new Map();
const storage = { getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v), removeItem: (k) => void items.delete(k) };
const definition = createWizard("job").step("personal", (s) => s.next("review")).step("review", (s) => s).build();
const open = () => new WizardMachine(definition, {}, { name: "" }, {}, [createPersistencePlugin({ adapter: localStorageAdapter("draft", { storage }) })]);
const stored = () => JSON.parse(storage.getItem("draft") ?? "null")?.state.data.name ?? null;
const first = open(); first.updateField("name", "Ada");
console.log("typed            stored:", stored());
void first.destroy(); const second = open();
console.log("remounted        stored:", stored(), "| the new wizard shows:", JSON.stringify(second.snapshot.data.name));
await tick();
console.log("a task later     stored:", stored(), "| the new wizard shows:", JSON.stringify(second.snapshot.data.name));
items.clear(); const third = open(); third.updateField("name", "Ada"); await third.destroy(); const fourth = open();
console.log("destroy awaited  stored:", stored(), "| the new wizard shows:", JSON.stringify(fourth.snapshot.data.name));
```

```
typed            stored: null
remounted        stored: null | the new wizard shows: ""
a task later     stored: Ada | the new wizard shows: ""
destroy awaited  stored: Ada | the new wizard shows: "Ada"
```

Two additions, run with it. The write lands exactly one microtask after `destroy()` is called (`stored()` is `null` right after the call and `"Ada"` after one `await Promise.resolve()`), and `plugin.flush()` behaves the same. And the overwrite, with a second field: after the remount the storage holds `{"name":"Ada","email":""}`; the second wizard then writes its `email`, and the storage holds `{"name":"","email":"x@y"}`.

**Where it shows.** Bare machines built back to back, and React: a `ScenarioRunner` whose `key` changes inside the debounce window shows an empty name while the storage holds "Ada Lovelace", plain and under StrictMode. The Vue, Svelte and Solid bindings destroy in the cleanup of their scope in the same way and were not tried. A reload of a real page is not affected: the `pagehide` flush (`flushOnUnload`) and the new page are not in one task.

**Effect on the catalog.** None on the walkthroughs: a `remount` unmounts, yields and mounts, so `job-application / reload-inside-debounce` ("A reload inside the debounce window does not lose what was typed") passes in every runner, and is right to. It is the same-task replacement that loses the draft, and no walkthrough step does that. The React showcase reloads through a button after the save indicator has turned to "saved", and does not meet it.

**Suggested fix.** In `packages/core/src/plugins/persistence.ts`: write the pending save synchronously in `destroy()` when the adapter's `save()` is synchronous (the Web Storage adapters are), instead of scheduling it. For an asynchronous adapter, let the next plugin for the same adapter key wait for the write that is still pending before it loads (a registry of in-flight writes per key), or document that such a wizard must not be replaced in one task. Belongs with FINDING-29 and decision 18: both are a teardown that overlaps the next start.

**Pinned by.** Two pins:

- `examples/scenarios/tests/job-application.test.ts`, on the scenario's own definition and plugin: "FINDING-36: the wizard built in the same task starts without the pending draft, and its first save overwrites it". Expected `{ restore: "restored", shown: "Ada Lovelace", nameAfterTheNextSave: "Ada Lovelace" }`, observed `{ restore: "skipped:empty", shown: "", nameAfterTheNextSave: "" }`. A plain assertion before it states that the draft did reach the storage, and a plain test next to it that the awaited order works.
- `examples/react-examples/tests/job-application-remount.test.tsx`, plain and StrictMode: "FINDING-36: the wizard that replaces another in the same task starts without its pending draft" (expected the name, observed `""`), next to a plain test of the same replacement with a task in between.

**Verified.** The script run on 2026-12-02 against the built packages: the output above is what it printed, and it is the output the finder reported. Both pins hold on every run.

---

## FINDING-37: a plugin hook nobody awaits reports its late failure against a later session, and after `destroy()`

**Status: fixed** (2026-12-03, group 4, consistent with decisions 15 and 13). Every plugin hook that is not part of a navigation (`onInit`, `onDataChange`, `onReset`, `onComplete`) is dispatched by one function, `PluginHost.notifyAll()` (`onInit`: `initialise()`), which calls all plugins synchronously and reports a failure under these rules. *Context:* the report carries the step and the data the hook was called on (`PluginHookOrigin`, captured at the dispatch; for `onDataChange` the `nextData` of that change, for `onComplete` the payload), not those of the wizard when the rejection arrives. *Session:* a failure of `onDataChange`, `onReset` or `onComplete` that arrives after the session it was called in has ended (`reset()`, `cancel()`, `restore()`) is dropped, like the late error of a superseded operation; so is a hook that throws after it has ended the session itself. *Destroy:* nothing of these hooks is reported on a destroyed wizard. A failing `destroy()` is the exception and is always reported (FINDING-31). *`onInit`:* it belongs to the plugin's life on the wizard, not to a session, so its failure is reported across a `reset()`, and dropped once that life is over (the plugin was removed or taken over, or the wizard destroyed). **What an `onInit` failure means for the plugin:** nothing beyond the report. The plugin stays registered, its other hooks are called and its `destroy()` runs; a plugin that cannot work without what `onInit` sets up checks for it itself. Documented in the plugin guide. *Order:* a hook that **throws** is reported once the notification has reached every plugin, so no plugin hears of the failure before it has heard of the thing itself, and a plugin that reports errors is not told of one before its own `onInit` has run (that had been an observation of author G: "a plugin registered later gets `onError` before its `onInit`"). Tests: `packages/core/tests/plugin-lifecycle.test.ts`, "a hook nobody awaits that fails late" and "the order in which the plugins hear of things". **Effect on the catalog:** `paywall-step / crm-fails-on-data-change` and `crm-fails-on-reset` asserted that the audit log, registered after the failing plugin, heard the error *before* the change and the reset themselves; they assert the other order now, which `crm-fails-on-complete` had always had. The observation "When and in which order a plugin hears an error" is corrected below.

**Found in:** the fix of group 1 (2026-12-03), while checking what is left of FINDING-22. Kind: defect of the core. Not fixed there: what a late failure of each of these hooks should become is a question about plugins, not about operations, and belongs with groups 4 and 6 of the fix order.

**What I did.** Registered a plugin whose `onInit`, `onDataChange` and `onReset` each send a request and do not wait for the answer (they return its promise, which the machine does not await). Reset the wizard and went on in the new session, or destroyed the wizard, and let the three requests fail afterwards.

**What happened.** After a reset: each failure was delivered to `onError` and to the plugins' `onError`, with the step and the data of the session that was current when the request failed, not of the one that sent it. After `destroy()`: each failure was delivered to `events.onError` of the destroyed wizard (the plugins, being gone, heard nothing).

**What I expected.** At least the right context, or silence. Decision 15 made a superseded *operation* silent, and decision 13 says a destroyed wizard fires no events. These hooks are not part of an operation (the machine starts them and does not wait), so neither decision covers them as written, and they may not want the same answer: a failed `onInit` says something about the plugin, not about a session. `ErrorContext` is built when the error is reported (`handleError()` reads `this.state`), which is why the step and the data are those of the later session. A plugin's `destroy()` that fails must keep reaching `onError` (FINDING-31 is about who else should hear of it).

**Reproduction.** Against the built packages, from `packages/state`, with `node --input-type=module`:

```js
import { createWizard, WizardMachine } from "@wizardkit/core";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

async function run(label, end) {
	// The first call of each hook waits for the test; later calls answer at once.
	const fail = {};
	const firstCall = (name) =>
		name in fail ? undefined : new Promise((_resolve, reject) => (fail[name] = reject));
	const definition = createWizard("late-plugin-error")
		.step("a", (step) => step.next("b"))
		.step("b", (step) => step)
		.build();
	const errors = [];
	const contexts = [];
	const machine = new WizardMachine(
		definition,
		{},
		{ name: "" },
		{ onError: (error) => errors.push(error.message) },
		[
			{
				// A plugin that reports to a server and does not wait for the answer.
				name: "sync",
				onInit: () => firstCall("onInit"),
				onDataChange: () => firstCall("onDataChange"),
				onReset: () => firstCall("onReset"),
			},
			{
				name: "witness",
				onError: (error, ctx) =>
					void contexts.push(`${error.message}: ${ctx.phase} on "${ctx.stepId}" with ${JSON.stringify(ctx.data)}`),
			},
		],
	);
	await tick();
	machine.updateField("name", "old session");
	machine.reset(); // the plugin's onReset request goes out
	machine.updateField("name", "second session");
	await machine.goNext();

	await end(machine);
	await tick();
	for (const name of ["onInit", "onDataChange", "onReset"]) {
		fail[name](new Error(`401 from ${name}`));
	}
	await tick();
	console.log(label, { isDestroyed: machine.isDestroyed }, errors, contexts);
}

await run("after a reset:", (machine) => {
	machine.reset();
	machine.updateField("name", "third session");
});
await run("after destroy():", (machine) => machine.destroy());
```

```
after a reset: { isDestroyed: false } [ '401 from onInit', '401 from onDataChange', '401 from onReset' ] [
  '401 from onInit: lifecycle on "a" with {"name":"third session"}',
  '401 from onDataChange: data on "a" with {"name":"third session"}',
  '401 from onReset: lifecycle on "a" with {"name":"third session"}'
]
after destroy(): { isDestroyed: true } [ '401 from onInit', '401 from onDataChange', '401 from onReset' ] []
```

The `onDataChange` that failed was the one for `"old session"`, two sessions earlier; the wizard had left step `b` for `a` by the time it was reported "on `a`".

**Affected.** `WizardMachine` and every binding (the binding's `onError` is called after the component has unmounted). `onComplete` of a plugin is dispatched the same way and was not tried. The two hooks an operation awaits, `beforeTransition` and `afterTransition`, are silent once their operation is superseded (fixed in group 1).

**Suggested fix.** Decide per hook. For `onDataChange`, `onReset` and `onComplete`: capture the session (the machine's generation) when the hook is dispatched, and drop a failure that arrives in another one, as for an operation. For `onInit`: probably report it whatever the session, but not on a destroyed wizard. Either way build the `ErrorContext` from what the hook was called with, not from the state at the time of the report.

**Pinned by.** Nothing: recorded with its reproduction for the group that takes it.

**Verified.** Run on 2026-12-03 against the packages built with the fix of group 1: the output above is what it printed.

---

## FINDING-38: `validateAll()` rejects when an `enabled` guard fails, and nothing documents it

**Status: fixed** (2026-12-03, group 8, decision 22). `validateAll()` asks every guard through `askGuard()`, which catches a guard that throws or rejects and records `{ valid: false, errors: { _error } }` for the step: its validator is not called, a lazy step behind it is not loaded, nothing is reported, and the summary resolves (on the machine and through the binding action), with the `"error"` mark written under `updateStatuses: true`. Documented in the JSDoc, the API reference and the Solid guide and README (which said it rejects). Tests: `packages/core/tests/validate-all.test.ts` ("a failing enabled guard": throws and rejects, the mark, the step's own validator once the guard answers, the mark taken off when the guard says no, unloaded lazy steps), `packages/core/tests/speculative-evaluation.test.ts` (calls `validateAll()` with the failing guard now), `packages/state/tests/entry-readiness.test.ts` (the binding action). The script below now prints `resolved ["b"]` for the guard, on the machine and through the action, with `onError` 0.

**Found in:** the fix of group 3 (2026-12-03), while writing the tests for the reporting of a failing guard (`packages/core/tests/speculative-evaluation.test.ts`). Kind: contract gap. Not fixed there: what a failing guard should do to a validation of all steps needs a decision first (below), and the answer touches the bindings' `validateAll` action, whose contract is "resolves a summary".

**What I did.** Called `validateAll()` on a wizard in which the `enabled` guard of one step throws (or rejects), on a bare machine and through the actions of `@wizardkit/state`.

**What happened.** The call rejected with the guard's error. No summary, nothing in `onError`, nothing in a plugin's `onError`. The same wizard with a *validator* that throws resolves a summary that lists the step as invalid (`errors._error`), which is what the JSDoc promises ("a thrown validator is caught here and marked invalid"). A binding's `actions.validateAll()` rejects the same way and turns `isValidating` off.

**What I expected.** Something that is written down. The JSDoc of `validateAll` and the guides say that it "is fully isolated", that a validator that throws counts as invalid, and (Solid guide, API tables) that it "resolves even with invalid steps" and rejects when the wizard was aborted. A failing guard is not mentioned, and it is the one case in which the call rejects for a reason of the definition. An application that calls it from an effect (`void validateAll().then(…)`, as the product-configurator showcase does) gets an unhandled rejection on every run while the guard is broken.

`validateAll()` awaits `evaluateGuard(step.enabled, …)` for every step without a `try`, in both of its paths (with and without unloaded lazy steps); the validators have one.

**Reproduction.** Against the built packages, from `packages/state`, with `node --input-type=module`:

```js
import { createWizard, WizardMachine } from "@wizardkit/core";
import { createMachineAndManager, createWizardActions } from "@wizardkit/state";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
const rulesMissing = () => {
	throw new Error("Underwriting rules are unavailable");
};
const build = (broken) =>
	createWizard("guard")
		.step("a", (step) => step.next("b"))
		.step("b", (step) =>
			step
				.enabled(broken.guard ? rulesMissing : () => true)
				.next("c")
				.validate(broken.validator ? rulesMissing : () => ({ valid: true })),
		)
		.step("c", (step) => step)
		.build();

for (const broken of [{ validator: true }, { guard: true }]) {
	const errors = [];
	const machine = new WizardMachine(build(broken), {}, { n: 0 }, {
		onError: (error) => errors.push(error.message),
	});
	await tick();
	errors.length = 0; // the entry of the first step reported the guard once
	const outcome = await machine.validateAll({ updateStatuses: true }).then(
		(summary) => `resolved ${JSON.stringify(summary.invalidStepIds)}`,
		(error) => `rejected: ${error.message}`,
	);
	console.log(JSON.stringify(broken), "machine.validateAll():", outcome, "| onError", errors.length);
}
{
	const errors = [];
	const { manager } = createMachineAndManager({
		definition: build({ guard: true }),
		context: {},
		initialData: { n: 0 },
		getCallbacks: () => ({ onError: (error) => errors.push(error.message) }),
	});
	const actions = createWizardActions(manager, () => {});
	await tick();
	errors.length = 0;
	const outcome = await actions.validateAll().then(
		(summary) => `resolved ${JSON.stringify(summary.invalidStepIds)}`,
		(error) => `rejected: ${error.message}`,
	);
	console.log("binding validateAll():", outcome, "| onError", errors.length, "| isValidating", manager.getLoadingSnapshot().isValidating);
}
```

```
{"validator":true} machine.validateAll(): resolved ["b"] | onError 0
{"guard":true} machine.validateAll(): rejected: Underwriting rules are unavailable | onError 0
binding validateAll(): rejected: Underwriting rules are unavailable | onError 0 | isValidating false
```

**Affected.** `WizardMachine` and every binding. With `updateStatuses: true` nothing is written either: the marks of an earlier run stay.

**Decision needed.** What a guard that fails does to `validateAll()`:

- **(a) The step counts as invalid**, with the guard's message under `errors._error`, as a validator that throws does: the call resolves, and a review page shows the step as one that needs attention.
- **(b) The step is left out** (a guard that cannot answer is treated as "no", or as "yes" without validating), and the failure is reported through `onError`.
- **(c) As today, documented**: the call rejects with the guard's error, and the guides say so next to "rejects when the wizard was aborted".

A navigation that needs the guard rejects (c), a refresh of the statuses reports and leaves the step as it was (b). `validateAll` is the only caller that promises isolation, which speaks for (a).

**Suggested fix.** After the decision: wrap the two `evaluateGuard()` calls of `validateAll()` and do what was decided; a test next to `packages/core/tests/validate-all.test.ts`, "catches a thrown validator without plugin/event onError (case 10)".

**Pinned by.** Nothing: recorded with its reproduction for the group that takes it. `packages/core/tests/speculative-evaluation.test.ts` avoids `validateAll()` in the cases with a failing guard for this reason.

**Verified.** Run on 2026-12-03 against the packages built with the fix of group 3: the output above is what it printed.

---

## FINDING-39: an operation that calls user code goes on as if nothing could have happened meanwhile

**Status: fixed** (2026-12-03, review follow-up for groups 1 and 2). One rule in `packages/core/src/machine/wizard-machine.ts`: *every call into user code is a possible session boundary*. An operation looks at where it stands (`droppedAs(op)` before its commit, `isSuperseded(op)` after it) after every call of an event, a watcher, an updater, a hook and a plugin, not only after an `await`, before it writes, tells the next recipient or asks the next question. The operation has an explicit notion of **committed** (`op.committed`: `"move"` once the step has been left, `"completion"` once the payload has been handed to `definition.onComplete`), which is not the same as owning the session: before the commit a changed data revision drops the operation and its late failures with it; after it only the end of the session stops anything. The loops (`validateAll()`, conditional transitions, the walk over disabled steps and over the history, `getAvailableSteps()`, the guards of a refresh) take a stop predicate. In `packages/state/src/manager.ts` the loading references of a session are retired once, when that session ends. Three decisions of the maintainer came with it (A, B, C below). What changed per sub-item, and the tests, are at the end of this entry.

**Found in:** an independent review of the fixes of groups 1 and 2 (at commit `be014c5`), 2026-12-03. Kind: defect (sub-items 1 to 8 and 10), suspected and confirmed in one of two forms (9). Severity: High for 1, 2 and 6, Medium for the rest. The reviewer kept the operation model of group 1 and found the class of call sites it did not cover.

**What the model covered, and what it did not.** Groups 1 and 2 gave every navigation, submit and cancel a session (`generation`), a lock of its own and, where it validates, a data revision. An operation checked these **after every `await`**: an old *promise* that settles late can neither write into a new session nor hold its lock. What was not covered is the other way into user code. The machine also *calls* user code: `events.onStepLeave`, `onSubmit`, `onValidation`, `onStateChange`, `onComplete`, `onReset`, `onError`, `onDataChange`, the field watchers, an `updateData` updater, and the first, synchronous part of every hook and plugin. Such a callback can call `reset()`, `restore()`, `cancel()`, `destroy()` or write the data, and then returns straight into the next line of the operation, with no `await` in between and so with no check. The existing tests all had the shape "hold a promise, act from outside, release"; none acted from inside a callback while the outer call was still on the stack.

**What I did, and what happened (before the fix).** Every sub-item was reproduced by the reviewer with scripts against the public API and again by me, with the script below, against the packages built from the branch at `9db82e2` (all three commits); what it printed is under "Reproduction".

1. **A listener changes the session under an operation that then commits anyway.** `goNext()` validates step `a`; the `onStepLeave` listener calls `reset()`, `destroy()` or `updateField()`. In all three cases the move committed `b`: after `destroy()` the wizard was on `b` with `isDestroyed === true`, after `updateField()` it had left the step with data nobody validated. A listener that reset and started a move of its own (`goTo("c")`) got its history rewritten by the abandoned move: `["a", "b", "c"]`, with `a` marked `"completed"` and `b` `"visited"`, for a session that had gone from `a` to `c`.
2. **Events delivered to, or after, a session that is over.** An `onStateChange` listener that resets when it sees `isCompleted`: `events.onComplete` then fired with the data of the *reset* session, and inside it `snapshot.isCompleted` was `false`. An `onValidation` listener that destroys the machine: the enclosing `validate()` still resolved `{ valid: true }`.
3. **Loops that keep calling user code after a destroy.** `validateAll()` with the first validator paused, `destroy()`, release: the second step's validator ran after the destroy and the summary said `valid: true`. A conditional transition whose first branch is pending when the machine is destroyed: when it answered `false`, the second branch was asked.
4. **A failure of an outdated operation is still reported.** `onSubmit` pending, a field changes, the hook rejects: `goNext()` rejected and `onError` received the error, although a move whose data changed is documented to be dropped quietly. The load of a lazy target that failed after the data changed was reported the same way (the report was made before the data was looked at).
5. **`@wizardkit/state`: who owns a loading reference.** `runReset()` forced the flags off before *and after* `machine.reset()`. An `onReset` listener that started the first move of the new session through `trackLoading()` lost its reference to the second force-off: `machine.isBusy === true`, `isNavigating === false`. The end of `runCancel()` had the same problem when the cancel's own reset started new work.
6. **`cancel()` from inside its own handler hangs.** `definition.onCancel = () => machine.cancel()` was handed the promise that waits for that very handler: the cancel never settled and `isBusy` stayed `true`.
7. **Writes and watchers around destroy.** `updateData(() => { void machine.destroy(); return { x: 42 }; })` committed `42` after the teardown and fired `onDataChange` and the field watcher. `watchField()` after `destroy()` still stored its callback, and `destroy()` did not clear the watcher map (a machine that is kept kept the listeners alive).
8. **A lazy load that answers after destroy changes a terminal read.** Destroy with the lazy first step still loading, keep `machine.currentStep`, let the load resolve: `machine.currentStep` was another object.
9. **A check inside a helper does not cover the caller** (suspected). Confirmed for a callback that starts the next phase directly: an `onSubmit` *event* listener that destroys the machine was followed by `resolveNextStep()`, which called the transition resolver of a destroyed machine. Not reproduced for `runValidation()` trusting `prepareSteps()`: between the last check of the helper and the resumption of its caller no user code runs and no microtask of user code can get in (the helper's last synchronous section is a check and a `return`). The caller checks again now all the same.
10. **Outcome precedence.** A plugin that returns `false` after the validated data changed was classified `"vetoed"`: the veto was looked at before the revision.

**What I expected.** What the documentation of groups 1 and 2 says, without the exception "unless your own callback did it": after `reset()` nothing of the old session is committed or announced; after `destroy()` no user code runs and no state changes; a move whose data changed is dropped quietly, with everything that belongs to it.

**Reproduction.** Against the built packages, from `packages/state`, as `node finding39.mjs`:

```js
import { WizardMachine } from "@wizardkit/core";
import { createWizardActions, WizardStateManager } from "@wizardkit/state";

const tick = () => new Promise((r) => setTimeout(r, 0));
const defer = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const abc = (extra = {}) => ({
  id: "w", initialStepId: "a",
  steps: {
    a: { id: "a", next: { type: "static", to: "b" }, ...(extra.a ?? {}) },
    b: { id: "b", next: { type: "static", to: "c" }, previous: { type: "static", to: "a" }, ...(extra.b ?? {}) },
    c: { id: "c", previous: { type: "static", to: "b" }, ...(extra.c ?? {}) },
  },
  ...(extra.def ?? {}),
});
const out = (label, value) => console.log(label.padEnd(64), JSON.stringify(value));

// 1. listener changes the session under an operation
for (const action of ["reset", "destroy", "updateField"]) {
  let m;
  const errors = [];
  m = new WizardMachine(abc({ a: { validate: () => ({ valid: true }) } }), {}, { x: 0 }, {
    onStepLeave: () => { if (action === "reset") m.reset(); if (action === "destroy") void m.destroy(); if (action === "updateField") m.updateField("x", 1); },
    onError: (e) => errors.push(e.message),
  });
  await tick();
  await m.goNext().catch((e) => errors.push("rejected:" + e.message));
  await tick();
  out(`1 onStepLeave -> ${action}: step, destroyed, history`, [m.snapshot.currentStepId, m.isDestroyed, m.history, m.snapshot.stepStatuses, errors]);
}
// 1b. reset listener starts a new operation whose history the abandoned move modifies
{
  let m; let once = true; let inner;
  m = new WizardMachine(abc(), {}, { x: 0 }, {
    onStepLeave: () => { if (once) { once = false; m.reset(); inner = m.goTo("c", { skipValidation: true }); } },
  });
  await tick();
  await m.goNext(); await inner; await tick();
  out("1b reset + new goTo(c) inside onStepLeave: step, history", [m.snapshot.currentStepId, m.history, m.snapshot.stepStatuses]);
}
// 2a. onStateChange sees isCompleted, resets; old onComplete fires with reset data
{
  let m; const seen = [];
  m = new WizardMachine({ id: "w", initialStepId: "a", steps: { a: { id: "a" } } }, {}, { x: 0 }, {
    onStateChange: (s) => { if (s.isCompleted) m.reset(); },
    onComplete: (d) => seen.push({ data: d, completedInside: m.snapshot.isCompleted }),
  });
  await tick();
  m.updateField("x", 5);
  await m.submit(); await tick();
  out("2a onStateChange resets on completion: onComplete calls", seen);
}
// 2b. onValidation destroys; validate() resolves valid:true
{
  let m;
  m = new WizardMachine(abc({ a: { validate: () => ({ valid: true }) } }), {}, { x: 0 }, { onValidation: () => { void m.destroy(); } });
  await tick();
  out("2b onValidation destroys: validate() result", await m.validate());
}
// 3a. validateAll continues after destroy
{
  const gate = defer(); const calls = [];
  const m = new WizardMachine(abc({ a: { validate: async () => { calls.push("a"); await gate.promise; return { valid: true }; } }, b: { validate: () => { calls.push("b"); return { valid: true }; } } }), {}, { x: 0 }, {});
  await tick();
  const p = m.validateAll(); await tick();
  await m.destroy(); gate.resolve();
  out("3a validateAll across destroy: result, validators called", [await p, calls]);
}
// 3b. conditional transition: branch two's guard runs after destroy
{
  const gate = defer(); const calls = [];
  const m = new WizardMachine(abc({ a: { next: { type: "conditional", branches: [
    { when: async () => { calls.push("one"); await gate.promise; return false; }, to: "b" },
    { when: () => { calls.push("two"); return true; }, to: "c" } ] } } }), {}, { x: 0 }, {});
  await tick(); calls.length = 0;
  const p = m.goNext(); await tick();
  await m.destroy(); gate.resolve(); await p.catch((e) => console.log("rej", e.message)); await tick();
  out("3b conditional across destroy: guards called", calls);
}
// 4a. outdated operation's rejection still reported
{
  const gate = defer(); const errors = [];
  const m = new WizardMachine(abc({ a: { validate: () => ({ valid: true }), onSubmit: () => gate.promise } }), {}, { x: 0 }, { onError: (e) => errors.push(e.message) });
  await tick();
  const p = m.goNext().then(() => "resolved", (e) => "rejected:" + e.message); await tick();
  m.updateField("x", 1); gate.reject(new Error("old request"));
  out("4a outdated onSubmit rejects: goNext, onError", [await p, errors]);
}
// 4b. lazy-target failed load reported though data changed
{
  const gate = defer(); const errors = [];
  const m = new WizardMachine(abc({ a: { validate: () => ({ valid: true }) }, b: { load: () => gate.promise } }), {}, { x: 0 }, { onError: (e) => errors.push(e.message) });
  await tick();
  const p = m.goNext().then(() => "resolved", (e) => "rejected:" + e.message); await tick();
  m.updateField("x", 1); gate.reject(new Error("chunk gone"));
  out("4b outdated lazy target load fails: goNext, onError", [await p, errors]);
}
// 5. state: runReset frees machine; onReset starts new gated goNext via trackLoading
{
  const gate = defer(); let manager; let actions; let started = false; let inner;
  const m = new WizardMachine(abc({ a: { onSubmit: () => gate.promise } }), {}, { x: 0 }, {
    onStateChange: (s) => manager?.handleMachineStateChange(s),
    onReset: () => { if (!started) { started = true; inner = actions.goNext(); } },
  });
  manager = new WizardStateManager(m, "a"); actions = createWizardActions(manager, () => {});
  await tick();
  await manager.runReset();
  out("5 after runReset with goNext started in onReset: isBusy, isNavigating", [m.isBusy, manager.getLoadingSnapshot().isNavigating]);
  gate.resolve(); await inner;
}
// 5b. cancel's cleanup: onReset (from cancel's reset) starts new work
{
  const gate = defer(); let manager; let actions; let started = false; let inner;
  const m = new WizardMachine(abc({ a: { onSubmit: () => gate.promise } }), {}, { x: 0 }, {
    onStateChange: (s) => manager?.handleMachineStateChange(s),
    onReset: () => { if (!started) { started = true; inner = actions.goNext(); } },
  });
  manager = new WizardStateManager(m, "a"); actions = createWizardActions(manager, () => {});
  await tick();
  await manager.runCancel();
  out("5b after runCancel with goNext started in onReset: isBusy, isNavigating", [m.isBusy, manager.getLoadingSnapshot().isNavigating]);
  gate.resolve(); await inner;
}
// 6. cancel from inside its own handler hangs
{
  let m;
  m = new WizardMachine(abc({ def: { onCancel: () => m.cancel() } }), {}, { x: 0 }, {});
  await tick();
  const r = await Promise.race([m.cancel().then(() => "settled", (e) => "rejected:" + e.message), new Promise((r) => setTimeout(() => r("HANGS"), 50))]);
  out("6 cancel() returned from definition.onCancel: outcome, isBusy", [r, m.isBusy]);
}
// 7a. updater destroys
{
  let m; const seen = [];
  m = new WizardMachine(abc(), {}, { x: 0 }, { onDataChange: (p, n) => seen.push(["onDataChange", n.x]) });
  m.watchField("x", (v) => seen.push(["watch", v]));
  await tick();
  m.updateData(() => { void m.destroy(); return { x: 42 }; });
  out("7a updater destroys: data.x, notifications", [m.snapshot.data.x, seen]);
}
// 8. lazy load settling after destroy changes currentStep
{
  const gate = defer();
  const m = new WizardMachine(abc({ a: { load: () => gate.promise } }), {}, { x: 0 }, {});
  await tick();
  await m.destroy(); const before = m.currentStep;
  gate.resolve({ validate: () => ({ valid: true }) }); await tick();
  out("8 currentStep identical after late load", before === m.currentStep);
}
// 9. a callback that starts the next phase directly
{
  // events.onSubmit listener resets, then resolveNextStep is called for the old op
  const calls = []; let m; let once = true;
  m = new WizardMachine(abc({ a: { onSubmit: () => {}, next: { type: "resolver", resolve: () => { calls.push("resolver"); return "b"; } } } }), {}, { x: 0 }, {
    onSubmit: () => { if (once) { once = false; calls.length = 0; void m.destroy(); } },
  });
  await tick();
  await m.goNext().catch(() => {}); await tick();
  out("9 destroy in events.onSubmit: resolver called afterwards, step", [calls, m.snapshot.currentStepId]);
}
// 10. veto after the data changed -> classified vetoed (internal outcome; observe via private runOperation)
{
  let m;
  m = new WizardMachine(abc({ a: { validate: () => ({ valid: true }) } }), {}, { x: 0 }, {}, [{ name: "p", beforeTransition: () => { m.updateField("x", 1); return false; } }]);
  await tick();
  const orig = m["runOperation"].bind(m); let outcome;
  m["runOperation"] = async (k, b) => { outcome = await orig(k, b); return outcome; };
  await m.goNext();
  out("10 veto after data change: internal outcome", outcome);
}
```

Before the fix (`9db82e2`):

```
1 onStepLeave -> reset: step, destroyed, history                 ["b",false,["a","b"],{"a":"completed","b":"active","c":"pristine"},[]]
1 onStepLeave -> destroy: step, destroyed, history               ["b",true,["a","b"],{"a":"completed","b":"active","c":"pristine"},[]]
1 onStepLeave -> updateField: step, destroyed, history           ["b",false,["a","b"],{"a":"completed","b":"active","c":"pristine"},[]]
1b reset + new goTo(c) inside onStepLeave: step, history         ["c",["a","b","c"],{"a":"completed","b":"visited","c":"active"}]
2a onStateChange resets on completion: onComplete calls          [{"data":{"x":0},"completedInside":false}]
2b onValidation destroys: validate() result                      {"valid":true}
3a validateAll across destroy: result, validators called         [{"valid":true,"steps":[{"stepId":"a","valid":true},{"stepId":"b","valid":true},{"stepId":"c","valid":true}],"firstInvalidStepId":null,"invalidStepIds":[]},["a","b"]]
3b conditional across destroy: guards called                     ["one","two"]
4a outdated onSubmit rejects: goNext, onError                    ["rejected:old request",["old request"]]
4b outdated lazy target load fails: goNext, onError              ["rejected:Failed to load step \"b\": chunk gone",["Failed to load step \"b\": chunk gone"]]
5 after runReset with goNext started in onReset: isBusy, isNavigating [true,false]
5b after runCancel with goNext started in onReset: isBusy, isNavigating [true,false]
6 cancel() returned from definition.onCancel: outcome, isBusy    ["HANGS",true]
7a updater destroys: data.x, notifications                       [42,[["onDataChange",42],["watch",42]]]
8 currentStep identical after late load                          false
9 destroy in events.onSubmit: resolver called afterwards, step   [["resolver","resolver"],"a"]
10 veto after data change: internal outcome                      "vetoed"
```

With the fix:

```
1 onStepLeave -> reset: step, destroyed, history                 ["a",false,["a"],{"a":"active","b":"pristine","c":"pristine"},[]]
1 onStepLeave -> destroy: step, destroyed, history               ["a",true,["a"],{"a":"active","b":"pristine","c":"pristine"},[]]
1 onStepLeave -> updateField: step, destroyed, history           ["a",false,["a"],{"a":"active","b":"pristine","c":"pristine"},[]]
1b reset + new goTo(c) inside onStepLeave: step, history         ["c",["a","c"],{"a":"visited","b":"pristine","c":"active"}]
2a onStateChange resets on completion: onComplete calls          []
2b onValidation destroys: validate() result                      {"valid":false,"errors":{"general":"Validation error occurred"}}
3a validateAll across destroy: result, validators called         [{"valid":false,"steps":[],"firstInvalidStepId":null,"invalidStepIds":[]},["a"]]
3b conditional across destroy: guards called                     ["one"]
4a outdated onSubmit rejects: goNext, onError                    ["resolved",[]]
4b outdated lazy target load fails: goNext, onError              ["resolved",[]]
5 after runReset with goNext started in onReset: isBusy, isNavigating [true,true]
5b after runCancel with goNext started in onReset: isBusy, isNavigating [true,true]
6 cancel() returned from definition.onCancel: outcome, isBusy    ["settled",false]
7a updater destroys: data.x, notifications                       [0,[]]
8 currentStep identical after late load                          true
9 destroy in events.onSubmit: resolver called afterwards, step   [[],"a"]
10 veto after data change: internal outcome                      "outdated"
```

The last line reads the internal outcome of the operation through the private `runOperation` (nothing public shows it until FINDING-2 and 3 are fixed); every other line uses the public API.

**Decisions (maintainer, 2026-12-03; the reviewer's verdicts were accepted).**

- **A. The completion boundary.** Group 2 dropped a completion when the data changed during `definition.onComplete`: the handler had run, the wizard was not completed, and the next submit ran the handler again (a second order). Decided: the operation captures the validated payload before it calls the handler; the handler, the plugins' `onComplete` and the `onComplete` event receive that payload; once the handler has answered, the wizard is completed if the session is still the operation's, whatever was typed meanwhile. *What the wizard's `data` is afterwards:* **the later edits stay.** The data is the application's: it can be written on a completed wizard as well, so "the data of a completed wizard is what was submitted" was never an invariant, and the machine taking a write back would be a write of its own that needs its own `onDataChange`. The record of what was completed is the payload. (The payload is a shallow copy, so that an updater that changes the data in place cannot reach it.)
- **B. A hook that writes wizard data.** *(Revised by decision 24, 2026-12-04: the patch is made with `patchData()`, and a plain object that is returned is ignored.)* Group 2 dropped an operation for any change of the data, a hook's own included, because the machine cannot tell it from typing (the id arrives after an `await`). The common "`onSubmit` creates a record, stores its id, the wizard moves on" would never advance. Decided: **`onSubmit` may return a patch** (`void | Partial<T>`, sync or async, also lazily loaded). The machine first makes sure that the data revision the operation validated still holds, then applies the patch as the operation's own write (announced like any write; a field a listener derives from it synchronously is part of it; the transition is resolved against the result). *Re-validation:* **none.** The validator judged what the user entered, before the request was sent; the patch is what the request produced, and a verdict against it could only refuse a move whose side effect has happened and repeat the side effect on the retry. Validators, guards, resolvers, `beforeTransition` and `onLeave` stay pure: a write from them still drops the operation.
- **C. Which validation publishes the visible verdict.** The API reference promised that only the latest validation of a step writes; the validation of an operation writes whenever its data is unchanged, so an older `goNext()` that answers "invalid" after a newer `validate()` answered "valid" about the same data overwrites it. The reviewer preferred: the operation keeps its authority to refuse its own move, and `validationRun` decides what is published. Decided the other way, as the documented exception: **the refusing operation owns the verdict it acts on.** Under the reviewer's rule that case ends with a "Next" that is refused, a step marked for it or not, and a validation slice that says "valid": a refusal nobody can see the reason of, in a binding where the result is a bare `false`. An older verdict that the next click replaces is the smaller evil. The implementation was this already; the API reference, the guide, the migration guide and the changesets now say so. No walkthrough of `schema-registration` had to change: `*-stale-answer-overwrites-newer`, `*-stale-pass-hides-an-error` and `*-stale-answer-on-next-step` are about two `validate()` calls, or about data that changed, where "latest" still decides.

**Decided with the fix, where the brief left it open.**

- *A reset during `validateAll()`.* The run stops and resolves the summary of a destroyed machine (`valid: false`, no steps), as a superseded `validate()` resolves "not valid" (decision 10): a caller that goes on after `(await validateAll()).valid` must not go on with a wizard that was reset. It used to finish, with the remaining validators running on the data of the reset wizard.
- *The dynamic reads of a destroyed machine.* `getNextStepId()`, `getPreviousStepId()`, `getAvailableSteps()` and `canNavigateToStep()` no longer run guards and resolvers there (decision 13: terminal): they resolve `null`, `null`, `[]` and `false`. The snapshot calls none either: `progress.isLastStep` is what was last found out for that step and data, and `false` when it was never asked. Across a *reset* these questions finish, each about the one data object it started with (`getAvailableSteps()` and the history walk read the data once now).
- *`cancel()` from its own handler.* Acknowledged: it resolves at once and does nothing, while the handler is being called. After an `await` the machine cannot tell, and the handler would wait for itself: documented.
- *A validator that throws after the data changed* is still reported (group 2 documented that, and the reviewer kept it); every other late failure of an outdated operation is dropped.

**What changed, and the tests.**

| # | Root cause | Change | Tests |
|---|---|---|---|
| 1 | No check between a synchronous call into user code and the commit. | `navigateToStep()`: `droppedAs(op)` after `events.onStepLeave`; the commit (`op.committed = "move"`, history, statuses, current step) is one block without user code; `isSuperseded(op)` after `events.onStepEnter`. `initializeFirstStep()`, `reset()`, `restore()`, `clearHistory()` check the session after each of their announcements. | `packages/core/tests/session-boundaries.test.ts`, "a listener ends the session under a move that is being made" (four listener sites times `reset` / `restore` / `cancel` / `destroy` / `updateField`, for `goNext`, `goTo`, `goPrevious`, `submit`, a lazy target, a replacement move started inside the listener), "… after the step has been left", "the entry of the first step"; `packages/state/tests/session-boundaries.test.ts`. |
| 2 | Events read the live state and were fired one after the other without a look in between. | `complete()` hands the captured payload to the plugins and the event and checks after `onStateChange` and between the plugins; `runValidation()` checks after `onValidation`, after the report of a listener that threw and after the state change, and returns the superseded result; `settleValidation()` checks between announcing the `"error"` mark and reporting the refusal; `handleError()` captures its context before `events.onError` and tells no plugin of a session that ended there; `writeData()` / `emitDataChange()` check between `onStateChange`, `onDataChange`, each watcher and the plugins. `PluginHost.dispatchComplete` / `dispatchReset` / `dispatchDataChange` / `dispatchError` take a stop predicate, `dispatchInit` skips a plugin that is gone. | same file, "events are not delivered to, or after, a session that is over", "a write and the session". |
| 3 | Loops re-read the state and went on. | A stop predicate through `resolveTransition()` (optional fourth argument), `resolveStepInDirection()`, `resolveHistoryPreviousTarget()`, `askGuards()`; `validateAll()`, `canSubmit()`, `getAvailableSteps()` check after every guard, load and validator. | same file, "loops stop calling user code once the session is over", "the dynamic reads of a destroyed machine call no user code"; three existing tests changed (below). |
| 4 | `runOperation()` asked only "superseded?" before it reported, and the target's load reported before it looked at the data. | The catch of `runOperation()` returns `droppedAs(op)` first; an operation's own refusal (`op.refusal`) is rethrown as it is; the prepare of the target takes `isDropped(op)` as "stale"; `droppedAs()` knows `op.committed`, so that an edit during the target's `onEnter` or during `onComplete` hides no failure. | same file, "a failure of an operation whose data has changed is dropped"; `packages/core/tests/completion-boundary.test.ts`. |
| 5 | `forceLoadingOff()` ran a second time after the machine's reset, and at the end of a cancel. | `runReset()` / `runRestore()` retire once, before the machine is called (a refused restore puts the references back); `runCancel()` turns the flags of the work it supersedes off when it starts, its session is retired at the reset it ends with (`handleStateChange()` sees the first state change of a pending cancel that finds the machine free), and its end releases only its own reference. `pendingCancel` is gone: a `runCancel()` while a cancel of the manager still owns the machine starts none (it joins, or is the acknowledged call of a handler). | `packages/state/tests/loading-ownership.test.ts`. |
| 6 | The joining `cancel()` returned the promise that waits for the caller. | `CancelOperation.inHandler`, on for the synchronous part of a handler call: `cancel()` resolves at once then. | `session-boundaries.test.ts`, "cancel() from inside its own handler"; `loading-ownership.test.ts` (through the binding action). |
| 7 | `updateData()` did not look after its updater; `destroy()` kept the watchers. | The session is checked after the updater; `destroy()` clears the watcher map; `watchField()` on a destroyed machine registers nothing. | `session-boundaries.test.ts`, "a write and the session". (That the map is cleared has no public observable: the test asserts what a caller can see, that a late registration and an old disposer do nothing.) |
| 8 | `loadStep()` installed whatever arrived. | Not installed once destroyed; kept across a reset. | `session-boundaries.test.ts`, "a lazy load that answers after destroy()". |
| 9 | `events.onSubmit` was followed by the resolver without a look. | `settleSubmit()` (one place for both callers) returns `droppedAs(op)` after the event; `runValidation()` checks again after `prepareSteps()`; `loadPreparedSteps()` after each load report. | `session-boundaries.test.ts`, "a callback that starts the next phase directly". |
| 10 | The veto was read before the revision. | `droppedAs(op)` before `!proceed`; `runOperation()` returns `"superseded"` for any operation whose session is over when it returns. One precedence, in the JSDoc of `OperationOutcome`: superseded, outdated, vetoed, done. | `session-boundaries.test.ts`, "how an operation ended: one precedence" (reads the internal outcome). |
| A | see above | `complete()`: payload captured, `op.committed = "completion"`, only `isSuperseded(op)` afterwards. | `packages/core/tests/completion-boundary.test.ts`; `data-changed-operations.test.ts` rewritten for it. |
| B | see above | `SubmitHandler<T>` returns `void \| Partial<T>`; `settleSubmit()` / `applyOperationPatch()`; `runComposedHookParts()` and `sequence()` merge the patches of a composed hook (`asDataPatch`, `mergeDataPatches` in `lazy-steps.ts`); `writeData()` is the one place the data is written. | `packages/core/tests/onsubmit-patch.test.ts`. |
| C | see above | Documentation only. | `packages/core/tests/validation-coherence.test.ts`, "the validation of an operation and a newer validate() about the same data". |

**Existing library tests that changed**, each because a decision reversed what it stated: `data-changed-operations.test.ts` (a change during `onComplete` no longer drops: the two table rows are gone and "submit(): a change during onComplete …" asserts the completion; "a hook that fails after the data changed" asserts that nobody is told), `destroy-terminal.test.ts` (the four dynamic reads answer "none"), `validate-all-marks.test.ts` and `lazy-steps.test.ts` (a `validateAll()` superseded by a reset resolves no summary), and `edge-cases.test.ts` / `performance.test.ts` (typing only: a definition is invariant in its data type since `onSubmit` returns `Partial<T>`, so a machine built from a `WizardDefinition<WizardData>` no longer takes the type of its data from the initial data).

**Effect on the catalog.** No marker and no pin was for this finding; none was added and none changed its observation. `identity-verification` uses the patch: the check of the personal details answers with the reference of the applicant's file, and `onSubmit` returns it (`applicantId`). `verified` asserts it on the next step; `double-click-during-a-check` asserts that the patch of a dropped move is not applied and that the second click, with a new reference, goes through; new walkthroughs `reference-from-the-first-check` (applied when the request has answered, replaced when the step is submitted again), `outage-on-the-first-check` (a failing `onSubmit` applies nothing) and `edit-while-the-application-is-filed` (decision A: an edit during `onComplete` does not take the completion back; what was filed is the validated payload). The probe `runner-probe-async` has `patch-from-a-lazy-onsubmit`: the patch of a lazily loaded `onSubmit`, and the dependent field the runner derives from it inside the same write, in every runner. A listener that resets from inside an event is **not expressible** in a walkthrough (a `ScenarioInstance` has no place for an application's listeners): the README says so under "What a walkthrough cannot express" and names the library tests.

**For the next group** (the outcome for the bindings, and the rollback of a failed `onEnter`). Commit status and session ownership are two things, and the operation carries both: `op.committed` says whether the point of no return has been passed (`"move"`: set in `navigateToStep()` in one block with the history, the statuses, the current step and the visited list, with no user code inside; `"completion"`: set in `complete()` right before the handler is called), `isSuperseded(op)` says whether the session is still the operation's. Before the commit `droppedAs(op)` can answer `"outdated"`; after it, it cannot. A failed `onEnter` may take the committed state back only while `!isSuperseded(op)` (the catch in `navigateToStep()` is the place, and it already tells the two apart). The outcome an operation returns is already normalised in `runOperation()`: `"superseded"` whenever the session is over when it returns, then `"outdated"`, `"vetoed"`, `"done"`.

**Verified.** Run on 2026-12-03: the script above printed the first block against the packages built from `9db82e2` and the second against the packages built with the fix.

---

## FINDING-40: a write from inside an `updateData` updater is silently undone, and nobody is told

**Status: fixed** (2026-12-03, with FINDING-30, consistent with decision 19). The rule: **the write of `updateData()` is made when the updater returns, and what the updater returns is the new data, whole**; a write the updater makes itself is a write of its own, made and announced first. `updateData()` therefore diffs and announces against the data as it is when the updater returns (what every listener was last told), not against the copy it took before the call: `prevData` holds the inner write and `changedFields` names every field that differs, the ones the updater takes back included. The outcome for the data is as before (`y` is `0` again in the reproduction); nobody is left with a value the data no longer holds. Re-entrant writes are not refused: an updater that resets or destroys is tolerated since FINDING-39, and one that writes is told the truth; the documentation says that an updater should compute and nothing else. An in-place updater that also writes is announced the same way, and an updater that returns the data as its own write left it changes nothing more. Tests: `packages/core/tests/data-change-order.test.ts`, "a write from inside an updateData() updater".

**Found in:** the review follow-up for groups 1 and 2 (2026-12-03), while auditing what user code can do before a call of the machine returns (FINDING-39.7). Kind: defect. Severity: Medium. **Not fixed here:** it is the re-entrant write of FINDING-30 at another call site, and belongs to its group (persistence and observer semantics, decision 19), which decides the order and the content of data notifications when a write is made from inside another one.

**What I did.** Called `updateData()` with an updater that writes a field itself (`machine.updateField("y", 1)`) and then returns a new object computed from the data it was handed (`{ ...data, x: 2 }`).

**What happened.** The inner write is committed and announced: `onDataChange` and the watcher of `y` hear `0 → 1`. Then the outer write commits what the updater returned, which was computed from the data *before* the inner write: `y` is `0` again. The second `onDataChange` reports `changed: ["x"]` with `prev.y === 0` and `next.y === 0`. The data holds `y: 0`; every listener and the watcher were last told `y: 1`, and nobody was told that it went back.

**What I expected.** One of two things, both of which can be written down: the inner write survives (the updater's result is applied to the data as it is when the updater returns, or the updater is handed that data), or the outer write reports every field it changes against the data the listeners were last told about (`changed: ["x", "y"]`, `prev.y === 1`). What happens is neither: a field changes without a notification, and `prev` of the second notification is not what the first one called `next`.

`updateData()` takes `prevRef` and its shallow copy `prevSnapshot` before it calls the updater, and diffs and announces against that copy afterwards, whatever the updater did to the state meanwhile (`packages/core/src/machine/wizard-machine.ts`). Since FINDING-39.7 it looks at the *session* after the updater; it does not look at the data.

**Reproduction.** Against the built packages, from `packages/state`, with `node --input-type=module`:

```js
import { WizardMachine } from "@wizardkit/core";

const heard = [];
const machine = new WizardMachine(
	{ id: "w", initialStepId: "a", steps: { a: { id: "a" } } },
	{},
	{ x: 0, y: 0 },
	{ onDataChange: (prev, next, changed) => heard.push({ changed, y: [prev.y, next.y] }) },
);
machine.watchField("y", (next, prev) => heard.push({ watch: "y", from: prev, to: next }));

machine.updateData((data) => {
	machine.updateField("y", 1); // a write from inside the updater
	return { ...data, x: 2 }; // computed from the data the updater was handed
});

console.log("data:", JSON.stringify(machine.snapshot.data));
for (const entry of heard) console.log(JSON.stringify(entry));
```

```
data: {"x":2,"y":0}
{"changed":["y"],"y":[0,1]}
{"watch":"y","from":0,"to":1}
{"changed":["x"],"y":[0,0]}
```

**Affected.** `WizardMachine` and every binding (`actions.updateData`). A persistence plugin saves the final data (`y: 0`), so a stored draft is right; a listener that keeps what it was told (a derived total, an analytics field) is not.

**Suggested fix.** With FINDING-30: when the state's data is no longer the object the updater was handed, diff and announce against the data as it is then (the listeners' last `next`), so that the write reports `y` as well; or refuse a write from inside an updater, documented. A test next to `packages/core/tests/data-change.test.ts`.

**Pinned by.** Nothing: recorded with its reproduction for the group that takes it.

**Verified.** Run on 2026-12-03 against the packages built with the fix of FINDING-39: the output above is what it printed. The behaviour is older than that fix (`updateData()` has diffed against its own copy since the field diff was introduced).

---

## FINDING-41: `clearHistory()` writes a guard answer about data that has changed since

**Status: fixed** (2026-12-03, review follow-up for groups 3 and 4, point 8). `refreshGuardStatuses()` in `packages/core/src/machine/wizard-machine.ts` remembers the data revision (`dataRevision`, group 2) before it asks the guards, and when the data was written while a guard was deciding it throws the answers away and asks again about the data as it is; only answers about the current data are merged. The same function serves the refresh after a navigation and after the entry of the first step, which had the same hole. Tests: `packages/core/tests/clear-history.test.ts`, "an answer about data that has changed since (FINDING-41)".

**Found in:** the review of group 3 (point 8). Kind: defect. Severity: Medium.

**What I did.** A wizard on the step `plan`, `billing` behind an asynchronous guard `plan === "pro"`, the plan `"free"`. Called `clearHistory()`; while the guard's answer about `"free"` was pending, set the plan to `"pro"`; then the answer `false` arrived.

**What happened.** `billing` stayed `"skipped"` although the data says it is open: the refresh checked only that the session was the same, and merged an answer about the old data. In the mirror case (`"pro"` → `"free"`) a late `true` left the closed step open. Nothing asks the guards again until the next navigation.

**What I expected.** The statuses the guards give for the data as it is.

**Reproduction.** The two tests named above, which failed on `a3a2c54` (`expected [] to include 'pro'`, `expected [] to include 'free'`: the guards were never asked again).

---

## FINDING-42: the cap on data-change cascades counts siblings, drops an announcement, and does not stop an `onStateChange` loop

**Status: fixed** (2026-12-03, review follow-up for groups 3 and 4, point 9). `writeData()` gives every write a causal depth: one more than the write whose state change or data change is being announced when it is made (`dataChangeDepth`, set around `notifyStateChange()` and around each delivery of `deliverDataChanges()`). A write that would be deeper than `MAX_DATA_CHANGE_DEPTH` (100) is refused **before** it is committed and reported once (phase `"data"`; a refusal inside that report is not reported again). The count of deliveries is gone. So any number of writes made side by side in response to one change is accepted and announced, every write that is made is announced, and an `onStateChange` that writes on every call (which runs before the queue is set up) stops at depth 100 instead of exhausting the stack. Tests: `packages/core/tests/data-change-order.test.ts`, "how far a cascade may go (FINDING-42)"; the test of group 4 that counted 1000 announcements ("gives up on listeners that answer every change with another one") now counts a chain of 100 and asserts that the last write made is the last one announced.

**Found in:** the review of group 4 (point 9). Kind: defect. Severity: Medium.

**What I did.** (1) One `onDataChange` that made 1500 independent writes in response to one change. (2) An `onDataChange` that answered every change with another one. (3) An `onStateChange` that wrote on every call.

**What happened.** (1) After 1000 deliveries (the initiating change counted) the queue was dropped and the loop reported: the last 500 writes were committed and never announced. (2) The write that crossed the cap was committed (`seats` 1003) and never announced (the last announcement said 1002). (3) `RangeError: Maximum call stack size exceeded`: the recursion through `notifyStateChange()` happens before `deliverDataChanges()` sets its guard.

**What I expected.** A limit on loops, not on fan-out; no committed write without its announcement; no stack overflow.

**Reproduction.** The three tests named above, which failed on `a3a2c54` with the cap error, `expected 1002 to be 1003`, and the stack overflow.

---

## FINDING-43: a plugin registered again from inside the `destroy()` of its take-over ends up with two hosts

**Status: fixed** (2026-12-03, review follow-up for groups 3 and 4, point 5). `PluginHost.addAll()` in `packages/core/src/plugins/plugin-host.ts` reserves every plugin before any teardown runs (`acquisitions`: plugin → the registration taking it); a registration made from inside a `destroy()` replaces the reservation (**the registration made last wins**); the old host asks before each `destroy()` whether the plugin is still wanted (`surrender(plugins, stillWanted)`); and after the teardowns have returned, the registering host installs only the plugins that are still its own, and nothing once it has been destroyed meanwhile. `addAll()` returns what it installed, and only those are initialised (`dispatchInit(view, registered)`). Tests: `packages/core/tests/plugin-takeover.test.ts`, "a plugin registered again from inside the destroy() of its take-over".

**Found in:** the review of group 4 (point 5). Kind: defect. Severity: High (two wizards dispatch into one plugin object, which group 4 set out to prevent).

**What I did.** Wizard A with plugin P; wizard B built with P, so A surrenders P; P's `destroy()` builds wizard C with P.

**What happened.** C installed and initialised P from inside the teardown; when it returned, B overwrote the owner, pushed P and initialised it again: `p.destroy, p.onInit, p.onInit`, and both B and C dispatched to P. With two plugins (B takes `[q, p]` from A, and `p.destroy()` builds C with `q`), `q` was torn down twice, once in its new life on C.

**What I expected.** One life at a time.

**Reproduction.** The tests named above, which failed on `a3a2c54` (`['p.destroy', 'p.onInit', 'p.onInit']`; `q.destroy` twice; a wizard destroyed during its own take-over still initialised the plugin).

---

## FINDING-44: a take-over tears the plugins down in the order of the wizard that takes them

**Status: fixed** (2026-12-03, review follow-up for groups 3 and 4, point 6). `addAll()` groups the plugins it takes by the host that has them, and each host ends their lives in the reverse of its own registration order (`surrender`). Tests: `packages/core/tests/plugin-takeover.test.ts`, "a take-over tears the plugins down in the order of the wizard that loses them" (a reordered subset; plugins of two wizards).

**Found in:** the review of group 4 (point 6). Kind: defect. Severity: Medium (a plugin that depends on another one being torn down after it, as the teardown of its own wizard guarantees, sees the other order).

**What I did.** Wizard A with `[a, b, c]`; wizard B with `[c, a]`.

**What happened.** `a.destroy` before `c.destroy`: the reverse of B's array, where A's own teardown says `c` then `a`. The lifecycle test of group 4 used the same array for both wizards and could not see it.

**Reproduction.** The test named above, which failed on `a3a2c54`: `expected [ 'a.destroy', 'c.destroy' ] to deeply equal [ 'c.destroy', 'a.destroy' ]`.

---

## FINDING-45: a Web Storage adapter without a storage shares one request's draft with another

**Status: fixed** (2026-12-03, review follow-up for groups 3 and 4, point 2). `localStorageAdapter` / `sessionStorageAdapter` (`packages/core/src/plugins/storage-adapters.ts`) answer `key: null` when there is no storage, and the persistence plugin takes `null` for "no record": the session gets a record identity of its own and shares nothing through the adapter (`identifyRecord()` in `persistence.ts`). `WizardPersistenceAdapter.key` is `string | object | null`. A custom adapter without a `key` keeps the adapter object as its identity. Tests: `packages/core/tests/persistence-records.test.ts`, "a Web Storage adapter without a storage (FINDING-45)".

**Found in:** the review of group 4 (point 2). Kind: defect. Severity: High (one user's data shown to another on a server).

**What I did.** No `localStorage` (a server), one `localStorageAdapter("draft")` for the process and a persistence plugin per request. Request one typed (the save held back by the debounce); request two built its wizard.

**What happened.** Request two started with request one's data: the adapter's `key` was `undefined`, so both plugins used the adapter object as the identity of the record, and the second plugin started from the snapshot the first one held back.

**Reproduction.** The test named above, which failed on `a3a2c54`: `expected 'secret of request one' to be ''`.

---

## FINDING-46: an adapter or `beforeSave` that calls the plugin back writes across the call in progress

**Status: fixed** (2026-12-03, review follow-up for groups 3 and 4, point 3). `issue()` in `packages/core/src/plugins/persistence.ts` reserves the record (`inFlight` is a reservation promise) **before** it runs any user code (`beforeSave`, `save`, `clear`), so a write asked for meanwhile finds a call in flight and is queued behind it; the reservation ends on every way out (a value, a throw, `beforeSave` returning `null`, the settling of the promise). Tests: `packages/core/tests/persistence-records.test.ts`, "an adapter that calls the plugin back while it writes (FINDING-46)" (from `save()` over an asynchronous adapter, from `beforeSave` over a synchronous storage, and a `save()` that throws).

**Found in:** the review of group 4 (point 3). Kind: defect. Severity: High (a draft the application cleared comes back).

**What I did.** An adapter whose `save()` calls `plugin.clear()` and returns a promise that writes a task later; and, over a synchronous storage, a `beforeSave` that calls `plugin.clear()`.

**What happened.** The nested clear reached the adapter at once (the record was marked in flight only after `save()` returned), and the older save landed afterwards: `save sent, clear, save landed`, and the cleared draft was back. The same with `beforeSave`.

**Reproduction.** The tests named above, which failed on `a3a2c54`.

---

## FINDING-47: a late load clears the newer draft of another wizard

**Status: fixed** (2026-12-03, review follow-up for groups 3 and 4, point 4). Every stored record counts the writes scheduled for it (`StoredRecord.revision`, bumped by `hold()`), and a load keeps the record and remembers the revision when it begins (`loads`, `Session.loadRevision`). A record the load throws away (of another version, expired, malformed, or of a completed wizard) is cleared only while the revision is unchanged (`discardLoaded()`); otherwise the newer write replaces it anyway. Tests: `packages/core/tests/persistence-records.test.ts`, "a late load that finds a record to throw away (FINDING-47)", for all four kinds, and the same four still cleared when nobody wrote meanwhile.

**Found in:** the review of group 4 (point 4). Kind: defect. Severity: High (what was typed is lost).

**What I did.** Wizard A over an asynchronous record whose load was still out; wizard B over the same record loaded, found nothing, and the user typed (save held back by the debounce); then A's load answered with a record to throw away.

**What happened.** A's `hardClear()` superseded B's held-back save, cancelled its timer and cleared the storage: B's draft was never written.

**Reproduction.** The four tests named above, which failed on `a3a2c54` (`expected [ 'clear' ] to not include 'clear'`).

---

## FINDING-48: a restore callback settles the `ready` of the plugin's next life

**Status: fixed** (2026-12-03, review follow-up for groups 3 and 4, point 7). Each session of `createPersistencePlugin` holds the deferred it settles (`Session.ready`); `onInit` hands an unsettled deferred on to the new session and takes it away from the previous one, and every settle names its session. Code of a life that is over can no longer settle the `ready` of the next one. Tests: `packages/core/tests/persistence-records.test.ts`, "a restore callback that starts the next life of the plugin (FINDING-48)".

**Found in:** the review of group 4 (point 7). Kind: defect. Severity: Medium.

**What I did.** A plugin whose `onRestored` builds the next wizard from the same plugin (a synchronous first load, an asynchronous second one).

**What happened.** The take-over ended A's life and re-armed `ready` for B; when A's callback returned, A settled the new deferred with its own snapshot: `await plugin.ready` reported A's restore before B's load had answered.

**Reproduction.** The test named above, which failed on `a3a2c54` (`ready` resolved `{ status: "restored", state: { data: { name: "first" } } }` with B's load still out).

---

## FINDING-49: the built-in adapters keep a record identity per key for ever

**Status: fixed** (2026-12-03, review follow-up for groups 3 and 4, point 10). The identity is a string now, `wizardkit:web-storage#<n>:<key>`, with a number per storage object in a `WeakMap`; nothing is kept per key, and the plugins keep the identity only while they coordinate writes of the record (`storedRecords` drops an idle record, as before). Tests: `packages/core/tests/persistence-records.test.ts`, "the record identity of the built-in adapters (FINDING-49)" (equal for the same storage and key, different otherwise, not a custom key).

**Found in:** the review of group 4 (point 10). Kind: defect. Severity: Low (memory).

**What I did / what happened.** Read `adapter.key` of 20 000 adapters with distinct keys over one storage object that stays alive, then forced a garbage collection (`node --expose-gc`, against the built packages, a `WeakRef` per identity object): on `a3a2c54` all 20 000 identities were still alive (one inner-`Map` entry per key; with `localStorage` the outer `WeakMap` bounds nothing). With the fix there are no identity objects at all. The library test cannot observe retention; it pins the new identity.

---

## FINDING-50: an abandoned React render takes the plugins away from the wizard on screen

**Status: fixed** (2026-12-03, review follow-up for groups 3 and 4, point 1). `useWizard` and `WizardProvider` (`packages/react`) build the machine without its plugins while they render and attach them at the commit: `useCommitPlugins()` (`packages/react/src/commit-plugins.ts`) calls `machine.use(...plugins)` in a layout effect, once per machine, and renders once more when that changed the state (a draft restored from a synchronous storage is in the first paint). `machine.use()` takes several plugins for this, registered together and initialised in order like the constructor's. A render that React does not commit takes and initialises nothing. The keyed remount keeps its order (the layout effect of the new wizard runs before the passive cleanup of the old one: the take-over of FINDING-29 and the held-back snapshot of FINDING-36 still apply); under StrictMode the plugins see `onInit`, `destroy`, `onInit` as before. Vue, Svelte and Solid are unchanged. Tests: `packages/react/tests/plugin-commit.test.tsx` (a transition to a keyed wizard that suspends, then an edit of the wizard on screen; a render that throws; `useWizard` and `WizardProvider`, plain and StrictMode; the restored state in the first commit), next to `plugin-remount.test.tsx`, which still passes unchanged.

**Found in:** the review of group 4 (point 1). Kind: defect. Severity: High (edits reach no persistence or analytics plugin, silently).

**What I did.** Wizard A on screen with a set of plugin objects; a transition rendered keyed wizard B with the same objects, and B suspended (`use()` of a pending promise) after its `useWizard` (or, with `WizardProvider`, below the provider) had built the machine. Then typed into A, which was still on screen.

**What happened.** B's construction had taken the plugins over: `audit.destroy, audit.onInit` during a render React never committed, and A's edit reached no plugin. The same with a render that throws (the wizard behind the error boundary held the plugins).

**What I expected.** The wizard on screen keeps its plugins until a wizard that replaces it commits.

**Reproduction.** The tests named above: 8 of them failed on `a3a2c54` (`expected [ 'audit.destroy', 'audit.onInit' ] to deeply equal []`).

**What changes for users** (migration guide, "React attaches the plugins when the wizard commits"): plugins are not initialised during a server render; code that reads the restored state in the very first render pass sees it in the re-render before the paint; the restore callbacks run during the commit.

---

## FINDING-51: a move whose target fails to enter is saved as the draft, and a reload skips the entry

**Status: fixed** (2026-12-03, review round 1, A1). `serialize()` in `packages/core/src/machine/wizard-machine.ts` reports, while the `onEnter` of a navigation's target is pending, the state a rollback would leave: the step the move started from, with its statuses, history, visited list and validation state of before the commit, and the data as it is now (`provisionalMove`, set by `navigateToStep()` around the target's `onEnter`, ended by the entry's success or by its rollback, dropped by `reset()` and `restore()`, which replace the state; kept by a `destroy()` or a pending `cancel()` during the entry, whose frozen state is on a target that was never entered). `snapshot` still shows the target. The persistence plugin needs no change: everything it writes is built by `serialize()` at write time, so a write during the entry (a field the `onEnter` fills in with `debounceMs: 0`, a debounce that runs out, a teardown, a successor wizard that starts from the held-back snapshot) stores the source step, and `afterTransition` saves the target once it has been entered. Chosen over "the plugin does not save during the entry, and the rollback leads to a save" because it needs no new hook or flag, covers the teardown and the successor wizard as well (and an application that saves `serialize()` from `onStateChange`), and gives `serialize()` one meaning: a state to resume from. The other callers of `serialize()` were checked: `restore()` (for `onRestore`) runs after it has dropped the record, the persistence plugin's `heldBack()` and teardown want exactly this, and `actions.serialize()` of the bindings passes it through. `serialize()` no longer reads `snapshot`, so it computes no progress (it called the transition and the guard for `progress.isLastStep`). Tests: `packages/core/tests/persistence-review.test.ts`, "a move whose target is still entering is not a draft (FINDING-51)": `serialize()` during the entry; a reload after the failed move with sync and async storage and with `debounceMs: 0` and the default (fake timers run the debounce out while the entry waits); the successful entry saved on the target; a teardown during the entry; a reset and a restore during it.

**Found in:** review round 1 (reviewer A, point A1) of `a3a2c54`. Kind: defect. Severity: High (a reload puts the user on a step whose `onEnter` never succeeded, and the work it should have done is skipped for good).

**What I did.** A persistence plugin with `debounceMs: 0`; `b.onEnter` called `updateField("n", 1)`, waited, then threw. `goNext()` from `a`, then a reload over the same storage.

**What happened.** `goNext()` rejected and the live wizard was back on `a`, but the storage held `currentStepId: "b"`, history `["a", "b"]`, `a` completed: the write of the entry was saved while the move was committed, and the rollback is a state change only, which the plugin does not hear. The reload restored `b` without its `onEnter`. With the default debounce the same happened whenever the entry outlasted the debounce, and a teardown during the entry wrote `b` as well.

**What I expected.** The stored draft never holds a step whose entry may still fail.

**Reproduction.** The tests named above; the seven that look at the stored or the serialized step during or after the entry failed on `a56d281` (`expected 'b' to be 'a'`).

---

## FINDING-52: a take-over from inside the adapter's `key` getter saves the data of the wrong wizard

**Status: fixed** (2026-12-03, review round 1, A2). `createPersistencePlugin().onInit` in `packages/core/src/plugins/persistence.ts` names the record (`identifyRecord()`, which reads the adapter's `key`, code of the application) **before** it touches `current` or `ready`, under a number (`lives`) that every `onInit` and every `destroy()` moves on. When the number has moved while the getter ran, the plugin was taken away from the wizard being initialised (registered on another wizard, or removed), and nothing of this life is installed. The teardown of the previous session, which writes through the adapter, is checked the same way afterwards (`session.ended`); every later call into application code in `onInit` was already followed by a look at `current` (`applyLoaded`, `failLoad`). Tests: `packages/core/tests/persistence-review.test.ts`, "a take-over from inside the adapter's key getter (FINDING-52)": a getter that registers the plugin on another wizard, and a getter that removes it (the neighbour case, which did not misbehave observably before).

**Found in:** review round 1 (reviewer A, point A2) of `30d1d50`. Kind: defect. Severity: High (one wizard's data saved as the draft of another; the edits of the wizard that owns the plugin are lost).

**What I did.** An adapter whose `key` getter called `fresh.use(plugin)` once, while `old.use(plugin)` was initialising the plugin. Then `fresh.updateField("n", 3)` and `plugin.flush()`.

**What happened.** The adapter saved `1`, `old`'s value: the nested `onInit` installed `fresh`'s session, and the outer one, resuming after the getter, made `old`'s session current over it.

**What I expected.** `3`; the interrupted initialisation installs nothing.

**Reproduction.** The first test named above, which failed on `a56d281` (`expected [ 1 ] to deeply equal [ 3 ]`).

---

## FINDING-53: a listener that throws strands a move between its commit and its announcement

**Status: fixed** (2026-12-03, review round 1, A3, by the rule decided for A3 and B3: **an `events.*` listener is an observer**). Every call of a listener in `packages/core/src/machine/wizard-machine.ts` goes through `callObserver()`, which catches what it throws; the caller looks at the session first (a listener that ended it is obeyed, and its throw is not reported), reports the failure through `onError` with the phase of what it was doing, and goes on to the documented end of its operation. The audit of every call site: `onStepEnter` of a move (reported after the plugins' `afterTransition`, phase `"transition"`, so that a plugin that follows the step, the analytics plugin, is on the target when it hears of it; the move resolves `"done"`); `onStepEnter` of the first step's entry and of its replay (`"lifecycle"`; the entry ends, the guards are asked, `isEntering` goes off; a `validate()` that replays the entry no longer rejects); `onStepLeave` (`"transition"`; the step is left); `onSubmit` (`"submit"` in `submit()`, `"transition"` in `goNext()`); `onComplete` (FINDING-54); `onReset` (FINDING-59); `onCancel` (reported after the reset, `"lifecycle"`, and `cancel()` resolves; a failing `definition.onCancel` is a handler and still rejects); `onError` (cannot be reported through itself: `console.error`, and the plugins still hear of the error). `onValidation`, `onDataChange` and `onStateChange` were isolated already. Nothing in the tests made a listener's failure abort an operation on purpose, and no library test or walkthrough had to change; the docs did say that `cancel()` rejects "when a handler throws" (meaning `events.onCancel` too), in the API reference, the binding guides, the Solid README and the migration guide's "What did not change": all now say that the definition's `onCancel` rejects and a failing `onCancel` callback is reported. Documented in the API reference (both copies, "A listener is an observer"), the guides (`defining-wizards.md`, `plugins.md`, the binding guides), the JSDoc of `WizardEvents` and of `cancel()` and the binding actions, and the migration guide ("A listener is an observer"). Tests: `packages/core/tests/event-observers.test.ts` (every listener, a session ended from inside one, a throwing `onError`), `packages/state/tests/event-observers.test.ts` (a binding resolves `true`, `reset()` does not throw, `cancel()` resolves).

**Found in:** review round 1 (reviewer A, point A3) of `a3a2c54`. Kind: defect. Severity: Medium (a wizard on a step that was never announced; the UI and the plugins disagree with the machine).

**What I did.** `events.onStepEnter("b")` threw on `a → b`.

**What happened.** `goNext()` rejected; the machine stayed on `b` with history `["a", "b"]`, with no state change and no `afterTransition`. The audit found the same family elsewhere: a throwing `onStepLeave` or `onSubmit` made the move or the submit reject, a throwing `onStepEnter` of the first step skipped the refresh of the guards (`expected 'pristine' to be 'skipped'`), the replayed entry of a lazy first step made `validate()` reject, a throwing `onCancel` event made `cancel()` reject, and a throwing `onError` made the operation whose error it was told of reject.

**What I expected.** One rule for every listener (decided: an observer).

**Reproduction.** The tests named above: 17 of the 19 core tests (the other two pin what stays: a listener that resets is obeyed, a failing `definition.onCancel` rejects) and the 6 state tests failed on `a56d281`.

---

## FINDING-54: an announced completion can resolve "superseded"

**Status: fixed** (2026-12-03, review round 1, A4). `events.onComplete` is an observer (FINDING-53): its throw is reported with the phase of the operation (`"submit"` / `"transition"`), unless it ended the session first, and the completion resolves `"done"`. `runOperation()` now looks at `op.announced` first on its error path as well: a move or a completion that was announced is `"done"` whatever fails afterwards (reported while its session lasts, never rethrown). Tests: `packages/core/tests/event-observers.test.ts`, "an announced completion stays done (FINDING-54)" (a throw; a reset then a throw; a destroy then a throw; the completion of `goNext()`); `packages/state/tests/event-observers.test.ts` (a binding resolves `true`).

**Found in:** review round 1 (reviewer A, point A4) of `a3a2c54`. Kind: defect. Severity: Medium (a completed wizard reported as not completed: `if (await submit())` takes a placed order for one that was not).

**What I did.** A one-step wizard whose `events.onComplete` called `reset()` and then threw; `submit()`.

**What happened.** `submit()` resolved `"superseded"` although the completion had been announced; a binding resolved `false`. The success path checked `op.announced`, the error path checked supersession first. Without the `reset()` the call rejected.

**Reproduction.** The tests named above, which failed on `a56d281` (`expected 'superseded' to be 'done'`; `promise rejected "Error: onComplete failed"`).

---

## FINDING-55: a plugin registered again during the initialisation of a batch is initialised twice

**Status: fixed** (2026-12-03, review round 1, A5). `PluginHost.dispatchInit()` in `packages/core/src/plugins/plugin-host.ts` takes the registration of every plugin of the batch when it begins, and initialises a plugin only while that registration is still its current one and its life has not begun (`begun`). A plugin that an earlier `onInit` removed and registered again belongs to a new registration, which the `use()` that made it has initialised. Tests: `packages/core/tests/plugin-takeover.test.ts`, "a plugin registered again during the initialisation of a batch (FINDING-55)" (removed and registered again; only removed).

**Found in:** review round 1 (reviewer A, point A5) of `30d1d50`. Kind: defect. Severity: Medium (a plugin with two lives on one wizard: two persistence sessions, two analytics sessions).

**What I did.** `machine.use(a, b)`, where `a.onInit` called `machine.removePlugin("b")` and `machine.use(b)`.

**What happened.** `b.onInit` was called twice: the outer dispatch iterated plugin objects, and its liveness check accepted the new registration.

**Reproduction.** The first test named above, which failed on `a56d281` (`['a.onInit', 'b.destroy', 'b.onInit', 'b.onInit']`).

---

## FINDING-56: a plugin that has left a wizard can still veto its move

**Status: fixed** (2026-12-03, review round 1, A6). `PluginHost.dispatchBeforeTransition()` takes the plugin's registration before it calls the hook and looks again when the answer arrives: a plugin that has left meanwhile (removed, taken over by another wizard, or removed and registered again) has no say. Its answer is ignored, as an allow, its rejection is not reported against the wizard it left, and the next plugin is asked. Documented in the Plugins guide (both copies, "Veto Semantics") and the migration guide. Tests: `packages/core/tests/plugin-takeover.test.ts`, "a plugin that left while its beforeTransition was pending has no say (FINDING-56)" (a take-over with a veto and with a rejection, a removal, a removal and a new registration, and a plugin that stayed, whose veto and rejection count as before).

**Found in:** review round 1 (reviewer A, point A6) of `30d1d50`. Kind: defect. Severity: Medium (a wizard held on its step by a plugin that serves another wizard).

**What I did.** A `beforeTransition` paused on wizard A; the same plugin object registered on wizard B (A tore it down); the old hook resolved `false`.

**What happened.** A's `goNext()` resolved `"vetoed"` and stayed on `a`, although the plugin had been destroyed there; a rejection was reported to A's `onError`.

**Reproduction.** The tests named above; four failed on `a56d281` (`expected 'vetoed' to be 'done'`; `promise rejected "Error: licence server down"`).

---

## FINDING-57: restoring an unfinished wizard after its completion silently turns autosave off

**Status: fixed** (2026-12-03, review round 1, B1). The persistence plugin's `onRestore(state)` (`packages/core/src/plugins/persistence.ts`) sets `inert` from what was restored: `clearOnComplete && state.isCompleted`. An unfinished draft restored after a completion is saved again; a completed state restored with `clearOnComplete` is not (it was saved before: the same gap the other way round). `reset()` after a completion already restarted saving and is tested now. Tests: `packages/core/tests/persistence-review.test.ts`, "an unfinished draft restored after completion is saved again (FINDING-57)".

**Found in:** review round 1 (reviewer B, point B1) of `5158e5f`. Kind: defect. Severity: High (every edit after the restore is lost on reload, silently).

**What I did.** Default `clearOnComplete`, `debounceMs: 0`: serialized an unfinished wizard, `submit()`, `restore()` of the snapshot, an edit, `await plugin.flush()`.

**What happened.** The machine had the edit; the adapter had received only the clear of the completion: `onComplete` set `inert`, `onRestore` only set `movedOn`.

**Reproduction.** The tests named above; two failed on `a56d281` (`expected undefined to be 'edited'`; the restored completed state saved `'after completion'`).

---

## FINDING-58: the analytics report takes a restored completed wizard for an active one when the persistence plugin is registered first

**Status: fixed** (2026-12-03, review round 1, B2). `createAnalyticsPlugin().onInit` (`packages/core/src/plugins/analytics.ts`) seeds the session from the wizard it finds, as `onRestore` does: the visited steps of `machine.serialize()` count as viewed, and a completed wizard is a finished session (`completed: true`, no timer, no `onStepView`, no drop-off). A plugin whose `onInit` comes after the persistence plugin restored over a synchronous storage is not told of that restore (`dispatchRestore` skips plugins whose life has not begun), so it has to find it there. The guard that absorbs the transition a plugin was added in compared the from-step with the viewed steps (only the current step at that point); it now compares it with the target, which is the same condition and survives the seeding. `createLoggingPlugin` keeps no state, and its `onInit` logs the step it finds, which is the restored one: nothing to seed. Tests: `packages/core/tests/restore-plugins.test.ts`, "the analytics report of a state restored from a synchronous storage" (both orders: a completed state, and the visited steps of an unfinished one) and "a plugin added to a wizard that is already under way".

**Found in:** review round 1 (reviewer B, point B2) of `5158e5f`. Kind: defect. Severity: Medium (a finished session reported as active, then as a drop-off; backtracks not counted).

**What I did.** A completed snapshot in a synchronous storage, `clearOnComplete: false`, plugins `[persistence, analytics]`.

**What happened.** `machine.snapshot.isCompleted === true`, `analytics.getReport().completed === false`; the reversed order gave `true`. The same gap for the visited steps: a `goTo` back to a step of the restored history was no backtrack in the first order.

**Reproduction.** The tests named above; four failed on `a56d281` (the persistence-first order of both, and the two `use()` cases).

---

## FINDING-59: a throwing `onReset` listener leaves `isEntering` on

**Status: fixed** (2026-12-03, review round 1, B3, by the rule of FINDING-53). `reset()` calls `onReset` as an observer: its throw is reported (phase `"lifecycle"`), the plugins hear of the reset and the first step is entered, which turns `isEntering` off; `reset()` does not throw. The reset of a `cancel()` the same, and the cancel resolves. Tests: `packages/core/tests/event-observers.test.ts`, "a throwing onReset does not leave the entry hanging (FINDING-59)"; `packages/state/tests/event-observers.test.ts` (the loading slice).

**Found in:** review round 1 (reviewer B, point B3) of `a56d281`. Kind: defect. Severity: Medium (a spinner built on `isEntering` that never ends; the plugins miss the reset).

**What I did.** A first step with an `onEnter`; after construction, `reset()` with an `onReset` that throws; caught it and waited.

**What happened.** `snapshot.isEntering` stayed `true`: the reset set the flag and announced it before the listener, and the exception kept it from starting the entry that ends it. The plugins' `onReset` was not called either.

**Reproduction.** The tests named above, which failed on `a56d281` (`expected [Function] to not throw an error but 'Error: onReset failed' was thrown`).

---

## FINDING-60: a `WizardRestoreError` of another realm leaves the corrupt record

**Status: fixed** (2026-12-03, review round 1, B4). `isCorrupt()` in `packages/core/src/plugins/persistence.ts` recognises, besides `instanceof WizardRestoreError`, any object whose `name` is `"WizardRestoreError"`, without asking `instanceof Error` (which fails across realms). Other errors, also of another realm, keep the record, and so does a thrown string. Documented in the Plugins guide (both copies). Tests: `packages/core/tests/persistence-review.test.ts`, "a WizardRestoreError of another realm (FINDING-60)" (Node's `vm`, loaded by a dynamic import because the core has no Node types).

**Found in:** review round 1 (reviewer B, point B4) of `5158e5f`. Kind: defect. Severity: Low (a custom adapter in an iframe or a `vm` context; the record fails again on every load until a save overwrites it).

**What I did.** A custom adapter whose `load()` threw an `Error` subclass named `WizardRestoreError`, made in a `vm` realm.

**What happened.** `ready` resolved `status: "failed"`, and the record was not cleared: both branches of `isCorrupt` depended on `instanceof` of this realm.

**Reproduction.** The test named above, which failed on `a56d281` (`expected [] to deeply equal [ 'clear' ]`).

---

## FINDING-61: a refused restore abandons the operation in flight and replaces half of the state

**Status: fixed** (2026-12-03, review round 2, D1). `restore()` in `packages/core/src/machine/wizard-machine.ts` builds what it puts in place before it touches anything (`prepareRestore()`: the checks of `assertRestorableState()`, the clone of the data, the statuses, the history, the visited list and the state object), and only then supersedes the work in flight and assigns the prepared values. A payload that is refused throws `WizardRestoreError` and changes nothing: the operation in flight keeps its session and its lock, no field is replaced, nothing is announced. Data that cannot be cloned is refused that way too, with the `DataCloneError` as `cause` (it used to propagate as itself, after the supersession). `WizardRestoreError` takes an optional `{ cause }`. In `packages/state/src/manager.ts` `runRestore()` no longer retires the loading references before it calls the machine and puts them back when the machine throws: it retires them from the restore's own state change (`restoreEpoch`, read by `handleStateChange()`, as `cancelEpoch` is for a cancel), which a refused restore never emits, and after the call for a manager that is not wired to `onStateChange`. A refused restore changes no loading flag and sends no notification. Tests: `packages/core/tests/restore-refusal.test.ts`, "a refused restore changes nothing (FINDING-61)" (uncloneable data while `goNext()` waits on its validator, then the navigation finishes; a malformed payload while it waits; during a pending `cancel()`; during the entry of the first step); `packages/state/tests/loading-ownership.test.ts`, "a refused restore changes nothing in the manager (FINDING-61)" (both payloads through `runRestore()` while a binding navigation waits: no loading or state notification, the move resolves `true`; an accepted restore still retires the references); `packages/state/tests/restore.test.ts` T3 now asserts that the loading channel is not notified (it asserted two notifications).

**Found in:** review round 2 (reviewer D, point D1) of the whole branch at `d6fb1a1`. Kind: defect. Severity: High (a wizard that reports a history ending on a step it is not on, and a navigation abandoned by a call that did nothing).

**What I did.** `goNext()` waiting on the validator of `a`; `restore()` of a snapshot on `b` with a function in `data`.

**What happened.** `restore()` threw `DataCloneError`; the machine reported step `a`, history `["a", "b"]`, `isBusy === false`, and the navigation resolved `"superseded"`. The supersession and the assignment of the history came before the clone. The state manager assumed that a throwing restore had left the operation intact and put its loading references back.

**What I expected.** A refused restore changes nothing; the navigation goes on.

**Reproduction.** The tests named above; the four core tests and the two refusal tests of the state failed on `d6fb1a1` (`DataCloneError` instead of `WizardRestoreError`, a changed `history`, `isBusy` false, loading notifications).

---

## FINDING-62: a payload with fields of the wrong type passes the checks of `restore()`

**Status: fixed** (2026-12-03, review round 2, D2). `assertRestorableState()` checks the type of every field of the payload, before any change (FINDING-61): `currentStepId` a string naming a step; `data` a plain object (realm-safe: `Object.prototype.toString`, so a payload parsed in an iframe passes); `isValid` and `isCompleted` booleans; `validationErrors` absent, `null` (taken for "no errors", as a missing field is, so that a hand-written `null` does not get a stored draft cleared) or a record of strings; `history` and `visitedSteps` arrays of strings naming steps; `stepStatuses` a plain object of known statuses of known steps. Untrusted values in a message are described with `describeValue()`, which cannot throw (a `version` of `Object.create(null)` used to make the check throw a `TypeError`). The persistence plugin needs no change: `restore()` throws `WizardRestoreError`, which `isCorrupt()` recognises, so such a stored record is cleared (decision 14). That is what we want: a record whose state has the wrong types will never restore, like bytes that are not JSON, and keeping it would fail every page load; it is also what the plugin already did for a payload `restore()` refused for an unknown step. Tests: `packages/core/tests/restore-refusal.test.ts`, "restore() checks the types of the envelope (FINDING-62)" (twelve malformed payloads, each refused with the state, `serialize()` and the notifications unchanged and the wizard still writable; unprintable values; `validationErrors: null`; a JSON round trip accepted; the persistence plugin clears a stored record whose `data` is `null` and reports `failed`).

**Found in:** review round 2 (reviewer D, point D2) at `d6fb1a1`. Kind: defect. Severity: High (reachable with JSON alone: a stored draft or a server answer puts the wizard in a state where the first write throws, and the record is kept, to fail again).

**What I did.** `restore()` of a snapshot with `data: null`, `isValid: "false"`, `isCompleted: "false"`; then `updateField("x", 2)`.

**What happened.** The restore was accepted, `serialize()` returned the fields as they were, and `updateField()` threw a `TypeError`. Behind the persistence plugin the record was restored, not cleared.

**What I expected.** `WizardRestoreError` before any change; the plugin treats the record as corrupt.

**Reproduction.** The tests named above; ten of them failed on `d6fb1a1` (`expected [Function] to throw an error`; `expected 'restored' to be 'failed'`).

---

## FINDING-63: an eager first step announces its entry after the user has left it

**Status: fixed** (2026-12-03, review round 2, D3). `initializeFirstStep()` in `packages/core/src/machine/wizard-machine.ts` runs under an identity (`initialEntry`). The commit of a move takes it away (and turns `isEntering` off: `enteringGen` is cleared there), and `rollBackMove()` gives both back, with the rest of the state of before the move. An entry whose identity is gone is over, as one a `restore()` dropped: its hook runs to its end, `onStepEnter` is not fired for it, a failure it ends with is not reported. This replaces the check after the hook that existed only for a lazy first step (`wasLazy && currentStepId !== initialStepId`), which also missed a return to the step before the hook settled. Documented in "When the wizard is ready" (both copies of `defining-wizards.md`), the migration guide ("`isEntering`") and the changeset. Two existing tests encoded the old behaviour, which this reverses: `packages/core/tests/lazy-steps.test.ts`, "a NON-lazy initial step keeps its behaviour: onStepEnter still fires …" (now "… its late onEnter announces nothing either (FINDING-63)"), and `packages/core/tests/entry-readiness.test.ts`, "is a flag, not a lock …" (the late `enter:intro` is gone). Tests: `packages/core/tests/initial-entry-left.test.ts` (eager: left, a late failure, leave and return; a move taken back leaves the entry pending; lazy: leave and return while the first load is pending and while `onEnter` is pending).

**Found in:** review round 2 (reviewer D, point D3) at `d6fb1a1`. Kind: defect. Severity: Medium (the order of `onStepEnter` says the wizard is on the first step when it is not; a step tracker built on it goes wrong).

**What I did.** `a.onEnter` pending; `goNext()` to `b` succeeded; then `a.onEnter` settled.

**What happened.** `onStepEnter` fired `["b", "a"]` while the current step was `b`. For a lazy first step a leave and return while `onEnter` was pending announced `a` twice.

**What I expected.** The entry the user left announces nothing; a return is an entry of its own.

**Reproduction.** The tests named above; four of them failed on `d6fb1a1` (`expected [ 'b', 'a' ] to deeply equal [ 'b' ]`; a lazy return announced `a` twice); the lazy test with the first load pending and the taken-back move passed before (neighbours).

---

## FINDING-64: an explicit status of the current step does not survive a restore

**Status: fixed** (2026-12-03, review round 2, D4, by the decision "the round trip is the contract"). `normalizeRestoredStepStatuses()` keeps every status the payload holds, the current step's included; only a step the payload has no status for gets the one a fresh wizard on that step would give it (`"active"` for the current step). The "FIX 4" rule, which turned a `"skipped"` or `"pristine"` of the current step into `"active"`, is gone: `serialize()` writes whatever the wizard holds, so a status in a payload is either one the wizard held (and must come back) or one a hand-written payload chose. Tests: `packages/core/tests/restore-refusal.test.ts`, "an explicit status of the current step survives a round trip (FINDING-64)" (all six statuses, through JSON; a payload without one gets `"active"`).

**Found in:** review round 2 (reviewer D, point D4) at `d6fb1a1`. Kind: defect. Severity: Medium (the round trip the migration guide and the changeset promise did not hold).

**What I did.** `setStepStatus("b", "skipped")` on the current step `b`, `serialize()`, `restore()` into a fresh wizard.

**What happened.** The status came back `"active"`.

**Reproduction.** The tests named above; the `"skipped"` and `"pristine"` cases failed on `d6fb1a1` (`expected 'active' to be 'skipped'`).

---

## FINDING-65: a pending save writes data entered after a completed state was restored

**Status: fixed** (2026-12-03, review round 2, C1). `onRestore` of `createPersistencePlugin()` (`packages/core/src/plugins/persistence.ts`): when the restored state is completed and `clearOnComplete` is on, the session goes inert as before (FINDING-57), and in addition the debounce is cancelled, the held-back save dropped (`hold(session, null)`, which releases its place on the record) and the record cleared at once, as `onComplete` does. A save that was scheduled before the restore used to run later and serialize the live, completed wizard with whatever had been typed since. With `clearOnComplete: false` nothing changes. Tests: `packages/core/tests/persistence-review.test.ts`, "a pending save across a restore of a completed state (FINDING-65)" (sync and async adapters; a stored draft cleared by the restore; `clearOnComplete: false` saves the restored state).

**Found in:** review round 2 (reviewer C, point C1) of `d6fb1a1`. Kind: defect. Severity: High (a completed wizard, with data typed after the restore, stored as a draft; a reload resumes a finished wizard).

**What I did.** Default `clearOnComplete` and debounce: `updateField("n", 1)`, `restore()` of a completed snapshot, `updateField("n", 2)`, `flush()`.

**What happened.** The adapter received `{ isCompleted: true, data: { n: 2 } }`. `onRestore` set `inert`, which blocks new saves, but the queued save serializes the machine when it runs. The existing test flushed before restoring and missed it.

**Reproduction.** The tests named above; the three with `clearOnComplete` failed on `d6fb1a1` (`expected [ 'save b' ] to deeply equal []`).

---

## FINDING-66: a persistence plugin attached to a completed wizard saves it

**Status: fixed** (2026-12-03, review round 2, C2). `onInit` of `createPersistencePlugin()` starts the session inert when the wizard it is attached to is completed and `clearOnComplete` is on (`view.snapshot.isCompleted`). That covers `use()` after the completion and a plugin initialised after an earlier plugin restored a completed state (it is not told of that restore, FINDING-58). The plugin's own load still runs: a stored unfinished draft that it restores onto the completed wizard is saved again (`onRestore` reaches the plugin, whose life has begun). Tests: `packages/core/tests/persistence-review.test.ts`, "persistence attached to a completed wizard (FINDING-66)" (`use()` after completion; after another plugin restored a completed state; a stored draft restored onto a completed wizard is saved again; `clearOnComplete: false` saves).

**Found in:** review round 2 (reviewer C, point C2) of `d6fb1a1`. Kind: defect. Severity: Medium (a finished wizard saved as a draft, resumed on the next load).

**What I did.** Completed a wizard, then `machine.use(plugin)` with an empty adapter and default `clearOnComplete`, then an edit.

**What happened.** The adapter received a completed snapshot: a new session began with `inert = false`.

**Reproduction.** The tests named above; the first two failed on `d6fb1a1` (`expected [ 'save b' ] to deeply equal []`).

---

## FINDING-67: an `onStateChange` that ended the session reports its error to the new one

**Status: fixed** (2026-12-03, review round 2, C3). `notifyStateChange()` takes the generation before it calls the listener and reports a throw only while it is unchanged, as `emitDataChange()` and the `onValidation` call did already: a listener that reset, restored, cancelled or destroyed the wizard and then threw is obeyed, and its error belongs to the session that is over. The audit of every other observer call: the `callObserver()` sites (`onStepEnter` three times, `onStepLeave`, `onSubmit`, `onComplete`, `onReset`) all look at the session before they report; `onDataChange` and the field watchers, `onValidation` and the plugin dispatches (`isSuperseded`) did too; `handleError()` stops before the plugins when `onError` ended the session. One more place reported across a session: the failure of `cancel()`'s handlers is reported after the cancel's own reset, and a listener of that reset can begin another session; it is now reported only into the session the cancel's reset began (a failing `definition.onCancel` still rejects the call). Tests: `packages/core/tests/event-observers.test.ts`, "an onStateChange that ended the session and then threw (FINDING-67)" (reset, restore, destroy from the listener; a listener that throws without ending the session is still reported; the cancel case).

**Found in:** review round 2 (reviewer C, point C3) of `d6fb1a1`. Kind: defect. Severity: Medium (a banner of the new session shows the error of the old one), contrary to the `WizardEvents` contract.

**What I did.** An `onStateChange` that called `reset()` and then threw.

**What happened.** The new session's `onError` received the error.

**Reproduction.** The tests named above; three failed on `d6fb1a1` (`expected "vi.fn()" to not be called at all`).

---

## FINDING-68: a thrown value that cannot be printed makes the report throw

**Status: fixed** (2026-12-03, review round 2, C4). `toError()` in `packages/core/src/errors.ts` (internal) makes an `Error` of a thrown value: an `Error` as it is, anything else `new Error(String(value))`, and a value whose conversion throws (`Object.create(null)`, a `toString` that throws) an `Error` with the fixed message "A value that is not an Error was thrown" and the value as `cause`. It never throws. The audit of every place that stringified an unknown thrown value: `handleError()` of the machine (every report, the plugin host's included, goes through it), the `_error` of `validateAll()`, the message of `WizardStepLoadError`, the persistence plugin's `toError` (`onRestoreError`, `onSaveError`, `ready`), the messages of `restore()`'s checks (`describeValue()`, FINDING-62), the state manager's `reportError()`, and the `reportError` of every binding (React's `useWizard` and `WizardProvider`, Vue, Svelte stores and runes, Solid), which now use `toError()`, exported by `@wizardkit/state`. The logging plugin reads `error.message` of an `Error` the machine made, and the analytics plugin stringifies nothing. Solid itself turns a value thrown by an effect into an `Error` before the binding sees it (a pin, not a reproduction). Tests: `packages/core/tests/error-normalisation.test.ts` (`onReset`, a rejecting `onEnter`, a lazy load, `validateAll()`, the persistence plugin's load and save, a throwing `toString`, a printable value keeps its message); `packages/state/tests/navigation-routing.test.ts` ("a rejection that cannot be printed"); `packages/solid/tests/errors.test.tsx` (E3b, a pin).

**Found in:** review round 2 (reviewer C, point C4) of `d6fb1a1`. Kind: defect. Severity: Low (only code that throws such values; then `reset()` throws a `TypeError` before `onError` is called, the persistence plugin's `onInit` throws, and the state manager leaves an unhandled rejection).

**What I did.** An `onReset` that threw `Object.create(null)`.

**What happened.** `reset()` threw `TypeError: Cannot convert object to primitive value` from `String(error)` in `handleError()`.

**Reproduction.** The tests named above; six core tests and the state test failed on `d6fb1a1`.

---

## FINDING-69: the docs promise one `onStateChange` for a restore onto a lazy step that is not loaded

**Status: fixed** (2026-12-03, review round 2, D5; behaviour kept, docs corrected). A restore emits one state change of its own; when the restored step is a lazy step that has not been loaded, its load follows and is announced like any other: `isLoadingStep` on, then off, two more state changes. The JSDoc of `restore()`, the API reference (both copies), the migration guide ("`restore()` puts the validation state back …"), the Solid guide (both copies) and `.changeset/restore-and-persistence.md` say so now. Test (the pin of the corrected statement): `packages/core/tests/restore-refusal.test.ts`, "the notifications of a restore (D5)" (`isLoadingStep` false, true, false; exactly one for a step that needs no load).

**Found in:** review round 2 (reviewer D, point D5) at `d6fb1a1`. Kind: docs. Severity: Medium (a test or a UI that waits for "the" state change of a restore sees the step before its implementation).

**What I did.** `restore()` of a snapshot on a lazy step that had not been loaded.

**What happened.** Three notifications (`isLoadingStep` false, true, false), where the guide, the API reference and the changeset said "exactly one".

**Reproduction.** The test named above (it passed on `d6fb1a1`: the behaviour is kept).

---

## FINDING-70: a move that is taken back loses an entry of the first step that settled meanwhile

**Status: fixed** (2026-12-04, review round 3, E1). Decision taken with the fix: the entry is finished at the rollback, as if it had settled in place. `initializeFirstStep()` in `packages/core/src/machine/wizard-machine.ts` no longer gives up when it finds its identity (`initialEntry`) taken away by a move that can still be taken back: at each of its waits (after the load of a lazy first step, after the hook, after the guard refresh) it calls `entryGivenBack()`, which waits for that move to be decided (a waiter on the `ProvisionalMove`, released by `endProvisionalMove()`, by `dropProvisionalMove()` in `reset()` / `restore()`, and by `destroy()`) and answers whether the entry is back. When the move is taken back, `rollBackMove()` restores the identity and `enteringGen` as before, and the entry goes on from where it was: `onStepEnter` of the first step (or, for an `onEnter` that failed, a state change with `isEntering: false` and the report, phase `"lifecycle"`), the guard refresh, the state change that ends the entry. A lazy first step whose load settled during the move is prepared again (a load that succeeded is there at once; one that failed is tried again) and entered. When the move is kept, or a reset, a restore or a destroy ends the session meanwhile, the entry is over as before (FINDING-63). The parts of a composed `onEnter` keep running while the move is undecided (reversed in review round 4: FINDING-77; `entryGivenBack()` itself was replaced by one gate after every wait, FINDING-76). The order after a rollback: the state change of the rollback (on the first step, `isEntering: true`), then the end of the entry; the move's own error is reported by the rejected call, and its place relative to the end of the entry is not specified. Documented in "When the wizard is ready" (both copies of `defining-wizards.md`, "A move that is taken back gives the entry back"), the migration guide ("`isEntering`") and the changeset. Tests: `packages/core/tests/initial-entry-rollback.test.ts`, first `describe` (eager: settled, failed, the move kept, a reset, a restore and a destroy while the move is pending, `goTo`; with a function guard; lazy: the first load settles, the first load fails, `onEnter` settles while the move is pending).

**Found in:** review round 3 (reviewer E, point E1) of `4b5352f`. Kind: defect. Severity: High (the state says the first step is still being entered, for good; `onStepEnter` of a step the wizard is on never comes).

**What I did.** The first step's `onEnter` pending; `goNext()` to `b`, whose `onEnter` was pending too; the first step's hook settled; then `b.onEnter` rejected.

**What happened.** The wizard was back on the first step with `isEntering === true`, and `onStepEnter` was never fired for it. `rollBackMove()` restored the entry's identity and its flag after the only continuation that could finish the entry had found the identity gone and returned. The existing test (`initial-entry-left.test.ts`, "a move taken back … leaves the entry pending") rejected `b` before the first step's hook settled, the order that works.

**What I expected.** A decision: the entry is either finished at the rollback or dropped with the move; either way `isEntering` must end.

**Reproduction.** The tests named above; eleven of the fifteen failed on `4b5352f` (`expected true to be false` for `isEntering`; a lazy first step never entered: `expected [ 'onEnter:b' ] to deeply equal [ 'onEnter:b', 'onEnter:a' ]`), the four neighbours (the move kept, reset, restore, destroy) passed before.

---

## FINDING-71: the guard refresh of an entry the user left announces a state change on the next step

**Status: fixed** (2026-12-04, review round 3, E2). The guard refresh of `initializeFirstStep()` runs under the entry's identity: `refreshGuardStatuses()` is given `abandoned` (the session is over, or a move took the entry away) instead of the generation alone, and the entry checks it again after the refresh, before it ends the entry, notifies and reports a guard failure. An entry the user left therefore throws its answers away, emits no state change on the step the wizard moved to and reports no failure of its guards; when the move that took it away is still undecided it waits (FINDING-70) and asks the guards again if the move is taken back. The FINDING-41 loop (answers about data that has been written since are thrown away and the guards asked again) is untouched. Documented in "Leaving the first step ends its entry" (both copies of `defining-wizards.md`) and the migration guide. Tests: `packages/core/tests/initial-entry-rollback.test.ts`, second `describe` (the late answer, a late failure, the answer during the entry of the target, and that move taken back).

**Found in:** review round 3 (reviewer E, point E2) of `4b5352f`. Kind: defect. Severity: Medium (one more state change for a step the entry has nothing to do with; a guard failure of the left entry would be reported against it).

**What I did.** An async `enabled` guard; its first answer (the refresh of the first step's entry) held; `goNext()` to `b` (the move's own refresh answered at once); then the held answer.

**What happened.** The step ids of `onStateChange` were `["a", "b", "b"]`: the refresh was superseded (its answers dropped), but the entry only compared the generation afterwards and went on to its state change. With a target whose `onEnter` was pending, the state change came on `b` before the move was decided.

**Reproduction.** The tests named above; all four failed on `4b5352f` (`expected [ 'a', 'b', 'b' ] to deeply equal [ 'a', 'b' ]`).

---

## FINDING-72: `restore()` takes an instance of a class for plain data and drops its prototype

**Status: kept as documented behaviour** (2026-12-04, decision 25). The refusal described next was taken out again: `restore()` installs a structured clone of `data`, an instance of a class comes back as a plain object with its own fields, and the docs say so.

**As fixed in review round 3** (2026-12-04, E3). `assertRestorableState()` in `packages/core/src/machine/wizard-machine.ts` checks `data` with `isPlainObject()`: a record whose prototype is `null`, or an object that ends its own prototype chain and has a function named `Object` as its own `constructor` (the `Object.prototype` of any realm). An instance of a class, or of an object made with `Object.create(proto)`, is refused with `WizardRestoreError` ("Serialized `data` must be a plain object") before anything changes. `isRecord()`, used for the envelope, `validationErrors` and `stepStatuses`, never throws now: a value that cannot be looked at (a revoked proxy, on which `Array.isArray` throws) is no record, so it is refused with `WizardRestoreError` instead of a `TypeError`. The envelope, `validationErrors` and `stepStatuses` keep the record check (their fields are read and copied, a prototype loses nothing there). Documented in the JSDoc of `restore()`, the API reference (both copies), the migration guide and the changeset. Tests: `packages/core/tests/restore-refusal.test.ts`, "restore() takes plain data only (FINDING-72)" (a class instance, an inherited prototype, a revoked proxy as `data` and as the payload; accepted: a payload of another realm through Node's `vm`, `Object.create(null)`).

**Found in:** review round 3 (reviewer E, point E3) of `4b5352f`. Kind: defect. Severity: Low (a payload built in code, not one parsed from JSON).

**What I did.** `restore({ ...valid, data: new Draft() })`, `Draft` a class with a field and a getter.

**What happened.** The restore was accepted and the data installed as `{ name: "restored" }`: `Object.prototype.toString` says `[object Object]` for an instance of a class, and `structuredClone` copies own fields only.

**Reproduction.** The tests named above; the three refusals failed on `4b5352f` (`expected function to throw an error, but it didn't`; the revoked proxy threw a `TypeError`).

---

## FINDING-73: a revoked proxy as a thrown value makes the report throw

**Status: fixed** (2026-12-04, review round 3, E4). `toError()` in `packages/core/src/errors.ts` and in `packages/state/src/errors.ts` makes its `instanceof Error` check inside the guarded block: `instanceof` reads the prototype of a proxy, which throws for a revoked one. The audit of the other places that inspect a thrown value with `instanceof` in core: `isInstanceOf()` (new, internal, in `errors.ts`) answers `false` where the check throws, and is used by `isReportedLoadError()`, the wrapping of a load's rejection in `WizardStepLoadError`, the "report unless it is a `WizardValidationError`" of `runOperation()`, and the persistence plugin's `isCorrupt()` (which also reads `name` under a guard: such a failure says nothing about the record, and the draft is kept). The message of `WizardStepLoadError` comes from `toError()` alone. In `@wizardkit/state` `isNavigationRefusal()` answers `false` for such a value. Documented in the error rule of the API reference (both copies), the `@wizardkit/state` README and the migration guide. Tests: `packages/core/tests/error-normalisation.test.ts`, "a revoked proxy is thrown (FINDING-73)" (`onReset`, a rejecting `onEnter`, a lazy load, a validator through `validate()` and `validateAll()`, a rejecting `onSubmit`, the persistence plugin's load); `packages/state/tests/navigation-routing.test.ts` (a navigation computation that rejects with it; `toError()` and `isNavigationRefusal()`).

**Found in:** review round 3 (reviewer E, point E4) of `4b5352f`, executed in state and traced in core. Kind: defect. Severity: Low (only code that throws such values).

**What I did.** An `onReset` that threw a revoked proxy.

**What happened.** `reset()` threw `TypeError: Cannot perform 'getPrototypeOf' on a proxy that has been revoked` from `toError()`; `validate()` rejected with it; a lazy load error got the `TypeError`'s message; the persistence plugin's `ready` never settled.

**Reproduction.** The tests named above; all eight failed on `4b5352f`. A note for tests: a promise resolved with a revoked proxy reads its `then` and rejects with a `TypeError`, and `expect(...).rejects.toBe()` cannot look into one; the tests compare by identity inside a wrapper object.

---

## FINDING-74: destroying a wizard while it is busy leaves its loading flag on

**Status: fixed** (2026-12-04, review round 3, F1). `WizardStateManager.destroy()` in `packages/state/src/manager.ts` retires every loading reference (`discardLoadingRefs()`, and the pending cancel's and restore's epochs), makes the loading cache all-idle (`isLoadingStep` and `isEntering` included: a destroyed machine loads and enters nothing), and, when a flag was on, calls the subscribers of `"loading"` and `"all"` once, before they are dropped. The machine is destroyed first (its synchronous part: the operations are superseded and every plugin's `destroy()` has been called), so a subscriber that acts on that last notification finds its actions inert; a throwing subscriber is reported, not thrown. The operations that were in flight end in an older epoch and release nothing, and `setLoadingState()` does nothing on a destroyed manager, so no flag comes back. A second `destroy()` only awaits the machine's. In `packages/vue/src/use-wizard.ts` the scope disposal destroys the manager before it unsubscribes the navigation and loading mirrors, so the refs the composable handed out get the last snapshot. Svelte (both APIs) and Solid needed no change of their own: their subscriptions are released by the manager. React renders nothing after an unmount, so nothing in it can show the flag (not observable; no React test). Documented in the JSDoc of `destroy()`, "Reset, cancel and destroy while the wizard is working" (both copies of `defining-wizards.md`), the `@wizardkit/state` README, the migration guide ("Loading flags follow the session that owns them") and the changeset. Tests: `packages/state/tests/destroy-loading.test.ts` (a navigation, a validation, a submit, a cancel, the entry of the first step and a lazy load in flight; a subscriber that starts actions from the last notification; an idle wizard announces nothing), `tests/destroy-loading.test.ts` in Vue (a `watchEffect` outside the component and the refs), Svelte (a subscriber of `loading` and of the aggregate store, and a new subscription afterwards; the runes getters) and Solid (a computation outside the owner, and the getters), for the five operations each. One existing test changed: `packages/state/tests/session-boundaries.test.ts`, "destroy() from onStepLeave during goNext() …" allowed one notification after the trigger, now two (`isNavigating` on, and the all-idle snapshot of the destroy), and asserts that `isNavigating` is off.

**Found in:** review round 3 (reviewer F, point F1) of the bindings at `4b5352f`. Kind: defect. Severity: Medium (a spinner that never ends in whatever outlives the component).

**What I did.** Held a navigation, a validation, a submit, the first step's entry or a cancel; disposed the wizard (Vue: unmounted the component; Svelte: unmounted; Solid: disposed the root); released the operation; read the flag.

**What happened.** The flag stayed `true` (a later navigation correctly resolved `false`). `WizardStateManager.destroy()` marked the manager destroyed and cleared its subscribers before any terminal loading snapshot, and `setLoadingState()` ignores a destroyed manager; Vue unsubscribed its loading mirror before calling `destroy()`.

**Reproduction.** The tests named above; all of them failed on `4b5352f` (state: `expected [] to deeply equal [ { isValidating: false, … } ]`; Vue, Svelte, Solid: `expected true to be false`), except the idle wizard, which passed before.

---

## FINDING-75: under React StrictMode the analytics plugin reports the probe as a wizard of its own

**Status: kept, docs clarified** (2026-12-04, review round 3, F2, by the decision "documented behaviour; docs only"). React mounts, unmounts and mounts again only in a development build inside `<StrictMode>`; the probe is a wizard of its own, and the plugin follows the wizard it is attached to (FINDING-29). `plugins.md` (both copies) now says so in a bullet of its own: production builds see one `onInit`, one step view and no drop-off for one visible mount; in development the probe is recognisable (a drop-off on the first step after practically 0 ms, followed in the same task by `onInit` and the step view of the first step again), and a development dashboard can ignore a drop-off of 0 ms or report drop-offs from production builds only. No code change. Pin: `packages/react/tests/plugins.test.tsx`, "the analytics plugin under React StrictMode (FINDING-75)" (two `onInit`s, step views `["step1", "step1"]`, one drop-off `["step1", 0]`, a second at the real unmount).

**Found in:** review round 3 (reviewer F, point F2) of the bindings at `4b5352f`. Kind: docs. Severity: Low (development only).

**What I did.** One `useWizard` with the analytics plugin under `<StrictMode>`.

**What happened.** Two `onInit`s, two step views and one drop-off for one visible mount, as `plugins.md` documented ("a drop-off after 0 ms on the first step"), without saying that it happens in development only or how to tell the probe.

**Reproduction.** The test named above (it passed on `4b5352f`: the behaviour is kept).

---

## FINDING-76: an entry given back resumes after a listener of the rollback has replaced the state

**Status: fixed** (2026-12-04, review round 4, G1). The entry of the first step is a generator (`firstStepEntry()` in `packages/core/src/machine/wizard-machine.ts`) driven by `initializeFirstStep()`, which is its only continuation: after every wait (the load, each part of `onEnter`, the guard refresh) the driver passes one gate (`entryTurn()`) and resumes the generator in the same synchronous run, so the check of the session, the wizard, the entry's identity and the provisional move is never older than the user code or the announcement that follows it. Before, `entryGivenBack()` decided whether the entry was back when the move's waiter was released, and its caller resumed one microtask later: a restore queued by a listener of the rollback's state change ran in between. Now the entry finishes on the step it was given back to before the queued restore runs, or (when the restore came first) ends without a word. This replaces `entryGivenBack()` and `entryMayComeBack()`; see "Review round 4" in "Fixes" for what else the restructuring removed. Documented in "A move that is taken back gives the entry back" (both copies of `defining-wizards.md`) and the changeset. Tests: `packages/core/tests/initial-entry-rollback.test.ts`, "the entry goes on only while it is the entry of the state the wizard is in" (eager and lazy, a restore queued by a listener of the rollback; the neighbour with a guard refresh).

**Found in:** review round 4 (reviewer G, point G1) of `103cb74`. Kind: defect. Severity: High (the reviewer's; `onStepEnter` of the first step on the restored step tells a step tracker the wizard is somewhere it is not).

**What I did.** The first step's `onEnter` settled while a move to `b` was entering `b`; `b`'s `onEnter` rejected; a listener of the rollback's state change queued `restore()` of a snapshot on `b` in a microtask.

**What happened.** `onStepEnter("a")` fired while the current step was `b`. For a lazy first step whose load settled during the move, its `onEnter` started on `b`.

**What I expected.** The entry announces on the step it was given back to, or not at all.

**Reproduction.** The tests named above; both failed on `103cb74` (`expected [ 'a@b' ] to deeply equal []`), the guard neighbour passed before.

---

## FINDING-77: the loaded part of a lazy first step's `onEnter` runs on the step the move went to

**Status: fixed** (2026-12-04, review round 4, G2). The entry runs the parts of a composed `onEnter` (skeleton, then loaded implementation) itself, one wait each (`getComposedHookParts()`); the gate between them waits for a move that took the entry away to be decided, and the next part runs only when the entry is the wizard's again (the move was taken back). A move that is kept, or a session that ends, stops the entry before the next part. Round 3 had let the parts run on while the move was undecided (`runLifecycleHook()` with `abandoned() && !entryMayComeBack()`); that is reversed. Both parts are still handed the same data. Documented in "A move that is taken back gives the entry back" (both copies of `defining-wizards.md`), the migration guide ("`isEntering`") and the changeset. Tests: `packages/core/tests/initial-entry-rollback.test.ts` (the move kept: the loaded part never runs; taken back: it runs on `a`, then `onStepEnter("a")`; a reset while it waits: only the new session's entry runs it).

**Found in:** review round 4 (reviewer G, point G2) of `103cb74`. Kind: defect. Severity: Medium (user code of the first step runs while the wizard is on another step, and also when the user stays there).

**What I did.** A lazy first step `a` with a skeleton `onEnter` and a loaded `onEnter`; `goNext()` to `b` (its `onEnter` pending) while the skeleton's part was pending; released it.

**What happened.** The loaded part started while the wizard was on `b`, and ran also when `b` was entered and the move kept.

**Reproduction.** The tests named above; the first two failed on `103cb74` (`expected [ 'loaded@b' ] to deeply equal []`), the reset neighbour passed before.

---

## FINDING-78: a pending cancel keeps an entry of the first step waiting for a move of the session it ended

**Status: fixed** (2026-12-04, review round 4, G3). `supersedeOperations()`, which every `reset()`, `cancel()`, `restore()` and `destroy()` calls, releases the entry waiting on the provisional move (`releaseEntryWaiters()`); the gate then finds the session over and the entry ends (its generator is returned). The provisional record itself stays until the state is replaced, because `serialize()` reports it. Before, only the move's own end, a reset, a restore or a destroy released it; a superseded move skips its end, so under a cancel whose handler was pending the waiting entry, and what it held, stayed attached to the wizard. With this, the explicit release in `destroy()` and `dropProvisionalMove()` are gone. Tests: `packages/core/tests/initial-entry-rollback.test.ts`, "a cancel that is still pending lets go of an entry that waits for the move" (the failure the entry held is collected: `WeakRef` and Node's `gc()` through `v8.setFlagsFromString` and `vm`), and the neighbour "a restore while a cancel is pending …".

**Found in:** review round 4 (reviewer G, point G3) of `103cb74`, traced. Kind: defect. Severity: Low (memory held until the next reset, restore or destroy; nothing is announced).

**What I did.** The first step's `onEnter` rejected while a move to `b` was entering `b`; `cancel()` with a handler that never settles; `b` entered.

**What happened.** The entry stayed attached to the move's waiters, holding its failure, until a later reset, restore or destroy.

**Reproduction.** The test named above; it failed on `103cb74` (`expected Error: a failed to enter to be undefined`), and on the fixed code without the release in `supersedeOperations()`.

**Test replaced in review round 5 (H5).** The test above waited for garbage collection: five explicit `gc()` calls (through `v8.setFlagsFromString("--expose-gc")` and `vm`), then a `WeakRef` that had to be empty. Collection is not deterministic, and the test could fail with the entry released. The release has no other effect a user can see (the gate of the released entry finds the session over and ends it without a word, exactly as an entry that is never released stays silent), so the replacement still looks at what the entry holds, but deterministically: "the failure the waiting entry held is no longer reachable (FINDING-78)" in `packages/core/tests/initial-entry-rollback.test.ts` rejects the entry with an instance of an error class of the test's own and counts the live instances with `v8.queryObjects(EntryFailure, { format: "count" })` (Node 22 and later; it collects garbage itself, synchronously, and is meant for leak regression tests): 1 while the move is undecided, 0 after the cancel. It fails without the release in `supersedeOperations()` (`expected 1 to be +0`), and passed every run of the suite.

---

## FINDING-79: `restore()` takes a prototype that only names `Object` as its constructor

**Status: kept as documented behaviour** (2026-12-04, decision 25). The payload's prototype is no longer looked at: the own fields are installed and inherited ones are not copied, which the docs say. `isPlainObject()` is gone.

**As fixed in review round 4** (2026-12-04, G4). `isPlainObject()` of `assertRestorableState()` accepts a prototype other than `null` and this realm's `Object.prototype` only when it ends its chain, its own `constructor` (a data property) is a function whose own `prototype` is that prototype, and `Function.prototype.toString` of that function is the native source of `Object` (`function Object() { [native code] }`, which no function written in JavaScript produces). Everything is read under a guard. A payload of another realm still passes. Documented in the JSDoc of `restore()`, the API reference (both copies), the migration guide and the changeset. Tests: `packages/core/tests/restore-refusal.test.ts`, "restore() tells plain data by its prototype alone" (this realm, another realm through `vm`, a function named `Object` that is not the intrinsic one; refused before any change).

**Found in:** review round 4 (reviewer G, point G4) of `103cb74`. Kind: defect. Severity: Low (a payload built in code).

**What I did.** `data` made with `Object.create(proto)`, `proto = Object.create(null)` with own `constructor: Object` and `inherited: 3`.

**What happened.** Accepted; `inherited` was lost: the check looked at the name of the constructor only.

**Reproduction.** The tests named above; the three refusals failed on `103cb74` (`expected function to throw an error, but it didn't`).

---

## FINDING-80: `restore()` refuses plain data with a `Symbol.toStringTag`

**Status: fixed** (2026-12-04, review round 4, G5). `data` is told by its prototype alone (FINDING-79); `Object.prototype.toString`, which a `Symbol.toStringTag` of the object's own changes, is no longer asked for it. The envelope, `validationErrors` and `stepStatuses` keep the record check (their fields are read and copied). Documented with FINDING-79. Tests: `packages/core/tests/restore-refusal.test.ts` (a tagged object of this realm and of another; an array, a revoked proxy, a string, `null` and a `Map` are still refused).

**Found in:** review round 4 (reviewer G, point G5) of `103cb74`. Kind: defect. Severity: Low.

**What I did.** `restore({ ...valid, data: { x: 2, [Symbol.toStringTag]: "Data" } })`.

**What happened.** `WizardRestoreError` ("must be a plain object").

**Reproduction.** The tests named above; both acceptances failed on `103cb74`.

---

## FINDING-81: an `Error` whose `message` cannot be read replaces the load error

**Status: fixed** (2026-12-04, review round 4, G6). `messageOf()` (internal, `packages/core/src/errors.ts`) gives the message of a thrown value as `toError(value).message` without letting it throw: a getter that throws gives `"An error whose message cannot be read was thrown"`, a message that is not a string is described. The audit of every place that reads `message`, `name` or `stack` of a thrown value in the library: the message of `WizardStepLoadError` (the original stays its `cause`), the `_error` of `validateAll()`, the two warnings of the persistence plugin and the `onError` of the logging plugin use it; the persistence plugin's `isCorrupt()` already read `name` under a guard; nothing reads `stack`; `@wizardkit/state` and the bindings read no message (they pass `toError()` results on). Documented in the error rule of the API reference (both copies), the migration guide and the changeset. Tests: `packages/core/tests/error-normalisation.test.ts`, "an Error whose message cannot be read" (`preloadStep()`, a navigation, `validateAll()`, the logging plugin, the persistence plugin's load and save).

**Found in:** review round 4 (reviewer G, point G6) of `103cb74`. Kind: defect. Severity: Low (only code that throws such errors).

**What I did.** A lazy step whose `load()` rejected with an `Error` whose `message` getter throws; `preloadStep()`.

**What happened.** `preloadStep()` rejected with the getter's error; the `WizardStepLoadError` and its cause were lost. `validateAll()` rejected the same way, the persistence plugin's `ready` never settled without `onRestoreError`, and the logging plugin's `onError` threw.

**Reproduction.** The tests named above; all five failed on `103cb74`.

---

## FINDING-82: an `onEnter` of the first step that ends the session and then throws at once announces the entry it ended

**Status: fixed** (2026-12-04, review round 5, H1). The entry of the first step no longer calls the user code it waits for: each `yield` of its generator hands the driver (`driveEntry()` in `packages/core/src/machine/wizard-machine.ts`) a function that starts the wait, and the driver calls it under one `try`, so a value, a rejection and a synchronous throw all reach the entry through the gate (`entryTurn()`). The user code the entry calls itself (`onStepEnter`, the report of its failure, the state change that ends a failed entry) is followed by a bare `yield`, which passes the gate as well; `isEntering` ends in the generator's `finally` however the entry ends. Audit of the waits: the load of a lazy first step (`prepareSteps()`: its loader runs inside an async function, and the state change of `isLoadingStep` is followed by the gate of the load), each part of `onEnter` (the one that threw synchronously), the guard refresh (an async function: a guard that throws is returned as its failure). Tests: `packages/core/tests/initial-entry-rollback.test.ts`, "user code of the entry that fails synchronously passes the gate too" (a restore, a reset and a destroy from the `onEnter` of `reset()`'s entry; a synchronous failure on its own still ends the entry and is reported; the loaded `onEnter` of a lazy first step), and `packages/core/tests/lazy-steps.test.ts`, "a replayed onEnter that restores the wizard and throws at once" (the replay, which checked the session before it reported and passed before).

**Found in:** review round 5 (reviewer H, point H1) of `dbfb957`. Kind: defect. Severity: Medium (an `onStateChange` of a session that is over, with the new session's state; no report, the generation was checked before that).

**What I did.** During `reset()`, the first step's `onEnter` restored a valid snapshot on `b` and then threw synchronously.

**What happened.** `onStateChange` saw `a` (the reset), `b` (the restore) and `b` again: the failure was caught inside the generator, which turned `isEntering` off and notified before it looked at the session. The gate ran only after a wait the driver had made; a synchronous throw from `yield hook.call(...)` happens before anything is yielded. The same with a reset (one more state change of the new session's entry) and with the loaded `onEnter` of a lazy first step.

**What I expected.** The restore's state change and nothing of the entry it ended.

**Reproduction.** The tests named above; the restore, the reset and the lazy case failed on `dbfb957` (`expected [ 'a:true', 'b:false', 'b:false' ] to deeply equal [ 'a:true', 'b:false' ]`); the destroy and the replay passed before.

---

## FINDING-83: an operation that the replayed `onEnter` starts does not wait for it

**Status: reversed** (2026-12-04, review round 6, by the fix of FINDING-87). The fix described next made a replayed `onEnter` that awaits the `validate()` it starts wait for itself. `replayInitialEntry()` publishes a settled placeholder again while the call that enters the hook is on the stack, so what this entry reports is the behaviour again: a `validate()` the hook starts at once validates while the hook is pending, as it does during the entry made by the constructor. The test named below is replaced by the one of FINDING-87; its neighbour is kept under the name "a goNext() started inside the replayed onEnter leaves only once the replay has ended". What waits for a replay was decision 23: since the fix of FINDING-88 nothing but the operation that starts it, and the placeholder is gone.

**As fixed in review round 5** (2026-12-04, H2). `replayInitialEntry()` publishes the replay with a promise of its own that settles when the replay ends (in the `finally` of its generator), before `onEnter` is called; an operation started meanwhile, from inside the hook as well, finds the replay in flight (`inFlightInitialEntryReplay()`) and waits for it. The replay runs on the driver of the first step's entry (`driveEntry()`), with the same waits (`enterHookWaits()`: one per part of a composed hook) and the same announcement (`announceEntry()`), and a gate of its own: the session that started it, a live wizard, still on the initial step. That replaces `runInitialEntryReplay()` and its `runLifecycleHook()` call; the behaviour is the same, except that the report of a failed replayed `onEnter` now also needs the wizard to be on the initial step (it cannot have left: every operation that leaves the step waits for the replay). Documented in "Initial lazy step" (both copies of `defining-wizards.md`) and the changeset. Tests: `packages/core/tests/lazy-steps.test.ts`, "a validate() started inside the replayed onEnter waits for it" and the neighbour "a goNext() started inside the replayed onEnter waits for it" (which passed before: its leave waited for the replay, though its validation did not wait either).

**Found in:** review round 5 (reviewer H, point H2) of `dbfb957`. Kind: defect. Severity: Medium (the step's validator runs, and the result is written, while the step is still being entered).

**What I did.** A lazy first step whose first load failed; `validate()` loaded it and replayed the entry; the loaded `onEnter` started a second `validate()` synchronously and returned a pending promise.

**What happened.** The second `validate()` ran the validator and resolved while `onEnter` was still pending. `replayInitialEntry()` published an already resolved placeholder and assigned the real promise only after `runInitialEntryReplay()` returned, which was after it had called the hook.

**What I expected.** The second validation waits for the replayed entry, as the docs say of every operation that uses the step meanwhile.

**Reproduction.** The test named above; it failed on `dbfb957` (`expected "vi.fn()" to not be called at all, but actually been called 1 times`).

---

## FINDING-84: `restore()` can install a value other than the one it checked

**Status: fixed** (2026-12-04, review round 5, H3). `readRestorePayload()` (which replaces `assertRestorableState()` in `packages/core/src/machine/wizard-machine.ts`) reads every field of the envelope once, copies `history` and `visitedSteps` (`Array.from`) and the entries of `validationErrors` and `stepStatuses` (`Object.entries`) once, checks those values and copies, and returns them; `prepareRestore()` clones and installs exactly what was checked. Documented in the JSDoc of `restore()`, the restore contract of the API reference (both copies), the migration guide and the changeset. Tests: `packages/core/tests/restore-refusal.test.ts`, "restore() reads its payload once" (a `data` getter; every field and every entry of the lists and records behind proxies that answer honestly once and `42` afterwards: each is read once and the honest state is installed; a `currentStepId` getter).

**Found in:** review round 5 (reviewer H, point H3) of `dbfb957`. Kind: defect. Severity: Medium (a hand-built payload; the checks of FINDING-62 can be walked past).

**What I did.** `restore()` of a valid payload whose `data` getter returned `{}` twice and then `42`.

**What happened.** The payload passed and `42` was installed as the data: the checks read `data` twice and the clone a third time. `history`, `visitedSteps`, `validationErrors` and `stepStatuses` were also read more than once.

**What I expected.** What is checked is what is installed.

**Reproduction.** The tests named above; all three failed on `dbfb957`.

---

## FINDING-85: `restore()` takes a built-in object under a swapped prototype for plain data

**Status: fixed** (2026-12-04, review round 5, H4; the check of the copy is `isRecord()` since decision 25: a plain record of any realm, told by its tag). `prepareRestore()` checks the copy it installs as well: the cloned `data` must have this realm's `Object.prototype`. A structured clone keeps what a built-in object is whatever its prototype says (a `Map` without a prototype becomes a `Map`, a `Date` with `Object.prototype` a `Date`), so such data is refused with `WizardRestoreError` ("must be a plain object"), before any change; a plain record of another realm, or one without a prototype, is cloned into a plain object of this realm and passes as before. The check of the payload's own prototype (FINDING-79, FINDING-80) stays. Documented in the JSDoc of `restore()`, the API reference (both copies), the migration guide and the changeset. Tests: `packages/core/tests/restore-refusal.test.ts`, "restore() checks the copy it installs" (a `Map` without a prototype and with `Object.prototype`, a `Date`, a `Set`, an `Error`, a boxed string; a record of another realm and one without a prototype still pass).

**Found in:** review round 5 (reviewer H, point H4) of `dbfb957`. Kind: defect. Severity: Low (a payload built in code).

**What I did.** `restore({ ...valid, data: Object.setPrototypeOf(new Map(), null) })`, and the same with a `Date` whose prototype was set to `Object.prototype`.

**What happened.** Accepted; the state's `data` was a real `Map` / `Date`, and every write spread it into an empty object.

**What I expected.** `WizardRestoreError`, as for any data that is not a plain object.

**Reproduction.** The tests named above; the six refusals failed on `dbfb957` (`expected function to throw an error, but it didn't`).

---

## FINDING-86: `restore()` refuses every payload where `structuredClone` answers from another realm

**Status: fixed** (2026-12-04, review round 6; since decision 25 the check of the copy is `isRecord()`, which does not depend on the realm either, and `isPlainObject()` is gone). `prepareRestore()` in `packages/core/src/machine/wizard-machine.ts` checks the copy with `isPlainObject()`, the check it makes of the payload's own `data`: a plain object of any realm passes, and a built-in object (FINDING-85) is refused whichever realm made it. Tests: `packages/core/tests/restore-refusal.test.ts`, "restore() where structuredClone answers from another realm" (a payload of `serialize()` is accepted; the persistence plugin restores a stored draft and does not clear it; a copy that is a `Map` of the other realm is still refused). The round 5 test "still accepts a plain record of another realm and one without a prototype" no longer asserts that the copy has this realm's `Object.prototype`.

**Found in:** review round 6 of `2269020`, whose fix of FINDING-85 introduced it (`dbfb957` does not have it). Kind: defect. Severity: High (in such an environment no restore works, and the persistence plugin clears every stored draft as corrupt, by decision 14).

**What I did.** Ran the restore tests in Vitest's vm pool, from `packages/core`: `npx vitest run tests/restore-refusal.test.ts --pool=vmThreads`. There the code runs in a vm context and `structuredClone` is the function of the process, so every copy has the `Object.prototype` of the process realm. Checked on its own on Node 24.22: in a context made with `vm.createContext({ structuredClone })`, `Object.getPrototypeOf(structuredClone({ a: 1 })) === Object.prototype` is `false`. Jest's node environment hands its context the process's `structuredClone` in the same way; Jest is not installed here and was not run.

**What happened.** Every test of the file that restores a valid payload failed on `2269020`, 21 of 53 (the two new ones included), with `WizardRestoreError: Serialized \`data\` must be a plain object`. The persistence plugin called `onRestoreError` and `clear()` for a valid draft.

**What I expected.** The payload is accepted, as on `dbfb957`: the copy is a plain object, of another realm, as the initial data is there too.

**Reproduction.** The tests named above simulate the environment in the default pool with a cloner made in a vm context; the first two failed on `2269020`. In the vm pool the file passes now.

---

## FINDING-87: a replayed `onEnter` that awaits the `validate()` it starts never ends

**Status: fixed** (2026-12-04, review round 6), by reversing FINDING-83; the mechanism described here was removed the same day by the fix of FINDING-88, which keeps the behaviour (no operation but the one that starts the replay waits for it) and the test. `replayInitialEntry()` publishes the replay with a settled placeholder and puts the promise that settles when the replay ends in its place once the driver's first run has returned, which is after the call that enters the hook: an operation that the hook starts in that call does not wait for the replay, and every operation started later does. That is what `dbfb957` and `main` do. Documented in the JSDoc of `replayInitialEntry()`; the sentence about FINDING-83 is gone from `.changeset/entry-gate-and-plain-data.md`. Test: `packages/core/tests/lazy-steps.test.ts`, "a replayed onEnter that awaits a validate() it starts at once ends, and so does the operation that replayed it".

**Found in:** review round 6 of `2269020`, whose fix of FINDING-83 introduced it. Kind: defect. Severity: Medium (the wizard stays busy until a `reset()`; it takes a lazy first step whose first load failed and a hook that awaits a validation).

**What I did.** A lazy first step whose first load failed; `goNext()` loaded it and replayed the entry; the loaded hook was `onEnter: async () => { await machine.validate(); }`.

**What happened.** On `2269020` the hook never ended, `goNext()` never resolved and `isBusy` stayed `true`: the validation waited for the replay, and the replay for the hook. On `dbfb957` the hook ended and the wizard moved on.

**What I expected.** The hook ends, as it does in the entry made by the constructor, where `validate()` does not wait for `onEnter`.

**Reproduction.** The test named above; it failed on `2269020` (`expected false to be true` for the end of the hook).

---

## FINDING-88: a replayed `onEnter` that awaits an operation which waits for the replay hangs

**Status: fixed** (2026-12-04, decision 23, (a)). Only the operation that starts the replay waits for it (`loadPreparedSteps()` awaits the promise of `replayInitialEntry()`); an operation that finds the replay running goes on next to it, as next to the `onEnter` of an entry made by the constructor. The replay runs under the identity of the first step's entry through its gate (`entryTurn()`): a move that leaves the step ends it (no `onStepEnter`, also when the user comes back before the hook has settled), a move that is taken back gives it back, a session that ends, ends it. `initialEntryReplay`, `inFlightInitialEntryReplay()` and the wait before `onLeave` in `navigateToStep()` are gone. What is given up: a second operation no longer waits for the replayed `onEnter` before it validates or leaves the step (released behaviour; the migration guide has a section). Tests: `packages/core/tests/lazy-steps.test.ts`, "operations started during the initial-entry replay run next to it": the two hooks of this entry end (a `validate()` after the first `await`; a `goNext()`), a `goNext()`, a `goTo(x, { skipValidation })` and a second `validate()` started during the replay do not wait, a step left and come back to gets one `onStepEnter`, and a move that is taken back gives the replayed entry back. The last two fail when the replay keeps a gate of its own. Before the decision the behaviour was documented as a rule for the hook ("must not await"); that sentence is gone.

**Found in:** review round 6, while checking FINDING-87. Kind: contract gap. Severity: Medium (as FINDING-87; a hook that starts a navigation and returns its promise is a plain way to skip a step).

**What I did.** The set-up of FINDING-87, with two other hooks: `onEnter: async () => { await Promise.resolve(); await machine.validate(); }` (the validation starts after the first `await`), and `onEnter: async () => { await machine.goNext(); }`.

**What happened.** In both the hook never ended. With the first, the operation that replayed the entry never resolved and the wizard stayed busy. With the second, an entry replayed by `validate()` hung in the same way. One replayed by `goNext()` did not hang: the hook's own `goNext()` was refused at once ("Navigation already in progress"), the failure of the hook was reported, and the move was made.

**What I expected.** Nothing documented covers it; see the options of decision 23.

**Reproduction.** The tests named above; seven of them failed before the fix (four by timing out: the operation waited for the parked hook). The two hooks were also run against the machine of `main` (its sources extracted next to the tests): both hung, with nothing reported.

---

## FINDING-89: the state keeps a verdict that was made before the replayed hook had finished

**Status: fixed** (2026-12-04, review of `512723a`). In `runValidation()` (`packages/core/src/machine/wizard-machine.ts`) a run that had to wait before its validator (for a lazy load, or for the replayed entry of the first step) takes a new `validationRun` number when it calls the validator: it is as new as that call, and a validation that started and answered during the wait is older. A run with nothing to ask (its load failed) keeps the number it began with, so that of several validations that waited for one failed load only the latest publishes, as before. Documented in "Initial lazy step" (both copies of `defining-wizards.md`), the migration guide and the changeset. Tests: `packages/core/tests/lazy-steps.test.ts`, "the validation that replayed the entry writes its verdict, though one that ran during the hook answered first" and "a goNext() refused during the hook leaves no stale error once the starter has validated".

**Found in:** the independent review of `512723a`, whose removal of the wait for the replay introduced it (on `59c2e8a` the second validation waited for the hook). Kind: defect. Severity: Medium (a lazy first step whose first load failed, a second operation during the replayed hook, and a validator that depends on what the hook prepares).

**What I did.** A lazy first step whose first load failed; its loaded `onEnter` awaits a request and then sets a flag, and its validator answers valid only once the flag is set. `validate()` replayed the entry and waited for the hook; a second `validate()` ran meanwhile; then the hook ended.

**What happened.** The first `validate()` resolved `{ valid: true }`, the second `{ valid: false }`, and the state kept the second: `isValid: false` with its errors, one `onValidation(false)` and no state change afterwards. With a `goNext()` as the second call the move was refused (as documented since FINDING-88) and the step stayed marked `"error"` after the first `validate()` had resolved valid.

**What I expected.** The validation whose validator ran last, after the hook, is the one the state shows.

**Reproduction.** The tests named above; both failed on `512723a` (`expected false to be true` for `isValid`).

---

## Observations

These are documented behaviours, or behaviours no document speaks about. They are not findings. They are recorded because scenario authors met them, and a user of the library will. Each was checked against the built packages by the author who reports it; the walkthrough that asserts it is named. Observations that several authors made are merged, and three of stage 1.3 are corrected where a later author showed them to be incomplete.

### Step statuses and progress

#### Function `enabled` guards are re-evaluated on navigation only

Changing data does not update `stepStatuses` or progress for steps with a function guard until the wizard navigates. This is documented on `WizardProgress`. The checkout walkthrough `switch-shipping-branch` asserts it: after switching from delivery to pickup, the delivery step stays "visited" and the pickup step stays "skipped" until Next is pressed.

Two consequences that the scenarios of stage 2 assert (author B):

- **`availableSteps` and `stepStatuses` disagree between two navigations.** A binding asks the guards after every data change, the machine when it navigates. Every `fill` that flips a guard in `insurance-quote`, `loan-application` and `skip-logic-survey` asserts both: the step list has the step already (or has lost it), the status and the percentage follow one Next later. A UI that draws its step list from one and its progress bar from the other shows the difference.
- **The current step is never "skipped", and a binding does not list it.** A step whose guard turns false while the wizard is on it (`insurance-quote / named-driver-removed`) keeps the status "active" and counts for the progress. `availableSteps` comes from `getAvailableSteps()`, which asks the guards and nothing else, so the step list of a UI built on it does not contain the step the user is on. One Next later the step is "completed" for the length of the move and "skipped" when the move has ended.

#### Only Next completes a step, and several moves take "completed" or "error" away

A step left with `goTo()` or `goPrevious()` becomes "visited" unless it is "completed" at that moment. A `goTo` that validated the step it left does not complete it, and `progress` does not count it (the status table of `core-concepts.md`; `feedback-form / two-form-level-errors`, `review-and-edit / no-jumping-ahead`: 0% after a validated jump forward). Entering a step whose status is "error" makes it "active" before anything was corrected, so a mark set with `validateAll({ updateStatuses: true })` or `setStepStatus(step, "error")` disappears when the user follows it to the step. A step that opens again after its guard had closed it starts over: "completed → skipped → pristine", its answers still in the data (`insurance-quote / answers-changed-after-back`: from 75 to 50 when a claim opens two steps at once; `skip-logic-survey / answer-changed-mid-survey`). Reported by authors A, B, D and H. This is the mechanism behind FINDING-16.

#### A status does not follow the data: the wizard validates only the step it leaves

A step that was completed can become invalid by a change made on another step, and its status stays "completed". `validate()` reports the errors and leaves the status; a refused `goNext()` sets "error", and `progress` goes down (`feedback-form / topic-changed-after-details`: 80, 80, 60, 80; `review-and-edit / edit-breaks-an-earlier-section`). `goTo` then jumps over the broken step: in `paywall-step`, `price-calculator` and `product-configurator` the last step can be reached with an earlier step invalid. Nothing in the library notices on its own. A review step has to validate everything again, or the application calls `validateAll()`, which reports it but does not stop `submit()`. Reported by authors A, G and H.

#### 100% on a wizard that is not finished

A completed step keeps "completed" while the user is back on it, and steps whose guard is false are left out of the progress. Each rule is documented; the sum looks like a bug to a user who shows a progress bar. In `loan-application` the three outcome steps are closed until the bureau has decided: after an applicant went back, changed the income and walked forward again, every open step is "completed" and `progress.percentage` is 100 on the consent step and on the review step, with `isCompleted: false` (five walkthroughs assert it; one Next later it is 83 or 86). In `appointment-booking / new-date-new-times` the four open steps are "completed", the two later ones "skipped" because no time is chosen, and the progress is 100 with nothing selected on the current step; one refused Next later it is 75. `onboarding-funnel / switch-role` shows the milder form: 50% on the goals step the second time, 33% the first. Reported by authors B, D and F.

**Decided with FINDING-16 (group 3): this stays.** `percentage` is 100 on every completed wizard since the fix, and it can still be 100 on one that is not completed. Capping it below 100 until completion would make the number say something else than `completedSteps / enabledSteps` for the sake of one moment, and the walkthroughs named here assert it. The JSDoc of `WizardProgress`, the API reference and the guide now say that `isCompleted`, not the percentage, tells that a wizard is finished.

#### A step that is locked is, to the library, a step that is skipped

Scenario 23 wants "open a section again at any time once it was reached, never jump ahead". The only way to say that inside the wizard is an `enabled` guard per step ("every section before this one is complete"). What follows from it, all of it documented piece by piece:

- A locked step has the status "skipped" and does not count: the progress of a five-step form reads 0, 50, 67, 75, 100.
- A step whose whole forward path is locked has `progress.isLastStep: true`: its primary button reads "Finish" and calls `submit()` until the section is valid. In the scenario this shows on the guarantor step (walkthrough `guarantor-needed`). On the first step it does not, by accident: one guard further down the chain is built with `andGuards`, which is `async`, and the synchronous resolution treats an async guard as enabled. So `isLastStep` depends on whether a guard somewhere ahead happens to be async.
- `progress.isLastStep` (synchronous, optimistic about async guards) and a binding's `navigation.isLastStep` / `canGoNext` (asynchronous, exact) disagree on such a step: `false` and `true` / `false` on the first step of the scenario.
- A completed step that an edit locks becomes "skipped" at the next navigation, and "pristine" when it is unlocked again. The fact that it was done is gone, and with it the progress (walkthrough `forced-past-a-broken-section`: 0% on the review step of a form that is entirely valid).
- `validateAll()` leaves out every step whose guard is false, including the current one when `goTo(..., { skipGuards: true })` brought the wizard there.

**Changed by group 3.** The accident of the second point is gone: a guard built with `andGuards` from plain functions answers synchronously, so `progress.isLastStep` is `true` on the first step of the scenario as well, and it agrees with a binding's `navigation.isLastStep` there (`review-and-edit / happy-path` asserts `isLastStep: true` on its first step now). The fourth point is softened in one place: a finished wizard reports 100% whatever its statuses say (`forced-past-a-broken-section` still ends with one completed step of four).

A "reachable" notion of its own (visited or completed steps can be jumped to, others cannot) would make the guards unnecessary: something like `goTo(step, { onlyVisited: true })`, or `canNavigateToStep` taking the statuses into account.

### Branching and `isLastStep`

#### A `nextWhen` without a catch-all branch makes the step look like the last one

While no branch of a conditional `next` matches, the step has no next step. `progress.isLastStep` is then `true`, a runner shows "Finish", and `goNext()` completes the wizard if the step's validation passes.

The checkout scenario met this on its "shipping" and "payment" steps before the user had picked an option. Both `nextWhen` lists now end with a catch-all branch (`when: () => true`), and the walkthrough `delivery-card` asserts `isLastStep: false` on the shipping step.

This follows the documented rule for `WizardProgress.isLastStep` (true when the forward path is definitively terminal). It is easy to miss, because the step only stays safe as long as its validator rejects the unanswered state.

**A catch-all is not enough when its target is guarded more strictly** (author C). The obvious guard for a decision tree is "the step is enabled when its answer was given": `support` enabled when `helped === "no"`. With the question unanswered the catch-all resolves to `support`, its guard is false, the resolution passes over it, nothing follows, and the question step is terminal. `progress.isLastStep` is `true`, `getNextStepId()` is `null`, and `goNext()` would complete the wizard on a question if no validator stopped it. The checkout pilot does not show this because its skipped branch steps have a `next` of their own.

```
O1 strict guard isLastStep: true next: null
O1 guard mirrors the catch-all isLastStep: false next: support
```

The guard of a catch-all target has to be the catch-all: "not any of the answers before". `support-triage` gets there by deriving every guard from the same table as the transitions (`onTrail(stepId)` in its `definition.ts`), so the two cannot disagree. The price is that an unanswered question has a default path, which the step list and the progress show as the path ahead.

#### `andGuards` / `orGuards` / `notGuard` make a synchronous graph asynchronous

The combinators return `async` functions. `progress.isLastStep` treats a step with such a guard as "cannot be decided, assume it is there" (documented: conservative). A wizard whose last steps are optional and guarded with a combinator therefore reads "Next" on what is in fact its last step, where the same guard written as one plain function reads "Finish":

```
sync isLastStep before finishing: true next: null
combinator isLastStep before finishing: false next: null
```

(The definition of FINDING-15, once with `asksMore` and once with `andGuards(asksMore)`; printed are `snapshot.progress.isLastStep` and `await getNextStepId()` after the last answer.) `insurance-quote` is not affected: its last step has no guard. The guide introduces the combinators without this consequence.

**Changed by group 3: no longer so.** `andGuards`, `orGuards` and `notGuard` are as synchronous as their parts: they return a boolean while every guard they ask returns one, and a promise from the first guard on that returns one. The two lines above read `true` / `true` now. The type is unchanged (`StepGuard<T>`); a caller that used `.then()` on the result of a combinator of plain functions has to `await` it. The guide and the API reference say so.

Author H met the other side of it in `review-and-edit`: whether `progress.isLastStep` is `true` on a step whose forward path is locked depends on whether a guard somewhere ahead happens to be built with a combinator. See also FINDING-5 for what a combinator does to a guard that throws.

#### A resolver and the next step's guard are called on every snapshot, and by a binding on every change

`machine.snapshot` computes `progress.isLastStep` by calling the current step's resolver, and the guard of the step it leads to, synchronously, and drops the promise an async one returns (the mechanism behind FINDING-5). A binding does this on every state change and resolves the next step once more for the navigation slice. With the resolver of the guide ("Ask your API which step to show next"), through `WizardStateManager` (author B):

```
on the step before: 0
the step is shown, nobody pressed Next: 2
after typing three characters: 8
after Next: 10
```

Two calls when the step is shown, two per data change, two for the Next itself. The machine alone calls it once per snapshot read after a state change. `loan-application` is written around this and asserts it: the bureau is asked through a client that remembers its answers and joins an open question, the review step has no fields, and the resolver asks nothing before the applicant has agreed to the check. Without the memory a real bureau would be billed several times per applicant; without the consent check it would be asked about people who never agreed. The guide's example has neither, and no sentence of the guide says how often a resolver runs. Author C: with a gate held in the rule lookup, a `fill` on that step leaves `next:household` running headless too (`eligibility-screener / rules-arrive-for-an-old-answer`).

**Changed by group 3.** The machine asks once for a step and the data object it holds, not once per state version: a read after a validation verdict or a status asks nothing again. Through `WizardStateManager` the same resolver is called `2` times when the step is shown, `8` after three characters and `9` after Next (it was `10`). The binding's own call per change is still there: the awaited resolution is not memoised, because a resolver may ask a server and a navigation must ask when it navigates (see the status of FINDING-5). The guide has a section on it now ("When the wizard asks on its own" in `core-concepts.md`).

#### `goTo()` asks guards, not transitions, validates the step it leaves and does not submit it

A step list built on `goTo()` jumps past an early exit that only a transition expresses, and past unanswered questions (their steps are never validated). In `eligibility-screener / step-list-passes-the-income-check` the applicant above the income limit reaches the contact step by the step list and completes the wizard there. The scenario's `onComplete` therefore takes its decision from the answers, not from the step the wizard ended on. A guard on the later steps would close the gap, at the price of repeating the async lookup in each of them.

Author D adds what follows for steps that do their work in `onSubmit`: a click in the step list runs the validator of the current step, also on the way back, and never its `onSubmit`. A wizard whose steps do their work in `onSubmit` can be walked to its last step through the step list with none of that work done (`identity-verification / step-list-skips-the-checks`, `payment-confirmation / amount-changed-after-confirmation`); the steps in between are not validated either. Without `enabled` guards the only safeguard is the backend, in `onComplete`. And Back (`goPrevious()`) does not validate where the step list does: from an invalid step the user can go back with one and not with the other (`appointment-booking / refuses-invalid-steps`, `back-gives-the-time-back`).

Author H: `canNavigateToStep()` is the guard of the target and nothing else. It says `true` for a step `goTo()` then refuses (when the current step does not validate, and on a completed wizard) and `false` for an unknown step id instead of failing. A review step with a validator of its own refuses every `goTo()` to a section until its box is ticked, so "Edit" has to say `skipValidation: true`; the way back must not, or the edited section is not checked.

### Back and the history

#### `goPrevious()` can go from a step to the same step

Documented: "it lands on the nearest earlier history entry whose `enabled` guard is currently true". `goTo()` pushes its target, so the history can hold a step twice. When every entry between the two has closed, the nearest earlier open entry is the step the wizard is on. `goPrevious()` then leaves and enters that step (`onLeave`, `onEnter`, both events), pops the history and resolves; a binding resolves `true`. `getPreviousStepId()` returns the current step and `canGoPrevious` is `true` on what is also the first step. `goTo()` treats "already there" as a no-op; `goPrevious()` does not.

```
O3 [ 'scope', 'router', 'scope' ] canGoPrevious: true getPreviousStepId: scope
O3 goPrevious -> true scope [ 'scope' ] [ 'leave:scope', 'enter:scope' ]
```

It takes no `skipGuards`: step list back to the first question, change the answer, Back. `support-triage / back-to-the-same-step` asserts it as it is.

Author B has the same from `skip-logic-survey / answer-changed-mid-survey`: the history loses eight entries, `onStepLeave` and `onStepEnter` fire for the same step, and the user sees nothing happen. A second Back moves.

#### `goBack(n)`: deprecated, absent from Solid, and not quite `goPrevious()`

`@wizardkit/solid` exposes only the non-deprecated navigation (`goNext`, `goPrevious`, `goTo`). React, Vue and Svelte also expose the deprecated `goBack(steps)` and `goToStep(stepId)`. This is deliberate (see the comment in `packages/solid/src/create-wizard.ts`).

Effect on the catalog: the walkthrough action `back` is headless-only, and the runners have no control for it. Scenario 8 (`support-triage`, "`goBack(n)`") needs either machine-only walkthroughs for that part or repeated `previous` actions.

Documented on both methods. With a closed step last in the history, `goBack(1)` rejects with `Step "…" is no longer enabled` where `goPrevious()` lands one entry further back, so "`goBack(1)` is equivalent to `goPrevious()`" (the deprecation note) does not hold there. `support-triage / back-over-a-closed-step` and the dedicated test assert it.

`goBack(0)` leaves and enters the current step, and `goBack(-1)` fails on step "undefined" (author C; no walkthrough asserts either):

```
O2 goBack(0): resolved b [ 'leave:b', 'enter:b' ]
O2 goBack(-1): rejected: Step "undefined" not found
```

#### Back after a `goTo`, `clearHistory()`, and a deep link

`goPrevious()` is history-first, and every `goTo()` pushes. After review → applicant → review, Back on the review opens the applicant section again, and Back there returns to the review. `clearHistory()` is no remedy: it resets every "completed" to "pristine" and the progress to 0 (documented), and with steps that have no `previous` transition `goPrevious()` is then refused with "No previous step available". See also FINDING-19.

A deep link, `goTo(target, { skipValidation: true })` from the first step, puts the wizard on the target with the history `[first, target]`: Back skips the valid steps in between, they stay "pristine", and the progress reads 0. On `WizardMachine` the application can repair the statuses with `setStepStatus`; a binding has `restore()` with a hand-made snapshot and nothing else. Author H, `review-and-edit` and `url-synced`.

### Validation

#### Typing does not validate, and errors outlive the field they are about

`validationErrors` and `isValid` describe the last validation. Fixing a field leaves its message until `validate()` or a navigation runs. A field that `visibleWhen` hides keeps its message as well. `feedback-form` asserts both: `messages-and-fixes` after a `fill`, and `reply-needs-email`, where the message of the email field stays on the page after the field has gone. All five runners render such an error once, outside the fields, as the runner contract asks.

#### `requiredFields` accepts a string of blanks

Only `undefined`, `null` and `""` count as missing (second line of the output under FINDING-14). `feedback-form` wraps it in a small `trimmed()` validator, and the walkthrough `messages-and-fixes` asserts that blanks are refused.

#### `combineValidators` runs its validators side by side

All of them are called with the same data and awaited together. An expensive validator cannot wait for a cheap one to pass. The availability check of `schema-registration` therefore tests the format of the name itself before it asks the service, and the walkthrough `*-schema-messages` asserts that a malformed name causes no request (`fixture: { checks: [] }`). When one of them throws, the results of the others are lost with it.

#### Zod runs an async refinement twice per validation, and its failure is an unhandled rejection

`createStandardSchemaValidator` awaits whatever `schema["~standard"].validate()` returns, so a schema with an async check works. With Zod 4.6.7 that method first tries a synchronous parse, which calls the async check and drops its promise, and then parses again asynchronously. The service is called twice per validation, and when it rejects, the dropped promise is an unhandled rejection. Valibot (`objectAsync`, `pipeAsync`, `checkAsync`) calls it once.

From `examples/scenarios`:

```js
import { createStandardSchemaValidator } from "@wizardkit/core";
import * as v from "valibot";
import { z } from "zod";

const unhandled = [];
process.on("unhandledRejection", (reason) => unhandled.push(reason.message));
const tick = () => new Promise((resolve) => setTimeout(resolve, 10));

let calls = 0;
let down = false;
const isAvailable = async (name) => {
	calls += 1;
	if (down) {
		throw new Error("The username service is unavailable");
	}
	return name !== "ada";
};
const zodSchema = z.object({ username: z.string().refine(isAvailable, "Taken") });
const valibotSchema = v.objectAsync({ username: v.pipeAsync(v.string(), v.checkAsync(isAvailable, "Taken")) });

for (const [name, schema] of [["zod", zodSchema], ["valibot", valibotSchema]]) {
	const validate = createStandardSchemaValidator(schema);
	calls = 0;
	down = false;
	const result = await validate({ username: "ada" }, {});
	console.log(name, JSON.stringify(result), "- service calls:", calls);
	down = true;
	const failed = await validate({ username: "ada" }, {}).then(() => "resolved", (error) => `rejected: ${error.message}`);
	await tick();
	console.log(name, "service down:", failed, "- unhandled rejections so far:", unhandled.length);
}
```

```
zod {"valid":false,"errors":{"username":"Taken"}} - service calls: 2
zod service down: rejected: The username service is unavailable - unhandled rejections so far: 1
valibot {"valid":false,"errors":{"username":"Taken"}} - service calls: 1
valibot service down: rejected: The username service is unavailable - unhandled rejections so far: 1
```

This is Zod's behaviour, not the library's. Effect on the catalog: `schema-registration` keeps the availability check out of the schemas. It is a validator of its own, combined with the schema validator by `combineValidators`. A sentence in the guide next to "Async Validation" would save a reader the double request.

Re-run on 2026-12-02 from `examples/scenarios` (Zod 4.6.7, Valibot 1.5.0): the same four lines.

### Hooks, submit and errors

#### `isSubmitting` is the flag of `submit()`, not of `onSubmit`

A step's `onSubmit` runs in `goNext()` on every step but the last. A binding raises `isNavigating` there and leaves `isSubmitting` off. `isSubmitting` is only on while `submit()` runs, that is, on the last step (and during `onComplete`). The JSDoc of `createWizardActions` says so ("submit holds isSubmitting, and navigation holds isNavigating"); the guides only say "`loading.isSubmitting; // Submission in progress?`". A UI that shows "Submitting…" from `isSubmitting` shows nothing while the `onSubmit` of a middle step talks to a server.

```
a) onSubmit of a middle step: {"isValidating":false,"isSubmitting":false,"isNavigating":true,"isLoadingStep":false}
a) onSubmit of the last step:   {"isValidating":false,"isSubmitting":true,"isNavigating":false,"isLoadingStep":false}
```

Asserted by `identity-verification / double-click-during-a-check` (middle step) and `outage-on-the-last-step` (last step).

#### A failed `onSubmit` marks nothing, and `onSubmit` has run by the time anything after it fails

After an `onSubmit` that threw, the step is `"active"`, `isValid` is `true` and `validationErrors` is empty: `"error"` is for validation failures only (documented in the status table of `core-concepts.md`). The only trace is the call of `onError`. `events.onSubmit` fires after a successful hook, so a failed submit has no `submit:<step>` event. The wizard is not locked: Back works, and the next click on the same button is the retry. Asserted by `identity-verification / outage-on-a-middle-step`.

`goNext()` validates, runs `onSubmit`, then asks the resolver, then runs `onLeave`. `submit()` validates, runs `onSubmit`, then `onComplete`. Whatever fails after `onSubmit`, the retry runs `onSubmit` again. The guide says so for a failed lazy load ("design `onSubmit` to be idempotent"); it holds for all of them. Asserted by `payment-confirmation / no-acquirer-for-the-card` (the card is stored once per refused click: events `["submit:method", "error:Error"]`) and `identity-verification / application-fails-once` (the last check runs twice for one application).

Two smaller facts about submitting. The `onSubmit` *event* is fired only for a step that has an `onSubmit` handler: the machine calls it right after the step's own hook, inside the `if (step.onSubmit)`, so the walkthroughs of the screener see `["complete"]` and those of the troubleshooter `["submit:resolved", "complete"]` (author C). And `submit()` on a step that is not the last validates the step, runs its `onSubmit` and resolves without doing anything more (author G).

#### A throwing resolver is reported before anybody presses Next: by a binding at once, by the machine when its snapshot is read

The bindings derive `canGoNext`, `isLastStep` and `availableSteps` by resolving the next step in the background after every change (`WizardStateManager.computeNavigationStateAsync()`). A resolver or guard that throws there is reported through `onError`, as documented on `WizardStateManagerOptions.onError`.

**Corrected.** Stage 1.3 said "the machine alone calls nothing until the wizard navigates". That is true only while nobody reads `machine.snapshot` (authors B and D). The progress calculation calls the resolver, and a synchronous throw is recorded and reported through `onError` in a microtask, once per state version. Re-run on 2026-12-02 (the count of `onError` calls for a resolver that throws synchronously):

```
built, nobody looked:           0
one snapshot read:              1
a second read, same state:      1
a change, then a read:          2
goNext() refused:               3
a read after the refused move:  4
binding, mounted:               2
binding, one change:            4
```

Consequences for a walkthrough:

- In a runner the banner shows the error of a throwing resolver as soon as the data it reads is typed. Headless it appears on the look after the first one: the look is what reports it. Assert the banner after the `next` that is refused, where both agree. `loan-application / bureau-outage` asserts the banner right after the move that arrives on the review step; both environments converge on it.
- `events` after a `next` that such a resolver refuses holds one `error:Error` on the first read and two on every later one. Do not assert `events` on those steps.
- A binding reports it once more after the wizard has left the step (author D): a `goTo()` away from the step whose resolver throws writes the validation result first, on the old step, and the error is reported during a move that goes through. In a runner the banner therefore shows the resolver's error on the step the wizard went to; headless it is empty (`payment-confirmation / no-acquirer-for-the-card` asserts no banner on that step for this reason).

**Changed by group 3.** The report is made once for a step and its data, for a resolver that throws and for one that rejects alike: the table reads `0`, `1`, `1`, `2`, `3`, `3` for the machine (a read after the refused move adds nothing) and `2`, `4` for a binding. The second consequence no longer holds after the first read of a state: `events` after a refused `next` holds one `error:Error` on every read. The third is gone: a `goTo()` away from the step reports nothing, in a runner as headless, and `payment-confirmation / no-acquirer-for-the-card` asserts `banner: null` there. A binding still reports a failure of its own background computation next to the machine's.

The same background work calls an async resolver that waits at a gate: see `examples/scenarios/README.md`, "A wizard at work".

#### The machine is on the next step before a binding says so

`navigateToStep()` writes the new `currentStepId`, then awaits the `onEnter` of that step, then notifies. While the hook runs, `machine.snapshot.currentStepId` is already the new step, and a binding, which updates its state when it is notified, still shows the old one.

Checked with a gated `onEnter`: `machine.snapshot` said `b` and the manager's state snapshot said `a`; both said `b` afterwards.

Effect on the catalog: a walkthrough that looks at the wizard while the `onEnter` of the step it navigates to is running must not assert `step` (or `statuses`, `errors`, `isValid`): headless and in a runner the answers differ. The probe walkthrough `loaded-options` leaves it out for that reason. It also means that a runner shows a step only after its `onEnter` has ended, which is what makes "options that the step's own hook loaded" work for every step but the first.

Its consequence for URL sync (author H): while a step's `onEnter` waits for the router, the binding still reports the step the wizard is leaving. A route watcher that compares the URL with `state.currentStepId` takes the wizard's own navigation for the user's and tries to navigate again. The Vue test of `url-synced` ignores route changes while `loading.isNavigating` is on. The bindings expose no `getPreviousStepId()`; `navigation.stepHistory.at(-2)` stands in for it.

#### A hook does not know the direction of the move, and the first step is entered in the constructor

Scenario 22 mirrors the step into the address bar from each step's `onEnter`, which gets the data and the context and nothing about the transition. "A step back in the wizard is a step back in the browser" therefore needs a router that can say what is behind the current entry (`StepRouter.behind()`); `RouterContext` has `navigate` and `back` only. A plugin's `afterTransition` knows the direction (`type: "previous"`) but gets no context, and no hook at all for the entry of the first step or for a `reset()`.

`new WizardMachine(...)` (and `useWizard`) runs the `onEnter` of the first step synchronously. A wizard that shows its step in the URL has overwritten a deep link before the application could act on it. The application has to read the URL before it builds the wizard. There is also no way to ask "which is the first invalid step for this data" without a machine: `validateAll()` is an instance method.

### Reset, cancel, abort and what they leave running

#### Requests that outlive the operation that sent them

`reset()` and `cancel()` supersede a navigation, and its hook keeps running: the request it sent is answered later, and the code after its `await` runs against a wizard that has started over. The hook cannot find out: its `data` and `ctx` arguments are those of the call, and `ctx.signal` is the application's, not one per navigation. `cancel()` waits for its own handler, not for the navigation it supersedes. Three authors met it:

- `appointment-booking` (author D): the `onEnter` of the confirm step reserves a time; a cancel during that request used to leave the reservation behind. The scenario counts the visits itself and gives a reservation back when it arrives in another visit.
- `flight-check-in` (author E): the airline stores a travel document, holds a seat and issues a boarding pass for sessions that are over (`reset-while-storing-document`, `reset-while-holding-seat`, `reset-while-issuing`), and in `cancel-while-holding-seat` the hold arrives **after** the cancel handler gave the seats back, so the seat stays held. `workspace-onboarding` shows the same for a draft (`reset-during-save`) and a created workspace (`cancel-during-create`).
- `payment-confirmation / reset-while-paying` (author D) is the case that cannot be repaired in the scenario: the capture goes through after the reset, and the wizard that paid is an empty form.

The same holds for a page that is reloaded (author F). A reload while a `save()` is in flight shows the draft from before that save, and the request still arrives, so the server is ahead of the page (`server-draft / reload-during-a-pending-save`); `destroy()` waits for a write that is still queued but returns at once when the only write is already in flight, and React and Vue do not wait for it at all. A reload while `onComplete` is running: the request arrives, nobody tells the new page, the draft is not cleared because the completion was never committed, and the restored wizard stands on the last step, where the user sends the application a second time (`job-application / reload-during-submit` ends with two submissions). Making the request idempotent is the application's job; the persistence recipe does not mention it.

A signal per operation, aborted when the operation is superseded, would let a hook cancel its own request. See also FINDING-3, FINDING-22, FINDING-34 and FINDING-35.

*Since group 1 of the fixes* the wizard's side of this is closed: a superseded or destroyed operation stops at its next step, blocks nobody and reports nothing. The request's side is as described here, and is documented as such ("the wizard stops itself, not the network"). The machine has an object per operation now (`Operation` in `wizard-machine.ts`), which is where a signal per operation would live.

#### An aborted signal refuses everything, silently, and for good

Once `context.signal` is aborted:

- `goNext()`, `goPrevious()`, `goTo()` and `submit()` of a binding resolve `false`. `onError` is not called (the machine throws `WizardAbortError` before the `try` that reports errors, as it does for "busy"). No banner, no validation error: the buttons do nothing, and nothing says why. The guides list the cases of `false` and this one is not among them; the migration guide names only "another navigation is in flight" as a refusal that does not reach `onError`.
- `validate()` and `validateAll()` of a binding reject with `WizardAbortError`. The Solid guide mentions it for `validate()`.
- `updateField()`, `reset()` and `cancel()` work. `reset()` enters the first step again and runs its `onEnter`, with the aborted signal in its context.
- Nothing revives the wizard: the signal belongs to the context the machine was built with. The application has to build a new wizard.
- The signal is looked at when a method is called. A hook that is running is not interrupted, and a `submit()` that was under way completes the wizard after the abort. A hook ends early only if its own code listens to `ctx.signal`.

```
b) false false false []
b) validate: rejected WizardAbortError
b) after reset: a onEnter saw aborted: [ false, true ] goNext: false []
```

Asserted by `identity-verification / session-expires` in every environment, and by `examples/scenarios/tests/identity-verification.test.ts` for what happens to a hook in flight. A sentence in the guides ("an aborted wizard refuses navigation without calling `onError`; create a new one") would save the reader the search. `core-concepts.md` says only "`signal?: AbortSignal; // For cancellation`".

The harness took a rejected `validateAll()` for a broken contract until this consolidation; it is a refusal now, like `validate()`, and `session-expires` presses that button too.

#### `reset()` runs no hook of the definition and writes data without `onDataChange`

`reset()` is "a destructive restart, not navigation" and fires no `onLeave` (documented). `cancel()` has `definition.onCancel`; `reset()` has nothing in the definition. A step that holds a resource between `onEnter` and `onLeave` leaks it on reset unless a plugin's `onReset` (or the binding's `onReset` event) releases it. `appointment-booking` does that with a three-line plugin; `leaving-gives-the-time-back` asserts it.

`reset()`, `reset(data)` and `restore()` also write data without `onDataChange` (documented; author G). The consequence for dependent fields: a data set given to `reset(data)` must carry its dependent fields, and it is taken as it is. `price-calculator / imported-quote` resets to choices without amounts: they stay `null`, and changing the quantity does not help, because the subtotal depends on the unit price, which nobody calculated either. `product-configurator / saved-configuration-is-outdated` resets to a configuration with a chip that is no longer sold: nothing clears it, the select shows its placeholder and the data keeps the value. Both scenarios validate the whole data on their last step for this reason. And `cancel()` after `reset(data)` returns to that data, not to the initial data (author H, `nested-wizard`).

#### What `cancel()` does when its handler fails, and on a completed wizard

`events.onCancel` is not fired when `definition.onCancel` threw: the two handlers run in one `try`, and a rejection of the definition's handler skips the event (`workspace-onboarding / cancel-fails` asserts the headless events `["reset", "enter:workspace", "error:Error"]`, without `"cancel"`). An analytics hook on the binding's `onCancel` misses every cancel whose cleanup failed. After a failed cancel the wizard is reset and the server is not, as documented ("the wizard is ALWAYS returned to its initial state, even when a cancel handler throws"): the user's answers are gone from the wizard, the draft is still on the server, and the banner is the only trace. `cancel()` of a binding rejects in that case, where navigation and `submit()` never reject. A cancel handler also runs for a completed wizard (`after-completion`): a handler that deletes "the draft" must be safe to call when there is none. Author E.

### Plugins

#### React StrictMode: what a plugin and the first step see

StrictMode mounts a component, unmounts it and mounts it again. `useWizard` destroys the manager of the first mount and builds a second one from the same `definition`, `context`, `initialData` and `plugins`, in the same task. The runner still calls `scenario.create()` once per mount, so the mock services of a scenario are built once.

**Corrected.** Stage 1.3 recorded that one plugin object sees `onInit`, `destroy`, `onInit`, as `UseWizardOptions.plugins` documents, and that the persistence plugin handles it. That is true for the plugin registered **last** only. Every other plugin sees `onInit`, `onInit`, `destroy`: FINDING-29. `examples/react-examples/tests/scenario-runner.test.tsx` asserts the documented sequence for a single plugin, `tests/paywall-step.test.tsx` the real one for three. **Since the fix of FINDING-29** every plugin sees the documented sequence, and `tests/paywall-step.test.tsx` asserts it for all three.

**The first step is entered twice.** The double mount described above builds two machines from one definition, so the `onEnter` of the initial step runs once per machine: twice (checked with a counting `onEnter` in the React runner: 1 call plainly, 2 under StrictMode). If it is slow, both calls are in flight at the same time. The second runner probe counts nothing its first step does for that reason: its fixture records `welcomed: true`, not a number of calls, and its switch for "the welcome service fails after a reset" counts resets through a plugin, not calls of the service.

Effect on the catalog: do not assert how often a hook of the initial step ran, and do not write a failure switch such as "the second call fails" for a service the initial step calls. Counts of what an action triggers (a validator, a submit) are the same in both modes, and the React tests check them in both.

**The first manager's teardown is a drop-off** (author F). `onDropOff` fires from `destroy()`, and StrictMode destroys the first manager of every mount. An application that sends `onDropOff` to its analytics backend reports one drop-off on the first step, with a duration of 0, for every mount in development. The funnel's recorder plugin starts its lists afresh in `onInit` for this reason. With FINDING-29 the drop-off of a plugin that is not the last one arrives after the second `onInit` and cannot be told from a real one. (Fixed: it arrives before the second `onInit` for every plugin.)

Effect on the catalog: a scenario plugin with state of its own must start clean in `onInit` and must not treat `destroy` as final. (Until the fix of FINDING-29 it also went last when it was the persistence plugin.)

#### When and in which order a plugin hears an error

**Changed with the fix of group 4 (FINDING-37, FINDING-31).** The two paragraphs below describe 1.x. Now every plugin's `onError` is called synchronously, in registration order, when an error is reported; and a notification hook that throws (`onInit`, `onDataChange`, `onReset`, `onComplete`) is reported once the notification has reached every plugin. So a plugin registered after the failing one hears of the thing first and of the failure second, for every hook and whatever the plugins before it implement: `onInit` and then the error of another plugin's `onInit`, `complete` and then the error, `reset` and then the error, the change and then the error. `paywall-step / crm-fails-on-data-change` and `crm-fails-on-reset` asserted the other order and are rewritten; `crm-fails-on-complete` is unchanged.

`dispatchInit()` calls the plugins' `onInit` one after another. When the first one throws, the error is dispatched to every plugin's `onError` at once, so a plugin registered later gets `onError` (phase `"lifecycle"`) before its `onInit`. The guide warns that a plugin "must not assume `onInit` has fully completed before their first `beforeTransition` fires"; this is the same rule for a hook one would not think of. Seen with the scenario's audit log and `{ crmFailsIn: "onInit" }`.

`dispatchError()` awaits each plugin's `onError`. The first plugin that has one is called synchronously, each later one a microtask further on. In `paywall-step / crm-fails-on-complete` the audit log therefore records `complete` before the error of the plugin that failed in `onComplete`, although the failure came first. With no `onError` on the plugins before it, the order is the other way round. A plugin cannot rely on the position of `onError` relative to its other hooks.

A refused `goTo` reaches the plugins' `onError`, a vetoed one reaches nothing: `goTo` to a disabled step rejects with `Step "advanced" is not enabled` and the plugins hear it with phase `"transition"`, although none of them was asked about the move. A veto is silent on every channel.

#### `beforeTransition` and `afterTransition`: what a slow or a broken one does

Documented in the hook table. The effect is total: every `goNext` / `goPrevious` / `goTo` rejects, including `goTo` with all three skip options, and the user can only reset. `paywall-step / crm-fails-before-transition` shows it. The plugins registered after the broken one are not asked; they hear the error through `onError`.

The navigation awaits `afterTransition`. The step, the statuses and the progress change before that, so the wizard looks ready and refuses the next click without a reason until the observer has finished. `paywall-step / slow-audit-log` holds the audit log at a gate: the page shows the layout step, `isNavigating` is on, and a second Next is refused. The persistence plugin avoids this by not awaiting its write. Worth a line in "Writing Your Own Plugin": do not await slow work in `afterTransition`.

Both documented (plugin guide, "Veto Semantics"; FINDING-3). `paywall-step / paywall-blocks-next` asserts that each vetoed Next has validated the step and run its `onSubmit` (the draft is saved once per click). `licence-check-double-click` asserts that the three clicks made during the asynchronous check are refused with no banner and no plugin `onError`.

The guide says the hook payloads "are the machine's **live references** — they are never cloned at runtime". For `data` that is true at the moment of the call only: every data change replaces the machine's data object, so after an `await` inside `beforeTransition` the event still holds the old one. A plugin that decides after an asynchronous check has to read `machine.snapshot.data` from the view it got in `onInit`. The paywall plugin of the scenario does, and `downgrade-during-licence-check` fails without it: the user switches the plan back to "free" while billing answers, and the event still says "pro".

#### The analytics and the logging plugin: what they count and what they do not

- A `goTo` to a step that was seen before counts as a backtrack in either direction, also forward (documented; `onboarding-funnel` / `backtracks`).
- `cancel()` and `reset()` restart the session. The visit that was open is thrown away without `onStepComplete`, `onStepView` is not fired for the first step again, and no drop-off is reported: a visitor who cancels on the fifth step leaves no trace of having been there. If the page is closed afterwards, the drop-off names the first step (documented piece by piece; `reset-and-cancel-restart-the-session` asserts the whole).
- After completion `totalDuration` stands still and leaving is not a drop-off (documented; `developer-path`).
- *Since the fix of FINDING-28:* a `restore()` restarts the session on the restored step, with `onStepView` for it and the restored history counted as viewed, and `reset()` restarts it on the step the wizard is on, its initial step. The logging plugin logs a restore as `restore @ step "…"`.

The logging plugin has no word for a cancel: `cancel()` is logged as `reset`, and a refused move as `error in phase "validation" @ step "…": Validation failed` at warn level, whatever the level of the logger (`onboarding-funnel / refused-moves`, `log-level-warn`).

### Persistence

#### A save that failed is not retried, and `flush()` does not retry it either

`WizardPersistenceAdapter` says "Writes are never retried". What follows from it: after a failed `save()` the plugin has nothing pending, so `plugin.flush()` writes nothing. The stored draft stays behind the wizard until the next data change or step change. An application that wants a retry has to cause one of the two, or retry inside its adapter. `server-draft` / `failing-saves` asserts that the next change is the retry and that a failing save never holds a navigation back. Checked with `flush()` after a rejected save: no request was made.

#### A draft that arrives late is not only dropped, it is overwritten

With an asynchronous adapter, a load that resolves after the user has typed is discarded as `"stale"` (documented). The save that was held back during the load is then released, so the stored draft is replaced by the few characters the user typed. `server-draft` / `typing-before-the-draft-arrives` asserts both halves. The guide's advice (`await plugin.ready` before enabling interaction) is the only protection, and nothing in a binding's state says that a draft is on its way: `isBusy` and the four loading flags are off while the load is pending (asserted in `draft-arrives-late`; the same gap as FINDING-4). A Next that validation refuses during the load does not make the draft stale, a successful one does.

#### A failed asynchronous load does not clear the record, and should not

`adapter.load()` rejecting leaves the stored record alone (`server-draft` / `load-fails`). For a server that is right. The wizard then starts clean and its first change overwrites the draft that could not be loaded. See the suggested fix of FINDING-26: clearing must depend on the kind of error. *Settled with the fix of FINDING-26 (decision 14):* only a `WizardRestoreError` clears the record, any other failure keeps it, and `load-fails` holds as it was.

#### `restore()` replaces the data, it does not merge

A snapshot that was saved before a field existed restores without that field: `snapshot.data` then has no such key, not the initial value. Steps that were added since are fine (they get `"pristine"`), steps that were removed make `restore()` throw. Migrating old data is up to the application, or to `version` of the persistence plugin, which discards the draft (`examples/scenarios/tests/server-draft.test.ts`, "a snapshot of an older definition").

### Dependent fields

#### A chain of dependent fields passes through wrong values

Each link of a cascade is a separate `updateData`, with its own `onStateChange`. In `price-calculator` one edit of the quantity writes the tax calculated from the old discount and the total calculated from the old tax before it writes the right ones (`asked` in `quantity-change-invalidates-discount`: `["discount","tax","total"]`, `["tax","total"]`, `["total"]`). A subscriber to the state renders each of them. An application that minds calculates all dependent fields in one pass and writes them with one `updateData`.

See FINDING-30 for the order in which plugins and watchers hear such a chain (fixed: in the order of the writes).

### Frameworks

#### The `state` sub-store of the Svelte store API collides with the `$state` rune

`createWizardStore()` returns four sub-stores: `state`, `validation`, `navigation` and `loading`. Destructuring the first one under its own name in a component that also uses runes compiles with a warning, not an error:

```svelte
<script lang="ts">
	const { state } = createWizardStore({ definition, initialData });
	let banner = $state<string | null>(null);
</script>
```

```
store_rune_conflict: It looks like you're using the `$state` rune, but there is a local binding called `state`.
Referencing a local variable with a `$` prefix will create a store subscription. Please rename `state` to avoid the ambiguity
```

The compiler then reads `$state(...)` as a subscription to the store, not as the rune. Renaming on destructure avoids it: `const { state: wizardState } = createWizardStore(...)`, then `$wizardState.currentStepId`. The other three names are safe.

The Svelte runner of the example app avoids the question by reading the flat aggregate (`$wizard.currentStepId`). The Svelte guide (`packages/docs/guide/svelte-integration.md`, "The flat aggregate vs. the sub-stores") names `wizard.state` and shows `const { navigation, loading } = wizard`, but says nothing about `state`. One line there would save the next reader the search. `examples/scenarios/README.md` has the note under "Per framework".

#### Vue hands a component its props as reactive proxies

`mount(Runner, { props: { fixture } })` from `@vue/test-utils` gives the component a proxy of the fixture, and everything read through a proxy is a proxy again. The Vue runner first passed that proxy to `scenario.create()`. The storage in the fixture then returned a proxied draft to the persistence plugin, and `machine.restore()` failed in `structuredClone`: "`#<Object> could not be cloned`".

This is Vue's behaviour, and `useWizard` documents that it strips reactivity from `initialData`. It does not, and cannot, do so for what plugins and context services return. The Vue runner now calls `toRaw()` on its three props. An application that hands the wizard a draft it keeps in `reactive()` state can be expected to meet the same error; that was not tried.

### Two machines: what the workaround for a sub-wizard costs

From `examples/scenarios/tests/nested-wizard.test.ts` (a host that owns the inner machine) and `examples/react-examples/tests/nested-wizard.test.tsx` (the inner wizard as a child component). Input for WIZ-011.

1. **Nobody can both watch the outer wizard and write to it.** Hooks get the data read-only and cannot write. A plugin sees every transition and reset but gets a read-only view (`WizardMachineReadonly` has no `updateData`). `WizardEvents` can only be given to the constructor. The host therefore has two halves: a plugin on the outer machine, and the outer machine handed to it afterwards for `updateData`.
2. **Nothing announces that the outer wizard is on the hosting step after a restore.** `restore()` (the persistence plugin on a reload) fires neither `onStepEnter` nor a plugin hook. The host looks at `snapshot.currentStepId` in its own `onInit`, which only works when it is registered *after* the persistence plugin and the adapter is synchronous. With an asynchronous adapter it would have to wait for `persistence.ready`.
3. **The outer wizard cannot be held back by the inner one.** Two machines, two busy locks: Back, a jump or a reset of the outer wizard goes through while the inner one is submitting. `beforeTransition` could veto, but then the binding reports the move as made (FINDING-2).
4. **`destroy()` does not stop the inner machine** (FINDING-34), and it does not clear what the machine stored. After a reset of the outer wizard the host has to clear the inner draft itself, or the next booking opens on the half-entered traveller of the previous one.
5. **The inner wizard sees the outer data only through its context, which is read once.** The host passes an object with a getter; in React the getter reads a ref that every render updates.
6. **The result travels through `onComplete` and `updateData`, and is not atomic.** The inner record is cleared and the outer data is written in two steps with two stores: a reload in between loses or doubles a traveller.
7. **The outer step validates the result by hand.** The outer wizard knows nothing about the inner one's validity: its validator counts the entries and checks them again, and its error is filed under a key that is no field (`travellers`).
8. **Progress, history and the step list stop at the hosting step.** The inner wizard's three steps are one step of the outer progress; the outer Back does not step back inside the inner wizard; `validateAll()` of the outer wizard cannot say which inner step is missing.
9. **In a binding the inner wizard lives and dies with a component.** Outer Back unmounts it and what was typed is gone, unless it persists its draft. A binding cannot adopt a machine that something else owns, so a host that keeps the inner machine alive cannot use `useWizard` for it.
10. **`cancel()` after `reset(data)` returns to that data.** The host edits an entry with `inner.reset(entry)`; a cancel then leaves the inner wizard holding that entry, not a blank form, and the host has to reset it again before the next traveller.

### Performance of fifty steps

Measured on the core sources, one run on a laptop (the dedicated test asserts budgets about a hundred times higher, and counts):

| What | Time |
|---|---|
| `scenario.create()`, 100 times (50 step builders each) | 2.6 ms |
| constructing the machine and entering the first step | 1.7 ms |
| 49 times `goNext()`, 45 chunk loads included | 1.3 ms |
| the same walk again, every chunk cached | 0.3 ms |
| `validateAll()` over 50 steps, 45 chunk loads included | 0.3 ms |
| 10 000 snapshot reads | 0.8 ms |
| 1000 `serialize()` + `restore()` round trips | 16 ms |

A move costs time in proportion to the number of steps (the status map is copied, the progress recomputed), so a full walk grows with the square: 50 steps 0.3 ms, 500 steps 19 to 26 ms, 2000 steps 0.7 to 1.0 s. Above roughly a thousand steps one move gets about six times dearer at once (60 µs at 1000 steps, 350 µs at 2000), which looks like the status object leaving V8's fast properties. Nothing a real wizard meets.

Counts: one loader call per lazy step in a walk and in `validateAll()`, none in a second walk or after `reset()`; 4 `onStateChange` notifications for a move into a lazy step that is entered for the first time (validation, spinner on, spinner off, move) and 2 otherwise, independent of the position; 4.2 guard calls per move with 4 guarded steps.

---

## Old ids and new ids

The ids the eight authors used in their reports (`docs/superpowers/plans/findings-inbox/`, deleted after this merge) and the ids of this log. Every `knownIssue.finding`, every title of a pin, every comment and every `dedicatedTests` note in `examples/` uses the new ids.

| Old id | New id | | Old id | New id |
|---|---|---|---|---|
| A1, variations 1 and 2 | FINDING-6 | | E1 | FINDING-22 |
| A1, variation 3 | FINDING-7 | | E2 | FINDING-23 |
| A2 | FINDING-8 | | E3 | FINDING-24 |
| A3 | FINDING-9 | | E4 | FINDING-7 |
| A4 | FINDING-10 | | E5 | FINDING-17 |
| A5 | FINDING-11 | | E6 | FINDING-25 |
| A6 | FINDING-12 | | F1 | FINDING-26 |
| A7 | FINDING-13 | | F2 | FINDING-27 |
| A8 | FINDING-14 | | F3 | FINDING-28 |
| B1 | FINDING-15 | | F4 | FINDING-17 |
| B2 | FINDING-16 | | F5 | FINDING-29 |
| B3 | FINDING-17 | | G1 | FINDING-30 |
| B4 | FINDING-18 | | G2 | FINDING-31 |
| B "FINDING-5, extended" | FINDING-5 | | G3 | FINDING-32 |
| C1 | FINDING-16 | | G4 | FINDING-29 |
| C2 | FINDING-17 | | H1 | FINDING-7 |
| C3 | FINDING-19 | | H2 | FINDING-16 |
| C4 | FINDING-20 | | H3 | FINDING-19 |
| D1 | FINDING-21 | | H4 | FINDING-17 |
| D2 | FINDING-17 | | H5 | FINDING-33 |
| E "FINDING-3, more cases" | FINDING-3 | | H6 | FINDING-34 |

Added in the closing pass, with no old id: FINDING-35 (split from FINDING-3: the report "E, FINDING-3, more cases" extends both) and FINDING-36 (reported by the author of the hand-written React examples).

Merged: FINDING-7 (A1.3, E4, H1), FINDING-16 (B2, C1, H2), FINDING-17 (B3, C2, D2, E5, F4, H4), FINDING-19 (C3, H3), FINDING-29 (F5, G4). Split: A1 into FINDING-6 and FINDING-7. Thirty-nine reported findings became twenty-nine new ones; two more reports extend FINDING-3 and FINDING-5.
