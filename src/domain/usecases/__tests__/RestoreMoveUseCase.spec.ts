import { describe, expect, it } from "vitest";
import { MoveProblem } from "../../entities/MoveProblem";
import { context, teiId } from "../../entities/__tests__/moveFixtures";
import { GetMoveContextUseCase } from "../GetMoveContextUseCase";
import { RestoreMoveUseCase } from "../RestoreMoveUseCase";
import { fakeMoveRepository } from "./fakeMoveRepository";

describe("GetMoveContextUseCase", () => {
    it("returns the context the repository reads", async () => {
        const interrupted = context({ pendingMove: { idle: true, unfinishedWork: true } });

        expect(
            await new GetMoveContextUseCase(fakeMoveRepository({ context: interrupted })).execute(
                teiId
            )
        ).toBe(interrupted);
    });
});

describe("RestoreMoveUseCase", () => {
    it("restores the patient and returns what could not be left consistent", async () => {
        const leftover: MoveProblem = { kind: "owner-not-updated", program: "ProgramSV001" };
        const repository = fakeMoveRepository({ context: context(), restoreProblems: [leftover] });

        const problems = await new RestoreMoveUseCase(repository).execute(teiId);

        expect(problems).toEqual([leftover]);
        expect(repository.received.restore).toEqual([teiId]);
    });
});
