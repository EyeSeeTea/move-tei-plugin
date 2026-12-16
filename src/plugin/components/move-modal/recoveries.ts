import { MoveProblem, NotMovableReason } from "../../../domain/entities/MoveProblem";
import { FailedMove } from "./move-modal-state";

/** The ways out of a failure, in the order their buttons appear. */
export const recoveries = ["back", "reload", "retry"] as const;

export type Recovery = (typeof recoveries)[number];

const notMovableRecovery: Readonly<Record<NotMovableReason, Recovery>> = {
    "no-data-write": "back",
    "no-stage-access": "back",
    "read-mismatch": "reload",
    "no-program-metadata": "back",
};

const recoveryOf = (problem: MoveProblem): Recovery => {
    switch (problem.kind) {
        case "program-not-assigned":
        case "no-write-access":
        case "locked-event":
        case "completion-blocked":
            return "back";
        case "program-not-movable":
            return notMovableRecovery[problem.reason];
        case "not-enrolled":
        case "registration-not-movable":
            return "reload";
        case "owner-not-updated":
        case "not-at-destination":
        case "move-in-progress":
        case "other":
            return "retry";
    }
};

export const recoveriesOf = (problems: ReadonlyArray<MoveProblem>): ReadonlyArray<Recovery> => {
    const needed = new Set(problems.map(recoveryOf));
    return recoveries.filter(recovery => needed.has(recovery));
};

/** An interrupted move left a record behind, and only running it again finishes it. */
export const recoveriesOfFailedMove = (result: FailedMove): ReadonlyArray<Recovery> =>
    result.kind === "interrupted" ? ["retry"] : recoveriesOf(result.problems);
