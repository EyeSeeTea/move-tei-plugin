import { isNonEmpty, NonEmptyArray } from "../../utils/ts-utils";
import { MoveContext } from "./MoveContext";
import { MoveProblem } from "./MoveProblem";
import { MoveRequest } from "./MoveRequest";
import { Id, OrgUnitId, ProgramId } from "./Ref";

export type EnrollmentMove = Readonly<{
    program: ProgramId;
    enrollment: Id;
    from: OrgUnitId;
    to: OrgUnitId;
    events: ReadonlyArray<Id>;
}>;

export type MovePlan = Readonly<{
    trackedEntity: Id;
    currentProgram: ProgramId;
    trackedEntityOrgUnit: Readonly<{ from: OrgUnitId; to: OrgUnitId }>;
    moves: NonEmptyArray<EnrollmentMove>;
}>;

export type PlanResult =
    | Readonly<{ kind: "planned"; plan: MovePlan }>
    | Readonly<{ kind: "invalid"; problems: NonEmptyArray<MoveProblem> }>;

export const buildMovePlan = (ctx: MoveContext, request: MoveRequest): PlanResult => {
    const { current } = request;

    const movesOf = (program: ProgramId, to: OrgUnitId): ReadonlyArray<EnrollmentMove> =>
        ctx.enrollments
            .filter(enrollment => enrollment.program === program)
            .map(enrollment => ({
                program,
                enrollment: enrollment.id,
                from: enrollment.orgUnit,
                to,
                events: enrollment.events.map(event => event.id),
            }));

    const others = [...request.others]
        .filter(([program]) => program !== current.program)
        .map(([program, to]) => ({ program, moves: movesOf(program, to) }));

    const requested = new Set([current.program, ...others.map(other => other.program)]);

    const problems: ReadonlyArray<MoveProblem> = [
        ...others
            .filter(other => other.moves.length === 0)
            .map(other => ({ kind: "not-enrolled" as const, program: other.program })),
        ...ctx.notMovable
            .filter(flagged => requested.has(flagged.program))
            .map(flagged => ({ kind: "program-not-movable" as const, ...flagged })),
        ...(ctx.registrationMovable ? [] : [{ kind: "registration-not-movable" as const }]),
    ];

    const [firstMove, ...restOfCurrent] = movesOf(current.program, current.to);

    if (firstMove === undefined) {
        return {
            kind: "invalid",
            problems: [{ kind: "not-enrolled", program: current.program }, ...problems],
        };
    }
    if (isNonEmpty(problems)) {
        return { kind: "invalid", problems };
    }

    return {
        kind: "planned",
        plan: {
            trackedEntity: ctx.trackedEntity.id,
            currentProgram: current.program,
            trackedEntityOrgUnit: { from: ctx.trackedEntity.orgUnit, to: current.to },
            moves: [firstMove, ...restOfCurrent, ...others.flatMap(other => other.moves)],
        },
    };
};
