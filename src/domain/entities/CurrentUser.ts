import { Id, OrgUnitId } from "./Ref";

export type CurrentUser = Readonly<{
    id: Id;
    userRoleIds: ReadonlyArray<Id>;
    canEditExpired: boolean;
    canReopenCompleted: boolean;
    captureRoots: ReadonlyArray<OrgUnitId>;
}>;
