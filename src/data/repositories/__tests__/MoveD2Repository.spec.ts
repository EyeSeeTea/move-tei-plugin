import { describe, expect, it, onTestFinished, vi } from "vitest";
import { abandonedAfterMs, PendingRecord } from "../../mappers/PendingRecord";
import readT20 from "../../mappers/__tests__/fixtures/read-T20.json";
import readT28 from "../../mappers/__tests__/fixtures/read-T28.json";
import { isInterrupted, notMovablePrograms } from "../../../domain/entities/MoveContext";
import { MovePlan } from "../../../domain/entities/MovePlan";
import {
    parseEnrollment,
    parseEvent,
    parseTrackedEntity,
    TrackerRead,
} from "../../mappers/D2Tracker";
import { destination, planAllTo, t20 } from "../../mappers/__tests__/trackerFixtures";
import { MoveD2Repository, trackedEntityUnreadable } from "../MoveD2Repository";
import { fakeDhis2, FakeDhis2Options, networkErrorMessage } from "./fakeDhis2";

const namespace = "ocba-move-tei";
const teiId = "VJEoKdPzaog";
const pendingKey = `pending-${teiId}`;
const programA = "MTprogramA1";
const stageA = "MTstageA001";
const origin = "DiszpKrYNg8";
const completedEvent = "hraQ9oXHmLR";
const activeEvent = "acGOxhe6P5h";
const originalCompletedAt = "2026-12-10T16:40:47.278";
const now = new Date("2026-12-10T18:00:00.000Z");
const plan = planAllTo(t20);

const setup = (
    options: Partial<FakeDhis2Options> = {},
    generatedIds: ReadonlyArray<string> = ["LockIdRun01", "LockIdRun02"]
) => {
    const dhis2 = fakeDhis2({ read: readT20, ...options });
    const ids = [...generatedIds];
    const repository = new MoveD2Repository(dhis2.api, {
        namespace,
        now: () => now,
        newId: () => ids.shift() ?? "IdExhausted",
    });
    return { ...dhis2, repository };
};

const pendingRecord = (overrides: Partial<PendingRecord> = {}): PendingRecord => ({
    lockId: "OtherRun001",
    takenAt: now.toISOString(),
    releasedAt: undefined,
    destinations: { [programA]: [destination] },
    locked: [],
    ...overrides,
});

const longAgo = new Date(now.getTime() - abandonedAfterMs - 1).toISOString();
const report = (errorCode: string, uid: string, message = "message") => ({
    errorCode,
    uid,
    message,
    trackerType: "EVENT",
});

const pluginLogPrefix = "OCBA Move TEI:";
const recordNotUpdated = `${pluginLogPrefix} the pending record could not be updated`;
const recordUnreadable = `${pluginLogPrefix} the pending record of ${teiId} is unreadable; it is treated as abandoned`;

/**
 * Silences console.error for the current test and returns a reader of the plugin's own logs,
 * as [message, error message] pairs. The d2-api client also logs every failed request, but
 * that is the library's behavior, not the repository's, so it is left out.
 */
const captureConsoleErrors = (): (() => ReadonlyArray<ReadonlyArray<string>>) => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    onTestFinished(() => spy.mockRestore());
    return () =>
        spy.mock.calls
            .filter(([message]) => String(message).startsWith(pluginLogPrefix))
            .map(args => args.map(arg => (arg instanceof Error ? arg.message : String(arg))));
};

