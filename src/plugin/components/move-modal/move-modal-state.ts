import { MoveContext } from "../../../domain/entities/MoveContext";
import { MovePlan } from "../../../domain/entities/MovePlan";
import { MovePreview } from "../../../domain/entities/MovePreview";
import { MoveProblem } from "../../../domain/entities/MoveProblem";
import { MoveRequest } from "../../../domain/entities/MoveRequest";
import { MoveResult } from "../../../domain/entities/MoveResult";
import { OrgUnitId, ProgramId } from "../../../domain/entities/Ref";
import { isNonEmpty, NonEmptyArray } from "../../../utils/ts-utils";

export type Session = Readonly<{ context: MoveContext; currentProgram: ProgramId }>;

export type Destinations = Readonly<{
    current: OrgUnitId | undefined;
    others: ReadonlyMap<ProgramId, OrgUnitId>;
}>;

export type FailedMove = Exclude<MoveResult, Readonly<{ kind: "moved" }>>;

type Choice = Readonly<{ session: Session; destinations: Destinations }>;
type Requested = Choice & Readonly<{ request: MoveRequest }>;

export type MoveModalState =
    | Readonly<{ kind: "loading" }>
    | Readonly<{ kind: "load-failed"; problem: MoveProblem }>
    | Readonly<{ kind: "cannot-move"; session: Session; problems: NonEmptyArray<MoveProblem> }>
    | Readonly<{ kind: "needs-reload"; session: Session }>
    | (Choice & Readonly<{ kind: "choosing"; restoreProblems: ReadonlyArray<MoveProblem> }>)
    | (Choice & Readonly<{ kind: "restoring" }>)
    | (Requested & Readonly<{ kind: "previewing" }>)
    | (Requested & Readonly<{ kind: "preview-ready"; plan: MovePlan }>)
    | (Requested & Readonly<{ kind: "preview-invalid"; problems: NonEmptyArray<MoveProblem> }>)
    | (Requested & Readonly<{ kind: "preview-failed"; problem: MoveProblem }>)
    | (Requested & Readonly<{ kind: "executing" }>)
    | (Requested & Readonly<{ kind: "execute-failed"; result: FailedMove }>)
    | (Requested & Readonly<{ kind: "done" }>)
    | (Requested & Readonly<{ kind: "reload-failed" }>);

export type MoveModalEvent =
    | Readonly<{ type: "context-loaded"; context: MoveContext; currentProgram: ProgramId }>
    | Readonly<{ type: "context-failed"; problem: MoveProblem }>
    | Readonly<{ type: "reload" }>
    | Readonly<{ type: "current-destination-chosen"; orgUnit: OrgUnitId }>
    | Readonly<{
          type: "other-destination-chosen";
          program: ProgramId;
          orgUnit: OrgUnitId | undefined;
      }>
    | Readonly<{ type: "restore" }>
    | Readonly<{ type: "restore-finished"; problems: ReadonlyArray<MoveProblem> }>
    | Readonly<{ type: "review" }>
    | Readonly<{ type: "preview-finished"; preview: MovePreview }>
    | Readonly<{ type: "preview-failed"; problem: MoveProblem }>
    | Readonly<{ type: "back" }>
    | Readonly<{ type: "move" }>
    | Readonly<{ type: "retry" }>
    | Readonly<{ type: "execute-finished"; result: MoveResult }>
    | Readonly<{ type: "reload-failed" }>;

export const initialMoveModalState: MoveModalState = { kind: "loading" };

const noDestinations: Destinations = { current: undefined, others: new Map() };

export const requestOf = (choice: Choice): MoveRequest | undefined => {
    const { session, destinations } = choice;
    if (destinations.current === undefined) return undefined;
    const notMovable = new Set(session.context.notMovable.map(flagged => flagged.program));

    return {
        teiId: session.context.trackedEntity.id,
        current: { program: session.currentProgram, to: destinations.current },
        others: new Map(
            [...destinations.others].filter(
                ([program]) => !notMovable.has(program) && program !== session.currentProgram
            )
        ),
    };
};

