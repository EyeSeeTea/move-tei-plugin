import { MoveContext } from "../../domain/entities/MoveContext";
import { OrgUnitId, ProgramId } from "../../domain/entities/Ref";
import { OrgUnit, ProgramAccess } from "../../domain/entities/Tracker";
import { D2OrgUnit, D2Program, TrackerRead } from "./D2Tracker";
import { hasPendingWork, isIdle, PendingRecord, pendingWorkOf } from "./PendingRecord";

/**
 * The events of one program read for the tracked entity, and the server's total. They differ when the
 * server ignored the filter (T21) or a page repeated an event, which means another one was skipped.
 */
export type EventCount = Readonly<{ program: ProgramId; read: number; total: number }>;

export type ContextSources = Readonly<{
    read: TrackerRead;
    eventCounts: ReadonlyArray<EventCount>;
    programs: ReadonlyArray<D2Program>;
    orgUnitsOutsidePrograms: ReadonlyArray<D2OrgUnit>;
    registrationWritable: boolean;
    pending: PendingRecord | undefined;
    now: Date;
}>;

const accessOf = (program: D2Program): ProgramAccess => ({
    dataRead: program.programStages.every(stage => stage.access.data.read),
    dataWrite:
        program.access.data.write && program.programStages.every(stage => stage.access.data.write),
});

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
    const partlyReadPrograms = new Set(
        eventCounts.filter(count => count.read !== count.total).map(count => count.program)
    );
    const enrolledPrograms: ReadonlyArray<ProgramId> = [
        ...new Set(read.enrollments.map(enrollment => enrollment.program)),
    ];
    const enrolledMetadata = enrolledPrograms.flatMap(programId => {
        const program = programById.get(programId);
        return program ? [program] : [];
    });

    return {
        trackedEntity: {
            id: read.trackedEntity.trackedEntity,
            orgUnit: read.trackedEntity.orgUnit,
            writable: sources.registrationWritable,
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
            allEventsRead: !partlyReadPrograms.has(enrollment.program),
        })),
        programs: enrolledMetadata.map(program => ({
            id: program.id,
            name: program.displayName,
            orgUnits: program.organisationUnits.map(orgUnit => orgUnit.id),
            access: accessOf(program),
        })),
        orgUnits: toOrgUnits([
            ...programOrgUnits(enrolledMetadata),
            ...sources.orgUnitsOutsidePrograms,
        ]),
        pendingMove: pending && {
            idle: isIdle(pending, now),
            unfinishedWork: hasPendingWork(pendingWorkOf(pending, read)),
        },
    };
};
