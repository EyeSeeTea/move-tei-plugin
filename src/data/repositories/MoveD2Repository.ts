import { MoveContext } from "../../domain/entities/MoveContext";
import { MovePlan } from "../../domain/entities/MovePlan";
import { MoveProblem, unexpectedProblem } from "../../domain/entities/MoveProblem";
import { ApplyResult } from "../../domain/entities/MoveResult";
import { Id, OrgUnitId, ProgramId } from "../../domain/entities/Ref";
import { MoveRepository } from "../../domain/repositories/MoveRepository";
import { D2Api } from "../../types/d2-api";
import { isNonEmpty, mapNonEmpty, NonEmptyArray } from "../../utils/ts-utils";
import { generateUid } from "../../utils/uid";
import {
    D2Enrollment,
    D2Event,
    D2OrgUnit,
    D2Program,
    D2ProgramStages,
    grantsDataWrite,
    parseEnrollment,
    parseDataElement,
    parseEnrolledPrograms,
    parseEvent,
    parseOrgUnit,
    parseProgram,
    parseProgramStages,
    parseTrackedEntity,
    TrackerPayload,
    TrackerRead,
} from "../mappers/D2Tracker";
import {
    isIdle,
    PendingRecord,
    pendingRecordCodec,
    pendingRecordKey,
    pendingWorkOf,
} from "../mappers/PendingRecord";
import { FieldNames, missingFieldOf, MoveTarget, toMoveProblems } from "../mappers/toMoveProblems";
import { EventCount, missingOrgUnitIds, toMoveContext } from "../mappers/toMoveContext";
import {
    ProbedEvent,
    toCompletedInPlace,
    toCompletionProbe,
    toTrackerPayloads,
} from "../mappers/toTrackerPayloads";
import { TrackerErrorReport, trackerImportReportCodec } from "../mappers/TrackerErrorReport";

const programFields = {
    id: true,
    displayName: true,
    organisationUnits: { id: true, displayName: true, path: true },
    access: true,
    programStages: { id: true, displayName: true, blockEntryForm: true, access: true },
} as const;
// A program can be assigned to thousands of org units, and validate and apply only need its locked stages.
const programStageFields = { id: true, programStages: { id: true, blockEntryForm: true } } as const;
const orgUnitFields = { id: true, displayName: true, path: true } as const;
// Every field of the tracker objects: the move sends back what it read, so the importer overwrites nothing (T17).
const allFields = { $all: true } as const;

const pageSize = 50;
export const trackedEntityUnreadable = "OCBA Move TEI: cannot read the tracked entity";
// The completion probe creates copies of events that already exist; on a non-repeatable stage the
// importer reports that, and only because of the copy (design 5.4).
const ignoredInCompletionProbe = new Set(["E1039"]);

type ImportOutcome = Readonly<{
    ok: boolean;
    errorReports: ReadonlyArray<TrackerErrorReport>;
    status: number;
}>;
type FullRead = Readonly<{ read: TrackerRead; eventCounts: ReadonlyArray<EventCount> }>;

/** What the datastore key holds. An unreadable record (corrupt, or another version's) is abandoned. */
type StoredPending =
    | Readonly<{ kind: "absent" }>
    | Readonly<{ kind: "readable"; record: PendingRecord }>
    | Readonly<{ kind: "unreadable" }>;
type TargetOf = (uid: Id) => MoveTarget | undefined;
type Lock =
    | Readonly<{ kind: "busy" }>
    | Readonly<{ kind: "held"; record: PendingRecord; inherited: boolean }>
    | Readonly<{ kind: "failed"; error: unknown }>;

type Page<T> = Readonly<{
    instances: ReadonlyArray<T>;
    pager?: Readonly<{ pageCount?: number; total?: number }>;
}>;

/** Every page of a tracker read, with the total the server counted (asked with totalPages). */
const readAllPages = async <T>(
    readPage: (page: number) => Promise<Page<T>>,
    page = 1,
    acc: ReadonlyArray<T> = []
): Promise<Readonly<{ instances: ReadonlyArray<T>; total: number }>> => {
    const { instances, pager } = await readPage(page);
    const all = [...acc, ...instances];
    return page < (pager?.pageCount ?? 1)
        ? readAllPages(readPage, page + 1, all)
        : { instances: all, total: pager?.total ?? all.length };
};

