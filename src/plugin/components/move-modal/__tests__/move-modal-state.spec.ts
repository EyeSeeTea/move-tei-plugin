import { describe, expect, it } from "vitest";
import { MoveContext } from "../../../../domain/entities/MoveContext";
import { MovePlan } from "../../../../domain/entities/MovePlan";
import { MoveProblem } from "../../../../domain/entities/MoveProblem";
import {
    initialMoveModalState,
    MoveModalEvent,
    moveModalReducer,
    MoveModalState,
} from "../move-modal-state";
import {
    mh,
    mhDestination,
    moveContext,
    njandama,
    sv,
    svEnrollment,
    teiId,
} from "./moveModalFixtures";

const run = (
    events: ReadonlyArray<MoveModalEvent>,
    from: MoveModalState = initialMoveModalState
): MoveModalState => events.reduce(moveModalReducer, from);

const opened = (context: MoveContext = moveContext()): MoveModalEvent => ({
    type: "context-loaded",
    context,
    currentProgram: sv,
});
const chooseCurrent: MoveModalEvent = { type: "current-destination-chosen", orgUnit: njandama.id };
const chooseMh: MoveModalEvent = {
    type: "other-destination-chosen",
    program: mh,
    orgUnit: mhDestination.id,
};

const plan: MovePlan = {
    trackedEntity: teiId,
    currentProgram: sv,
    trackedEntityOrgUnit: { from: "OrgUnitOrig", to: njandama.id },
    moves: [
        {
            program: sv,
            enrollment: svEnrollment,
            from: "OrgUnitOrig",
            to: njandama.id,
            events: ["EventSV0001"],
        },
    ],
};
const notAssigned: MoveProblem = {
    kind: "program-not-assigned",
    program: mh,
    orgUnit: mhDestination.id,
};
const ownerProblem: MoveProblem = { kind: "owner-not-updated", program: mh };

const toPreview = [opened(), chooseCurrent, chooseMh, { type: "review" }] as const;
const toReady = [
    ...toPreview,
    { type: "preview-finished", preview: { kind: "ready", plan } },
] as const;
const toExecuting = [...toReady, { type: "move" }] as const;

const unexpected: MoveProblem = { kind: "other", code: "unexpected", message: "Network Error" };
const toFailed = [
    ...toExecuting,
    { type: "execute-finished", result: { kind: "rejected", problems: [notAssigned] } },
] as const;
const chosenDestinations = { current: njandama.id, others: new Map([[mh, mhDestination.id]]) };

const kindAfter = (events: ReadonlyArray<MoveModalEvent>): MoveModalState["kind"] =>
    run(events).kind;

