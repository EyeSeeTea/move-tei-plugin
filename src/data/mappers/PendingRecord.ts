import { Codec, GetType, array, optional, record, string } from "purify-ts";
import { Id, OrgUnitId, ProgramId } from "../../domain/entities/Ref";
import { TrackerRead } from "./D2Tracker";

const lockedEventCodec = Codec.interface({
    event: string,
    program: string,
    origin: string,
    completedAt: string,
});

export const pendingRecordCodec = Codec.interface({
    lockId: string,
    takenAt: string,
    releasedAt: optional(string),
    destinations: record(string, array(string)),
    locked: array(lockedEventCodec),
});

export type PendingRecord = Readonly<GetType<typeof pendingRecordCodec>>;

export const pendingRecordKey = (teiId: Id): string => `pending-${teiId}`;

export const abandonedAfterMs = 10 * 60 * 1000;

export const isIdle = (pending: PendingRecord, now: Date): boolean => {
    if (pending.releasedAt !== undefined) return true;
    const age = now.getTime() - Date.parse(pending.takenAt);
    // A takenAt that is not a date gives NaN, which never passes the limit: the lock would last forever.
    return Number.isNaN(age) || age > abandonedAfterMs;
};

export type OwnerBehind = Readonly<{ program: ProgramId; to: OrgUnitId }>;

export type PendingWork = Readonly<{
    reopened: PendingRecord["locked"];
    ownersBehind: ReadonlyArray<OwnerBehind>;
}>;

export const pendingWorkOf = (pending: PendingRecord, read: TrackerRead): PendingWork => {
    const statusOf = new Map(read.events.map(event => [event.event, event.status]));
    const ownerOf = new Map(
        (read.trackedEntity.programOwners ?? []).map(owner => [owner.program, owner.orgUnit])
    );

    return {
        reopened: pending.locked.filter(locked => {
            const status = statusOf.get(locked.event);
            return status !== undefined && status !== "COMPLETED";
        }),
        ownersBehind: Object.entries(pending.destinations).flatMap(([program, destinations]) => {
            const orgUnits = new Set(
                read.enrollments
                    .filter(enrollment => enrollment.program === program)
                    .map(enrollment => enrollment.orgUnit)
            );
            const [to, ...others] = [...orgUnits];
            const moved = to !== undefined && others.length === 0 && destinations.includes(to);
            return moved && ownerOf.get(program) !== to ? [{ program, to }] : [];
        }),
    };
};

export const hasPendingWork = (work: PendingWork): boolean =>
    work.reopened.length > 0 || work.ownersBehind.length > 0;
