import { describe, expect, it } from "vitest";
import { NotMovableProgram } from "../MoveContext";
import { buildMovePlan, PlanResult } from "../MovePlan";
import {
    teiId,
    registration,
    origin,
    otherOrigin,
    svDestination,
    mhDestination,
    sv,
    mh,
    mhGroup,
    mhCompleted,
    mhActive,
    context,
    request,
    noDataWrite,
} from "./moveFixtures";

const planOf = (result: PlanResult) => {
    if (result.kind !== "planned")
        throw new Error(`expected a plan, got ${JSON.stringify(result)}`);
    return result.plan;
};

describe("buildMovePlan", () => {
    describe("plans", () => {
        it("every enrollment of the current program, and the registration, to the current destination", () => {
            expect(buildMovePlan(context(), request())).toEqual({
                kind: "planned",
                plan: {
                    trackedEntity: teiId,
                    currentProgram: sv,
                    trackedEntityOrgUnit: { from: registration, to: svDestination },
                    moves: [
                        {
                            program: sv,
                            enrollment: "EnrollSV000",
                            from: otherOrigin,
                            to: svDestination,
                            events: ["EventSV0000"],
                        },
                        {
                            program: sv,
                            enrollment: "EnrollSV001",
                            from: origin,
                            to: svDestination,
                            events: ["EventSV0001", "EventSV0002"],
                        },
                    ],
                },
            });
        });

        it("every enrollment of another requested program to its own destination, after the current program", () => {
            const result = buildMovePlan(context(), request([[mh, mhDestination]]));

            expect(planOf(result).moves).toEqual([
                {
                    program: sv,
                    enrollment: "EnrollSV000",
                    from: otherOrigin,
                    to: svDestination,
                    events: ["EventSV0000"],
                },
                {
                    program: sv,
                    enrollment: "EnrollSV001",
                    from: origin,
                    to: svDestination,
                    events: ["EventSV0001", "EventSV0002"],
                },
                {
                    program: mh,
                    enrollment: "EnrollMH001",
                    from: otherOrigin,
                    to: mhDestination,
                    events: ["EventMH0001"],
                },
                {
                    program: mh,
                    enrollment: "EnrollMH002",
                    from: origin,
                    to: mhDestination,
                    events: ["EventMH0002", "EventMH0003"],
                },
            ]);
        });

        it("the current destination when others repeats the current program", () => {
            const result = buildMovePlan(context(), request([[sv, mhDestination]]));

            expect(planOf(result).trackedEntityOrgUnit.to).toBe(svDestination);
            expect(planOf(result).moves.map(move => [move.enrollment, move.to])).toEqual([
                ["EnrollSV000", svDestination],
                ["EnrollSV001", svDestination],
            ]);
        });

        it("ignoring a flagged program that is not requested", () => {
            const result = buildMovePlan(
                context({ notMovable: [noDataWrite(mhGroup)] }),
                request([[mh, mhDestination]])
            );

            expect(planOf(result).moves.map(move => move.enrollment)).toEqual([
                "EnrollSV000",
                "EnrollSV001",
                "EnrollMH001",
                "EnrollMH002",
            ]);
        });
    });

    describe("rejects without a plan", () => {
        it("when the current program has no enrollment in the fresh read", () => {
            const result = buildMovePlan(
                context({ enrollments: [mhCompleted, mhActive] }),
                request()
            );

            expect(result).toEqual({
                kind: "invalid",
                problems: [{ kind: "not-enrolled", program: sv }],
            });
        });

        it("when another requested program has no enrollment in the fresh read", () => {
            const result = buildMovePlan(context(), request([["ProgramGone1", mhDestination]]));

            expect(result).toEqual({
                kind: "invalid",
                problems: [{ kind: "not-enrolled", program: "ProgramGone1" }],
            });
        });

        it("when the current program is flagged as not movable, so nothing can move", () => {
            const flagged: NotMovableProgram = { program: sv, reason: "no-stage-access" };
            const result = buildMovePlan(
                context({ notMovable: [flagged] }),
                request([[mh, mhDestination]])
            );

            expect(result).toEqual({
                kind: "invalid",
                problems: [{ kind: "program-not-movable", ...flagged }],
            });
        });

        it("when another requested program is flagged as not movable", () => {
            const result = buildMovePlan(
                context({ notMovable: [noDataWrite(mh)] }),
                request([[mh, mhDestination]])
            );

            expect(result).toEqual({
                kind: "invalid",
                problems: [{ kind: "program-not-movable", program: mh, reason: "no-data-write" }],
            });
        });

        it("when the user cannot change the registration, which always moves", () => {
            const result = buildMovePlan(context({ registrationMovable: false }), request());

            expect(result).toEqual({
                kind: "invalid",
                problems: [{ kind: "registration-not-movable" }],
            });
        });

        it("reporting every problem at once", () => {
            const result = buildMovePlan(
                context({
                    enrollments: [mhActive],
                    notMovable: [noDataWrite(mh)],
                    registrationMovable: false,
                }),
                request([[mh, mhDestination]])
            );

            expect(result).toEqual({
                kind: "invalid",
                problems: [
                    { kind: "not-enrolled", program: sv },
                    { kind: "program-not-movable", program: mh, reason: "no-data-write" },
                    { kind: "registration-not-movable" },
                ],
            });
        });
    });
});
