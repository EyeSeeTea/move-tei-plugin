import { describe, expect, it } from "vitest";
import { MoveProblem } from "../../entities/MoveProblem";
import {
    context,
    mh,
    mhDestination,
    noDataWrite,
    request,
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

        expect(repository.received.validate).toHaveLength(1);
        expect(preview).toEqual({ kind: "ready", plan: repository.received.validate[0] });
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
            context: context({ notMovable: [noDataWrite(mh)] }),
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
