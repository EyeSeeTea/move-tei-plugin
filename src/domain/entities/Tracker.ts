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
    /** The read brought every event of the enrollment, and only its own. */
    allEventsRead: boolean;
}>;

/** `writable`: the user can change the registration. */
export type TrackedEntity = Readonly<{ id: Id; orgUnit: OrgUnitId; writable: boolean }>;

export type OrgUnit = Readonly<{ id: OrgUnitId; name: string; path: string }>;

export const pathIdsOf = (orgUnit: OrgUnit): ReadonlyArray<OrgUnitId> =>
    orgUnit.path.split("/").filter(id => id !== "");

/** The user's data access across the program and every one of its stages. */
export type ProgramAccess = Readonly<{ dataRead: boolean; dataWrite: boolean }>;

export type Program = Readonly<{
    id: ProgramId;
    name: string;
    orgUnits: ReadonlyArray<OrgUnitId>;
    access: ProgramAccess;
}>;
