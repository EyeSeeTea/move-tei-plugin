import { MoveContext, NotMovableProgram } from "../MoveContext";
import { MoveRequest } from "../MoveRequest";
import { Enrollment } from "../Tracker";

export const teiId = "TrackedEnt01";
export const registration = "OrgUnitRegst";
export const origin = "OrgUnitOrig1";
export const otherOrigin = "OrgUnitOrig2";
export const svDestination = "OrgUnitDstSV";
export const mhDestination = "OrgUnitDstMH";

export const sv = "ProgramSV001";
export const mh = "ProgramMH001";
export const mhGroup = "ProgramMHG01";

export const enrollment = (
    id: string,
    program: string,
    eventIds: ReadonlyArray<string>,
    orgUnit = origin
): Enrollment => ({
    id,
    program,
    orgUnit,
    events: eventIds.map(eventId => ({
        id: eventId,
        orgUnit,
        stageName: "Consultation",
        occurredAt: "2026-11-02T00:00:00.000",
    })),
});

export const svCompleted = enrollment("EnrollSV000", sv, ["EventSV0000"], otherOrigin);
export const svEnrollment = enrollment("EnrollSV001", sv, ["EventSV0001", "EventSV0002"]);
export const mhCompleted = enrollment("EnrollMH001", mh, ["EventMH0001"], otherOrigin);
export const mhActive = enrollment("EnrollMH002", mh, ["EventMH0002", "EventMH0003"]);
export const mhGroupEnrollment = enrollment("EnrollMHG01", mhGroup, ["EventMHG001"]);

export const context = (overrides: Partial<MoveContext> = {}): MoveContext => ({
    trackedEntity: { id: teiId, orgUnit: registration },
    enrollments: [mhCompleted, svCompleted, mhGroupEnrollment, svEnrollment, mhActive],
    programs: [],
    orgUnits: [],
    interrupted: false,
    notMovable: [],
    registrationMovable: true,
    ...overrides,
});

export const request = (others: ReadonlyArray<readonly [string, string]> = []): MoveRequest => ({
    teiId,
    current: { program: sv, to: svDestination },
    others: new Map(others),
});

export const noDataWrite = (program: string): NotMovableProgram => ({
    program,
    reason: "no-data-write",
});
