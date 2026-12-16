import { NotMovableReason } from "./MoveProblem";
import { ProgramId } from "./Ref";
import { Enrollment, OrgUnit, Program, TrackedEntity } from "./Tracker";

export type NotMovableProgram = Readonly<{ program: ProgramId; reason: NotMovableReason }>;

export type MoveContext = Readonly<{
    trackedEntity: TrackedEntity;
    enrollments: ReadonlyArray<Enrollment>;
    programs: ReadonlyArray<Program>;
    orgUnits: ReadonlyArray<OrgUnit>;
    interrupted: boolean;
    notMovable: ReadonlyArray<NotMovableProgram>;
    registrationMovable: boolean;
}>;
