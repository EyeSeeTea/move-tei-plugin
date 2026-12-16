// @vitest-environment node
import { describe, expect, it } from "vitest";
import { ExecuteMoveUseCase } from "../../../domain/usecases/ExecuteMoveUseCase";
import { GetMoveContextUseCase } from "../../../domain/usecases/GetMoveContextUseCase";
import { PreviewMoveUseCase } from "../../../domain/usecases/PreviewMoveUseCase";
import { D2Api } from "../../../types/d2-api";
import { MoveD2Repository } from "../MoveD2Repository";

type Seed = {
    moveTwoPrograms: { teiId: string; programA: string; programB: string; enrollmentA: string };
    moveLockedStage: { teiId: string; program: string; event: string; completedAt: string };
    origin: string;
    destination: string;
};

const base = process.env.MOVE_IT_BASE ?? "";
const seed: Seed | undefined = process.env.MOVE_IT_SEED
    ? JSON.parse(process.env.MOVE_IT_SEED)
    : undefined;
const password = process.env.MOVE_IT_PASSWORD ?? "";
const namespace = "ocba-move-tei";

const apiAs = (username: string, userPassword: string) =>
    new D2Api({ baseUrl: base, auth: { username, password: userPassword }, backend: "xhr" });
const admin = () => apiAs("admin", "district");

const moveAs = (username: string) => {
    const repository = new MoveD2Repository(apiAs(username, password), { namespace });
    return {
        getContext: new GetMoveContextUseCase(repository),
        preview: new PreviewMoveUseCase(repository),
        execute: new ExecuteMoveUseCase(repository),
    };
};

type Stored = {
    orgUnit: string;
    status: string;
    completedAt?: string;
    followUp?: boolean;
    notes?: { value: string }[];
    programOwners?: { program: string; orgUnit: string }[];
};

const readBack = async (teiId: string) => {
    const api = admin();
    const trackedEntity = await api
        .get<Stored>(`/tracker/trackedEntities/${teiId}`, { fields: "*" })
        .getData();
    const enrollments = await api
        .get<{ enrollments: (Stored & { enrollment: string })[] }>("/tracker/enrollments", {
            trackedEntity: teiId,
            fields: "*",
            paging: false,
        })
        .getData();
    const events = await api
        .get<{ events: (Stored & { event: string })[] }>("/tracker/events", {
            trackedEntity: teiId,
            fields: "*",
            paging: false,
        })
        .getData();
    return { trackedEntity, enrollments: enrollments.enrollments, events: events.events };
};

describe.skipIf(!base || !seed)(
    "MoveD2Repository against a DHIS2 2.42.7.1 instance",
    { timeout: 60_000 },
    () => {
        const s = seed as Seed;

        it("moves a patient with two programs, every one of its 62 events, keeping followUp, notes and a completion made meanwhile", async () => {
            const { teiId, programA, programB, enrollmentA } = s.moveTwoPrograms;
            const move = moveAs("mt_move_user");
            const request = {
                teiId,
                current: { program: programA, to: s.destination },
                others: new Map([[programB, s.destination]]),
            };

            expect((await move.preview.execute(request)).kind).toBe("ready");
            const active = (await readBack(teiId)).events.find(e => e.status === "ACTIVE");
            await admin()
                .post(
                    "/tracker",
                    { async: false, importStrategy: "UPDATE" },
                    { events: [{ ...active, status: "COMPLETED" }] }
                )
                .getData();
            expect(await move.execute.execute(request)).toEqual({ kind: "moved" });

            const after = await readBack(teiId);
            expect(after.events.find(e => e.event === active?.event)?.status).toBe("COMPLETED");
            const enrollment = after.enrollments.find(e => e.enrollment === enrollmentA);
            expect(after.trackedEntity.orgUnit).toBe(s.destination);
            expect(after.enrollments.map(e => e.orgUnit)).toEqual([s.destination, s.destination]);
            expect([
                after.events.length,
                after.events.every(e => e.orgUnit === s.destination),
            ]).toEqual([62, true]);
            expect(
                (after.trackedEntity.programOwners ?? []).map(o => [o.program, o.orgUnit]).sort()
            ).toEqual(
                [
                    [programA, s.destination],
                    [programB, s.destination],
                ].sort()
            );
            expect([enrollment?.followUp, enrollment?.notes?.map(note => note.value)]).toEqual([
                true,
                ["MT note kept by the move"],
            ]);
            expect((await move.getContext.execute(teiId)).interrupted).toBe(false);
        });

        it("moves a completed event of a blocking stage and leaves it completed with its completedAt (E1326)", async () => {
            const { teiId, program, event, completedAt } = s.moveLockedStage;
            const move = moveAs("mt_move_user_uncomplete");
            const request = {
                teiId,
                current: { program, to: s.destination },
                others: new Map<string, string>(),
            };

            expect((await move.preview.execute(request)).kind).toBe("ready");
            expect(await move.execute.execute(request)).toEqual({ kind: "moved" });

            const stored = (await readBack(teiId)).events.find(e => e.event === event);
            expect([stored?.orgUnit, stored?.status, stored?.completedAt?.slice(0, 19)]).toEqual([
                s.destination,
                "COMPLETED",
                completedAt.slice(0, 19),
            ]);
            const pending = await admin()
                .request<unknown>({
                    method: "get",
                    url: `/dataStore/${namespace}/pending-${teiId}`,
                    validateStatus: () => true,
                })
                .response();
            expect(pending.status).toBe(404);
        });
    }
);
