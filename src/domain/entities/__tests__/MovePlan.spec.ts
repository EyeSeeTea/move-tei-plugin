import { describe, expect, it } from "vitest";
import { buildMovePlan, EnrollmentMove, PlanResult } from "../MovePlan";
import { Enrollment } from "../Tracker";
import {
    teiId,
    registration,
    svDestination,
    mhDestination,
    sv,
    mh,
    mhGroup,
    svCompleted,
    svEnrollment,
    mhCompleted,
    mhActive,
    mhGroupEnrollment,
    context,
    request,
    noDataWrite,
    programsWith,
    registrationReadOnly,
} from "./moveFixtures";

const goneProgram = "ProgramGone1";

const planOf = (result: PlanResult) => {
    if (result.kind !== "planned")
        throw new Error(`expected a plan, got ${JSON.stringify(result)}`);
    return result.plan;
};

/** An enrollment moved whole: from where it is now to `to`, with every one of its events. */
const moveOf = (enrollment: Enrollment, to: string): EnrollmentMove => ({
    program: enrollment.program,
    enrollment: enrollment.id,
    from: enrollment.orgUnit,
    to,
    events: enrollment.events.map(event => event.id),
});

describe("buildMovePlan", () => {
    describe("plans", () => {
        it("every enrollment of the current program, and the registration, to the current destination", () => {
            const result = buildMovePlan(
                context({ enrollments: [svCompleted, mhActive, svEnrollment] }),
                request()
            );

            expect(result).toEqual({
                kind: "planned",
                plan: {
                    trackedEntity: teiId,
                    currentProgram: sv,
                    trackedEntityOrgUnit: { from: registration, to: svDestination },
                    moves: [
                        moveOf(svCompleted, svDestination),
                        moveOf(svEnrollment, svDestination),
                    ],
                },
            });
        });

        it("every enrollment of another requested program to its own destination, after the current program, whatever order they were read in", () => {
            const shuffled = [mhCompleted, svCompleted, mhGroupEnrollment, svEnrollment, mhActive];

            const result = buildMovePlan(
                context({ enrollments: shuffled }),
                request([[mh, mhDestination]])
            );

            expect(planOf(result).moves).toEqual([
                moveOf(svCompleted, svDestination),
                moveOf(svEnrollment, svDestination),
                moveOf(mhCompleted, mhDestination),
                moveOf(mhActive, mhDestination),
            ]);
        });

        it("the current destination when others repeats the current program", () => {
            const result = buildMovePlan(
                context({ enrollments: [svCompleted, svEnrollment] }),
                request([[sv, mhDestination]])
            );

            expect([planOf(result).trackedEntityOrgUnit.to, planOf(result).moves]).toEqual([
                svDestination,
                [moveOf(svCompleted, svDestination), moveOf(svEnrollment, svDestination)],
            ]);
        });

        it("ignoring a flagged program that is not requested", () => {
            const result = buildMovePlan(
                context({
                    enrollments: [svEnrollment, mhGroupEnrollment, mhActive],
                    ...noDataWrite(mhGroup),
                }),
                request([[mh, mhDestination]])
            );

            expect(planOf(result).moves).toEqual([
                moveOf(svEnrollment, svDestination),
                moveOf(mhActive, mhDestination),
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
            const result = buildMovePlan(
                context({ enrollments: [svEnrollment] }),
                request([[goneProgram, mhDestination]])
            );

            expect(result).toEqual({
                kind: "invalid",
                problems: [{ kind: "not-enrolled", program: goneProgram }],
            });
        });

        it("when the current program is flagged as not movable, so nothing can move", () => {
            const result = buildMovePlan(
                context({
                    enrollments: [svEnrollment, mhActive],
                    programs: programsWith({ [sv]: { dataRead: false, dataWrite: false } }),
                }),
                request([[mh, mhDestination]])
            );

            expect(result).toEqual({
                kind: "invalid",
                problems: [{ kind: "program-not-movable", program: sv, reason: "no-stage-access" }],
            });
        });

        it("when another requested program is flagged as not movable", () => {
            const result = buildMovePlan(
                context({ enrollments: [svEnrollment, mhActive], ...noDataWrite(mh) }),
                request([[mh, mhDestination]])
            );

            expect(result).toEqual({
                kind: "invalid",
                problems: [{ kind: "program-not-movable", program: mh, reason: "no-data-write" }],
            });
        });

        it("when the user cannot change the registration, which always moves", () => {
            const result = buildMovePlan(
                context({ enrollments: [svEnrollment], ...registrationReadOnly }),
                request()
            );

            expect(result).toEqual({
                kind: "invalid",
                problems: [{ kind: "registration-not-movable" }],
            });
        });

        it("reporting every problem at once", () => {
            const result = buildMovePlan(
                context({
                    enrollments: [mhActive],
                    ...noDataWrite(mh),
                    ...registrationReadOnly,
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