describe("MoveD2Repository", () => {
    describe("getContext", () => {
        it("reads every event of an enrollment page by page", async () => {
            const extra = Array.from({ length: 120 }, (_, i) => ({
                ...readT20.events[2],
                event: `Extra${String(i).padStart(6, "0")}`,
            }));
            const { repository } = setup({
                read: { ...readT20, events: [...readT20.events, ...extra] },
            });

            const context = await repository.getContext(teiId);

            expect([context.enrollments[0]?.events.length, notMovablePrograms(context)]).toEqual([
                123,
                [],
            ]);
        });

        it("reads every enrollment of a program, more than a page holds", async () => {
            const [enrollment] = readT20.enrollments;
            const extra = Array.from({ length: 59 }, (_, i) => ({
                ...enrollment,
                enrollment: `Enrol${String(i).padStart(6, "0")}`,
            }));
            const { repository } = setup({
                read: { ...readT20, enrollments: [...readT20.enrollments, ...extra] },
            });

            const context = await repository.getContext(teiId);

            expect([context.enrollments.length, notMovablePrograms(context)]).toEqual([60, []]);
        });

        it("fails with a clear error when the tracked entity cannot be read", async () => {
            const { repository } = setup();

            await expect(repository.getContext("UnknownTei1")).rejects.toThrow(
                `${trackedEntityUnreadable} UnknownTei1`
            );
        });

        it("names the registration and enrollment org units that no program is assigned to", async () => {
            const clinic = {
                id: "OrgUnitNoPr1",
                displayName: "Unassigned clinic",
                path: "/ImspTQPwCqd/OrgUnitNoPr1",
            };
            const elsewhere = {
                ...readT20,
                trackedEntity: { ...readT20.trackedEntity, orgUnit: clinic.id },
                enrollments: readT20.enrollments.map(enrollment => ({
                    ...enrollment,
                    orgUnit: clinic.id,
                })),
            };
            const { repository } = setup({ read: elsewhere, orgUnits: [clinic] });

            const context = await repository.getContext(teiId);

            expect(context.orgUnits.map(orgUnit => orgUnit.name)).toEqual([
                "Njandama MCHP",
                "Ngelehun CHC",
                "Unassigned clinic",
            ]);
        });

        it("reports an interrupted move left by an idle record", async () => {
            const { repository } = setup({
                pending: {
                    key: pendingKey,
                    value: pendingRecord({
                        releasedAt: now.toISOString(),
                        locked: [
                            {
                                event: activeEvent,
                                program: programA,
                                origin,
                                completedAt: originalCompletedAt,
                            },
                        ],
                    }),
                },
            });

            expect(isInterrupted(await repository.getContext(teiId))).toBe(true);
        });
    });

    it("reads only the program stages, without their org units, to validate and apply", async () => {
        const { repository, programFieldRequests } = setup();

        await repository.validate(plan);
        await repository.apply(plan);

        expect(programFieldRequests).toEqual([
            "id,programStages[blockEntryForm,id]",
            "id,programStages[blockEntryForm,id]",
        ]);
    });

    describe("validate", () => {
        it("translates the dry run's error reports", async () => {
            const { repository } = setup({
                failImport: { preview: [report("E1047", activeEvent)] },
            });

            expect(await repository.validate(plan)).toEqual([
                {
                    kind: "locked-event",
                    event: activeEvent,
                    program: programA,
                    reason: "expired-period",
                },
            ]);
        });

        it("previews locked events as active and probes their completion on copies, reporting on the real event", async () => {
            const { repository, trackerRequests } = setup(
                {
                    blockStages: [stageA],
                    failImport: {
                        probe: [
                            report(
                                "E1303",
                                "CopyEvent01",
                                "Mandatory DataElement `DataElem001` is not present."
                            ),
                            report("E1039", "CopyEvent01"),
                        ],
                    },
                    dataElements: [
                        { id: "DataElem001", displayName: "Date of first consultation" },
                    ],
                },
                ["CopyEvent01"]
            );

            const problems = await repository.validate(plan);

            expect(problems).toEqual([
                {
                    kind: "completion-blocked",
                    event: completedEvent,
                    program: programA,
                    missingField: "Date of first consultation",
                },
            ]);
            expect(trackerRequests.map(request => request.kind)).toEqual(["preview", "probe"]);
            expect(
                trackerRequests[0]?.payload.events.find(event => event.event === completedEvent)
                    ?.status
            ).toBe("ACTIVE");
        });
    });

    it("skips program rules in every import, since a move changes no clinical data (measured on the MSF server)", async () => {
        const { repository, trackerRequests } = setup({ blockStages: [stageA] });

        await repository.validate(plan);
        await repository.apply(plan);

        expect(
            trackerRequests.map(request => [request.kind, request.params.skipRuleEngine])
        ).toEqual([
            ["preview", true],
            ["probe", true],
            ["reopen", true],
            ["move", true],
        ]);
    });

    describe("apply", () => {
        it("reopens the locked events, moves everything, completes them again and transfers the owner", async () => {
            const { repository, state, trackerRequests } = setup({
                blockStages: [stageA],
            });

            const result = await repository.apply(plan);

            expect(result).toEqual({ kind: "applied" });
            expect(
                trackerRequests.map(request => [request.kind, request.params.skipSideEffects])
            ).toEqual([
                ["reopen", true],
                ["move", true],
            ]);
            expect([...state.events.values()].map(event => event.orgUnit)).toEqual([
                destination,
                destination,
                destination,
            ]);
            expect([
                state.events.get(completedEvent)?.status,
                state.events.get(completedEvent)?.completedAt,
            ]).toEqual(["COMPLETED", originalCompletedAt]);
            expect([state.owners.get(programA), state.dataStore.has(pendingKey)]).toEqual([
                destination,
                false,
            ]);
        });

        it("is a single import when no stage blocks completed events", async () => {
            const { repository, trackerRequests } = setup();

            expect(await repository.apply(plan)).toEqual({ kind: "applied" });
            expect(trackerRequests.map(request => request.kind)).toEqual(["move"]);
        });

        describe("rejects without changing anything", () => {
            it("when another coordinator's recent record is there (move-in-progress)", async () => {
                const { repository, trackerRequests } = setup({
                    pending: { key: pendingKey, value: pendingRecord() },
                });

                expect(await repository.apply(plan)).toEqual({
                    kind: "rejected",
                    problems: [{ kind: "move-in-progress" }],
                });
                expect(trackerRequests).toEqual([]);
            });

            it("when another run creates the record first (409 on POST)", async () => {
                const { repository, trackerRequests } = setup({
                    pendingCreateConflict: true,
                });

                expect(await repository.apply(plan)).toEqual({
                    kind: "rejected",
                    problems: [{ kind: "move-in-progress" }],
                });
                expect(trackerRequests).toEqual([]);
            });

            it("when import 1 fails, and deletes the record it created", async () => {
                const { repository, state } = setup({
                    blockStages: [stageA],
                    failImport: { reopen: [report("E1083", completedEvent)] },
                });

                const result = await repository.apply(plan);

                expect(result).toEqual({
                    kind: "rejected",
                    problems: [
                        {
                            kind: "locked-event",
                            event: completedEvent,
                            program: programA,
                            reason: "needs-reopen",
                        },
                    ],
                });
                expect([
                    state.dataStore.has(pendingKey),
                    state.events.get(completedEvent)?.status,
                ]).toEqual([false, "COMPLETED"]);
            });
        });

        describe("ends interrupted, keeping a released record", () => {
            it("when import 2 fails after reopening", async () => {
                const { repository, state } = setup({
                    blockStages: [stageA],
                    failImport: { move: [report("E1029", activeEvent)] },
                });

                const result = await repository.apply(plan);
                const kept = state.dataStore.get(pendingKey) as PendingRecord;

                expect(result.kind).toBe("interrupted");
                expect([kept.releasedAt, kept.locked.map(event => event.event)]).toEqual([
                    now.toISOString(),
                    [completedEvent],
                ]);
                expect([
                    state.events.get(completedEvent)?.status,
                    state.events.get(completedEvent)?.orgUnit,
                ]).toEqual(["ACTIVE", origin]);
            });

            it("when an ownership transfer fails", async () => {
                const { repository, state } = setup({ failOwnership: [programA] });

                expect(await repository.apply(plan)).toEqual({
                    kind: "interrupted",
                    problems: [{ kind: "owner-not-updated", program: programA }],
                });
                expect(state.dataStore.has(pendingKey)).toBe(true);
            });

            it("when the final check finds objects outside the destination", async () => {
                const { repository } = setup({ moveChangesNothing: true });

                expect(await repository.apply(plan)).toEqual({
                    kind: "interrupted",
                    problems: [
                        {
                            kind: "not-at-destination",
                            ids: [teiId, "JupoC3mfixf", "dRkIkVSD7Kd", completedEvent, activeEvent],
                        },
                    ],
                });
            });
        });

        it("finishes an interrupted move when it runs again right away, completing the reopened events", async () => {
            const failing = setup({
                blockStages: [stageA],
                failImport: { move: [report("E1029", activeEvent)] },
            });
            await failing.repository.apply(plan);
            const retry = setup({
                read: {
                    trackedEntity: readT20.trackedEntity,
                    enrollments: readT20.enrollments,
                    events: [...failing.state.events.values()],
                },
                blockStages: [stageA],
                pending: {
                    key: pendingKey,
                    value: failing.state.dataStore.get(pendingKey),
                },
            });

            const result = await retry.repository.apply(plan);

            expect(result).toEqual({ kind: "applied" });
            expect(retry.trackerRequests.map(request => request.kind)).toEqual(["move"]);
            expect([
                retry.state.events.get(completedEvent)?.status,
                retry.state.events.get(completedEvent)?.completedAt,
            ]).toEqual(["COMPLETED", originalCompletedAt]);
            expect(retry.state.dataStore.has(pendingKey)).toBe(false);
        });

        it("takes over an abandoned record", async () => {
            const { repository, state } = setup({
                pending: {
                    key: pendingKey,
                    value: pendingRecord({ takenAt: longAgo }),
                },
            });

            expect(await repository.apply(plan)).toEqual({ kind: "applied" });
            expect(state.dataStore.has(pendingKey)).toBe(false);
        });

        it("does not delete a record someone else took over meanwhile", async () => {
            const theirs = pendingRecord({ lockId: "SomeoneElse" });
            const { repository, state } = setup({
                afterImport: (kind, fake) =>
                    kind === "move" && fake.dataStore.set(pendingKey, theirs),
            });

            expect(await repository.apply(plan)).toEqual({ kind: "applied" });
            expect((state.dataStore.get(pendingKey) as PendingRecord).lockId).toBe("SomeoneElse");
        });
    });

    describe("restore", () => {
        const reopenedRecord = pendingRecord({
            takenAt: longAgo,
            locked: [
                {
                    event: activeEvent,
                    program: programA,
                    origin,
                    completedAt: "2026-01-02T03:04:05.000",
                },
                {
                    event: completedEvent,
                    program: programA,
                    origin,
                    completedAt: originalCompletedAt,
                },
            ],
        });

        it("completes in place only the listed events that are not completed, and deletes the record", async () => {
            const { repository, state, trackerRequests } = setup({
                blockStages: [stageA],
                pending: { key: pendingKey, value: reopenedRecord },
            });

            expect(await repository.restore(teiId)).toEqual([]);
            expect(
                trackerRequests.map(request =>
                    request.payload.events.map(event => [event.event, event.status, event.orgUnit])
                )
            ).toEqual([[[activeEvent, "COMPLETED", origin]]]);
            expect([
                state.events.get(activeEvent)?.completedAt,
                state.dataStore.has(pendingKey),
            ]).toEqual(["2026-01-02T03:04:05.000", false]);
        });

        it("brings the owner to the destination of a program already moved", async () => {
            const moved = {
                ...readT20,
                enrollments: readT20.enrollments.map(enrollment => ({
                    ...enrollment,
                    orgUnit: destination,
                })),
            };
            const { repository, state } = setup({
                read: moved,
                pending: {
                    key: pendingKey,
                    value: pendingRecord({ takenAt: longAgo }),
                },
            });

            expect(await repository.restore(teiId)).toEqual([]);
            expect(state.owners.get(programA)).toBe(destination);
        });

        it("does nothing while a move is in progress", async () => {
            const { repository, trackerRequests } = setup({
                pending: { key: pendingKey, value: pendingRecord() },
            });

            expect(await repository.restore(teiId)).toEqual([{ kind: "move-in-progress" }]);
            expect(trackerRequests).toEqual([]);
        });
    });

    describe("keeps a record whenever something may be left half done", () => {
        const programM = "MTprogramM1";
        const stageM = "MTstageM001";
        const completedM = "TXEURU7CMQA";
        const twoPrograms = {
            trackedEntity: {
                ...readT20.trackedEntity,
                programOwners: [
                    ...readT20.trackedEntity.programOwners,
                    { orgUnit: origin, program: programM, trackedEntity: teiId },
                ],
            },
            enrollments: [
                ...readT20.enrollments,
                ...readT28.enrollments.map(enrollment => ({
                    ...enrollment,
                    trackedEntity: teiId,
                })),
            ],
            events: [
                ...readT20.events,
                ...readT28.events.map(event => ({ ...event, trackedEntity: teiId })),
            ],
        };
        const parsed: TrackerRead = {
            trackedEntity: parseTrackedEntity(twoPrograms.trackedEntity),
            enrollments: twoPrograms.enrollments.map(parseEnrollment),
            events: twoPrograms.events.map(parseEvent),
        };
        const planOnly = (read: TrackerRead, program: string): MovePlan => {
            const full = planAllTo(read);
            const [first, ...rest] = full.moves.filter(move => move.program === program);
            if (!first) throw new Error(`no enrollment of ${program}`);
            return { ...full, currentProgram: program, moves: [first, ...rest] };
        };
        const mapMoves = (planToChange: MovePlan, to: string): MovePlan["moves"] => {
            const [first, ...rest] = planToChange.moves.map(move => ({
                ...move,
                to,
            }));
            if (!first) throw new Error("the plan has no move");
            return [first, ...rest];
        };
        const current = (state: ReturnType<typeof setup>["state"]) => ({
            trackedEntity: {
                ...state.trackedEntity,
                programOwners: [...state.owners].map(([program, orgUnit]) => ({
                    program,
                    orgUnit,
                    trackedEntity: teiId,
                })),
            },
            enrollments: [...state.enrollments.values()],
            events: [...state.events.values()],
        });

        it("finishes in place the reopened events of a program the retry no longer moves", async () => {
            const first = setup({
                read: twoPrograms,
                blockStages: [stageA, stageM],
                failImport: { move: [report("E1029", activeEvent)] },
            });
            expect((await first.repository.apply(planAllTo(parsed))).kind).toBe("interrupted");

            const retry = setup({
                read: current(first.state),
                blockStages: [stageA, stageM],
                pending: {
                    key: pendingKey,
                    value: first.state.dataStore.get(pendingKey),
                },
            });
            expect(await retry.repository.apply(planOnly(parsed, programA))).toEqual({
                kind: "applied",
            });

            const eventM = retry.state.events.get(completedM);
            expect([eventM?.status, eventM?.orgUnit, eventM?.completedAt]).toEqual([
                "COMPLETED",
                origin,
                readT28.events[1]?.completedAt,
            ]);
            expect([
                retry.state.owners.get(programM),
                retry.state.dataStore.has(pendingKey),
            ]).toEqual([origin, false]);
        });

        it("releases a taken-over record when its run changes nothing, so a retry is not blocked", async () => {
            const abandoned = pendingRecord({
                takenAt: longAgo,
                locked: [
                    {
                        event: completedEvent,
                        program: programA,
                        origin,
                        completedAt: originalCompletedAt,
                    },
                ],
            });
            const { repository, state } = setup({
                blockStages: [stageA],
                failImport: { reopen: [report("E1083", completedEvent)] },
                pending: { key: pendingKey, value: abandoned },
            });

            expect((await repository.apply(plan)).kind).toBe("rejected");
            expect((state.dataStore.get(pendingKey) as PendingRecord).releasedAt).toBe(
                now.toISOString()
            );
        });

        it("treats an import that answers 504 as possibly applied: interrupted, record kept", async () => {
            const move = setup({ appliesButAnswers: { move: 504 } });
            const reopen = setup({
                blockStages: [stageA],
                appliesButAnswers: { reopen: 504 },
            });

            const results = [
                await move.repository.apply(plan),
                await reopen.repository.apply(plan),
            ];

            expect(results).toEqual([
                {
                    kind: "interrupted",
                    problems: [
                        {
                            kind: "other",
                            code: "HTTP 504",
                            message: "The tracker import failed",
                        },
                    ],
                },
                {
                    kind: "interrupted",
                    problems: [
                        {
                            kind: "other",
                            code: "HTTP 504",
                            message: "The tracker import failed",
                        },
                    ],
                },
            ]);
            expect([
                move.state.dataStore.has(pendingKey),
                reopen.state.dataStore.has(pendingKey),
            ]).toEqual([true, true]);
        });

        it("treats an import whose answer cannot be read as possibly applied, even with a 200", async () => {
            const { repository, state } = setup({ appliesButAnswers: { move: 200 } });

            const result = await repository.apply(plan);

            expect([result, state.dataStore.has(pendingKey)]).toEqual([
                {
                    kind: "interrupted",
                    problems: [
                        { kind: "other", code: "HTTP 200", message: "The tracker import failed" },
                    ],
                },
                true,
            ]);
        });

        it("ends interrupted and releases the record when the connection drops after an import", async () => {
            const pluginErrors = captureConsoleErrors();
            const { repository, state } = setup({ networkErrorAfter: "move" });

            const result = await repository.apply(plan);

            expect(
                result.kind === "interrupted" && result.problems.map(problem => problem.kind)
            ).toEqual(["other"]);
            expect((state.dataStore.get(pendingKey) as PendingRecord).releasedAt).toBe(
                now.toISOString()
            );
            expect(pluginErrors()).toEqual([]);
        });

        it("gives up when another run takes the record over at the same time", async () => {
            const { repository, trackerRequests } = setup({
                pending: {
                    key: pendingKey,
                    value: pendingRecord({ releasedAt: now.toISOString() }),
                },
                afterPendingPut: (dataStore, key) =>
                    dataStore.set(key, pendingRecord({ lockId: "FasterRun01" })),
            });

            expect(await repository.apply(plan)).toEqual({
                kind: "rejected",
                problems: [{ kind: "move-in-progress" }],
            });
            expect(trackerRequests).toEqual([]);
        });

        it("brings an owner left behind to its enrollments even after a later run wrote another destination", async () => {
            const otherDestination = "OtherDest01";
            const ownerFails = setup({
                read: twoPrograms,
                failOwnership: [programM],
            });
            expect((await ownerFails.repository.apply(planAllTo(parsed))).kind).toBe("interrupted");

            const planM = planOnly(parsed, programM);
            const redirect = setup({
                read: current(ownerFails.state),
                failImport: { move: [report("E1029", completedM)] },
                pending: {
                    key: pendingKey,
                    value: ownerFails.state.dataStore.get(pendingKey),
                },
            });
            const redirected = { ...planM, moves: mapMoves(planM, otherDestination) };
            expect((await redirect.repository.apply(redirected)).kind).toBe("rejected");
            expect(isInterrupted(await redirect.repository.getContext(teiId))).toBe(true);

            const last = setup({
                read: current(redirect.state),
                pending: {
                    key: pendingKey,
                    value: redirect.state.dataStore.get(pendingKey),
                },
            });
            expect(await last.repository.apply(planOnly(parsed, programA))).toEqual({
                kind: "applied",
            });
            expect([last.state.owners.get(programM), last.state.dataStore.has(pendingKey)]).toEqual(
                [destination, false]
            );
        });

        it("probes the reopened events of programs the plan no longer moves", async () => {
            const first = setup({
                read: twoPrograms,
                blockStages: [stageA, stageM],
                failImport: { move: [report("E1029", activeEvent)] },
            });
            await first.repository.apply(planAllTo(parsed));
            const preview = setup(
                {
                    read: current(first.state),
                    blockStages: [stageA, stageM],
                    pending: {
                        key: pendingKey,
                        value: first.state.dataStore.get(pendingKey),
                    },
                    failImport: {
                        probe: [
                            report(
                                "E1303",
                                "CopyEventM1",
                                "Mandatory DataElement `DataElem001` is not present."
                            ),
                        ],
                    },
                },
                ["CopyEventA1", "CopyEventM1"]
            );

            expect(await preview.repository.validate(planOnly(parsed, programA))).toEqual([
                {
                    kind: "completion-blocked",
                    event: completedM,
                    program: programM,
                    missingField: "DataElem001",
                },
            ]);
        });

        it("blames the current program for a registration error, wherever its enrollments sit in the plan", async () => {
            const { repository } = setup({
                read: twoPrograms,
                failImport: { preview: [report("E1091", teiId)] },
            });

            expect(
                await repository.validate({
                    ...planAllTo(parsed),
                    currentProgram: programM,
                })
            ).toEqual([
                {
                    kind: "program-not-movable",
                    program: programM,
                    reason: "no-data-write",
                },
            ]);
        });

        it("does not probe a listed event outside the plan that is already completed", async () => {
            const record = pendingRecord({
                releasedAt: now.toISOString(),
                destinations: { [programA]: [destination], [programM]: [destination] },
                locked: [
                    {
                        event: completedM,
                        program: programM,
                        origin,
                        completedAt: String(readT28.events[1]?.completedAt),
                    },
                ],
            });
            const { repository, trackerRequests } = setup({
                read: twoPrograms,
                pending: { key: pendingKey, value: record },
            });

            await repository.validate(planOnly(parsed, programA));

            expect(trackerRequests.map(request => request.kind)).toEqual(["preview"]);
        });
    });

    describe("final check", () => {
        it("catches an owner the transfer did not change", async () => {
            const { repository } = setup({ ownershipChangesNothing: true });

            expect(await repository.apply(plan)).toEqual({
                kind: "interrupted",
                problems: [{ kind: "not-at-destination", ids: ["JupoC3mfixf"] }],
            });
        });

        it("catches a locked event that was not completed again", async () => {
            const { repository } = setup({
                blockStages: [stageA],
                ignoresStatusOn: ["move", "complete"],
            });

            expect(await repository.apply(plan)).toEqual({
                kind: "interrupted",
                problems: [{ kind: "not-at-destination", ids: [completedEvent] }],
            });
        });
    });

    it("previews an interrupted move with the events its retry will complete", async () => {
        const reopenedRecord = pendingRecord({
            releasedAt: now.toISOString(),
            locked: [
                {
                    event: activeEvent,
                    program: programA,
                    origin,
                    completedAt: originalCompletedAt,
                },
            ],
        });
        const { repository, trackerRequests } = setup(
            { pending: { key: pendingKey, value: reopenedRecord } },
            ["CopyEvent01"]
        );

        await repository.validate(plan);

        expect(
            trackerRequests
                .find(request => request.kind === "probe")
                ?.payload.events.map(event => event.event)
        ).toEqual(["CopyEvent01"]);
    });

    it("reports a problem found by both the dry run and the probe once", async () => {
        const { repository } = setup(
            {
                blockStages: [stageA],
                failImport: {
                    preview: [report("E1029", completedEvent)],
                    probe: [report("E1029", "CopyEvent01")],
                },
            },
            ["CopyEvent01"]
        );

        expect(await repository.validate(plan)).toEqual([
            { kind: "program-not-assigned", program: programA, orgUnit: destination },
        ]);
    });

    it("flags a program as not movable when the events endpoint returns events of another enrollment", async () => {
        const { repository } = setup({
            foreignEvents: [
                {
                    ...readT20.events[0],
                    event: "ForeignEvnt",
                    enrollment: "OtherEnroll",
                },
            ],
        });

        expect(notMovablePrograms(await repository.getContext(teiId))).toEqual([
            { program: programA, reason: "read-mismatch" },
        ]);
    });

    it("flags a program as not movable when a page repeats an event, since another one was skipped", async () => {
        const { repository } = setup({ foreignEvents: readT20.events.slice(0, 1) });

        expect(notMovablePrograms(await repository.getContext(teiId))).toEqual([
            { program: programA, reason: "read-mismatch" },
        ]);
    });

    it.each([
        ["grants data write", { data: { read: true, write: true } }, true],
        ["denies data write", { data: { read: true, write: false } }, false],
        ["has no data part", { read: true, write: true }, false],
    ])(
        "reads the registration as writable only when its tracked entity type's access %s",
        async (_case, trackedEntityTypeAccess, writable) => {
            const { repository } = setup({ trackedEntityTypeAccess });

            expect((await repository.getContext(teiId)).trackedEntity.writable).toBe(writable);
        }
    );

    describe("restore, more", () => {
        it("transfers only the owners of programs already moved", async () => {
            const programB = "MTprogramB1";
            const withB = {
                ...readT20,
                trackedEntity: {
                    ...readT20.trackedEntity,
                    programOwners: [
                        ...readT20.trackedEntity.programOwners,
                        { orgUnit: origin, program: programB, trackedEntity: teiId },
                    ],
                },
            };
            const moved = {
                ...withB,
                enrollments: withB.enrollments.map(enrollment => ({
                    ...enrollment,
                    orgUnit: destination,
                })),
            };
            const record = pendingRecord({
                takenAt: longAgo,
                destinations: { [programA]: [destination], [programB]: [destination] },
            });
            const { repository, ownershipRequests } = setup({
                read: moved,
                pending: { key: pendingKey, value: record },
            });

            expect(await repository.restore(teiId)).toEqual([]);
            expect(ownershipRequests.map(request => request.program)).toEqual([programA]);
        });

        it("keeps the record, released, when completing fails, and reports why on its program", async () => {
            const record = pendingRecord({
                takenAt: longAgo,
                locked: [
                    {
                        event: activeEvent,
                        program: programA,
                        origin,
                        completedAt: originalCompletedAt,
                    },
                ],
            });
            const { repository, state } = setup({
                failImport: {
                    complete: [
                        report(
                            "E1303",
                            activeEvent,
                            "Mandatory DataElement `DataElem001` is not present."
                        ),
                    ],
                },
                pending: { key: pendingKey, value: record },
            });

            expect(await repository.restore(teiId)).toEqual([
                {
                    kind: "completion-blocked",
                    event: activeEvent,
                    program: programA,
                    missingField: "DataElem001",
                },
            ]);
            expect((state.dataStore.get(pendingKey) as PendingRecord).releasedAt).toBe(
                now.toISOString()
            );
        });
    });

    describe("protects the fixes of the reviews", () => {
        it("reads the patient after taking the lock, so the payload carries changes made before it", async () => {
            const { repository, trackerRequests } = setup({
                afterPendingPost: fake => {
                    const event = fake.events.get(activeEvent);
                    if (event)
                        fake.events.set(activeEvent, {
                            ...event,
                            status: "COMPLETED",
                            completedAt: "2026-12-10T17:00:00.000",
                        });
                },
            });

            await repository.apply(plan);

            expect(
                trackerRequests[0]?.payload.events.find(event => event.event === activeEvent)
                    ?.status
            ).toBe("COMPLETED");
        });

        it("counts an import that answers with warnings only as applied", async () => {
            const { repository } = setup({ warnOn: ["move"] });

            expect(await repository.apply(plan)).toEqual({ kind: "applied" });
        });

        it("takes the record over during restore, so nobody else writes meanwhile", async () => {
            const seen: PendingRecord[] = [];
            const record = pendingRecord({
                releasedAt: now.toISOString(),
                locked: [
                    {
                        event: activeEvent,
                        program: programA,
                        origin,
                        completedAt: originalCompletedAt,
                    },
                ],
            });
            const { repository } = setup(
                {
                    pending: { key: pendingKey, value: record },
                    afterImport: (kind, fake) =>
                        kind === "complete" &&
                        seen.push(fake.dataStore.get(pendingKey) as PendingRecord),
                },
                ["RestoreLock"]
            );

            await repository.restore(teiId);

            expect(seen.map(stored => [stored.lockId, stored.releasedAt])).toEqual([
                ["RestoreLock", undefined],
            ]);
        });

        it("treats a failure that is not a 409 as possibly applied, even with error reports", async () => {
            const { repository } = setup({
                failImport: { move: [report("E1029", activeEvent)] },
                failStatus: 500,
            });

            expect((await repository.apply(plan)).kind).toBe("interrupted");
        });

        it("still answers, and releases the record, when deleting it after a rejection drops the connection", async () => {
            const pluginErrors = captureConsoleErrors();
            const { repository, state } = setup({
                failImport: { move: [report("E1029", activeEvent)] },
                failPendingDelete: true,
            });

            expect((await repository.apply(plan)).kind).toBe("rejected");
            expect((state.dataStore.get(pendingKey) as PendingRecord).releasedAt).toBe(
                now.toISOString()
            );
            expect(pluginErrors()).toEqual([]);
        });

        it("ends interrupted and releases the record when reading it back after a take-over drops the connection", async () => {
            const { repository, state } = setup({
                pending: {
                    key: pendingKey,
                    value: pendingRecord({ releasedAt: now.toISOString() }),
                },
                failPendingReadAfterPut: true,
            });
            const pluginErrors = captureConsoleErrors();

            const result = await repository.apply(plan);

            expect(
                result.kind === "interrupted" && result.problems.map(problem => problem.kind)
            ).toEqual(["other"]);
            expect((state.dataStore.get(pendingKey) as PendingRecord).lockId).toBe("LockIdRun01");
            expect((state.dataStore.get(pendingKey) as PendingRecord).releasedAt).toBe(
                now.toISOString()
            );
            expect(pluginErrors()).toEqual([]);
        });
    });

    describe("leaves owners alone unless their enrollments moved", () => {
        const transferredOwner = "TransferOU1";
        const transferred = {
            ...readT20,
            trackedEntity: {
                ...readT20.trackedEntity,
                programOwners: [
                    {
                        orgUnit: transferredOwner,
                        program: programA,
                        trackedEntity: teiId,
                    },
                ],
            },
        };
        const plannedButNotMoved = pendingRecord({ releasedAt: now.toISOString() });

        it("keeps a manual Transfer when a move listed the program but never moved it", async () => {
            const { repository, state, ownershipRequests } = setup({
                read: transferred,
                pending: { key: pendingKey, value: plannedButNotMoved },
            });

            expect(isInterrupted(await repository.getContext(teiId))).toBe(false);
            expect(await repository.restore(teiId)).toEqual([]);
            expect([ownershipRequests, state.owners.get(programA)]).toEqual([[], transferredOwner]);
        });

        it("does not move the owner of a program whose enrollments sit at two org units", async () => {
            const t28Id = "bWoSg9UU4Nn";
            const split = {
                ...readT28,
                enrollments: [
                    { ...readT28.enrollments[0], orgUnit: destination },
                    readT28.enrollments[1],
                ],
            };
            const record = pendingRecord({
                takenAt: longAgo,
                destinations: { MTprogramM1: [destination] },
            });
            const { repository, ownershipRequests } = setup({
                read: split,
                pending: { key: `pending-${t28Id}`, value: record },
            });

            expect(await repository.restore(t28Id)).toEqual([]);
            expect(ownershipRequests).toEqual([]);
        });
    });

    it("still reports a rejection when no write of the record gets through after it", async () => {
        const pluginErrors = captureConsoleErrors();
        const { repository } = setup({
            failImport: { move: [report("E1029", activeEvent)] },
            failPendingWritesAfterImport: true,
        });

        expect(await repository.apply(plan)).toEqual({
            kind: "rejected",
            problems: [
                {
                    kind: "program-not-assigned",
                    program: programA,
                    orgUnit: destination,
                },
            ],
        });
        expect(pluginErrors()).toEqual([[recordNotUpdated, networkErrorMessage]]);
    });

    describe("treats an unreadable pending record as abandoned", () => {
        // A record in a shape this version cannot decode, such as one an older version wrote.
        const unreadable = { key: pendingKey, value: { lockId: 42, takenAt: "yesterday" } };

        it("opens the context without an interrupted move, and logs the record", async () => {
            const pluginErrors = captureConsoleErrors();
            const { repository } = setup({ pending: unreadable });

            expect(isInterrupted(await repository.getContext(teiId))).toBe(false);
            expect(pluginErrors().map(([message]) => message)).toEqual([recordUnreadable]);
        });

        it("moves, replacing the record, and deletes it at the end", async () => {
            captureConsoleErrors();
            const { repository, state } = setup({ pending: unreadable });

            expect((await repository.apply(plan)).kind).toBe("applied");
            expect(state.dataStore.has(pendingKey)).toBe(false);
        });

        it("restores by deleting the record, with nothing to put back", async () => {
            captureConsoleErrors();
            const { repository, state, trackerRequests } = setup({ pending: unreadable });

            expect(await repository.restore(teiId)).toEqual([]);
            expect([state.dataStore.has(pendingKey), trackerRequests]).toEqual([false, []]);
        });
    });

    describe("keeps a finished move or restore when deleting the record at the end fails", () => {
        const releasedAt = (dataStore: ReadonlyMap<string, unknown>) =>
            (dataStore.get(pendingKey) as PendingRecord).releasedAt;

        it("answers applied and releases the record", async () => {
            const pluginErrors = captureConsoleErrors();
            const { repository, state } = setup({ failPendingDelete: true });

            expect(await repository.apply(plan)).toEqual({ kind: "applied" });
            expect([state.owners.get(programA), releasedAt(state.dataStore)]).toEqual([
                destination,
                now.toISOString(),
            ]);
            expect(pluginErrors()).toEqual([]);
        });

        it("answers no problems and releases the record", async () => {
            const pluginErrors = captureConsoleErrors();
            const { repository, state } = setup({
                pending: { key: pendingKey, value: pendingRecord({ takenAt: longAgo }) },
                failPendingDelete: true,
            });

            expect(await repository.restore(teiId)).toEqual([]);
            expect(releasedAt(state.dataStore)).toBe(now.toISOString());
            expect(pluginErrors()).toEqual([]);
        });
    });
});
