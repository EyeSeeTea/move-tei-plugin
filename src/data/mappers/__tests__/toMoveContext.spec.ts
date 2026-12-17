import { describe, expect, it } from "vitest";
import { D2Program, parseProgram, TrackerRead } from "../D2Tracker";
import { abandonedAfterMs, PendingRecord } from "../PendingRecord";
import { ContextSources, EventCount, missingOrgUnitIds, toMoveContext } from "../toMoveContext";
import programsFixture from "./fixtures/programs.json";
import { t20, t28 } from "./trackerFixtures";

const programs = programsFixture.programs.map(parseProgram);
const programA = "MTprogramA1";
const programM = "MTprogramM1";
const enrollmentT20 = "JupoC3mfixf";
const completedT20 = "hraQ9oXHmLR";
const destination = "OrgUnitDest1";
const ngelehun = {
    id: "DiszpKrYNg8",
    name: "Ngelehun CHC",
    path: "/ImspTQPwCqd/O6uvpzGd5pu/YuQRtpLP10I/DiszpKrYNg8",
};
const njandama = {
    id: "g8upMTyEZGZ",
    name: "Njandama MCHP",
    path: "/ImspTQPwCqd/O6uvpzGd5pu/YuQRtpLP10I/g8upMTyEZGZ",
};
const unassigned = {
    id: "OrgUnitNoPr1",
    displayName: "Unassigned clinic",
    path: "/ImspTQPwCqd/OrgUnitNoPr1",
};
const now = new Date("2026-12-10T12:00:00.000Z");

const countsOf = (read: TrackerRead): ReadonlyArray<EventCount> =>
    [...new Set(read.enrollments.map(enrollment => enrollment.program))].map(program => {
        const read_ = read.events.filter(event => event.program === program).length;
        return { program, read: read_, total: read_ };
    });

const sources = (overrides: Partial<ContextSources> = {}): ContextSources => ({
    read: t20,
    eventCounts: countsOf(t20),
    programs,
    orgUnitsOutsidePrograms: [],
    registrationWritable: true,
    pending: undefined,
    now,
    ...overrides,
});

const withProgram = (
    id: string,
    change: (program: D2Program) => D2Program
): ReadonlyArray<D2Program> =>
    programs.map(program => (program.id === id ? change(program) : program));

const pending = (overrides: Partial<PendingRecord> = {}): PendingRecord => ({
    lockId: "LockId00001",
    takenAt: new Date(now.getTime() - abandonedAfterMs - 1).toISOString(),
    releasedAt: undefined,
    destinations: { [programA]: [destination] },
    locked: [],
    ...overrides,
});

