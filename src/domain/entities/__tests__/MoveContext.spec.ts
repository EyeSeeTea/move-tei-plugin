import { describe, expect, it } from "vitest";
import {
    isInterrupted,
    movabilityProblems,
    notMovablePrograms,
    notMovableReason,
    originsOf,
    validDestinations,
} from "../MoveContext";
import { OrgUnit } from "../Tracker";
import {
    context,
    mh,
    mhActive,
    mhCompleted,
    mhGroup,
    noDataWrite,
    origin,
    otherOrigin,
    programsWith,
    registrationReadOnly,
    sv,
    svCompleted,
    svEnrollment,
} from "./moveFixtures";

const noAccess = { dataRead: false, dataWrite: false };
const partlyRead = context({ enrollments: [svEnrollment, { ...mhActive, allEventsRead: false }] });

describe("notMovableReason", () => {
    it("lets a program move when its metadata, access and read are all there", () => {
        expect(notMovableReason(context(), sv)).toBe(undefined);
    });

    it.each([
        ["no-program-metadata", context({ programs: programsWith().filter(p => p.id !== mh) })],
        ["no-stage-access", context({ programs: programsWith({ [mh]: noAccess }) })],
        ["no-data-write", context(noDataWrite(mh))],
        ["read-mismatch", partlyRead],
    ])("answers %s", (reason, ctx) => {
        expect(notMovableReason(ctx, mh)).toBe(reason);
    });

    describe("puts first what reading again would not fix", () => {
        it("a missing metadata before a partial read", () => {
            const ctx = context({
                ...partlyRead,
                programs: programsWith().filter(p => p.id !== mh),
            });

            expect(notMovableReason(ctx, mh)).toBe("no-program-metadata");
        });

        it("a stage the user cannot read before a partial read (T24)", () => {
            const ctx = context({ ...partlyRead, programs: programsWith({ [mh]: noAccess }) });

            expect(notMovableReason(ctx, mh)).toBe("no-stage-access");
        });
    });
});

describe("notMovablePrograms", () => {
    it("lists each enrolled program that cannot move once, with its reason", () => {
        const ctx = context({
            ...noDataWrite(mh),
            enrollments: [mhCompleted, svCompleted, mhActive],
        });

        expect(notMovablePrograms(ctx)).toEqual([{ program: mh, reason: "no-data-write" }]);
    });
});

describe("movabilityProblems", () => {
    it("finds nothing when every program and the registration can move", () => {
        expect(movabilityProblems(context(), [sv, mh])).toEqual([]);
    });

    it("lists the programs without enrollments, then those that cannot move, then the registration", () => {
        const ctx = context({ ...noDataWrite(mh), ...registrationReadOnly });

        expect(movabilityProblems(ctx, [sv, "ProgramGone1", mh])).toEqual([
            { kind: "not-enrolled", program: "ProgramGone1" },
            { kind: "program-not-movable", program: mh, reason: "no-data-write" },
            { kind: "registration-not-movable" },
        ]);
    });

    it("ignores a program that cannot move when it is not asked for", () => {
        expect(movabilityProblems(context(noDataWrite(mhGroup)), [sv, mh])).toEqual([]);
    });
});

describe("isInterrupted", () => {
    it.each([
        [false, undefined],
        [false, { idle: false, unfinishedWork: true }],
        [false, { idle: true, unfinishedWork: false }],
        [true, { idle: true, unfinishedWork: true }],
    ])("is %s for a pending move %j", (interrupted, pendingMove) => {
        expect(isInterrupted(context({ pendingMove }))).toBe(interrupted);
    });
});

describe("valid destinations", () => {
    const root = "CountryRoot";
    const orgUnit = (id: string, name: string, parent = root): OrgUnit => ({
        id,
        name,
        path: `/${parent}/${id}`,
    });
    const atOrigin = orgUnit(origin, "Origin clinic");
    const atOtherOrigin = orgUnit(otherOrigin, "Other origin clinic");
    const free = orgUnit("OrgUnitFree1", "Free clinic");
    const outside = orgUnit("OrgUnitFar01", "Far clinic", "OtherRoot01");
    const assignedTo = (program: string, orgUnits: ReadonlyArray<OrgUnit>) =>
        context({
            programs: programsWith().map(candidate =>
                candidate.id === program
                    ? { ...candidate, orgUnits: orgUnits.map(unit => unit.id) }
                    : candidate
            ),
            orgUnits: [atOrigin, atOtherOrigin, free, outside],
        });

    it("names each org unit where the program has enrollments once", () => {
        expect(originsOf(context(), sv)).toEqual([otherOrigin, origin]);
    });

    it("offers the assigned org units inside the capture scope, except where all the enrollments are", () => {
        const ctx = assignedTo(sv, [atOrigin, free, outside]);
        const onlyAtOrigin = { ...ctx, enrollments: [svEnrollment] };

        expect(validDestinations(onlyAtOrigin, sv, [root])).toEqual([free]);
    });

    it("keeps the origins when the enrollments are spread over several org units", () => {
        const ctx = assignedTo(sv, [atOrigin, atOtherOrigin, free]);

        expect(validDestinations(ctx, sv, [root])).toEqual([atOrigin, atOtherOrigin, free]);
    });

    it("offers an org unit below any of the capture roots", () => {
        const ctx = assignedTo(sv, [free, outside]);

        expect(validDestinations(ctx, sv, [root, "OtherRoot01"])).toEqual([free, outside]);
    });

    it("offers nothing for a program without metadata", () => {
        const ctx = { ...assignedTo(sv, [free]), programs: [] };

        expect(validDestinations(ctx, sv, [root])).toEqual([]);
    });
});
