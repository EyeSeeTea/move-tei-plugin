import { MoveContext } from "../entities/MoveContext";
import { MovePlan } from "../entities/MovePlan";
import { MoveProblem } from "../entities/MoveProblem";
import { ApplyResult } from "../entities/MoveResult";
import { Id } from "../entities/Ref";

export interface MoveRepository {
    /** The facts the move rules need: access, whether each enrollment was read in full, the pending move. */
    getContext(teiId: Id): Promise<MoveContext>;
    /** Dry run. An empty list means the plan is valid. */
    validate(plan: MovePlan): Promise<ReadonlyArray<MoveProblem>>;
    /**
     * The whole write: data, owner and the final check. Calling it again finishes an interrupted move.
     * That retry protocol belongs to the DHIS2 implementation (a pending record in the datastore) and
     * is part of this contract on purpose, for the same reason as the DHIS2 problems in MoveProblem.
     */
    apply(plan: MovePlan): Promise<ApplyResult>;
    /** Leaves an interrupted move consistent where it stands, without moving anything else. */
    restore(teiId: Id): Promise<ReadonlyArray<MoveProblem>>;
}
