// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isInterrupted } from "../../../domain/entities/MoveContext";
import { ExecuteMoveUseCase } from "../../../domain/usecases/ExecuteMoveUseCase";
import { GetMoveContextUseCase } from "../../../domain/usecases/GetMoveContextUseCase";
import { PreviewMoveUseCase } from "../../../domain/usecases/PreviewMoveUseCase";
import { D2Api } from "../../../types/d2-api";
import { parseEvent } from "../../mappers/D2Tracker";
import { MoveD2Repository } from "../MoveD2Repository";
import { Credentials, keptNote, sierraLeone, sierraLeoneSeed } from "./sierraLeoneSeed";

// Set in .env.local, which vitest.config.mts loads (see README, "Integration test").
const variables = ["TEST_DHIS2_URL", "TEST_DHIS2_ADMIN_USER", "TEST_DHIS2_ADMIN_PASSWORD"] as const;
const missing = variables.filter(name => !process.env[name]);
const variable = (name: (typeof variables)[number]): string => process.env[name] ?? "";

const namespace = "ocba-move-tei";
const { destination } = sierraLeone;

const apiAs = ({ username, password }: Credentials) =>
    new D2Api({
        baseUrl: variable("TEST_DHIS2_URL"),
        auth: { username, password },
        backend: "xhr",
    });
const admin = () =>
    apiAs({
        username: variable("TEST_DHIS2_ADMIN_USER"),
        password: variable("TEST_DHIS2_ADMIN_PASSWORD"),
    });

const moveAs = (user: Credentials) => {
    const repository = new MoveD2Repository(apiAs(user), { namespace });
    return {
        getContext: new GetMoveContextUseCase(repository),
        preview: new PreviewMoveUseCase(repository),
        execute: new ExecuteMoveUseCase(repository),
    };
};

// 2.43 reads enrollments and events of one program at a time.
const readBack = async (teiId: string, programs: ReadonlyArray<string>) => {
    const api = admin();
    const {
        trackedEntities: [trackedEntity],
    } = await api.tracker.trackedEntities
        .get({
            trackedEntities: teiId,
            fields: { orgUnit: true, programOwners: { program: true, orgUnit: true } },
        })
        .getData();
    const perProgram = await Promise.all(
        programs.map(async program => {
            const { enrollments } = await api.tracker.enrollments
                .get({
                    trackedEntity: teiId,
                    program,
                    fields: { enrollment: true, orgUnit: true, followUp: true, notes: true },
                    paging: false,
                })
                .getData();
            const { events } = await api.tracker.events
                .get({
                    trackedEntity: teiId,
                    program,
                    // d2-api types events without completedAt, so the plugin's own codec reads them.
                    fields: { $all: true },
                    paging: false,
                })
                .getData();
            return { enrollments, events: events.map(parseEvent) };
        })
    );
    if (!trackedEntity) throw new Error(`the tracked entity ${teiId} cannot be read back`);
    return {
        trackedEntity,
        enrollments: perProgram.flatMap(read => read.enrollments),
        events: perProgram.flatMap(read => read.events),
    };
};

const title = "MoveD2Repository against a Sierra Leone demo (DHIS2 2.42 or 2.43)";

describe.skipIf(missing.length > 0)(
    missing.length > 0 ? `${title} (skipped: ${missing.join(", ")} not set)` : title,
    { timeout: 120_000 },
    () => {
        const seed = sierraLeoneSeed();
        beforeAll(() => seed.create(admin()));
        afterAll(() => seed.remove(admin()));

        it(`moves a patient with two programs, every one of its ${seed.twoPrograms.events} events, keeping followUp, notes and a completion made meanwhile`, async () => {
            const { teiId, programA, programB, enrollmentA, events } = seed.twoPrograms;
            const programs = [programA, programB];
            const move = moveAs(seed.moveUser);
            const request = {
                teiId,
                current: { program: programA, to: destination },
                others: new Map([[programB, destination]]),
            };

            expect((await move.preview.execute(request)).kind).toBe("ready");
            const active = (await readBack(teiId, programs)).events.find(
                e => e.status === "ACTIVE"
            );
            // Generic: d2-api's api.tracker.post types an event with every collection, dataValues included.
            await admin()
                .post(
                    "/tracker",
                    { async: false, importStrategy: "UPDATE" },
                    { events: [{ ...active, status: "COMPLETED" }] }
                )
                .getData();
            expect(await move.execute.execute(request)).toEqual({ kind: "moved" });

            const after = await readBack(teiId, programs);
            expect(after.events.find(e => e.event === active?.event)?.status).toBe("COMPLETED");
            const enrollment = after.enrollments.find(e => e.enrollment === enrollmentA);
            expect(after.trackedEntity.orgUnit).toBe(destination);
            expect(after.enrollments.map(e => e.orgUnit)).toEqual([destination, destination]);
            expect([
                after.events.length,
                after.events.every(e => e.orgUnit === destination),
            ]).toEqual([events, true]);
            expect(
                (after.trackedEntity.programOwners ?? []).map(o => [o.program, o.orgUnit]).sort()
            ).toEqual(
                [
                    [programA, destination],
                    [programB, destination],
                ].sort()
            );
            expect([enrollment?.followUp, enrollment?.notes?.map(note => note.value)]).toEqual([
                true,
                [keptNote],
            ]);
            expect(isInterrupted(await move.getContext.execute(teiId))).toBe(false);
        });

        it("moves a completed event of a blocking stage and leaves it completed with its completedAt (E1326)", async () => {
            const { teiId, program, event } = seed.lockedStage;
            const move = moveAs(seed.uncompleteUser);
            const request = {
                teiId,
                current: { program, to: destination },
                others: new Map<string, string>(),
            };
            const storedEvent = async () =>
                (await readBack(teiId, [program])).events.find(e => e.event === event);
            const before = await storedEvent();
            // The completion the move must keep: DHIS2 stamps it when the seed is imported.
            expect([before?.status, typeof before?.completedAt]).toEqual(["COMPLETED", "string"]);

            expect((await move.preview.execute(request)).kind).toBe("ready");
            expect(await move.execute.execute(request)).toEqual({ kind: "moved" });

            const after = await storedEvent();
            expect([after?.orgUnit, after?.status, after?.completedAt?.slice(0, 19)]).toEqual([
                destination,
                "COMPLETED",
                before?.completedAt?.slice(0, 19),
            ]);
            const pending = await admin().dataStore(namespace).get(`pending-${teiId}`).getData();
            expect(pending).toBeUndefined();
        });
    }
);
