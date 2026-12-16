import { MoveContext } from "../../domain/entities/MoveContext";
import { MovePlan } from "../../domain/entities/MovePlan";
import { MoveProblem } from "../../domain/entities/MoveProblem";
import { ApplyResult } from "../../domain/entities/MoveResult";
import { Id } from "../../domain/entities/Ref";
import { MoveRepository } from "../../domain/repositories/MoveRepository";

export const testCaptureRoot = "TestRootOU1";
const origin = "TestOrgUnit";
const destination = "TestDestina";

export class MoveTestRepository implements MoveRepository {
    async getContext(teiId: Id): Promise<MoveContext> {
        return {
            trackedEntity: { id: teiId, orgUnit: origin, writable: true },
            enrollments: [
                {
                    id: "TestEnrollm",
                    program: "TestProgram",
                    orgUnit: origin,
                    events: [
                        {
                            id: "TestEvent01",
                            orgUnit: origin,
                            stageName: "Test stage",
                            occurredAt: "2026-11-02T00:00:00.000",
                        },
                    ],
                    allEventsRead: true,
                },
            ],
            programs: [
                {
                    id: "TestProgram",
                    name: "Test program",
                    orgUnits: [origin, destination],
                    access: { dataRead: true, dataWrite: true },
                },
            ],
            orgUnits: [
                { id: origin, name: "Test origin", path: `/${testCaptureRoot}/${origin}` },
                {
                    id: destination,
                    name: "Test destination",
                    path: `/${testCaptureRoot}/${destination}`,
                },
            ],
            pendingMove: undefined,
        };
    }

    async validate(_plan: MovePlan): Promise<ReadonlyArray<MoveProblem>> {
        return [];
    }

    async apply(_plan: MovePlan): Promise<ApplyResult> {
        return { kind: "applied" };
    }

    async restore(_teiId: Id): Promise<ReadonlyArray<MoveProblem>> {
        return [];
    }
}
