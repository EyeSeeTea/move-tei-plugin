import { Id, OrgUnitId, ProgramId } from "./Ref";

export const lockedReasons = ["expired-period", "completion-expired", "needs-reopen"] as const;

export type LockedReason = (typeof lockedReasons)[number];

export const notMovableReasons = [
    "no-data-write",
    "no-stage-access",
    "read-mismatch",
    "no-program-metadata",
] as const;

export type NotMovableReason = (typeof notMovableReasons)[number];

/**
 * What can stop or interrupt a move. Business problems (`locked-event`, `not-enrolled`…) sit next to
 * some that come from how DHIS2 imports tracker data (`completion-blocked`, `owner-not-updated`,
 * `not-at-destination`, `other` with the importer's code). This is a deliberate design decision: the
 * plugin only exists for DHIS2, and a separate translation layer would add code without a second
 * backend to justify it. Revisit it if the backend, or the way DHIS2 reports errors, changes.
 */
export type MoveProblem =
    | Readonly<{ kind: "locked-event"; event: Id; program: ProgramId; reason: LockedReason }>
    | Readonly<{ kind: "program-not-assigned"; program: ProgramId; orgUnit: OrgUnitId }>
    | Readonly<{ kind: "no-write-access"; orgUnit: OrgUnitId }>
    | Readonly<{ kind: "program-not-movable"; program: ProgramId; reason: NotMovableReason }>
    | Readonly<{ kind: "registration-not-movable" }>
    | Readonly<{ kind: "not-enrolled"; program: ProgramId }>
    /** `missingField` names, for the user, the required field DHIS2 found empty when completing the event. */
    | Readonly<{ kind: "completion-blocked"; event: Id; program: ProgramId; missingField: string }>
    | Readonly<{ kind: "owner-not-updated"; program: ProgramId }>
    | Readonly<{ kind: "not-at-destination"; ids: ReadonlyArray<Id> }>
    | Readonly<{ kind: "move-in-progress" }>
    | Readonly<{ kind: "other"; code: string; message: string }>;

export const unexpectedProblem = (error: unknown): MoveProblem => ({
    kind: "other",
    code: "unexpected",
    message: error instanceof Error ? error.message : String(error),
});
