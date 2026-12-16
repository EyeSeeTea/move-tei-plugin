import { describe, expect, it } from "vitest";
import { missingFieldOf, MoveTarget, toMoveProblems } from "../toMoveProblems";
import { TrackerErrorReport } from "../TrackerErrorReport";
import e1000 from "./fixtures/errors/E1000.json";
import e1003 from "./fixtures/errors/E1003.json";
import e1029 from "./fixtures/errors/E1029.json";
import e1043 from "./fixtures/errors/E1043.json";
import e1047 from "./fixtures/errors/E1047.json";
import e1083 from "./fixtures/errors/E1083.json";
import e1091 from "./fixtures/errors/E1091.json";
import e1303 from "./fixtures/errors/E1303.json";
import e1326 from "./fixtures/errors/E1326.json";

type Fixture = Readonly<{
    response: { validationReport: { errorReports: ReadonlyArray<TrackerErrorReport> } };
}>;

const program = "ProgramMoved";
const destination = "OrgUnitDest1";
const everyObjectGoesTo = (): MoveTarget => ({ program, to: destination });

const noFieldNames = new Map<string, string>();

const problemsOf = (
    fixture: Fixture,
    targetOf: (uid: string) => MoveTarget | undefined = everyObjectGoesTo,
    fieldNames: ReadonlyMap<string, string> = noFieldNames
) => toMoveProblems(fixture.response.validationReport.errorReports, targetOf, fieldNames);

describe("toMoveProblems", () => {
    describe("locked events", () => {
        it("reads E1047 as an event in an expired period", () => {
            expect(problemsOf(e1047)).toEqual([
                { kind: "locked-event", event: "zQk95FqfAO5", program, reason: "expired-period" },
            ]);
        });

        it("reads E1043 as an expired completion, keeping the E1047 the same event also got", () => {
            expect(problemsOf(e1043)).toEqual([
                {
                    kind: "locked-event",
                    event: "GODliBgdc4E",
                    program,
                    reason: "completion-expired",
                },
                { kind: "locked-event", event: "GODliBgdc4E", program, reason: "expired-period" },
            ]);
        });

        it("reads E1083 and E1326 as a completed event the user cannot reopen", () => {
            expect([...problemsOf(e1083), ...problemsOf(e1326)]).toEqual([
                { kind: "locked-event", event: "zyoD2nQnqZJ", program, reason: "needs-reopen" },
                { kind: "locked-event", event: "Cd7yuHZ8jmp", program, reason: "needs-reopen" },
            ]);
        });
    });

    describe("destinations and access", () => {
        it("reads E1041 and E1029, which come together, as one program not assigned to the destination", () => {
            expect(problemsOf(e1029)).toEqual([
                { kind: "program-not-assigned", program, orgUnit: destination },
            ]);
        });

        it("reads E1000, reported for the event and the enrollment, as one org unit without write access", () => {
            expect(problemsOf(e1000)).toEqual([{ kind: "no-write-access", orgUnit: destination }]);
        });

        it("reads E1091 as a program the user cannot write", () => {
            expect(problemsOf(e1091)).toEqual([
                { kind: "program-not-movable", program, reason: "no-data-write" },
            ]);
        });

        it("reads E1003 as a registration the user cannot change", () => {
            expect(problemsOf(e1003)).toEqual([{ kind: "registration-not-movable" }]);
        });
    });

    describe("E1303, a compulsory value missing in a completed event (measured on the MSF server)", () => {
        const blockedBy = (missingField: string) => [
            { kind: "completion-blocked", event: "CopyueRtJn0", program, missingField },
        ];

        it("names the field by its display name", () => {
            expect(missingFieldOf(e1303.response.validationReport.errorReports[0]!)).toBe(
                "WUHDlcbW0iu"
            );
            expect(
                problemsOf(
                    e1303,
                    everyObjectGoesTo,
                    new Map([["WUHDlcbW0iu", "Date of first consultation"]])
                )
            ).toEqual(blockedBy("Date of first consultation"));
        });

        it("keeps the uid when the name could not be read", () => {
            expect(problemsOf(e1303)).toEqual(blockedBy("WUHDlcbW0iu"));
        });

        it("keeps DHIS2's message when it names no field", () => {
            const report: TrackerErrorReport = {
                errorCode: "E1303",
                message: "Mandatory DataElement is not present.",
                trackerType: "EVENT",
                uid: "CopyueRtJn0",
            };

            expect(toMoveProblems([report], everyObjectGoesTo, noFieldNames)).toEqual(
                blockedBy("Mandatory DataElement is not present.")
            );
        });
    });

    describe("falls back to other", () => {
        it("for a code the move does not know", () => {
            const report: TrackerErrorReport = {
                errorCode: "E9999",
                message: "Something new",
                trackerType: "EVENT",
                uid: "Event000001",
            };

            expect(toMoveProblems([report], everyObjectGoesTo, noFieldNames)).toEqual([
                { kind: "other", code: "E9999", message: "Something new" },
            ]);
        });

        it("for a known code about an object the plan does not move", () => {
            expect(problemsOf(e1047, () => undefined)).toEqual([
                {
                    kind: "other",
                    code: "E1047",
                    message: e1047.response.validationReport.errorReports[0]?.message,
                },
            ]);
        });
    });

    it("reads a code that is also a member of every object, such as constructor, as any other code", () => {
        const report: TrackerErrorReport = {
            errorCode: "constructor",
            message: "Not a DHIS2 code",
            trackerType: "EVENT",
            uid: "EventMoved1",
        };

        expect(toMoveProblems([report], everyObjectGoesTo, noFieldNames)).toEqual([
            { kind: "other", code: "constructor", message: "Not a DHIS2 code" },
        ]);
    });
});