const fail = (
    problem: MoveProblem,
    ...more: ReadonlyArray<MoveProblem>
): NonEmptyArray<MoveProblem> => [problem, ...more];
const moveInProgress: ApplyResult = { kind: "rejected", problems: [{ kind: "move-in-progress" }] };

export type MoveD2RepositoryOptions = Readonly<{
    namespace: string;
    now?: () => Date;
    newId?: () => Id;
}>;

export class MoveD2Repository implements MoveRepository {
    private readonly namespace: string;
    private readonly now: () => Date;
    private readonly newId: () => Id;

    constructor(
        private readonly api: D2Api,
        options: MoveD2RepositoryOptions
    ) {
        this.namespace = options.namespace;
        this.now = options.now ?? (() => new Date());
        this.newId = options.newId ?? generateUid;
    }

    async getContext(teiId: Id): Promise<MoveContext> {
        const { read, eventCounts } = await this.readAll(teiId);
        const [programs, registrationWritable, pending] = await Promise.all([
            this.readPrograms(read),
            this.readRegistrationWritable(read.trackedEntity.trackedEntityType),
            this.readPending(teiId),
        ]);
        const orgUnitsOutsidePrograms = await this.readOrgUnits(missingOrgUnitIds(read, programs));
        return toMoveContext({
            read,
            eventCounts,
            programs,
            orgUnitsOutsidePrograms,
            registrationWritable,
            pending,
            now: this.now(),
        });
    }

    async validate(plan: MovePlan): Promise<ReadonlyArray<MoveProblem>> {
        const [{ read }, pending] = await Promise.all([
            this.readAll(plan.trackedEntity),
            this.readPending(plan.trackedEntity),
        ]);
        const write = toTrackerPayloads(
            read,
            plan,
            await this.readLockedStages(read),
            pending?.locked ?? []
        );
        const planTargetOf = targetsOf(plan, read);
        const recordTargets = new Map(
            (pending?.locked ?? []).map(locked => [
                locked.event,
                { program: locked.program, to: locked.origin },
            ])
        );
        const targetOf: TargetOf = uid => planTargetOf(uid) ?? recordTargets.get(uid);

        const preview = await this.postTracker(write.preview, {
            importMode: "VALIDATE",
            importStrategy: "UPDATE",
        });
        const statusOf = new Map(read.events.map(event => [event.event, event]));
        const planned = new Set(write.locked.map(locked => locked.event));
        const probed: ReadonlyArray<ProbedEvent> = [
            ...write.locked.flatMap(locked => {
                const at = planTargetOf(locked.event)?.to;
                return at ? [{ event: locked.event, completedAt: locked.completedAt, at }] : [];
            }),
            ...(pending?.locked ?? []).flatMap(locked => {
                const event = statusOf.get(locked.event);
                return !planned.has(locked.event) && event && event.status !== "COMPLETED"
                    ? [{ event: locked.event, completedAt: locked.completedAt, at: event.orgUnit }]
                    : [];
            }),
        ];
        const probe = toCompletionProbe(read, probed, this.newId);
        const probeOutcome =
            probe.payload.events.length === 0
                ? undefined
                : await this.postTracker(probe.payload, {
                      importMode: "VALIDATE",
                      importStrategy: "CREATE",
                  });
        const probeReports = (probeOutcome?.errorReports ?? [])
            .filter(report => !ignoredInCompletionProbe.has(report.errorCode))
            .map(report => ({ ...report, uid: probe.originalOf.get(report.uid) ?? report.uid }));

        const problems = await this.problemsOf(
            [...preview.errorReports, ...probeReports],
            targetOf
        );
        const unexplained = [preview, probeOutcome].filter(
            (outcome): outcome is ImportOutcome =>
                outcome !== undefined && !outcome.ok && outcome.errorReports.length === 0
        );
        return [...problems, ...unexplained.map(httpProblem)];
    }

