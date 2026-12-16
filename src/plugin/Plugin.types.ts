import { Id, OrgUnitId, ProgramId } from "../domain/entities/Ref";

export type EnrollmentPluginProps = Readonly<{
    programId: ProgramId;
    orgUnitId: OrgUnitId;
    enrollmentId: Id;
    teiId: Id;
    programStageId?: Id;
    eventId?: Id;
    navigate: (url: string) => void;
}>;