const stateOnOpen = (session: Session): MoveModalState => {
    const { context, currentProgram } = session;
    const current = context.notMovable.find(flagged => flagged.program === currentProgram);
    const isEnrolled = context.enrollments.some(
        enrollment => enrollment.program === currentProgram
    );

    const problems: ReadonlyArray<MoveProblem> = [
        ...(isEnrolled ? [] : [{ kind: "not-enrolled" as const, program: currentProgram }]),
        ...(context.registrationMovable ? [] : [{ kind: "registration-not-movable" as const }]),
        ...(current && current.reason !== "read-mismatch"
            ? [{ kind: "program-not-movable" as const, ...current }]
            : []),
    ];

    if (isNonEmpty(problems)) return { kind: "cannot-move", session, problems };
    if (current) return { kind: "needs-reload", session };
    return { kind: "choosing", session, destinations: noDestinations, restoreProblems: [] };
};

const choosing = (choice: Choice, restoreProblems: ReadonlyArray<MoveProblem>): MoveModalState => ({
    kind: "choosing",
    session: choice.session,
    destinations: choice.destinations,
    restoreProblems,
});

const reloadableKinds: ReadonlyArray<MoveModalState["kind"]> = [
    "load-failed",
    "needs-reload",
    "choosing",
    "preview-invalid",
    "execute-failed",
];

export const moveModalReducer = (state: MoveModalState, event: MoveModalEvent): MoveModalState => {
    switch (event.type) {
        case "context-loaded":
            return state.kind === "loading"
                ? stateOnOpen({ context: event.context, currentProgram: event.currentProgram })
                : state;
        case "context-failed":
            return state.kind === "loading"
                ? { kind: "load-failed", problem: event.problem }
                : state;
        case "reload":
            return reloadableKinds.includes(state.kind) ? initialMoveModalState : state;
        case "current-destination-chosen":
            return state.kind === "choosing"
                ? { ...state, destinations: { ...state.destinations, current: event.orgUnit } }
                : state;
        case "other-destination-chosen": {
            if (state.kind !== "choosing") return state;
            const { program, orgUnit } = event;
            const kept = [...state.destinations.others].filter(([other]) => other !== program);
            const others = new Map(
                orgUnit === undefined ? kept : [...kept, [program, orgUnit] as const]
            );
            return { ...state, destinations: { ...state.destinations, others } };
        }
        case "restore":
            return state.kind === "choosing" && state.session.context.interrupted
                ? { kind: "restoring", session: state.session, destinations: state.destinations }
                : state;
        case "restore-finished":
            if (state.kind !== "restoring") return state;
            return isNonEmpty(event.problems)
                ? choosing(state, event.problems)
                : initialMoveModalState;
        case "review": {
            if (state.kind !== "choosing") return state;
            const request = requestOf(state);
            return request ? { kind: "previewing", ...requested({ ...state, request }) } : state;
        }
        case "preview-finished": {
            if (state.kind !== "previewing") return state;
            const { preview } = event;
            return preview.kind === "ready"
                ? { kind: "preview-ready", ...requested(state), plan: preview.plan }
                : { kind: "preview-invalid", ...requested(state), problems: preview.problems };
        }
        case "preview-failed":
            return state.kind === "previewing"
                ? { kind: "preview-failed", ...requested(state), problem: event.problem }
                : state;
        case "back":
            switch (state.kind) {
                case "preview-ready":
                case "preview-invalid":
                case "preview-failed":
                case "execute-failed":
                    return choosing(state, []);
                default:
                    return state;
            }
        case "move":
            return state.kind === "preview-ready" ? executing(state) : state;
        case "retry":
            switch (state.kind) {
                case "preview-invalid":
                case "preview-failed":
                    return { kind: "previewing", ...requested(state) };
                case "execute-failed":
                    return executing(state);
                default:
                    return state;
            }
        case "execute-finished": {
            if (state.kind !== "executing") return state;
            const { result } = event;
            return result.kind === "moved"
                ? { kind: "done", ...requested(state) }
                : { kind: "execute-failed", ...requested(state), result };
        }
        case "reload-failed":
            return state.kind === "done" ? { kind: "reload-failed", ...requested(state) } : state;
    }
};

const requested = (state: Requested): Requested => ({
    session: state.session,
    destinations: state.destinations,
    request: state.request,
});

const executing = (state: Requested): MoveModalState => ({
    kind: "executing",
    ...requested(state),
});
