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
    applyResult?: ApplyResult;
    restoreProblems?: ReadonlyArray<MoveProblem>;
}>;

export const fakeMoveRepository = (options: Options): FakeMoveRepository => {
    const received: FakeMoveRepository["received"] = { validate: [], apply: [], restore: [] };
    const readable = options.context.trackedEntity.id;

    return {
        received,
        // Only the patient of its context: a use case that asks for another one fails its test.
        getContext: async teiId => {
            if (teiId !== readable)
                throw new Error(`fakeMoveRepository reads ${readable}, not ${teiId}`);
            return options.context;
        },
        validate: async plan => {
            received.validate.push(plan);
            return options.validateProblems ?? [];
        },
        apply: async plan => {
            received.apply.push(plan);
            return options.applyResult ?? { kind: "applied" };
        },
        restore: async teiId => {
            received.restore.push(teiId);
            return options.restoreProblems ?? [];
        },
    };
};
