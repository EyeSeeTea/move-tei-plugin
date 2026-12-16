import { MoveProblem, NotMovableReason } from "./MoveProblem";
import { OrgUnitId, ProgramId } from "./Ref";
import { Enrollment, OrgUnit, pathIdsOf, Program, TrackedEntity } from "./Tracker";

/** The record a move keeps while it runs, compared with the patient's data as it is now. */
export type PendingMove = Readonly<{
    /** Its run released it, or abandoned it: no move holds it now. */
    idle: boolean;
    /** It lists work the data still shows undone: a reopened event, or an owner left behind. */
    unfinishedWork: boolean;
}>;

export type MoveContext = Readonly<{
    trackedEntity: TrackedEntity;
    enrollments: ReadonlyArray<Enrollment>;
    /** The enrolled programs whose metadata could be read. */
    programs: ReadonlyArray<Program>;
    orgUnits: ReadonlyArray<OrgUnit>;
    pendingMove: PendingMove | undefined;
}>;

export type NotMovableProgram = Readonly<{ program: ProgramId; reason: NotMovableReason }>;

const enrollmentsOf = (ctx: MoveContext, program: ProgramId): ReadonlyArray<Enrollment> =>
    ctx.enrollments.filter(enrollment => enrollment.program === program);

const isEnrolled = (ctx: MoveContext, program: ProgramId): boolean =>
    enrollmentsOf(ctx, program).length > 0;

/** Why a program the patient is enrolled in cannot move, or `undefined` when it can. */
export const notMovableReason = (
    ctx: MoveContext,
    program: ProgramId
): NotMovableReason | undefined => {
    const metadata = ctx.programs.find(candidate => candidate.id === program);
    // A stage the user cannot read hides its events from the read and from its total alike (T24),
    // so it goes before read-mismatch: reading again would not help.
    if (!metadata) return "no-program-metadata";
    if (!metadata.access.dataRead) return "no-stage-access";
    if (!metadata.access.dataWrite) return "no-data-write";
    const readInFull = enrollmentsOf(ctx, program).every(enrollment => enrollment.allEventsRead);
    return readInFull ? undefined : "read-mismatch";
};

export const notMovablePrograms = (ctx: MoveContext): ReadonlyArray<NotMovableProgram> =>
    [...new Set(ctx.enrollments.map(enrollment => enrollment.program))].flatMap(program => {
        const reason = notMovableReason(ctx, program);
        return reason ? [{ program, reason }] : [];
    });

/** What stops these programs from moving together. The registration always moves with them. */
export const movabilityProblems = (
    ctx: MoveContext,
    programs: ReadonlyArray<ProgramId>
): ReadonlyArray<MoveProblem> => [
    ...programs
        .filter(program => !isEnrolled(ctx, program))
        .map(program => ({ kind: "not-enrolled" as const, program })),
    ...programs
        .filter(program => isEnrolled(ctx, program))
        .flatMap(program => {
            const reason = notMovableReason(ctx, program);
            return reason ? [{ kind: "program-not-movable" as const, program, reason }] : [];
        }),
    ...(ctx.trackedEntity.writable ? [] : [{ kind: "registration-not-movable" as const }]),
];

/** A previous move left work undone, and no move is running now. */
export const isInterrupted = (ctx: MoveContext): boolean =>
    ctx.pendingMove !== undefined && ctx.pendingMove.idle && ctx.pendingMove.unfinishedWork;

export const originsOf = (ctx: MoveContext, program: ProgramId): ReadonlyArray<OrgUnitId> => [
    ...new Set(enrollmentsOf(ctx, program).map(enrollment => enrollment.orgUnit)),
];

/**
 * Where a program can move: the org units it is assigned to inside the user's capture scope,
 * except the one where all its enrollments already are.
 */
export const validDestinations = (
    ctx: MoveContext,
    program: ProgramId,
    captureRoots: ReadonlyArray<OrgUnitId>
): ReadonlyArray<OrgUnit> => {
    const assigned = new Set(
        ctx.programs.find(candidate => candidate.id === program)?.orgUnits ?? []
    );
    const origins = originsOf(ctx, program);
    const [onlyOrigin] = origins.length === 1 ? origins : [];

    return ctx.orgUnits.filter(
        orgUnit =>
            assigned.has(orgUnit.id) &&
            orgUnit.id !== onlyOrigin &&
            pathIdsOf(orgUnit).some(id => captureRoots.includes(id))
    );
};
