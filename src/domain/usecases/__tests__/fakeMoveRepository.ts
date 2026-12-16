import { MoveContext } from "../../entities/MoveContext";
import { MovePlan } from "../../entities/MovePlan";
import { MoveProblem } from "../../entities/MoveProblem";
import { ApplyResult } from "../../entities/MoveResult";
import { Id } from "../../entities/Ref";
import { MoveRepository } from "../../repositories/MoveRepository";

export type FakeMoveRepository = MoveRepository & {
    readonly received: { validate: MovePlan[]; apply: MovePlan[]; restore: Id[] };
};

type Options = Readonly<{
    context: MoveContext;
    validateProblems?: ReadonlyArray<MoveProblem>;
    applyResults?: ReadonlyArray<ApplyResult>;
    restoreProblems?: ReadonlyArray<MoveProblem>;
}>;

export const fakeMoveRepository = (options: Options): FakeMoveRepository => {
    const received: FakeMoveRepository["received"] = { validate: [], apply: [], restore: [] };
    const applyResults = options.applyResults ?? [{ kind: "applied" }];

    return {
        received,
        getContext: async () => options.context,
        validate: async plan => {
            received.validate.push(plan);
            return options.validateProblems ?? [];
        },
        apply: async plan => {
            received.apply.push(plan);
            const result = applyResults[Math.min(received.apply.length, applyResults.length) - 1];
            if (!result) throw new Error("fakeMoveRepository needs at least one apply result");
            return result;
        },
        restore: async teiId => {
            received.restore.push(teiId);
            return options.restoreProblems ?? [];
        },
    };
};