describe("toMoveContext", () => {
    it("maps the patient, its enrollments with their events and the programs to domain entities", () => {
        const context = toMoveContext(sources());

        expect(context).toEqual({
            trackedEntity: { id: "VJEoKdPzaog", orgUnit: "DiszpKrYNg8", writable: true },
            enrollments: [
                {
                    id: enrollmentT20,
                    program: programA,
                    orgUnit: "DiszpKrYNg8",
                    events: [
                        {
                            id: "dRkIkVSD7Kd",
                            orgUnit: "DiszpKrYNg8",
                            stageName: "MT Move Stage A",
                            occurredAt: "2026-10-01T00:00:00.000",
                        },
                        {
                            id: completedT20,
                            orgUnit: "DiszpKrYNg8",
                            stageName: "MT Move Stage A",
                            occurredAt: "2026-09-02T00:00:00.000",
                        },
                        {
                            id: "acGOxhe6P5h",
                            orgUnit: "DiszpKrYNg8",
                            stageName: "MT Move Stage A",
                            occurredAt: "2026-09-01T00:00:00.000",
                        },
                    ],
                    allEventsRead: true,
                },
            ],
            programs: [
                {
                    id: programA,
                    name: "MT Move Program A",
                    orgUnits: ["g8upMTyEZGZ", "DiszpKrYNg8"],
                    access: { dataRead: true, dataWrite: true },
                },
            ],
            orgUnits: [njandama, ngelehun],
            pendingMove: undefined,
        });
    });

    describe("org units", () => {
        it("adds the registration and enrollment org units that no program is assigned to, once each", () => {
            const context = toMoveContext(
                sources({ orgUnitsOutsidePrograms: [unassigned, { ...unassigned }] })
            );

            expect(context.orgUnits).toEqual([
                njandama,
                ngelehun,
                { id: unassigned.id, name: unassigned.displayName, path: unassigned.path },
            ]);
        });

        it("names as missing only the registration and enrollment org units no program brings", () => {
            const elsewhere: TrackerRead = {
                ...t20,
                trackedEntity: { ...t20.trackedEntity, orgUnit: unassigned.id },
                enrollments: t20.enrollments.map(enrollment => ({
                    ...enrollment,
                    orgUnit: unassigned.id,
                })),
            };

            expect([
                missingOrgUnitIds(t20, programs),
                missingOrgUnitIds(elsewhere, programs),
            ]).toEqual([[], [unassigned.id]]);
        });
    });

    it("keeps both enrollments of one program (T28)", () => {
        const context = toMoveContext(sources({ read: t28, eventCounts: countsOf(t28) }));

        expect(
            context.enrollments.map(enrollment => [
                enrollment.id,
                enrollment.program,
                enrollment.events.length,
            ])
        ).toEqual([
            ["BfGXrXlyhEP", programM, 1],
            ["jYvpbN8RzeF", programM, 1],
        ]);
    });

    describe("reports whether each enrollment's events were all read, program by program", () => {
        const allEventsRead = (read: TrackerRead, eventCounts: ReadonlyArray<EventCount>) =>
            toMoveContext(sources({ read, eventCounts })).enrollments.map(e => e.allEventsRead);

        it("yes when the read count matches the server total", () => {
            expect(allEventsRead(t20, [{ program: programA, read: 3, total: 3 }])).toEqual([true]);
        });

        it("not when the read count does not match the server total, as when the filter was ignored (T21)", () => {
            expect(allEventsRead(t20, [{ program: programA, read: 3, total: 4 }])).toEqual([false]);
        });

        it("for every enrollment of the program, since their events are read together (T28)", () => {
            expect(allEventsRead(t28, [{ program: programM, read: 1, total: 2 }])).toEqual([
                false,
                false,
            ]);
        });
    });

    describe("reports the user's data access across the program and its stages", () => {
        const accessOf = (programs: ReadonlyArray<D2Program>) =>
            toMoveContext(sources({ programs })).programs.map(program => program.access);
        const stagesWith = (data: { read: boolean; write: boolean }, programWrite = true) =>
            withProgram(programA, program => ({
                ...program,
                access: { data: { read: true, write: programWrite } },
                programStages: program.programStages.map(stage => ({
                    ...stage,
                    access: { data },
                })),
            }));

        it("without read when a stage cannot be read (T24)", () => {
            expect(accessOf(stagesWith({ read: false, write: false }))).toEqual([
                { dataRead: false, dataWrite: false },
            ]);
        });

        it("without write when the program can be read but not written (T25a)", () => {
            const readOnly = withProgram(programA, program => ({
                ...program,
                access: { data: { read: true, write: false } },
            }));

            expect(accessOf(readOnly)).toEqual([{ dataRead: true, dataWrite: false }]);
        });

        describe("without write when every stage can be read but not written", () => {
            it("with the whole program read only, as the Medco group has Sexual Violence in MSF", () => {
                expect(accessOf(stagesWith({ read: true, write: false }, false))).toEqual([
                    { dataRead: true, dataWrite: false },
                ]);
            });

            it("with only the stages read only", () => {
                expect(accessOf(stagesWith({ read: true, write: false }))).toEqual([
                    { dataRead: true, dataWrite: false },
                ]);
            });
        });

        it("leaves out a program whose metadata did not come back", () => {
            const withoutA = programs.filter(program => program.id !== programA);

            expect(accessOf(withoutA)).toEqual([]);
        });
    });

    it("passes on whether the registration can be changed (T26)", () => {
        expect(toMoveContext(sources({ registrationWritable: false })).trackedEntity.writable).toBe(
            false
        );
    });

    describe("compares the pending record with the data", () => {
        const pendingMoveOf = (overrides: Partial<ContextSources>) =>
            toMoveContext(sources(overrides)).pendingMove;
        const lockedEvent = (event: string) => ({
            event,
            program: programA,
            origin: "DiszpKrYNg8",
            completedAt: "2026-01-01",
        });
        const reopened = [lockedEvent("acGOxhe6P5h")];

        it("finds work left when an idle record lists an event that is not completed any more", () => {
            expect(pendingMoveOf({ pending: pending({ locked: reopened }) })).toEqual({
                idle: true,
                unfinishedWork: true,
            });
        });

        it("finds work left when an idle record moved a program whose owner stayed behind", () => {
            const moved: TrackerRead = {
                ...t20,
                enrollments: t20.enrollments.map(enrollment => ({
                    ...enrollment,
                    orgUnit: destination,
                })),
            };

            expect(pendingMoveOf({ read: moved, pending: pending() })).toEqual({
                idle: true,
                unfinishedWork: true,
            });
        });

        it("treats a record its run released as idle right away (it ended interrupted)", () => {
            const released = pending({
                takenAt: now.toISOString(),
                releasedAt: now.toISOString(),
                locked: reopened,
            });

            expect(pendingMoveOf({ pending: released })).toEqual({
                idle: true,
                unfinishedWork: true,
            });
        });

        it("treats a recent record as held: someone is moving the patient now", () => {
            const recent = pending({ takenAt: now.toISOString(), locked: reopened });

            expect(pendingMoveOf({ pending: recent })).toEqual({
                idle: false,
                unfinishedWork: true,
            });
        });

        it("finds no work left when the listed events are completed again", () => {
            expect(
                pendingMoveOf({ pending: pending({ locked: [lockedEvent(completedT20)] }) })
            ).toEqual({
                idle: true,
                unfinishedWork: false,
            });
        });
    });
});
