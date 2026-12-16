import i18n from "../../i18n";
import { LockedReason, MoveProblem, NotMovableReason } from "../../../domain/entities/MoveProblem";
import { Id, ProgramId } from "../../../domain/entities/Ref";
import { Names } from "./names";

export type Authorities = Readonly<{ canEditExpired: boolean; canReopenCompleted: boolean }>;

/** `event` names the event to the user; `id` only keys the row. */
export type ProblemEventRow = Readonly<{ id: Id; event: string; program: string; detail: string }>;

export type ProblemBlock = Readonly<{ text: string; events: ReadonlyArray<ProblemEventRow> }>;

/** What the user was doing when DHIS2 refused: the same refusal reads differently for each. */
export const problemSteps = ["move", "restore"] as const;

export type ProblemStep = (typeof problemSteps)[number];

type LockedEvent = Extract<MoveProblem, { kind: "locked-event" }>;
type CompletionBlocked = Extract<MoveProblem, { kind: "completion-blocked" }>;
type SingleProblem = Exclude<MoveProblem, LockedEvent | CompletionBlocked>;

const closedPeriodReasons: ReadonlyArray<LockedReason> = ["expired-period", "completion-expired"];

const lockedReasonDetail = (reason: LockedReason): string => {
    switch (reason) {
        case "expired-period":
            return i18n.t("Expired period");
        case "completion-expired":
            return i18n.t("Completed too long ago");
        case "needs-reopen":
            return i18n.t("Completed, form locked");
    }
};

const notMovableDetail = (reason: NotMovableReason, program: string): string => {
    switch (reason) {
        case "no-data-write":
            return i18n.t(
                "Your role can view {{program}} data but cannot change it. Ask your administrator for data write access to this program.",
                { program }
            );
        case "no-stage-access":
            return i18n.t(
                "Your role has no data access to one of the {{program}} stages, so its events would stay behind. Ask your administrator for data access to every stage of this program.",
                { program }
            );
        case "read-mismatch":
            return i18n.t(
                "The {{program}} data changed while it was being read. Reload it to continue.",
                { program }
            );
        case "no-program-metadata":
            return i18n.t(
                "The {{program}} program could not be read with your role, so its records cannot move. Ask your administrator for metadata read access to this program.",
                { program }
            );
    }
};

export const notMovableText = (
    program: ProgramId,
    reason: NotMovableReason,
    names: Names
): string => notMovableDetail(reason, names.program(program));

const notAtDestinationText = (ids: ReadonlyArray<Id>): string => {
    const records =
        ids.length === 1
            ? i18n.t("1 record is not at the destination yet")
            : i18n.t("{{records}} records are not at the destination yet", { records: ids.length });
    return `${records}: ${ids.join(", ")}.`;
};

const singleProblemText = (problem: SingleProblem, names: Names): string => {
    switch (problem.kind) {
        case "program-not-assigned":
            return i18n.t(
                "{{program}} is not assigned to {{orgUnit}}. Choose another destination for this program.",
                {
                    program: names.program(problem.program),
                    orgUnit: names.orgUnit(problem.orgUnit),
                }
            );
        case "no-write-access":
            return i18n.t(
                "Your role cannot write data in {{orgUnit}}. Choose another destination, or ask your administrator to add it to your data capture organisation units.",
                { orgUnit: names.orgUnit(problem.orgUnit) }
            );
        case "program-not-movable":
            return notMovableText(problem.program, problem.reason, names);
        case "registration-not-movable":
            return i18n.t(
                "Your role cannot change this record. Ask your administrator for data write access to its tracked entity type."
            );
        case "not-enrolled":
            return i18n.t(
                "You can no longer see the {{program}} enrollment. Reload to read the record again.",
                { program: names.program(problem.program) }
            );
        case "owner-not-updated":
            return i18n.t("Ownership could not be transferred for {{program}}.", {
                program: names.program(problem.program),
            });
        case "not-at-destination":
            return notAtDestinationText(problem.ids);
        case "move-in-progress":
            return i18n.t(
                "Another coordinator is moving this record. Nothing has been changed. Try again in a few minutes."
            );
        case "other":
            return i18n.t("{{message}} ({{code}}).", {
                message: problem.message,
                code: problem.code,
            });
    }
};

const editExpired = "F_EDIT_EXPIRED";
const uncompleteEvent = "F_UNCOMPLETE_EVENT";

const authorityAdvice = (authority: string, hasAuthority: boolean): string =>
    hasAuthority
        ? i18n.t(
              "Your role already has the {{authority}} authority, so this is not a permissions problem. Report it to your administrator.",
              { authority }
          )
        : i18n.t(
              'The role used for "{{move}}" needs the {{authority}} authority. Contact your administrator.',
              {
                  move: i18n.t("Move"),
                  authority,
              }
          );

const closedText = (events: number): string =>
    events === 1
        ? i18n.t("1 event is in closed periods (expired period or completed too long ago).")
        : i18n.t(
              "{{events}} events are in closed periods (expired period or completed too long ago).",
              { events }
          );

