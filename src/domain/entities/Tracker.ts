import { Id, OrgUnitId, ProgramId } from "./Ref";

/** `stageName` and `occurredAt` only name the event to the user. */
export type TrackerEvent = Readonly<{
    id: Id;
    orgUnit: OrgUnitId;
    stageName: string;
    occurredAt: string | undefined;
}>;

export type Enrollment = Readonly<{
    id: Id;
    program: ProgramId;
    orgUnit: OrgUnitId;
    events: ReadonlyArray<TrackerEvent>;
}>;

export type TrackedEntity = Readonly<{ id: Id; orgUnit: OrgUnitId }>;

export type OrgUnit = Readonly<{ id: OrgUnitId; name: string; path: string }>;

export type Program = Readonly<{
    id: ProgramId;
    name: string;
    orgUnits: ReadonlyArray<OrgUnitId>;
}>;
