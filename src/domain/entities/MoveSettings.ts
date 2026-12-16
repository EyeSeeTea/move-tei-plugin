import { Id } from "./Ref";

export type MoveSettings = Readonly<{
    allowedMoveRoles: ReadonlyArray<Id>;
}>;