const reopenText = (events: number): string =>
    events === 1
        ? i18n.t(
              "1 completed event must be reopened to be moved, because the stage locks the form after completion."
          )
        : i18n.t(
              "{{events}} completed events must be reopened to be moved, because the stage locks the form after completion.",
              {
                  events,
              }
          );

const blockedOnMoveText = (events: number): string =>
    events === 1
        ? i18n.t(
              "1 completed event cannot be completed again as it is. The stage locks the form after completion, so moving it means reopening and completing it again, and DHIS2 refuses to complete it with its current data (see the reason). Fix the data in Capture or ask your administrator."
          )
        : i18n.t(
              "{{events}} completed events cannot be completed again as they are. The stage locks the form after completion, so moving them means reopening and completing them again, and DHIS2 refuses to complete them with their current data (see the reasons). Fix the data in Capture or ask your administrator.",
              { events }
          );

const blockedOnRestoreText = (events: number): string =>
    events === 1
        ? i18n.t(
              "1 reopened event cannot be completed again as it is. Restoring the record means completing it again where it is, and DHIS2 refuses to complete it with its current data (see the reason). Fix the data in Capture and restore again, or ask your administrator."
          )
        : i18n.t(
              "{{events}} reopened events cannot be completed again as they are. Restoring the record means completing them again where they are, and DHIS2 refuses to complete them with their current data (see the reasons). Fix the data in Capture and restore again, or ask your administrator.",
              { events }
          );

const blockedText = (events: number, step: ProblemStep): string =>
    step === "move" ? blockedOnMoveText(events) : blockedOnRestoreText(events);

const lockedRows = (
    problems: ReadonlyArray<LockedEvent>,
    names: Names
): ReadonlyArray<ProblemEventRow> =>
    problems.map(problem => ({
        id: problem.event,
        event: names.event(problem.event),
        program: names.program(problem.program),
        detail: lockedReasonDetail(problem.reason),
    }));

const eventBlocks = (
    problems: ReadonlyArray<MoveProblem>,
    names: Names,
    authorities: Authorities,
    step: ProblemStep
): ReadonlyArray<ProblemBlock> => {
    const locked = problems.filter(
        (problem): problem is LockedEvent => problem.kind === "locked-event"
    );
    const closed = locked.filter(problem => closedPeriodReasons.includes(problem.reason));
    const toReopen = locked.filter(problem => problem.reason === "needs-reopen");
    const blocked = problems.filter(
        (problem): problem is CompletionBlocked => problem.kind === "completion-blocked"
    );

    const closedBlock: ProblemBlock = {
        text: `${closedText(closed.length)} ${authorityAdvice(editExpired, authorities.canEditExpired)}`,
        events: lockedRows(closed, names),
    };
    const reopenBlock: ProblemBlock = {
        text: `${reopenText(toReopen.length)} ${authorityAdvice(uncompleteEvent, authorities.canReopenCompleted)}`,
        events: lockedRows(toReopen, names),
    };
    const blockedBlock: ProblemBlock = {
        text: blockedText(blocked.length, step),
        events: blocked.map(problem => ({
            id: problem.event,
            event: names.event(problem.event),
            program: names.program(problem.program),
            detail: i18n.t("The required field “{{field}}” is empty.", {
                field: problem.missingField,
            }),
        })),
    };

    return [closedBlock, reopenBlock, blockedBlock].filter(block => block.events.length > 0);
};

export const problemBlocks = (
    problems: ReadonlyArray<MoveProblem>,
    names: Names,
    authorities: Authorities,
    step: ProblemStep
): ReadonlyArray<ProblemBlock> => {
    const single = problems.filter(
        (problem): problem is SingleProblem =>
            problem.kind !== "locked-event" && problem.kind !== "completion-blocked"
    );
    const singleTexts = [...new Set(single.map(problem => singleProblemText(problem, names)))];

    return [
        ...singleTexts.map(text => ({ text, events: [] })),
        ...eventBlocks(problems, names, authorities, step),
    ];
};

export const authorityNotice = (authorities: Authorities): string | undefined => {
    const { canEditExpired, canReopenCompleted } = authorities;
    if (!canEditExpired && !canReopenCompleted) {
        return i18n.t(
            "Your role cannot edit events in closed periods ({{editExpired}}) or reopen completed events ({{uncompleteEvent}}). If this record has any such events, the preview will show them and the move will not be possible.",
            { editExpired, uncompleteEvent }
        );
    }
    if (!canEditExpired) {
        return i18n.t(
            "Your role cannot edit events in closed periods ({{editExpired}}). If this record has any, the preview will show them and the move will not be possible.",
            { editExpired }
        );
    }
    if (!canReopenCompleted) {
        return i18n.t(
            "Your role cannot reopen completed events ({{uncompleteEvent}}). If this record has completed events in a stage that locks its form, the preview will show them and the move will not be possible.",
            { uncompleteEvent }
        );
    }
    return undefined;
};