    async apply(plan: MovePlan): Promise<ApplyResult> {
        const teiId = plan.trackedEntity;
        const planDestinations = Object.fromEntries(
            plan.moves.map(move => [move.program, move.to])
        );
        const lock = await this.lock(teiId, existing => ({
            destinations: mergeDestinations(existing?.destinations ?? {}, planDestinations),
            locked: existing?.locked ?? [],
        }));
        if (lock.kind === "busy") return moveInProgress;
        if (lock.kind === "failed")
            return { kind: "interrupted", problems: fail(unexpectedProblem(lock.error)) };

        try {
            const { read } = await this.readAll(teiId);
            const write = toTrackerPayloads(
                read,
                plan,
                await this.readLockedStages(read),
                lock.record.locked
            );
            const record: PendingRecord = {
                ...lock.record,
                locked: mergeLocked(lock.record.locked, write.locked),
            };
            await this.writePending(teiId, record);
            const targetOf = targetsOf(plan, read);

            if (write.reopen) {
                const reopened = await this.postTracker(write.reopen, {
                    importStrategy: "UPDATE",
                    skipSideEffects: true,
                });
                if (!reopened.ok)
                    return await this.endFailed(teiId, record, reopened, targetOf, {
                        changedThisRun: false,
                        inherited: lock.inherited,
                    });
            }

            const moved = await this.postTracker(write.move, {
                importStrategy: "UPDATE",
                skipSideEffects: true,
            });
            if (!moved.ok) {
                const changedThisRun = write.reopen !== undefined;
                return await this.endFailed(teiId, record, moved, targetOf, {
                    changedThisRun,
                    inherited: lock.inherited,
                });
            }

            const ownersNotUpdated = await this.transferOwnership(teiId, planDestinations);
            if (isNonEmpty(ownersNotUpdated))
                return await this.endInterrupted(
                    teiId,
                    record,
                    mapNonEmpty(ownersNotUpdated, ownerNotUpdated)
                );

            const leftovers = await this.finishLeftovers(teiId, record);
            if (isNonEmpty(leftovers)) return await this.endInterrupted(teiId, record, leftovers);

            const notAtDestination = await this.notAtDestination(plan, record);
            if (isNonEmpty(notAtDestination)) {
                return await this.endInterrupted(
                    teiId,
                    record,
                    fail({ kind: "not-at-destination", ids: notAtDestination })
                );
            }

            await this.endPending(teiId, record.lockId);
            return { kind: "applied" };
        } catch (error) {
            return this.endInterrupted(teiId, lock.record, fail(unexpectedProblem(error)));
        }
    }

    async restore(teiId: Id): Promise<ReadonlyArray<MoveProblem>> {
        const stored = await this.readStoredPending(teiId);
        if (stored.kind === "absent") return [];
        const existing = stored.kind === "readable" ? stored.record : undefined;
        const lock = await this.lock(teiId, current => ({
            destinations: current?.destinations ?? existing?.destinations ?? {},
            locked: current?.locked ?? existing?.locked ?? [],
        }));
        if (lock.kind === "busy") return [{ kind: "move-in-progress" }];
        if (lock.kind === "failed") return [unexpectedProblem(lock.error)];

        try {
            const problems = await this.finishLeftovers(teiId, lock.record);
            if (isNonEmpty(problems)) {
                await this.releasePendingIfOwn(teiId, lock.record.lockId);
                return problems;
            }
            await this.endPending(teiId, lock.record.lockId);
            return [];
        } catch (error) {
            await this.releasePendingIfOwn(teiId, lock.record.lockId).catch(logRecordError);
            return [unexpectedProblem(error)];
        }
    }

    private async lock(
        teiId: Id,
        contentFrom: (
            existing: PendingRecord | undefined
        ) => Omit<PendingRecord, "lockId" | "takenAt" | "releasedAt">
    ): Promise<Lock> {
        const stored = await this.readStoredPending(teiId);
        const existing = stored.kind === "readable" ? stored.record : undefined;
        if (existing && !isIdle(existing, this.now())) return { kind: "busy" };

        const record: PendingRecord = {
            ...contentFrom(existing),
            lockId: this.newId(),
            takenAt: this.now().toISOString(),
            releasedAt: undefined,
        };
        try {
            if (stored.kind === "absent")
                return (await this.createPending(teiId, record))
                    ? { kind: "held", record, inherited: false }
                    : { kind: "busy" };
            await this.writePending(teiId, record);
            const current = await this.readPending(teiId);
            return current?.lockId === record.lockId
                ? { kind: "held", record, inherited: true }
                : { kind: "busy" };
        } catch (error) {
            await this.releasePendingIfOwn(teiId, record.lockId).catch(logRecordError);
            return { kind: "failed", error };
        }
    }

