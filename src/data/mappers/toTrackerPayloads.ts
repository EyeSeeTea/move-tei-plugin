import { MovePlan } from "../../domain/entities/MovePlan";
import { Id, OrgUnitId, ProgramId } from "../../domain/entities/Ref";
import { D2Event, TrackerPayload, TrackerRead } from "./D2Tracker";

// Collections are left out so the importer keeps them as they are; every other field is resent as
// read, because a field missing from an UPDATE payload is overwritten (T17).
const collections = new Set([
    "enrollments",
    "events",
    "dataValues",
    "attributes",
    "relationships",
    "notes",
    "programOwners",
]);

type Raw = Readonly<Record<string, unknown>>;

const firstLevel = (object: Raw): Raw =>
    Object.fromEntries(Object.entries(object).filter(([key]) => !collections.has(key)));

const asActive = ({
    completedAt: _completedAt,
    completedBy: _completedBy,
    ...event
}: Raw): Raw => ({
    ...event,
    status: "ACTIVE",
});

export type LockedEvent = Readonly<{
    event: Id;
    program: ProgramId;
    origin: OrgUnitId;
    completedAt: string;
}>;

export type TrackerWrite = Readonly<{
    reopen: TrackerPayload | undefined;
    move: TrackerPayload;
    /** The move as the dry run sends it: locked events as ACTIVE, since COMPLETED would always give E1326. */
    preview: TrackerPayload;
    locked: ReadonlyArray<LockedEvent>;
}>;

export const toTrackerPayloads = (
    read: TrackerRead,
    plan: MovePlan,
    lockedStages: ReadonlySet<Id>,
    relocked: ReadonlyArray<Pick<LockedEvent, "event" | "completedAt">> = []
): TrackerWrite => {
    const destinationOf = new Map(plan.moves.map(move => [move.enrollment, move.to]));
    const relockedAt = new Map(relocked.map(event => [event.event, event.completedAt]));

    const enrollments = read.enrollments.filter(enrollment =>
        destinationOf.has(enrollment.enrollment)
    );
    const events = read.events.filter(event => destinationOf.has(event.enrollment));
    const to = (event: D2Event): OrgUnitId => destinationOf.get(event.enrollment) ?? event.orgUnit;

    // An event completed without completedAt is reopened too, or the move would fail with E1326;
    // its last update stands in for the completion, which is usually the last change made to it.
    const completedAtOf = (event: D2Event): string | undefined =>
        relockedAt.get(event.event) ??
        (event.status === "COMPLETED" && lockedStages.has(event.programStage)
            ? (event.completedAt ?? event.updatedAt)
            : undefined);

    const locked: ReadonlyArray<LockedEvent & { source: D2Event }> = events.flatMap(event => {
        const completedAt = completedAtOf(event);
        return completedAt === undefined
            ? []
            : [
                  {
                      event: event.event,
                      program: event.program,
                      origin: event.orgUnit,
                      completedAt,
                      source: event,
                  },
              ];
    });
    const lockedById = new Map(locked.map(event => [event.event, event]));

    const moved = (event: D2Event): Raw => ({ ...firstLevel(event), orgUnit: to(event) });
    const trackedEntities = [
        { ...firstLevel(read.trackedEntity), orgUnit: plan.trackedEntityOrgUnit.to },
    ];
    const movedEnrollments = enrollments.map(enrollment => ({
        ...firstLevel(enrollment),
        orgUnit: destinationOf.get(enrollment.enrollment) ?? enrollment.orgUnit,
    }));

    const reopened = locked
        .filter(event => event.source.status === "COMPLETED")
        .map(event => asActive(firstLevel(event.source)));

    return {
        reopen:
            reopened.length === 0
                ? undefined
                : { trackedEntities: [], enrollments: [], events: reopened },
        move: {
            trackedEntities,
            enrollments: movedEnrollments,
            events: events.map(event => {
                const lockedEvent = lockedById.get(event.event);
                return lockedEvent
                    ? { ...moved(event), status: "COMPLETED", completedAt: lockedEvent.completedAt }
                    : moved(event);
            }),
        },
        preview: {
            trackedEntities,
            enrollments: movedEnrollments,
            events: events.map(event =>
                lockedById.has(event.event) ? asActive(moved(event)) : moved(event)
            ),
        },
        locked: locked.map(({ source: _source, ...event }) => event),
    };
};

export type CompletionProbe = Readonly<{
    payload: TrackerPayload;
    originalOf: ReadonlyMap<Id, Id>;
}>;

export type ProbedEvent = Readonly<{ event: Id; completedAt: string; at: OrgUnitId }>;

/**
 * Copies of the given events with new ids, completed where they will end up, for a CREATE dry run:
 * it runs DHIS2's checks on completion, such as compulsory values (E1303), without touching the real
 * events. The copies keep their data values, which those checks read.
 */
export const toCompletionProbe = (
    read: TrackerRead,
    probed: ReadonlyArray<ProbedEvent>,
    newId: () => Id
): CompletionProbe => {
    const eventsById = new Map(read.events.map(event => [event.event, event]));

    const copies = probed.flatMap(target => {
        const source = eventsById.get(target.event);
        if (!source) return [];
        const { notes: _notes, relationships: _relationships, ...event } = source;
        const copy = newId();
        return [
            {
                original: target.event,
                event: {
                    ...event,
                    event: copy,
                    orgUnit: target.at,
                    status: "COMPLETED",
                    completedAt: target.completedAt,
                },
            },
        ];
    });

    return {
        payload: { trackedEntities: [], enrollments: [], events: copies.map(copy => copy.event) },
        originalOf: new Map(copies.map(copy => [String(copy.event.event), copy.original])),
    };
};

export const toCompletedInPlace = (event: D2Event, completedAt: string): Raw => ({
    ...firstLevel(event),
    status: "COMPLETED",
    completedAt,
});
