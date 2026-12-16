import { describe, expect, it } from "vitest";
import { MoveProblem } from "../../entities/MoveProblem";
import { MovePlan } from "../../entities/MovePlan";
import {
    context,
    mh,
    mhDestination,
    noDataWrite,
    origin,
    otherOrigin,
    registration,
    request,
    sv,
    svDestination,
    teiId,
} from "../../entities/__tests__/moveFixtures";
import { PreviewMoveUseCase } from "../PreviewMoveUseCase";
import { fakeMoveRepository } from "./fakeMoveRepository";

const lockedEvent: MoveProblem = {
    kind: "locked-event",
    event: "EventSV0001",
    program: "ProgramSV001",
    reason: "expired-period",
};

describe("PreviewMoveUseCase", () => {
    it("is ready with the plan when the dry run finds no problems", async () => {
        const repository = fakeMoveRepository({ context: context() });

        const preview = await new PreviewMoveUseCase(repository).execute(request());

        const plan: MovePlan = {
            trackedEntity: teiId,
            currentProgram: sv,
            trackedEntityOrgUnit: { from: registration, to: svDestination },
            moves: [
                {
                    program: sv,
                    enrollment: "EnrollSV000",
                    from: otherOrigin,
                    to: svDestination,
                    events: ["EventSV0000"],
                },
                {
                    program: sv,
                    enrollment: "EnrollSV001",
                    from: origin,
                    to: svDestination,
                    events: ["EventSV0001", "EventSV0002"],
                },
            ],
        };
        expect([preview, repository.received.validate]).toEqual([{ kind: "ready", plan }, [plan]]);
    });

    it("is invalid with the problems of the dry run", async () => {
        const repository = fakeMoveRepository({
            context: context(),
            validateProblems: [lockedEvent],
        });

        const preview = await new PreviewMoveUseCase(repository).execute(request());

        expect(preview).toEqual({ kind: "invalid", problems: [lockedEvent] });
    });

    it("never reaches the dry run when the fresh read cannot be planned", async () => {
        const repository = fakeMoveRepository({
            context: context(noDataWrite(mh)),
        });

        const preview = await new PreviewMoveUseCase(repository).execute(
            request([[mh, mhDestination]])
        );

        expect(preview).toEqual({
            kind: "invalid",
            problems: [{ kind: "program-not-movable", program: mh, reason: "no-data-write" }],
        });
        expect(repository.received.validate).toEqual([]);
    });
});