    /**
     * An import that failed. Only a definite rejection (409 with error reports) proves the importer
     * changed nothing; any other answer, a 5xx or a timeout, may come after the import was applied.
     */
    private async endFailed(
        teiId: Id,
        record: PendingRecord,
        outcome: ImportOutcome,
        targetOf: TargetOf,
        run: Readonly<{ changedThisRun: boolean; inherited: boolean }>
    ): Promise<ApplyResult> {
        const problems = await this.nonEmptyProblems(outcome, targetOf);
        if (!isDefiniteRejection(outcome) || run.changedThisRun)
            return this.endInterrupted(teiId, record, problems);

        await (run.inherited
            ? this.releasePendingIfOwn(teiId, record.lockId).catch(logRecordError)
            : this.endPending(teiId, record.lockId));
        return { kind: "rejected", problems };
    }

    private async endInterrupted(
        teiId: Id,
        record: PendingRecord,
        problems: NonEmptyArray<MoveProblem>
    ): Promise<ApplyResult> {
        await this.releasePendingIfOwn(teiId, record.lockId).catch(logRecordError);
        return { kind: "interrupted", problems };
    }

    private async finishLeftovers(
        teiId: Id,
        record: PendingRecord
    ): Promise<ReadonlyArray<MoveProblem>> {
        const { read } = await this.readAll(teiId);
        const work = pendingWorkOf(record, read);
        const eventsById = new Map(read.events.map(event => [event.event, event]));
        // Only events that are not completed now: sending COMPLETED over a completed one gives E1326.
        const toComplete = work.reopened.flatMap(locked => {
            const event = eventsById.get(locked.event);
            return event ? [toCompletedInPlace(event, locked.completedAt)] : [];
        });

        if (toComplete.length > 0) {
            const payload: TrackerPayload = {
                trackedEntities: [],
                enrollments: [],
                events: toComplete,
            };
            const completed = await this.postTracker(payload, {
                importStrategy: "UPDATE",
                skipSideEffects: true,
            });
            const targets = new Map(
                record.locked.map(locked => [
                    locked.event,
                    { program: locked.program, to: locked.origin },
                ])
            );
            if (!completed.ok) return this.nonEmptyProblems(completed, uid => targets.get(uid));
        }

        const behind = Object.fromEntries(
            work.ownersBehind.map(owner => [owner.program, owner.to])
        );
        return (await this.transferOwnership(teiId, behind)).map(ownerNotUpdated);
    }

    private async notAtDestination(
        plan: MovePlan,
        record: PendingRecord
    ): Promise<ReadonlyArray<Id>> {
        const { read } = await this.readAll(plan.trackedEntity);
        const destinationOf = new Map(plan.moves.map(move => [move.enrollment, move.to]));
        const lockedIds = new Set(record.locked.map(event => event.event));
        const work = pendingWorkOf(record, read);

        const enrollmentsOff = read.enrollments.filter(enrollment => {
            const to = destinationOf.get(enrollment.enrollment);
            return (
                (to !== undefined && enrollment.orgUnit !== to) ||
                work.ownersBehind.some(owner => owner.program === enrollment.program)
            );
        });
        const eventsOff = read.events.filter(event => {
            const to = destinationOf.get(event.enrollment);
            return (
                (to !== undefined && event.orgUnit !== to) ||
                (lockedIds.has(event.event) && event.status !== "COMPLETED")
            );
        });

        return [
            ...(read.trackedEntity.orgUnit === plan.trackedEntityOrgUnit.to
                ? []
                : [read.trackedEntity.trackedEntity]),
            ...enrollmentsOff.map(enrollment => enrollment.enrollment),
            ...eventsOff.map(event => event.event),
        ];
    }

