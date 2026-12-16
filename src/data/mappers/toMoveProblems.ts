import { LockedReason, MoveProblem } from "../../domain/entities/MoveProblem";
import { Id, OrgUnitId, ProgramId } from "../../domain/entities/Ref";
import { TrackerErrorReport } from "./TrackerErrorReport";

export type MoveTarget = Readonly<{ program: ProgramId; to: OrgUnitId }>;

/** Display names of data elements by uid, for the problems that name a field. */
export type FieldNames = ReadonlyMap<Id, string>;

type Translate = (
    report: TrackerErrorReport,
    target: MoveTarget | undefined,
    fieldNames: FieldNames
) => MoveProblem | undefined;

/** E1303 says "Mandatory DataElement `<uid>` is not present." */
export const missingFieldOf = (report: TrackerErrorReport): Id | undefined =>
    report.errorCode === "E1303" ? /`([A-Za-z0-9]{11})`/.exec(report.message)?.[1] : undefined;

const lockedEvent =
    (reason: LockedReason): Translate =>
    (report, target) =>
        target && { kind: "locked-event", event: report.uid, program: target.program, reason };

const programNotAssigned: Translate = (_report, target) =>
    target && { kind: "program-not-assigned", program: target.program, orgUnit: target.to };

// A Map, not an object literal: a code such as "constructor" would find Object.prototype's members.
const translations: ReadonlyMap<string, Translate> = new Map<string, Translate>([
    ["E1047", lockedEvent("expired-period")],
    ["E1043", lockedEvent("completion-expired")],
    ["E1083", lockedEvent("needs-reopen")],
    ["E1326", lockedEvent("needs-reopen")],
    ["E1029", programNotAssigned],
    ["E1041", programNotAssigned],
    ["E1000", (_report, target) => target && { kind: "no-write-access", orgUnit: target.to }],
    [
        "E1091",
        (_report, target) =>
            target && {
                kind: "program-not-movable",
                program: target.program,
                reason: "no-data-write",
            },
    ],
    ["E1003", () => ({ kind: "registration-not-movable" })],
    [
        "E1303",
        (report, target, fieldNames) => {
            const field = missingFieldOf(report);
            const missingField =
                field === undefined ? report.message : (fieldNames.get(field) ?? field);
            return (
                target && {
                    kind: "completion-blocked",
                    event: report.uid,
                    program: target.program,
                    missingField,
                }
            );
        },
    ],
]);

const other = (report: TrackerErrorReport): MoveProblem => ({
    kind: "other",
    code: report.errorCode,
    message: report.message,
});

/**
 * Translates the importer's error reports into the domain's problems. The same problem reported
 * for several objects (E1000 comes once per event and once per enrollment) is listed once.
 */
export const toMoveProblems = (
    reports: ReadonlyArray<TrackerErrorReport>,
    targetOf: (uid: Id) => MoveTarget | undefined,
    fieldNames: FieldNames
): ReadonlyArray<MoveProblem> => {
    const problems = reports.map(
        report =>
            translations.get(report.errorCode)?.(report, targetOf(report.uid), fieldNames) ??
            other(report)
    );
    const unique = new Map(problems.map(problem => [JSON.stringify(problem), problem]));
    return [...unique.values()];
};
