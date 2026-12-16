import { MoveContext, NotMovableProgram } from "../../domain/entities/MoveContext";
import { NotMovableReason } from "../../domain/entities/MoveProblem";
import { Id, OrgUnitId, ProgramId } from "../../domain/entities/Ref";
import { OrgUnit } from "../../domain/entities/Tracker";
import { D2OrgUnit, D2Program, TrackerRead } from "./D2Tracker";
import { hasPendingWork, isIdle, PendingRecord, pendingWorkOf } from "./PendingRecord";

export type EventCount = Readonly<{
    enrollment: Id;
    read: number;
    foreign: number;
    total: number;
}>;

export type ContextSources = Readonly<{
    read: TrackerRead;
    eventCounts: ReadonlyArray<EventCount>;
    programs: ReadonlyArray<D2Program>;
    orgUnitsOutsidePrograms: ReadonlyArray<D2OrgUnit>;
    registrationWritable: boolean;
    pending: PendingRecord | undefined;
    now: Date;
}>;

const notMovableReason = (
    program: D2Program | undefined,
    incomplete: boolean
): NotMovableReason | undefined => {
    // An inaccessible stage hides its events from the read and from pager.total alike (T24), so it
    // goes first: reading again would not help.
    if (!program) return "no-program-metadata";
    if (program.programStages.some(stage => !stage.access.data.read)) return "no-stage-access";
    if (!program.access.data.write || program.programStages.some(stage => !stage.access.data.write))
        return "no-data-write";
    if (incomplete) return "read-mismatch";
    return undefined;
};

const programOrgUnits = (programs: ReadonlyArray<D2Program>): ReadonlyArray<D2OrgUnit> =>
    programs.flatMap(program => program.organisationUnits);

export const missingOrgUnitIds = (
    read: TrackerRead,
    programs: ReadonlyArray<D2Program>
): ReadonlyArray<OrgUnitId> => {
    const known = new Set(programOrgUnits(programs).map(orgUnit => orgUnit.id));
    const named = [
        read.trackedEntity.orgUnit,
        ...read.enrollments.map(enrollment => enrollment.orgUnit),
    ];
    return [...new Set(named)].filter(id => !known.has(id));
};

const toOrgUnits = (d2OrgUnits: ReadonlyArray<D2OrgUnit>): ReadonlyArray<OrgUnit> => [
    ...new Map(
        d2OrgUnits.map(orgUnit => [
            orgUnit.id,
            { id: orgUnit.id, name: orgUnit.displayName, path: orgUnit.path },
        ])
    ).values(),
];

export const toMoveContext = (sources: ContextSources): MoveContext => {
    const { read, eventCounts, programs, pending, now } = sources;
    const programById = new Map(programs.map(program => [program.id, program]));
    const stageNames = new Map(
        programs.flatMap(program =>
            program.programStages.map(stage => [stage.id, stage.displayName] as const)
        )
    );
    const incompleteEnrollments = new Set(
        eventCounts
            .filter(count => count.foreign > 0 || count.read !== count.total)
            .map(count => count.enrollment)
    );
    const enrolledPrograms: ReadonlyArray<ProgramId> = [
        ...new Set(read.enrollments.map(enrollment => enrollment.program)),
    ];
    const enrolledMetadata = enrolledPrograms.flatMap(programId => {
        const program = programById.get(programId);
        return program ? [program] : [];
    });

    const notMovable: ReadonlyArray<NotMovableProgram> = enrolledPrograms.flatMap(programId => {
        const incomplete = read.enrollments.some(
            enrollment =>
                enrollment.program === programId && incompleteEnrollments.has(enrollment.enrollment)
        );
        const reason = notMovableReason(programById.get(programId), incomplete);
        return reason ? [{ program: programId, reason }] : [];
    });

    return {
        trackedEntity: {
            id: read.trackedEntity.trackedEntity,
            orgUnit: read.trackedEntity.orgUnit,
        },
        enrollments: read.enrollments.map(enrollment => ({
            id: enrollment.enrollment,
            program: enrollment.program,
            orgUnit: enrollment.orgUnit,
            events: read.events
                .filter(event => event.enrollment === enrollment.enrollment)
                .map(event => ({
                    id: event.event,
                    orgUnit: event.orgUnit,
                    stageName: stageNames.get(event.programStage) ?? event.programStage,
                    occurredAt: event.occurredAt,
                })),
        })),
        programs: enrolledMetadata.map(program => ({
            id: program.id,
            name: program.displayName,
            orgUnits: program.organisationUnits.map(orgUnit => orgUnit.id),
        })),
        orgUnits: toOrgUnits([
            ...programOrgUnits(enrolledMetadata),
            ...sources.orgUnitsOutsidePrograms,
        ]),
        interrupted:
            pending !== undefined &&
            isIdle(pending, now) &&
            hasPendingWork(pendingWorkOf(pending, read)),
        notMovable,
        registrationMovable: sources.registrationWritable,
    };
};