    /**
     * From 2.43 enrollments and events are read per program, so the tracked entity comes first. It is
     * read without a program: with one, 2.42 and 2.43 list only that program's enrollments and owners.
     */
    private async readAll(teiId: Id): Promise<FullRead> {
        const { trackedEntities } = await this.api.tracker.trackedEntities
            .get({ trackedEntities: teiId, fields: allFields })
            .getData();
        const [trackedEntity] = trackedEntities;
        // Unlike the read by id, an unknown or inaccessible tracked entity is an empty list, not a 404.
        if (!trackedEntity) throw new Error(`${trackedEntityUnreadable} ${teiId}`);
        const programs = await Promise.all(
            parseEnrolledPrograms(trackedEntity).map(program => this.readProgram(teiId, program))
        );

        return {
            read: {
                trackedEntity: parseTrackedEntity(trackedEntity),
                enrollments: programs.flatMap(program => program.enrollments),
                events: programs.flatMap(program => program.events),
            },
            eventCounts: programs.map(program => program.count),
        };
    }

    /**
     * The tracked entity's enrollments and events in one program. Events are filtered by tracked entity
     * and program, which d2-api's typed read supports and 2.42 and 2.43 honour; the filter by enrollment
     * (T21) is not in its parameters.
     */
    private async readProgram(
        teiId: Id,
        program: ProgramId
    ): Promise<
        Readonly<{
            enrollments: ReadonlyArray<D2Enrollment>;
            events: ReadonlyArray<D2Event>;
            count: EventCount;
        }>
    > {
        const [enrollmentRead, eventPages] = await Promise.all([
            this.api.tracker.enrollments
                .get({ trackedEntity: teiId, program, fields: allFields, paging: false })
                .getData(),
            // Paged, unlike enrollments, to compare what was read with the server's total.
            readAllPages(page =>
                this.api.tracker.events
                    .get({
                        trackedEntity: teiId,
                        program,
                        fields: allFields,
                        order: "createdAt:asc",
                        page,
                        pageSize,
                        totalPages: true,
                    })
                    .getData()
                    .then(({ events, pager }) => ({ instances: events, pager }))
            ),
        ]);
        const enrollments = enrollmentRead.enrollments.map(parseEnrollment);
        const enrollmentIds = new Set(enrollments.map(enrollment => enrollment.enrollment));
        const unique = [
            ...new Map(
                eventPages.instances.map(parseEvent).map(event => [event.event, event])
            ).values(),
        ];
        const events = unique.filter(event => enrollmentIds.has(event.enrollment));
        return {
            enrollments,
            events,
            count: { program, read: events.length, total: eventPages.total },
        };
    }

    private async readPrograms(read: TrackerRead): Promise<ReadonlyArray<D2Program>> {
        const ids = programIdsOf(read);
        if (ids.length === 0) return [];
        const { objects } = await this.api.models.programs
            .get({ filter: { id: { in: ids } }, fields: programFields, paging: false })
            .getData();
        return objects.map(parseProgram);
    }

    private async readLockedStages(read: TrackerRead): Promise<ReadonlySet<Id>> {
        const ids = programIdsOf(read);
        if (ids.length === 0) return new Set();
        const { objects } = await this.api.models.programs
            .get({ filter: { id: { in: ids } }, fields: programStageFields, paging: false })
            .getData();
        return lockedStagesOf(objects.map(parseProgramStages));
    }

    private async readOrgUnits(ids: ReadonlyArray<OrgUnitId>): Promise<ReadonlyArray<D2OrgUnit>> {
        if (ids.length === 0) return [];
        const { objects } = await this.api.models.organisationUnits
            .get({ filter: { id: { in: [...ids] } }, fields: orgUnitFields, paging: false })
            .getData();
        return objects.map(parseOrgUnit);
    }

    private async problemsOf(
        reports: ReadonlyArray<TrackerErrorReport>,
        targetOf: TargetOf
    ): Promise<ReadonlyArray<MoveProblem>> {
        return toMoveProblems(reports, targetOf, await this.readFieldNames(reports));
    }

