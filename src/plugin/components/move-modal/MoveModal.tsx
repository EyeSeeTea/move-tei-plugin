import i18n from "../../i18n";
import {
    Button,
    ButtonStrip,
    CircularLoader,
    Modal,
    ModalActions,
    ModalContent,
    ModalTitle,
    NoticeBox,
} from "@dhis2/ui";
import React from "react";
import { MoveAccess } from "../../../domain/entities/MoveAccess";
import { DestinationPicker } from "./DestinationPicker";
import { isInterrupted, notMovablePrograms, originsOf } from "../../../domain/entities/MoveContext";
import { destinationOptions, originsOfProgram } from "./destinations";
import { MoveModalEvent, MoveModalState, requestOf } from "./move-modal-state";
import { listOf, Names, namesOf } from "./names";
import { OtherPrograms } from "./OtherPrograms";
import { PreviewSummary } from "./PreviewSummary";
import { ProblemList } from "./ProblemList";
import { authorityNotice } from "./problem-messages";
import { recoveriesOf, recoveriesOfFailedMove, Recovery } from "./recoveries";
import { MoveTarget, useMoveModal } from "./useMoveModal";

export type AllowedAccess = Extract<MoveAccess, Readonly<{ kind: "allowed" }>>;

export const moveModalDataTest = "ocba-move-tei-modal";
export const authorityNoticeDataTest = "ocba-move-tei-locked-events-warning";
export const interruptedNoticeDataTest = "ocba-move-tei-interrupted";
export const registrationDataTest = "ocba-move-tei-registration";
export const buttonDataTest = {
    close: "ocba-move-tei-close",
    reload: "ocba-move-tei-reload",
    restore: "ocba-move-tei-restore",
    review: "ocba-move-tei-review",
    back: "ocba-move-tei-back",
    move: "ocba-move-tei-move",
    retry: "ocba-move-tei-retry",
} as const;

type MoveModalProps = MoveTarget &
    Readonly<{
        access: AllowedAccess;
        onClose: () => void;
    }>;

type Screen = Readonly<{
    title: string;
    content: React.ReactNode;
    actions: ReadonlyArray<React.ReactElement>;
    large?: boolean;
}>;

type Dispatch = React.Dispatch<MoveModalEvent>;

const loader = (text: string): React.ReactNode => (
    <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
        <CircularLoader small />
        <span>{text}</span>
    </div>
);

export function MoveModal({ access, onClose, ...target }: MoveModalProps): React.ReactElement {
    const [state, dispatch] = useMoveModal(target);
    const isBusy = state.kind === "executing" || state.kind === "done";
    const screen = screenOf(state, dispatch, access, onClose);
    const notice = noticeKinds.includes(state.kind) ? authorityNotice(access) : undefined;

    return (
        <Modal
            dataTest={moveModalDataTest}
            large={screen.large}
            onClose={isBusy ? undefined : onClose}
        >
            <ModalTitle>{screen.title}</ModalTitle>
            <ModalContent>
                {notice !== undefined && (
                    <NoticeBox warning dataTest={authorityNoticeDataTest}>
                        {notice}
                    </NoticeBox>
                )}
                {screen.content}
            </ModalContent>
            <ModalActions>
                <ButtonStrip end>{screen.actions}</ButtonStrip>
            </ModalActions>
        </Modal>
    );
}

/** Where the mockups show the authority notice: before and while choosing destinations. */
const noticeKinds: ReadonlyArray<MoveModalState["kind"]> = ["loading", "choosing", "restoring"];

const closeButton = (onClose: () => void, label = i18n.t("Close")): React.ReactElement => (
    <Button key="close" dataTest={buttonDataTest.close} onClick={onClose}>
        {label}
    </Button>
);

const recoveryButtons: Readonly<
    Record<Recovery, Readonly<{ label: () => string; dataTest: string; event: MoveModalEvent }>>
> = {
    back: { label: () => i18n.t("Back"), dataTest: buttonDataTest.back, event: { type: "back" } },
    reload: {
        label: () => i18n.t("Reload"),
        dataTest: buttonDataTest.reload,
        event: { type: "reload" },
    },
    retry: {
        label: () => i18n.t("Retry"),
        dataTest: buttonDataTest.retry,
        event: { type: "retry" },
    },
};

const recoveryButton = (
    recovery: Recovery,
    dispatch: Dispatch,
    primary = true
): React.ReactElement => {
    const { label, dataTest, event } = recoveryButtons[recovery];
    return (
        <Button
            key={recovery}
            primary={primary}
            dataTest={dataTest}
            onClick={() => dispatch(event)}
        >
            {label()}
        </Button>
    );
};

const recoveryActions = (
    recoveries: ReadonlyArray<Recovery>,
    dispatch: Dispatch
): ReadonlyArray<React.ReactElement> =>
    recoveries.map((recovery, index) =>
        recoveryButton(recovery, dispatch, index === recoveries.length - 1)
    );

