import { describe, expect, it } from "vitest";
import { MoveProblem } from "../../entities/MoveProblem";
import { context, teiId } from "../../entities/__tests__/moveFixtures";
import { GetMoveContextUseCase } from "../GetMoveContextUseCase";
import { RestoreMoveUseCase } from "../RestoreMoveUseCase";
import { fakeMoveRepository } from "./fakeMoveRepository";

describe("GetMoveContextUseCase", () => {
    // The fake only reads its own patient, so this fails if the use case asks for another one.
    it("reads the context of the patient it is asked for", async () => {
        const read = context();

        expect(
            await new GetMoveContextUseCase(fakeMoveRepository({ context: read })).execute(teiId)
        ).toBe(read);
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
