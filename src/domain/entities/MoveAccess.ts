import { OrgUnitId } from "./Ref";

export const deniedReasons = ["no-settings", "settings-unreadable", "role-not-allowed"] as const;

export type DeniedReason = (typeof deniedReasons)[number];

export type MoveAccess =
    | Readonly<{ kind: "denied"; reason: DeniedReason }>
    | Readonly<{
          kind: "allowed";
          canEditExpired: boolean;
          canReopenCompleted: boolean;
          captureRoots: ReadonlyArray<OrgUnitId>;
      }>;