describe("moveModalReducer", () => {
    describe("on opening", () => {
        it("lets the coordinator choose destinations, none chosen yet, when everything can move", () => {
            expect(run([opened()])).toEqual({
                kind: "choosing",
                session: { context: moveContext(), currentProgram: sv },
                destinations: { current: undefined, others: new Map() },
                restoreProblems: [],
            });
        });

        it("still lets them choose when only another program cannot move", () => {
            expect(
                kindAfter([
                    opened(moveContext({ notMovable: [{ program: mh, reason: "no-data-write" }] })),
                ])
            ).toBe("choosing");
        });

        describe("says the patient cannot move", () => {
            it("when the registration cannot change", () => {
                const state = run([opened(moveContext({ registrationMovable: false }))]);

                expect(state.kind === "cannot-move" && state.problems).toEqual([
                    { kind: "registration-not-movable" },
                ]);
            });

            it("when the current program cannot move, with its reason", () => {
                const state = run([
                    opened(
                        moveContext({ notMovable: [{ program: sv, reason: "no-stage-access" }] })
                    ),
                ]);

                expect(state.kind === "cannot-move" && state.problems).toEqual([
                    { kind: "program-not-movable", program: sv, reason: "no-stage-access" },
                ]);
            });

            it("when the current enrollment is not visible any more", () => {
                const context = moveContext();
                const state = run([
                    opened({
                        ...context,
                        enrollments: context.enrollments.filter(e => e.program !== sv),
                    }),
                ]);

                expect(state.kind === "cannot-move" && state.problems).toEqual([
                    { kind: "not-enrolled", program: sv },
                ]);
            });

            it("when the current program's metadata could not be read, instead of offering a reload that cannot fix it", () => {
                const state = run([
                    opened(
                        moveContext({
                            notMovable: [{ program: sv, reason: "no-program-metadata" }],
                        })
                    ),
                ]);

                expect(state.kind === "cannot-move" && state.problems).toEqual([
                    { kind: "program-not-movable", program: sv, reason: "no-program-metadata" },
                ]);
            });

            it("rather than asking for a reload when reading again would not help", () => {
                const context = moveContext({
                    registrationMovable: false,
                    notMovable: [{ program: sv, reason: "read-mismatch" }],
                });

                expect(kindAfter([opened(context)])).toBe("cannot-move");
            });
        });

        it("asks for a reload when the current program's read did not add up", () => {
            expect(
                kindAfter([
                    opened(moveContext({ notMovable: [{ program: sv, reason: "read-mismatch" }] })),
                ])
            ).toBe("needs-reload");
        });

        it("does not read again when reading again would not help", () => {
            expect(
                kindAfter([opened(moveContext({ registrationMovable: false })), { type: "reload" }])
            ).toBe("cannot-move");
        });

        it("keeps the failure when the context cannot be read, and reads again on reload", () => {
            const failure: MoveModalEvent = {
                type: "context-failed",
                problem: { kind: "other", code: "unexpected", message: "Network Error" },
            };

            expect([run([failure]), run([failure, { type: "reload" }])]).toEqual([
                {
                    kind: "load-failed",
                    problem: { kind: "other", code: "unexpected", message: "Network Error" },
                },
                { kind: "loading" },
            ]);
        });
    });

    describe("choosing destinations", () => {
        it("builds the request from the current destination and the other programs that move", () => {
            const state = run(toPreview);

            expect(state.kind === "previewing" && state.request).toEqual({
                teiId,
                current: { program: sv, to: njandama.id },
                others: new Map([[mh, mhDestination.id]]),
            });
        });

        it("drops a program again with Do not move", () => {
            const state = run([
                opened(),
                chooseCurrent,
                chooseMh,
                { type: "other-destination-chosen", program: mh, orgUnit: undefined },
                { type: "review" },
            ]);

            expect(state.kind === "previewing" && [...state.request.others]).toEqual([]);
        });

        it("does not review before the current program has a destination", () => {
            expect(kindAfter([opened(), chooseMh, { type: "review" }])).toBe("choosing");
        });

        it("reads again from the destinations, for another program whose read did not add up", () => {
            const context = moveContext({ notMovable: [{ program: mh, reason: "read-mismatch" }] });

            expect(run([opened(context), chooseCurrent, { type: "reload" }])).toEqual({
                kind: "loading",
            });
        });

        it("never asks to move a program that cannot move", () => {
            const context = moveContext({ notMovable: [{ program: mh, reason: "no-data-write" }] });
            const state = run([opened(context), chooseCurrent, chooseMh, { type: "review" }]);

            expect(state.kind === "previewing" && [...state.request.others]).toEqual([]);
        });
    });

    describe("restoring an interrupted move", () => {
        const interrupted = opened(moveContext({ interrupted: true }));

        it("reads the patient again when the restore leaves nothing pending", () => {
            expect([
                kindAfter([interrupted, { type: "restore" }]),
                kindAfter([
                    interrupted,
                    { type: "restore" },
                    { type: "restore-finished", problems: [] },
                ]),
            ]).toEqual(["restoring", "loading"]);
        });

        it("goes back to the destinations, keeping them, with the problems of a failed restore", () => {
            const state = run([
                interrupted,
                chooseCurrent,
                { type: "restore" },
                { type: "restore-finished", problems: [{ kind: "move-in-progress" }] },
            ]);

            expect(
                state.kind === "choosing" && [state.destinations.current, state.restoreProblems]
            ).toEqual([njandama.id, [{ kind: "move-in-progress" }]]);
        });

        it("keeps the problems of a failed restore while the coordinator chooses destinations", () => {
            const state = run([
                interrupted,
                { type: "restore" },
                { type: "restore-finished", problems: [{ kind: "move-in-progress" }] },
                chooseCurrent,
                chooseMh,
            ]);

            expect(
                state.kind === "choosing" && [state.destinations, state.restoreProblems]
            ).toEqual([chosenDestinations, [{ kind: "move-in-progress" }]]);
        });

        it("offers no restore when nothing was interrupted", () => {
            expect(kindAfter([opened(), { type: "restore" }])).toBe("choosing");
        });
    });

    describe("reviewing", () => {
        it("shows the plan of a ready preview", () => {
            const state = run(toReady);

            expect(state.kind === "preview-ready" && state.plan).toEqual(plan);
        });

        it("shows the problems of an invalid preview and goes back with the same destinations", () => {
            const invalid = [
                ...toPreview,
                { type: "preview-finished", preview: { kind: "invalid", problems: [notAssigned] } },
            ] as const;
            const shown = run(invalid);
            const back = run([...invalid, { type: "back" }]);

            expect([
                shown.kind === "preview-invalid" && shown.problems,
                back.kind === "choosing" && back.destinations,
            ]).toEqual([
                [notAssigned],
                { current: njandama.id, others: new Map([[mh, mhDestination.id]]) },
            ]);
        });

        it("keeps a check that failed apart from an invalid move, and checks again on retry", () => {
            const failed = run([...toPreview, { type: "preview-failed", problem: unexpected }]);

            expect([
                failed.kind === "preview-failed" && failed.problem,
                run([{ type: "retry" }], failed).kind,
                run([{ type: "back" }], failed).kind,
            ]).toEqual([unexpected, "previewing", "choosing"]);
        });

        it("reads again from an invalid preview", () => {
            const invalid = [
                ...toPreview,
                { type: "preview-finished", preview: { kind: "invalid", problems: [notAssigned] } },
            ] as const;

            expect(kindAfter([...invalid, { type: "reload" }])).toBe("loading");
        });

        it("ignores an answer that arrives after the coordinator left the review", () => {
            const late: MoveModalEvent = {
                type: "preview-finished",
                preview: { kind: "ready", plan },
            };

            expect(kindAfter([opened(), late])).toBe("choosing");
        });
    });

    describe("moving", () => {
        it("is done when the move succeeds", () => {
            expect(
                kindAfter([...toExecuting, { type: "execute-finished", result: { kind: "moved" } }])
            ).toBe("done");
        });

        it("keeps a failed result and retries the same request", () => {
            const failed = run([
                ...toExecuting,
                {
                    type: "execute-finished",
                    result: { kind: "interrupted", problems: [ownerProblem] },
                },
            ]);
            const retried = run([{ type: "retry" }], failed);

            expect([
                failed.kind === "execute-failed" && failed.result,
                retried.kind === "executing" && retried.request,
            ]).toEqual([
                { kind: "interrupted", problems: [ownerProblem] },
                {
                    teiId,
                    current: { program: sv, to: njandama.id },
                    others: new Map([[mh, mhDestination.id]]),
                },
            ]);
        });

        it("goes back from a move that was not done to the destinations already chosen, or reads again", () => {
            const back = run([...toFailed, { type: "back" }]);

            expect([
                back.kind === "choosing" && back.destinations,
                kindAfter([...toFailed, { type: "reload" }]),
            ]).toEqual([chosenDestinations, "loading"]);
        });

        it("lets the coordinator close a move whose page could not reload, and only after the move", () => {
            const done = [
                ...toExecuting,
                { type: "execute-finished", result: { kind: "moved" } },
            ] as const;

            expect([
                kindAfter([...done, { type: "reload-failed" }]),
                kindAfter([...toExecuting, { type: "reload-failed" }]),
            ]).toEqual(["reload-failed", "executing"]);
        });

        it("does not move from an invalid preview", () => {
            const invalid = [
                ...toPreview,
                { type: "preview-finished", preview: { kind: "invalid", problems: [notAssigned] } },
            ] as const;

            expect(kindAfter([...invalid, { type: "move" }])).toBe("preview-invalid");
        });
    });
});
