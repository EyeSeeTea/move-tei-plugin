import { describe, expect, it } from "vitest";
import { toCompletionProbe, toTrackerPayloads } from "../toTrackerPayloads";
import { destination, planAllTo, t20, t28 } from "./trackerFixtures";

const origin = "DiszpKrYNg8";
const stageA = "MTstageA001";
const completedT20 = "hraQ9oXHmLR";
const activeT20 = "acGOxhe6P5h";
const collections = [
    "enrollments",
    "events",
    "dataValues",
    "attributes",
    "relationships",
    "notes",
    "programOwners",
];

const noLockedStages = new Set<string>();
const byId = (events: ReadonlyArray<Readonly<Record<string, unknown>>>) =>
    new Map(events.map(event => [String(event.event), event]));

describe("toTrackerPayloads", () => {
    describe("the move", () => {
        const { move } = toTrackerPayloads(t20, planAllTo(t20), noLockedStages);

        it("sends the patient, its enrollments and every event to the destination", () => {
            expect(
                [...move.trackedEntities, ...move.enrollments, ...move.events].map(
                    object => object.orgUnit
                )
            ).toEqual(Array(5).fill(destination));
        });

        it("keeps the simple fields as read, so the importer does not overwrite them (T17)", () => {
            const [enrollment] = move.enrollments;
            const completed = byId(move.events).get(completedT20);

            expect(enrollment?.followUp).toBe(true);
            expect([
                completed?.followUp,
                completed?.geometry,
                completed?.assignedUser,
                completed?.completedAt,
            ]).toEqual([
                true,
                t20.events[1]?.geometry,
                t20.events[1]?.assignedUser,
                "2026-12-10T16:40:47.278",
            ]);
        });

        it("leaves the collections out, so the importer keeps them as they are", () => {
            const keys = [...move.trackedEntities, ...move.enrollments, ...move.events].flatMap(
                Object.keys
            );

            expect(keys.filter(key => collections.includes(key))).toEqual([]);
        });

        it("moves every enrollment of a program and their events (T28)", () => {
            const write = toTrackerPayloads(t28, planAllTo(t28), noLockedStages);

            expect(
                write.move.enrollments.map(enrollment => [
                    enrollment.enrollment,
                    enrollment.orgUnit,
                ])
            ).toEqual([
                ["BfGXrXlyhEP", destination],
                ["jYvpbN8RzeF", destination],
            ]);
            expect(write.move.events.map(event => [event.event, event.orgUnit])).toEqual([
                ["yT0JfGSnnrp", destination],
                ["TXEURU7CMQA", destination],
            ]);
        });

        it("is a single import when no stage blocks completed events", () => {
            const write = toTrackerPayloads(t20, planAllTo(t20), noLockedStages);

            expect([write.reopen, write.locked]).toEqual([undefined, []]);
        });
    });

    describe("with a stage that blocks completed events (E1326)", () => {
        const write = toTrackerPayloads(t20, planAllTo(t20), new Set([stageA]));

        it("reopens only the completed events, in place, without completion fields", () => {
            const [reopened, ...others] = write.reopen?.events ?? [];

            expect(others).toEqual([]);
            expect([reopened?.event, reopened?.status, reopened?.orgUnit]).toEqual([
                completedT20,
                "ACTIVE",
                origin,
            ]);
            expect(
                Object.keys(reopened ?? {}).filter(
                    key => key === "completedAt" || key === "completedBy"
                )
            ).toEqual([]);
        });

        it("completes them again at the destination with their original completedAt", () => {
            const moved = byId(write.move.events).get(completedT20);

            expect([moved?.status, moved?.orgUnit, moved?.completedAt]).toEqual([
                "COMPLETED",
                destination,
                "2026-12-10T16:40:47.278",
            ]);
        });

        it("previews them as active, since a completed one would always give E1326", () => {
            const previewed = byId(write.preview.events).get(completedT20);

            expect([previewed?.status, previewed?.completedAt]).toEqual(["ACTIVE", undefined]);
        });

        it("lists them for the pending record", () => {
            expect(write.locked).toEqual([
                {
                    event: completedT20,
                    program: "MTprogramA1",
                    origin,
                    completedAt: "2026-12-10T16:40:47.278",
                },
            ]);
        });
    });

    describe("with a completed event of a blocking stage that has no completedAt", () => {
        const withoutCompletedAt = {
            ...t20,
            events: t20.events.map(event =>
                event.event === completedT20 ? { ...event, completedAt: undefined } : event
            ),
        };
        const write = toTrackerPayloads(withoutCompletedAt, planAllTo(t20), new Set([stageA]));

        it("reopens it and completes it again with its last update as the completion", () => {
            const moved = byId(write.move.events).get(completedT20);

            expect([
                write.reopen?.events.map(event => event.event),
                moved?.status,
                moved?.completedAt,
                write.locked.map(event => event.completedAt),
            ]).toEqual([
                [completedT20],
                "COMPLETED",
                "2026-12-10T16:40:47.468",
                ["2026-12-10T16:40:47.468"],
            ]);
        });
    });

    describe("with events an abandoned pending record still has to complete", () => {
        const write = toTrackerPayloads(t20, planAllTo(t20), noLockedStages, [
            { event: activeT20, completedAt: "2026-01-02T03:04:05.000" },
        ]);

        it("completes them with the recorded completedAt, without reopening them again", () => {
            const moved = byId(write.move.events).get(activeT20);

            expect([moved?.status, moved?.completedAt, write.reopen]).toEqual([
                "COMPLETED",
                "2026-01-02T03:04:05.000",
                undefined,
            ]);
        });
    });
});

describe("toCompletionProbe", () => {
    it("copies each event with a new id, completed where it will end up and with its data values", () => {
        const probe = toCompletionProbe(
            t20,
            [{ event: completedT20, completedAt: "2026-12-10T16:40:47.278", at: destination }],
            () => "CopyEvent01"
        );
        const [copy, ...others] = probe.payload.events;

        expect(others).toEqual([]);
        expect([
            copy?.event,
            copy?.orgUnit,
            copy?.status,
            copy?.completedAt,
            copy?.dataValues,
        ]).toEqual([
            "CopyEvent01",
            destination,
            "COMPLETED",
            "2026-12-10T16:40:47.278",
            t20.events[1]?.dataValues,
        ]);
        expect([...probe.originalOf]).toEqual([["CopyEvent01", completedT20]]);
    });

    it("skips an event the read does not have", () => {
        expect(
            toCompletionProbe(
                t20,
                [{ event: "NotInRead01", completedAt: "2026-01-01", at: destination }],
                () => "Unused"
            ).payload.events
        ).toEqual([]);
    });
});