    private async nonEmptyProblems(
        outcome: ImportOutcome,
        targetOf: TargetOf
    ): Promise<NonEmptyArray<MoveProblem>> {
        const problems = await this.problemsOf(outcome.errorReports, targetOf);
        return isNonEmpty(problems) ? problems : fail(httpProblem(outcome));
    }

    /** Only the fields the reports name, so a read without errors costs nothing. A name that cannot be read stays a uid. */
    private async readFieldNames(reports: ReadonlyArray<TrackerErrorReport>): Promise<FieldNames> {
        const ids = [...new Set(reports.flatMap(report => missingFieldOf(report) ?? []))];
        if (ids.length === 0) return new Map();
        return this.api.models.dataElements
            .get({
                filter: { id: { in: ids } },
                fields: { id: true, displayName: true },
                paging: false,
            })
            .getData()
            .then(
                ({ objects }) =>
                    new Map(
                        objects
                            .map(parseDataElement)
                            .map(({ id, displayName }) => [id, displayName])
                    )
            )
            .catch((): FieldNames => new Map());
    }

    private async readRegistrationWritable(trackedEntityType: Id): Promise<boolean> {
        const { access } = await this.api.models.trackedEntityTypes
            .getById(trackedEntityType, { fields: { access: true } })
            .getData();
        return grantsDataWrite(access);
    }

    /**
     * Generic, not d2-api's api.tracker.post: that one throws on the 409 whose error reports are the
     * answer, and allows no validateStatus. The payload leaves the collections out (T17): sent back as
     * read, they would undo a change made meanwhile (measured on 2.42.7.1 and 2.43.3).
     */
    private async postTracker(
        payload: TrackerPayload,
        params: Readonly<Record<string, string | boolean>>
    ): Promise<ImportOutcome> {
        const response = await this.api
            .request<unknown>({
                method: "post",
                url: "/tracker",
                // A move changes no clinical data, so the program rules about it are not the move's to enforce:
                // the probe cannot see them on non-repeatable stages, and they would leave events reopened.
                params: {
                    async: false,
                    atomicMode: "ALL",
                    reportMode: "ERRORS",
                    skipRuleEngine: true,
                    ...params,
                },
                data: payload,
                validateStatus: () => true,
            })
            .response();
        return trackerImportReportCodec.decode(response.data).caseOf<ImportOutcome>({
            // A body that cannot be read is no proof the import was applied.
            Left: () => ({ ok: false, errorReports: [], status: response.status }),
            Right: body => {
                const errorReports = body.validationReport?.errorReports ?? [];
                // A report with warnings only is still an applied import.
                const ok =
                    response.status < 300 && body.status !== "ERROR" && errorReports.length === 0;
                return { ok, errorReports, status: response.status };
            },
        });
    }

    private async transferOwnership(
        teiId: Id,
        destinations: Readonly<Record<ProgramId, OrgUnitId>>
    ): Promise<ReadonlyArray<ProgramId>> {
        const results = await Promise.all(
            Object.entries(destinations).map(async ([program, ou]) => {
                // Generic: d2-api has no ownership endpoint.
                const response = await this.api
                    .request<unknown>({
                        method: "put",
                        url: "/tracker/ownership/transfer",
                        // orgUnit works on 2.42 and 2.43; 2.43 rejects the old `ou`.
                        params: { trackedEntity: teiId, program, orgUnit: ou },
                        validateStatus: () => true,
                    })
                    .response();
                return response.status < 300 ? [] : [program];
            })
        );
        return results.flat();
    }

    private get dataStore() {
        return this.api.dataStore(this.namespace);
    }

    private async readPending(teiId: Id): Promise<PendingRecord | undefined> {
        const stored = await this.readStoredPending(teiId);
        return stored.kind === "readable" ? stored.record : undefined;
    }

    private async readStoredPending(teiId: Id): Promise<StoredPending> {
        const value = await this.dataStore.get<unknown>(pendingRecordKey(teiId)).getData();
        if (value === undefined) return { kind: "absent" };
        return pendingRecordCodec.decode(value).caseOf<StoredPending>({
            Left: error => {
                console.error(
                    `OCBA Move TEI: the pending record of ${teiId} is unreadable; it is treated as abandoned`,
                    error
                );
                return { kind: "unreadable" };
            },
            Right: record => ({ kind: "readable", record }),
        });
    }

