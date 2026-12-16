import { describe, expect, it } from "vitest";
import { MoveProblem } from "../../entities/MoveProblem";
import { context, registrationReadOnly, request } from "../../entities/__tests__/moveFixtures";
import { ExecuteMoveUseCase } from "../ExecuteMoveUseCase";
import { fakeMoveRepository } from "./fakeMoveRepository";

const ownerProblem: MoveProblem = { kind: "owner-not-updated", program: "ProgramSV001" };
const inProgress: MoveProblem = { kind: "move-in-progress" };

describe("ExecuteMoveUseCase", () => {
    it("moves when the repository applies the plan", async () => {
        const repository = fakeMoveRepository({ context: context() });

        const result = await new ExecuteMoveUseCase(repository).execute(request());

        expect(result).toEqual({ kind: "moved" });
        expect(repository.received.apply.map(plan => plan.trackedEntityOrgUnit.to)).toEqual([
            "OrgUnitDstSV",
        ]);
    });

    it("passes rejected and interrupted through with their problems", async () => {
        const rejected = fakeMoveRepository({
            context: context(),
            applyResults: [{ kind: "rejected", problems: [inProgress] }],
        });
        const interrupted = fakeMoveRepository({
            context: context(),
            applyResults: [{ kind: "interrupted", problems: [ownerProblem] }],
        });

        const results = await Promise.all([
            new ExecuteMoveUseCase(rejected).execute(request()),
            new ExecuteMoveUseCase(interrupted).execute(request()),
        ]);

        expect(results).toEqual([
            { kind: "rejected", problems: [inProgress] },
            { kind: "interrupted", problems: [ownerProblem] },
        ]);
    });

    it("finishes an interrupted move when it runs again with the same request", async () => {
        const repository = fakeMoveRepository({
            context: context(),
            applyResults: [{ kind: "interrupted", problems: [ownerProblem] }, { kind: "applied" }],
        });
        const executeMove = new ExecuteMoveUseCase(repository);

        const first = await executeMove.execute(request());
        const retry = await executeMove.execute(request());

        expect([first.kind, retry.kind]).toEqual(["interrupted", "moved"]);
        expect(repository.received.apply).toHaveLength(2);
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
