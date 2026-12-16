import { Id, OrgUnitId, ProgramId } from "./Ref";

export type ProgramDestination = Readonly<{ program: ProgramId; to: OrgUnitId }>;

export type MoveRequest = Readonly<{
    teiId: Id;
    current: ProgramDestination;
    others: ReadonlyMap<ProgramId, OrgUnitId>;
}>;