    /**
     * POST fails with 409 when the key exists (measured 2026-12-08), which makes it the lock. Generic:
     * d2-api's dataStore.save falls back from PUT to POST, so it would overwrite another run's lock.
     */
    private async createPending(teiId: Id, pending: PendingRecord): Promise<boolean> {
        const response = await this.api
            .request<unknown>({
                method: "post",
                url: `/dataStore/${this.namespace}/${pendingRecordKey(teiId)}`,
                data: pending,
                validateStatus: status => status < 300 || status === 409,
            })
            .response();
        return response.status < 300;
    }

    private async writePending(teiId: Id, pending: PendingRecord): Promise<void> {
        await this.dataStore.save(pendingRecordKey(teiId), pending).getData();
    }

    private async releasePendingIfOwn(teiId: Id, lockId: Id): Promise<void> {
        const current = await this.readPending(teiId);
        if (current?.lockId !== lockId) return;
        await this.writePending(teiId, { ...current, releasedAt: this.now().toISOString() });
    }

    /**
     * Ends a lock whose work is done, never throwing: the tracker data is already where it belongs,
     * so a failure here must not turn the outcome into an error. A record that cannot be deleted is
     * released, which a later Restore deletes.
     */
    private async endPending(teiId: Id, lockId: Id): Promise<void> {
        await this.deletePendingIfOwn(teiId, lockId)
            .catch(() => this.releasePendingIfOwn(teiId, lockId))
            .catch(logRecordError);
    }

    private async deletePendingIfOwn(teiId: Id, lockId: Id): Promise<void> {
        const current = await this.readPending(teiId);
        if (current?.lockId !== lockId) return;
        await this.dataStore.delete(pendingRecordKey(teiId)).getData();
    }
}

const programIdsOf = (read: TrackerRead): Array<ProgramId> => [
    ...new Set(read.enrollments.map(enrollment => enrollment.program)),
];

const lockedStagesOf = (programs: ReadonlyArray<D2ProgramStages>): ReadonlySet<Id> =>
    new Set(
        programs.flatMap(program =>
            program.programStages.filter(stage => stage.blockEntryForm).map(stage => stage.id)
        )
    );

const targetsOf = (plan: MovePlan, read: TrackerRead): TargetOf => {
    const byEnrollment = new Map(
        plan.moves.map(move => [move.enrollment, { program: move.program, to: move.to }])
    );
    const targets = new Map<Id, MoveTarget>([
        [plan.trackedEntity, { program: plan.currentProgram, to: plan.trackedEntityOrgUnit.to }],
        ...byEnrollment,
        ...read.events.flatMap(event => {
            const target = byEnrollment.get(event.enrollment);
            return target ? [[event.event, target] as const] : [];
        }),
    ]);
    return uid => targets.get(uid);
};

const isDefiniteRejection = (outcome: ImportOutcome): boolean =>
    outcome.status === 409 && outcome.errorReports.length > 0;

const httpProblem = (outcome: ImportOutcome): MoveProblem => ({
    kind: "other",
    code: `HTTP ${outcome.status}`,
    message: "The tracker import failed",
});

const ownerNotUpdated = (program: ProgramId): MoveProblem => ({
    kind: "owner-not-updated",
    program,
});

const logRecordError = (error: unknown): void =>
    console.error("OCBA Move TEI: the pending record could not be updated", error);

const mergeDestinations = (
    kept: PendingRecord["destinations"],
    planned: Readonly<Record<ProgramId, OrgUnitId>>
): PendingRecord["destinations"] =>
    Object.fromEntries(
        [...new Set([...Object.keys(kept), ...Object.keys(planned)])].map(program => [
            program,
            [
                ...new Set([
                    ...(kept[program] ?? []),
                    ...(planned[program] === undefined ? [] : [planned[program]]),
                ]),
            ],
        ])
    );

const mergeLocked = (
    kept: PendingRecord["locked"],
    fresh: ReadonlyArray<PendingRecord["locked"][number]>
): PendingRecord["locked"] => [
    ...new Map([...fresh, ...kept].map(event => [event.event, event])).values(),
];
