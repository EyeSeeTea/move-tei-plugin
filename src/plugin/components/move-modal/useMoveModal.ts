import i18n from "../../i18n";
import React, { useEffect, useReducer, useRef } from "react";
import { unexpectedProblem } from "../../../domain/entities/MoveProblem";
import { MoveRequest } from "../../../domain/entities/MoveRequest";
import { Id, ProgramId } from "../../../domain/entities/Ref";
import { reloadEnrollmentPage } from "../../capture/reload-enrollment";
import { useAppContext } from "../../contexts/app-context";
import { discardMoveSuccess, saveMoveSuccess } from "../../hooks/useMoveSuccessAlert";
import {
    initialMoveModalState,
    MoveModalEvent,
    moveModalReducer,
    MoveModalState,
} from "./move-modal-state";
import { Names, namesOf } from "./names";

export type MoveTarget = Readonly<{ teiId: Id; programId: ProgramId; enrollmentId: Id }>;

export const successMessageOf = (request: MoveRequest, names: Names): string => {
    const moves = [[request.current.program, request.current.to] as const, ...request.others].map(
        ([program, to]) =>
            i18n.t("{{program}} to {{orgUnit}}", {
                program: names.program(program),
                orgUnit: names.orgUnit(to),
            })
    );
    return i18n.t("Record moved. {{moves}}.", { moves: moves.join(", ") });
};

/** Each state object is handled once, so React's double effects in development do not run a use case twice. */
export const useMoveModal = (
    target: MoveTarget
): readonly [MoveModalState, React.Dispatch<MoveModalEvent>] => {
    const { move } = useAppContext().compositionRoot;
    const [state, dispatch] = useReducer(moveModalReducer, initialMoveModalState);
    const handled = useRef<MoveModalState | undefined>(undefined);

    useEffect(() => {
        if (handled.current === state) return;
        handled.current = state;

        switch (state.kind) {
            case "loading":
                move.getContext.execute(target.teiId).then(
                    context =>
                        dispatch({
                            type: "context-loaded",
                            context,
                            currentProgram: target.programId,
                        }),
                    (error: unknown) =>
                        dispatch({ type: "context-failed", problem: unexpectedProblem(error) })
                );
                return;
            case "restoring":
                move.restore.execute(target.teiId).then(
                    problems => dispatch({ type: "restore-finished", problems }),
                    (error: unknown) =>
                        dispatch({ type: "restore-finished", problems: [unexpectedProblem(error)] })
                );
                return;
            case "previewing":
                move.preview.execute(state.request).then(
                    preview => dispatch({ type: "preview-finished", preview }),
                    (error: unknown) =>
                        dispatch({ type: "preview-failed", problem: unexpectedProblem(error) })
                );
                return;
            case "executing":
                // Whether a failed call changed anything is unknown, and retrying is always safe.
                move.execute.execute(state.request).then(
                    result => dispatch({ type: "execute-finished", result }),
                    (error: unknown) =>
                        dispatch({
                            type: "execute-finished",
                            result: { kind: "interrupted", problems: [unexpectedProblem(error)] },
                        })
                );
                return;
            case "done":
                saveMoveSuccess(successMessageOf(state.request, namesOf(state.session.context)));
                try {
                    reloadEnrollmentPage({
                        programId: target.programId,
                        orgUnitId: state.request.current.to,
                        teiId: target.teiId,
                        enrollmentId: target.enrollmentId,
                    });
                } catch (error) {
                    console.error(
                        "OCBA Move TEI: the enrollment page could not be reloaded",
                        error
                    );
                    discardMoveSuccess();
                    dispatch({ type: "reload-failed" });
                }
                return;
        }
    }, [state, move, target.teiId, target.programId, target.enrollmentId]);

    return [state, dispatch];
};
