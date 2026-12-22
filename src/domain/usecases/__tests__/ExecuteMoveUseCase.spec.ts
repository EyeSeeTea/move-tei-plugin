import { describe, expect, it } from "vitest";
import { MoveProblem } from "../../entities/MoveProblem";
import { ApplyResult } from "../../entities/MoveResult";
import {
    context,
    registrationReadOnly,
    request,
    sv,
    svDestination,
} from "../../entities/__tests__/moveFixtures";
import { ExecuteMoveUseCase } from "../ExecuteMoveUseCase";
import { fakeMoveRepository } from "./fakeMoveRepository";

const ownerProblem: MoveProblem = { kind: "owner-not-updated", program: sv };
const inProgress: MoveProblem = { kind: "move-in-progress" };

describe("ExecuteMoveUseCase", () => {
    it("moves when the repository applies the plan", async () => {
        const repository = fakeMoveRepository({ context: context() });

        const result = await new ExecuteMoveUseCase(repository).execute(request());

        expect(result).toEqual({ kind: "moved" });
        expect(repository.received.apply.map(plan => plan.trackedEntityOrgUnit.to)).toEqual([
            svDestination,
        ]);
    });

    it.each<ApplyResult>([
        { kind: "rejected", problems: [inProgress] },
        { kind: "interrupted", problems: [ownerProblem] },
    ])("passes $kind through with its problems", async applyResult => {
        const repository = fakeMoveRepository({ context: context(), applyResult });

        const result = await new ExecuteMoveUseCase(repository).execute(request());

        expect(result).toEqual(applyResult);
    });

    it("never writes when the fresh read cannot be planned", async () => {
        const repository = fakeMoveRepository({ context: context(registrationReadOnly) });

        const result = await new ExecuteMoveUseCase(repository).execute(request());

        expect(result).toEqual({
            kind: "invalid",
            problems: [{ kind: "registration-not-movable" }],
        });
        expect(repository.received.apply).toEqual([]);
    });
});
