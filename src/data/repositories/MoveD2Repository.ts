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
    D2ProgramStages,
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
import { TrackerErrorReport } from "../mappers/TrackerErrorReport";

const programFields =
    "id,displayName,organisationUnits[id,displayName,path],access[data[read,write]],programStages[id,displayName,blockEntryForm,access[data[read,write]]]";
// A program can be assigned to thousands of org units, and validate and apply only need its locked stages.
const programStageFields = "id,programStages[id,blockEntryForm]";

const eventPageSize = 50;
// The completion probe creates copies of events that already exist; on a non-repeatable stage the
// importer reports that, and only because of the copy (design 5.4).
const ignoredInCompletionProbe = new Set(["E1039"]);

type Raw = Readonly<Record<string, unknown>>;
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

const listOf = (body: unknown, key: string): ReadonlyArray<unknown> => {
    const object = (body ?? {}) as Raw;
    const list = object[key] ?? object["instances"];
    return Array.isArray(list) ? list : [];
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
            this.readPrograms(read, programFields, parseProgram),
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

    /** From 2.43 enrollments and events are read per program, so the tracked entity comes first. */
    private async readAll(teiId: Id): Promise<FullRead> {
        const trackedEntity = await this.api
            .get<unknown>(`/tracker/trackedEntities/${teiId}`, { fields: "*" })
            .getData();
        const enrollments = (
            await Promise.all(
                parseEnrolledPrograms(trackedEntity).map(program =>
                    this.readEnrollments(teiId, program)
                )
            )
        ).flat();
        const pages = await Promise.all(enrollments.map(enrollment => this.readEvents(enrollment)));

        return {
            read: {
                trackedEntity: parseTrackedEntity(trackedEntity),
                enrollments,
                events: pages.flatMap(page => page.events),
            },
            eventCounts: pages.map(page => page.count),
        };
    }

    private async readEnrollments(
        teiId: Id,
        program: ProgramId
    ): Promise<ReadonlyArray<D2Enrollment>> {
        const body = await this.api
            .get<unknown>("/tracker/enrollments", {
                trackedEntity: teiId,
                program,
                fields: "*",
                paging: false,
            })
            .getData();
        return listOf(body, "enrollments").map(parseEnrollment);
    }

    /** `enrollments=` is the filter 2.42 honours (T21); 2.43 also requires `program`. */
    private async readEvents({
        enrollment,
        program,
    }: D2Enrollment): Promise<{ events: ReadonlyArray<D2Event>; count: EventCount }> {
        const readPage = async (
            page: number,
            acc: ReadonlyArray<D2Event>
        ): Promise<{ events: ReadonlyArray<D2Event>; total: number }> => {
            const body = await this.api
                .get<{ pager?: { pageCount?: number; total?: number } }>("/tracker/events", {
                    enrollments: enrollment,
                    program,
                    fields: "*",
                    order: "createdAt:asc",
                    page,
                    pageSize: eventPageSize,
                    totalPages: true,
                })
                .getData();
            const events = [...acc, ...listOf(body, "events").map(parseEvent)];
            const pageCount = body.pager?.pageCount ?? 1;
            return page < pageCount
                ? readPage(page + 1, events)
                : { events, total: body.pager?.total ?? events.length };
        };

        const { events, total } = await readPage(1, []);
        const unique = [...new Map(events.map(event => [event.event, event])).values()];
        const own = unique.filter(event => event.enrollment === enrollment);
        return {
            events: own,
            count: { enrollment, read: own.length, foreign: unique.length - own.length, total },
        };
    }

    private async readPrograms<T>(
        read: TrackerRead,
        fields: string,
        parse: (raw: unknown) => T
    ): Promise<ReadonlyArray<T>> {
        const ids = [...new Set(read.enrollments.map(enrollment => enrollment.program))];
        if (ids.length === 0) return [];
        const body = await this.api
            .get<unknown>("/programs", {
                filter: `id:in:[${ids.join(",")}]`,
                fields,
                paging: false,
            })
            .getData();
        return listOf(body, "programs").map(parse);
    }

    private async readLockedStages(read: TrackerRead): Promise<ReadonlySet<Id>> {
        return lockedStagesOf(
            await this.readPrograms(read, programStageFields, parseProgramStages)
        );
    }

    private async readOrgUnits(ids: ReadonlyArray<OrgUnitId>): Promise<ReadonlyArray<D2OrgUnit>> {
        if (ids.length === 0) return [];
        const body = await this.api
            .get<unknown>("/organisationUnits", {
                filter: `id:in:[${ids.join(",")}]`,
                fields: "id,displayName,path",
                paging: false,
            })
            .getData();
        return listOf(body, "organisationUnits").map(parseOrgUnit);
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
        return this.api
            .get<unknown>("/dataElements", {
                filter: `id:in:[${ids.join(",")}]`,
                fields: "id,displayName",
                paging: false,
            })
            .getData()
            .then(
                body =>
                    new Map(
                        listOf(body, "dataElements")
                            .map(parseDataElement)
                            .map(({ id, displayName }) => [id, displayName])
                    )
            )
            .catch((): FieldNames => new Map());
    }

    private async readRegistrationWritable(trackedEntityType: Id): Promise<boolean> {
        const body = await this.api
            .get<{ access?: { data?: { write?: boolean } } }>(
                `/trackedEntityTypes/${trackedEntityType}`,
                {
                    fields: "access[data[write]]",
                }
            )
            .getData();
        return body.access?.data?.write === true;
    }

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
        const body = (response.data ?? {}) as {
            status?: string;
            validationReport?: { errorReports?: TrackerErrorReport[] };
        };
        const errorReports = body.validationReport?.errorReports ?? [];
        // A report with warnings only is still an applied import.
        const ok = response.status < 300 && body.status !== "ERROR" && errorReports.length === 0;
        return { ok, errorReports, status: response.status };
    }

    private async transferOwnership(
        teiId: Id,
        destinations: Readonly<Record<ProgramId, OrgUnitId>>
    ): Promise<ReadonlyArray<ProgramId>> {
        const results = await Promise.all(
            Object.entries(destinations).map(async ([program, ou]) => {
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

    private pendingUrl(teiId: Id): string {
        return `/dataStore/${this.namespace}/${pendingRecordKey(teiId)}`;
    }

    private async readPending(teiId: Id): Promise<PendingRecord | undefined> {
        const stored = await this.readStoredPending(teiId);
        return stored.kind === "readable" ? stored.record : undefined;
    }

    private async readStoredPending(teiId: Id): Promise<StoredPending> {
        const response = await this.api
            .request<unknown>({
                method: "get",
                url: this.pendingUrl(teiId),
                validateStatus: status => status < 300 || status === 404,
            })
            .response();
        if (response.status === 404) return { kind: "absent" };
        return pendingRecordCodec.decode(response.data).caseOf<StoredPending>({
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

    /** POST fails with 409 when the key exists (measured 2026-12-08). */
    private async createPending(teiId: Id, pending: PendingRecord): Promise<boolean> {
        const response = await this.api
            .request<unknown>({
                method: "post",
                url: this.pendingUrl(teiId),
                data: pending,
                validateStatus: status => status < 300 || status === 409,
            })
            .response();
        return response.status < 300;
    }

    private async writePending(teiId: Id, pending: PendingRecord): Promise<void> {
        await this.api
            .request<unknown>({ method: "put", url: this.pendingUrl(teiId), data: pending })
            .response();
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
        await this.api
            .request<unknown>({ method: "delete", url: this.pendingUrl(teiId) })
            .response();
    }
}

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