function screenOf(
    state: MoveModalState,
    dispatch: Dispatch,
    access: AllowedAccess,
    onClose: () => void
): Screen {
    const moveTitle = i18n.t("Move record");

    switch (state.kind) {
        case "loading":
            return {
                title: moveTitle,
                content: loader(i18n.t("Reading the record…")),
                actions: [closeButton(onClose, i18n.t("Cancel"))],
            };
        case "load-failed":
            return {
                title: moveTitle,
                content: (
                    <NoticeBox error title={i18n.t("The record could not be read")}>
                        <ProblemList
                            problems={[state.problem]}
                            names={noNames}
                            authorities={access}
                            step="move"
                        />
                    </NoticeBox>
                ),
                actions: [closeButton(onClose), recoveryButton("reload", dispatch)],
            };
        case "cannot-move":
            return {
                title: moveTitle,
                content: (
                    <NoticeBox error title={i18n.t("You cannot move this record")}>
                        <ProblemList
                            problems={state.problems}
                            names={namesOf(state.session.context)}
                            authorities={access}
                            step="move"
                        />
                    </NoticeBox>
                ),
                actions: [closeButton(onClose)],
            };
        case "needs-reload":
            return {
                title: moveTitle,
                content: (
                    <NoticeBox warning title={i18n.t("The record changed while it was being read")}>
                        {i18n.t("Reload it to continue. Nothing has been changed.")}
                    </NoticeBox>
                ),
                actions: [closeButton(onClose), recoveryButton("reload", dispatch)],
            };
        case "choosing":
        case "restoring":
            return {
                title: moveTitle,
                content: <ChooseDestinations state={state} dispatch={dispatch} access={access} />,
                actions: [
                    closeButton(onClose, i18n.t("Cancel")),
                    ...(notMovablePrograms(state.session.context).some(
                        flagged => flagged.reason === "read-mismatch"
                    )
                        ? [recoveryButton("reload", dispatch, false)]
                        : []),
                    <Button
                        key="review"
                        primary
                        dataTest={buttonDataTest.review}
                        disabled={state.kind === "restoring" || requestOf(state) === undefined}
                        onClick={() => dispatch({ type: "review" })}
                    >
                        {i18n.t("Next")}
                    </Button>,
                ],
            };
        case "previewing":
        case "preview-ready":
        case "preview-invalid":
        case "preview-failed":
            return {
                title: i18n.t("Preview"),
                large: true,
                content: <Review state={state} access={access} />,
                actions: [
                    <Button
                        key="back"
                        dataTest={buttonDataTest.back}
                        disabled={state.kind === "previewing"}
                        onClick={() => dispatch({ type: "back" })}
                    >
                        {i18n.t("Back")}
                    </Button>,
                    closeButton(onClose, i18n.t("Cancel")),
                    ...reviewRecoveries(state).map(recovery =>
                        recoveryButton(recovery, dispatch, false)
                    ),
                    <Button
                        key="move"
                        primary
                        dataTest={buttonDataTest.move}
                        disabled={state.kind !== "preview-ready"}
                        onClick={() => dispatch({ type: "move" })}
                    >
                        {i18n.t("Move record")}
                    </Button>,
                ],
            };
        case "executing":
        case "done": {
            const names = namesOf(state.session.context);
            const text =
                state.kind === "done"
                    ? i18n.t("Record moved. Reloading the enrollment at the destination…")
                    : i18n.t("Moving the record to {{orgUnit}}. Do not close this window.", {
                          orgUnit: names.orgUnit(state.request.current.to),
                      });
            return {
                title: i18n.t("Moving record"),
                content: loader(text),
                actions: [
                    <Button key="moving" primary disabled loading>
                        {i18n.t("Moving…")}
                    </Button>,
                ],
            };
        }
        case "execute-failed": {
            const { result } = state;
            const interrupted = result.kind === "interrupted";
            return {
                title: i18n.t("Moving record"),
                content: (
                    <NoticeBox
                        error
                        title={
                            interrupted
                                ? i18n.t("The move did not finish")
                                : i18n.t("The move was not done. Nothing has been changed.")
                        }
                    >
                        <ProblemList
                            problems={result.problems}
                            names={namesOf(state.session.context)}
                            authorities={access}
                            step="move"
                        />
                        {interrupted && (
                            <p>
                                {i18n.t(
                                    "Retrying is safe. The data is read again and nothing is duplicated or overwritten."
                                )}
                            </p>
                        )}
                    </NoticeBox>
                ),
                actions: [
                    closeButton(onClose),
                    ...recoveryActions(recoveriesOfFailedMove(result), dispatch),
                ],
            };
        }
        case "reload-failed":
            return {
                title: i18n.t("Record moved"),
                content: (
                    <NoticeBox warning title={i18n.t("The page could not be reloaded")}>
                        {i18n.t(
                            "The record was moved to {{orgUnit}}. Reload the page to see the enrollment there.",
                            {
                                orgUnit: namesOf(state.session.context).orgUnit(
                                    state.request.current.to
                                ),
                            }
                        )}
                    </NoticeBox>
                ),
                actions: [closeButton(onClose)],
            };
    }
}

