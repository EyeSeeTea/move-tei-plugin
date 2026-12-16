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
    read.enrollments.map(enrollment => {
        const read_ = read.events.filter(
            event => event.enrollment === enrollment.enrollment
        ).length;
        return { enrollment: enrollment.enrollment, read: read_, foreign: 0, total: read_ };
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
            trackedEntity: { id: "VJEoKdPzaog", orgUnit: "DiszpKrYNg8" },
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
                },
            ],
            programs: [
                {
                    id: programA,
                    name: "MT Move Program A",
                    orgUnits: ["g8upMTyEZGZ", "DiszpKrYNg8"],
                },
            ],
            orgUnits: [njandama, ngelehun],
            interrupted: false,
            notMovable: [],
            registrationMovable: true,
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

    describe("flags a program as not movable", () => {
        it("when the read count does not match the server total", () => {
            const counts = [{ enrollment: enrollmentT20, read: 3, foreign: 0, total: 4 }];

            expect(toMoveContext(sources({ eventCounts: counts })).notMovable).toEqual([
                { program: programA, reason: "read-mismatch" },
            ]);
        });

        it("when the server returned events of another enrollment (T21)", () => {
            const counts = [{ enrollment: enrollmentT20, read: 3, foreign: 1, total: 3 }];

            expect(toMoveContext(sources({ eventCounts: counts })).notMovable).toEqual([
                { program: programA, reason: "read-mismatch" },
            ]);
        });

        it("when the user lacks data access to a stage, even if the counts match (T24)", () => {
            const hidden = withProgram(programA, program => ({
                ...program,
                programStages: program.programStages.map(stage => ({
                    ...stage,
                    access: { data: { read: false, write: false } },
                })),
            }));

            expect(toMoveContext(sources({ programs: hidden })).notMovable).toEqual([
                { program: programA, reason: "no-stage-access" },
            ]);
        });

        it("as no-stage-access rather than read-mismatch when both apply, since reading again would not help", () => {
            const hidden = withProgram(programA, program => ({
                ...program,
                programStages: program.programStages.map(stage => ({
                    ...stage,
                    access: { data: { read: false, write: false } },
                })),
            }));
            const counts = [{ enrollment: enrollmentT20, read: 3, foreign: 0, total: 4 }];

            expect(
                toMoveContext(sources({ programs: hidden, eventCounts: counts })).notMovable
            ).toEqual([{ program: programA, reason: "no-stage-access" }]);
        });

        it("when the program's metadata did not come back, which reading again would not fix", () => {
            const withoutA = programs.filter(program => program.id !== programA);
            const counts = [{ enrollment: enrollmentT20, read: 3, foreign: 0, total: 4 }];

            expect(
                toMoveContext(sources({ programs: withoutA, eventCounts: counts })).notMovable
            ).toEqual([{ program: programA, reason: "no-program-metadata" }]);
        });

        it("when the user can read the program data but not write it (T25a)", () => {
            const readOnly = withProgram(programA, program => ({
                ...program,
                access: { data: { read: true, write: false } },
            }));

            expect(toMoveContext(sources({ programs: readOnly })).notMovable).toEqual([
                { program: programA, reason: "no-data-write" },
            ]);
        });

        describe("as no-data-write when every stage can be read but one cannot be written", () => {
            const readOnlyStages = (programWrite: boolean) =>
                withProgram(programA, program => ({
                    ...program,
                    access: { data: { read: true, write: programWrite } },
                    programStages: program.programStages.map(stage => ({
                        ...stage,
                        access: { data: { read: true, write: false } },
                    })),
                }));

            it("with the whole program read only, as the Medco group has Sexual Violence in MSF", () => {
                expect(
                    toMoveContext(sources({ programs: readOnlyStages(false) })).notMovable
                ).toEqual([{ program: programA, reason: "no-data-write" }]);
            });

            it("with only the stages read only", () => {
                expect(
                    toMoveContext(sources({ programs: readOnlyStages(true) })).notMovable
                ).toEqual([{ program: programA, reason: "no-data-write" }]);
            });
        });
    });

    it("passes on whether the registration can be changed (T26)", () => {
        expect(toMoveContext(sources({ registrationWritable: false })).registrationMovable).toBe(
            false
        );
    });

    describe("marks the move as interrupted", () => {
        it("when an idle record lists an event that is not completed any more", () => {
            const reopened = pending({
                locked: [
                    {
                        event: "acGOxhe6P5h",
                        program: programA,
                        origin: "DiszpKrYNg8",
                        completedAt: "2026-01-01",
                    },
                ],
            });

            expect(toMoveContext(sources({ pending: reopened })).interrupted).toBe(true);
        });

        it("when an idle record moved a program whose owner stayed behind", () => {
            const moved: TrackerRead = {
                ...t20,
                enrollments: t20.enrollments.map(enrollment => ({
                    ...enrollment,
                    orgUnit: destination,
                })),
            };

            expect(toMoveContext(sources({ read: moved, pending: pending() })).interrupted).toBe(
                true
            );
        });
    });

    it("marks it as interrupted right away when its run released the record (it ended interrupted)", () => {
        const released = pending({
            takenAt: now.toISOString(),
            releasedAt: now.toISOString(),
            locked: [
                {
                    event: "acGOxhe6P5h",
                    program: programA,
                    origin: "DiszpKrYNg8",
                    completedAt: "2026-01-01",
                },
            ],
        });

        expect(toMoveContext(sources({ pending: released })).interrupted).toBe(true);
    });

    describe("does not mark it as interrupted", () => {
        it("while the record is recent: someone is moving the patient now", () => {
            const recent = pending({
                takenAt: now.toISOString(),
                locked: [
                    {
                        event: "acGOxhe6P5h",
                        program: programA,
                        origin: "DiszpKrYNg8",
                        completedAt: "2026-01-01",
                    },
                ],
            });

            expect(toMoveContext(sources({ pending: recent })).interrupted).toBe(false);
        });

        it("when an idle record has nothing left to do", () => {
            const done = pending({
                locked: [
                    {
                        event: completedT20,
                        program: programA,
                        origin: "DiszpKrYNg8",
                        completedAt: "2026-01-01",
                    },
                ],
            });

            expect(toMoveContext(sources({ pending: done })).interrupted).toBe(false);
        });
    });
});