type ReviewState = Extract<
    MoveModalState,
    Readonly<{ kind: "previewing" | "preview-ready" | "preview-invalid" | "preview-failed" }>
>;

/** The review always offers Back, so only the other ways out add a button. */
const reviewRecoveries = (state: ReviewState): ReadonlyArray<Recovery> => {
    switch (state.kind) {
        case "preview-invalid":
            return recoveriesOf(state.problems).filter(recovery => recovery !== "back");
        case "preview-failed":
            return ["retry"];
        default:
            return [];
    }
};

const noNames: Names = { program: id => id, orgUnit: id => id, event: id => id };

type ChooseDestinationsProps = Readonly<{
    state: Extract<MoveModalState, Readonly<{ kind: "choosing" | "restoring" }>>;
    dispatch: Dispatch;
    access: AllowedAccess;
}>;

function ChooseDestinations({
    state,
    dispatch,
    access,
}: ChooseDestinationsProps): React.ReactElement {
    const { context, currentProgram } = state.session;
    const names = namesOf(context);
    const options = destinationOptions(context, currentProgram, access.captureRoots);
    const originIds = originsOf(context, currentProgram);
    const enrollments = context.enrollments.filter(
        enrollment => enrollment.program === currentProgram
    ).length;
    const destination = state.destinations.current;
    const movingFrom = {
        program: names.program(currentProgram),
        origins: listOf(originIds.map(names.orgUnit)),
    };

    return (
        <React.Fragment>
            {isInterrupted(context) && (
                <NoticeBox
                    warning
                    dataTest={interruptedNoticeDataTest}
                    title={i18n.t("A previous move of this record did not finish")}
                >
                    <p>
                        {i18n.t("Move the record again to finish it, or restore it as it is now.")}
                    </p>
                    {state.kind === "choosing" && state.restoreProblems.length > 0 && (
                        <ProblemList
                            problems={state.restoreProblems}
                            names={names}
                            authorities={access}
                            step="restore"
                        />
                    )}
                    <Button
                        small
                        dataTest={buttonDataTest.restore}
                        loading={state.kind === "restoring"}
                        disabled={state.kind === "restoring"}
                        onClick={() => dispatch({ type: "restore" })}
                    >
                        {i18n.t("Restore")}
                    </Button>
                </NoticeBox>
            )}
            <p>
                {enrollments === 1
                    ? i18n.t("Moving the {{program}} enrollment from {{origins}} to", movingFrom)
                    : i18n.t("Moving the {{program}} enrollments from {{origins}} to", movingFrom)}
                :
            </p>
            {options.length === 0 ? (
                <NoticeBox error title={i18n.t("There is nowhere to move this record")}>
                    {i18n.t(
                        "{{program}} is not assigned to any other organisation unit in your capture scope.",
                        {
                            program: names.program(currentProgram),
                        }
                    )}
                </NoticeBox>
            ) : (
                <DestinationPicker
                    options={options}
                    origins={originsOfProgram(context, currentProgram, options)}
                    captureRoots={access.captureRoots}
                    selected={destination}
                    onSelect={orgUnit => dispatch({ type: "current-destination-chosen", orgUnit })}
                />
            )}
            {destination !== undefined && (
                <p data-test={registrationDataTest}>
                    {i18n.t("The registering unit will change to {{orgUnit}}.", {
                        orgUnit: names.orgUnit(destination),
                    })}
                </p>
            )}
            <OtherPrograms
                context={context}
                currentProgram={currentProgram}
                captureRoots={access.captureRoots}
                destinations={state.destinations.others}
                names={names}
                onChange={(program, orgUnit) =>
                    dispatch({ type: "other-destination-chosen", program, orgUnit })
                }
            />
        </React.Fragment>
    );
}

type ReviewProps = Readonly<{ state: ReviewState; access: AllowedAccess }>;

function Review({ state, access }: ReviewProps): React.ReactElement {
    const names = namesOf(state.session.context);

    switch (state.kind) {
        case "previewing":
            return (
                <React.Fragment>
                    {loader(
                        i18n.t(
                            "Checking that the enrollments and events can be moved… Nothing has been moved yet."
                        )
                    )}
                </React.Fragment>
            );
        case "preview-ready":
            return <PreviewSummary plan={state.plan} names={names} />;
        case "preview-invalid":
            return (
                <NoticeBox
                    error
                    title={i18n.t("The move cannot be done. Nothing has been changed.")}
                >
                    <ProblemList
                        problems={state.problems}
                        names={names}
                        authorities={access}
                        step="move"
                    />
                </NoticeBox>
            );
        case "preview-failed":
            return (
                <NoticeBox
                    error
                    title={i18n.t(
                        "The enrollments and events could not be checked. Nothing has been moved."
                    )}
                >
                    <ProblemList
                        problems={[state.problem]}
                        names={names}
                        authorities={access}
                        step="move"
                    />
                </NoticeBox>
            );
    }
}
