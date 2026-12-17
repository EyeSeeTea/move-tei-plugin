import { getMockApi } from "../../../types/d2-api";
import { TrackerErrorReport } from "../../mappers/TrackerErrorReport";
import programsFixture from "../../mappers/__tests__/fixtures/programs.json";

type Raw = Record<string, unknown>;
type ImportKind = "preview" | "probe" | "reopen" | "move" | "complete";

/** What a dropped connection rejects with: the request never gets an HTTP answer. */
export const networkErrorMessage = "Network Error";
const dropConnection = (): Promise<never> => Promise.reject(new Error(networkErrorMessage));

const programMandatory = (): [number, Raw] => [
    400,
    { httpStatusCode: 400, status: "ERROR", message: "Program is mandatory", errorCode: "E1003" },
];
const orgUnitParameterMissing = (): [number, Raw] => [
    400,
    {
        httpStatusCode: 400,
        status: "ERROR",
        message: "Required parameter 'orgUnit' is not present.",
    },
];
const programParameterMissing = (): [number, Raw] => [
    400,
    {
        httpStatusCode: 400,
        status: "ERROR",
        message: "Required parameter 'program' is not present.",
    },
];

export type FakeDhis2Options = Readonly<{
    read: Readonly<{
        trackedEntity: unknown;
        enrollments: ReadonlyArray<unknown>;
        events: ReadonlyArray<unknown>;
    }>;
    /**
     * Stages with Block entry form after completed. As measured on 2.42.7 (T23), an update that leaves a
     * completed event of such a stage COMPLETED gives E1326; reopening it (status ACTIVE) is allowed.
     */
    blockStages?: ReadonlyArray<string>;
    /** The `access` of the tracked entity type; by default it grants data write. */
    trackedEntityTypeAccess?: unknown;
    orgUnits?: ReadonlyArray<Readonly<{ id: string; displayName: string; path: string }>>;
    /** Data elements whose names the user can read; any other is missing from the answer. */
    dataElements?: ReadonlyArray<Readonly<{ id: string; displayName: string }>>;
    failImport?: Partial<Record<ImportKind, ReadonlyArray<TrackerErrorReport>>>;
    failOwnership?: ReadonlyArray<string>;
    moveChangesNothing?: boolean;
    ignoresStatusOn?: ReadonlyArray<ImportKind>;
    appliesButAnswers?: Partial<Record<ImportKind, number>>;
    networkErrorAfter?: ImportKind;
    ownershipChangesNothing?: boolean;
    afterPendingPut?: (dataStore: Map<string, unknown>, key: string) => void;
    foreignEvents?: ReadonlyArray<Raw>;
    pendingCreateConflict?: boolean;
    afterImport?: (kind: ImportKind, fake: FakeState) => void;
    afterPendingPost?: (fake: FakeState) => void;
    warnOn?: ReadonlyArray<ImportKind>;
    failStatus?: number;
    failPendingDelete?: boolean;
    failPendingWritesAfterImport?: boolean;
    failPendingReadAfterPut?: boolean;
    pending?: Readonly<{ key: string; value: unknown }>;
}>;

export type FakeState = Readonly<{ events: Map<string, Raw>; dataStore: Map<string, unknown> }>;

export type TrackerRequest = Readonly<{
    kind: ImportKind;
    params: Raw;
    payload: { events: Raw[]; enrollments: Raw[]; trackedEntities: Raw[] };
}>;

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

export const fakeDhis2 = (options: FakeDhis2Options) => {
    const { api, mock } = getMockApi();
    const blockStages = new Set(options.blockStages ?? []);
    const read = clone(options.read) as { trackedEntity: Raw; enrollments: Raw[]; events: Raw[] };
    const trackedEntity: Raw = { ...read.trackedEntity };
    const owners = new Map(
        (
            (trackedEntity.programOwners as { program: string; orgUnit: string }[] | undefined) ??
            []
        ).map(owner => [owner.program, owner.orgUnit])
    );
    const enrollments = new Map(
        read.enrollments.map(enrollment => [String(enrollment.enrollment), enrollment])
    );
    const events = new Map(read.events.map(event => [String(event.event), event]));
    const dataStore = new Map<string, unknown>(
        options.pending ? [[options.pending.key, clone(options.pending.value)]] : []
    );
    const trackerRequests: TrackerRequest[] = [];
    const fakeState: FakeState = { events, dataStore };
    let readAfterPutFails = false;
    const ownershipRequests: Raw[] = [];
    const programFieldRequests: string[] = [];

    /** Pages a tracker read as 2.42 and 2.43 do: 50 by default, a pager only with totalPages, none with paging=false. */
    const paged = (params: Raw, key: string, all: ReadonlyArray<Raw>): [number, Raw] => {
        if (String(params.paging) === "false") return [200, { [key]: all }];
        const page = Number(params.page ?? 1);
        const pageSize = Number(params.pageSize ?? 50);
        const pageCount = Math.max(1, Math.ceil(all.length / pageSize));
        return [
            200,
            {
                [key]: all.slice((page - 1) * pageSize, page * pageSize),
                pager: params.totalPages
                    ? { page, pageSize, pageCount, total: all.length }
                    : { page, pageSize },
            },
        ];
    };

    const errorBody = (errorReports: ReadonlyArray<TrackerErrorReport>) => ({
        status: "ERROR",
        validationReport: { errorReports },
    });
    const okBody = { status: "OK", validationReport: { errorReports: [] } };

    const kindOf = (params: Raw, payload: TrackerRequest["payload"]): ImportKind => {
        if (params.importMode === "VALIDATE")
            return params.importStrategy === "CREATE" ? "probe" : "preview";
        if (payload.trackedEntities.length > 0) return "move";
        return payload.events.every(event => event.status === "ACTIVE") ? "reopen" : "complete";
    };

    const e1326 = (payload: TrackerRequest["payload"]): TrackerErrorReport[] =>
        payload.events
            .filter(event => {
                const stored = events.get(String(event.event));
                return (
                    stored?.status === "COMPLETED" &&
                    event.status === "COMPLETED" &&
                    blockStages.has(String(stored.programStage))
                );
            })
            .map(event => ({
                errorCode: "E1326",
                message: "Event is completed and its stage blocks the entry form",
                trackerType: "EVENT",
                uid: String(event.event),
            }));

    const merge = (stored: Raw | undefined, update: Raw): Raw => {
        const merged: Raw = { ...stored, ...update };
        if (merged.status !== "COMPLETED" && "status" in update) {
            delete merged.completedAt;
            delete merged.completedBy;
        }
        return merged;
    };

    mock.onAny().reply(config => {
        // d2-api's models ask for "programs", its other calls for "/tracker/...".
        const url = `/${String(config.url).replace(/^\//, "")}`;
        const params = (config.params ?? {}) as Raw;
        const method = String(config.method).toUpperCase();
        const body = typeof config.data === "string" ? JSON.parse(config.data) : config.data;

        if (method === "GET" && url === "/tracker/trackedEntities") {
            const found = params.trackedEntities === trackedEntity.trackedEntity;
            // With a program, 2.42 and 2.43 list only that program's enrollments and owners.
            const ofProgram = <T extends { program?: unknown }>(list: ReadonlyArray<T>) =>
                params.program ? list.filter(item => item.program === params.program) : list;
            const programOwners = [...owners].map(([program, orgUnit]) => ({
                program,
                orgUnit,
                trackedEntity: trackedEntity.trackedEntity,
            }));
            return paged(
                params,
                "trackedEntities",
                found
                    ? [
                          {
                              ...trackedEntity,
                              enrollments: ofProgram([...enrollments.values()]),
                              programOwners: ofProgram(programOwners),
                          },
                      ]
                    : []
            );
        }
        // From 2.43 both reads answer 400 without program, with these bodies.
        if (method === "GET" && url === "/tracker/enrollments") {
            if (!params.program) return programMandatory();
            return paged(
                params,
                "enrollments",
                [...enrollments.values()].filter(
                    enrollment =>
                        params.trackedEntity === trackedEntity.trackedEntity &&
                        enrollment.program === params.program
                )
            );
        }
        if (method === "GET" && url === "/tracker/events") {
            if (!params.program) return programParameterMissing();
            const ofTheTrackedEntity = [...events.values()].filter(
                event =>
                    params.trackedEntity === trackedEntity.trackedEntity &&
                    event.program === params.program
            );
            return paged(params, "events", [
                ...ofTheTrackedEntity,
                ...(options.foreignEvents ?? []),
            ]);
        }
        if (method === "GET" && url === "/programs") {
            programFieldRequests.push(String(params.fields));
            const programs = programsFixture.programs.map(program => ({
                ...program,
                programStages: program.programStages.map(stage => ({
                    ...stage,
                    blockEntryForm: blockStages.has(stage.id),
                })),
            }));
            return [200, { programs }];
        }
        if (method === "GET" && url === "/organisationUnits") {
            const ids = String(params.filter)
                .replace(/^id:in:\[(.*)\]$/, "$1")
                .split(",");
            return [
                200,
                {
                    organisationUnits: (options.orgUnits ?? []).filter(orgUnit =>
                        ids.includes(orgUnit.id)
                    ),
                },
            ];
        }
        if (method === "GET" && url === "/dataElements") {
            const ids = String(params.filter)
                .replace(/^id:in:\[(.*)\]$/, "$1")
                .split(",");
            return [
                200,
                {
                    dataElements: (options.dataElements ?? []).filter(dataElement =>
                        ids.includes(dataElement.id)
                    ),
                },
            ];
        }
        if (method === "GET" && url.startsWith("/trackedEntityTypes/")) {
            return [200, { access: options.trackedEntityTypeAccess ?? { data: { write: true } } }];
        }
        if (method === "POST" && url === "/tracker") {
            const payload = {
                trackedEntities: [],
                enrollments: [],
                events: [],
                ...body,
            } as TrackerRequest["payload"];
            const kind = kindOf(params, payload);
            trackerRequests.push({ kind, params, payload: clone(payload) });
            const failure = options.failImport?.[kind];
            if (failure) return [options.failStatus ?? 409, errorBody(failure)];
            if (kind === "preview" || kind === "probe") return [200, okBody];
            const blocked = e1326(payload);
            if (blocked.length > 0) return [409, errorBody(blocked)];
            if (kind === "move" && options.moveChangesNothing) return [200, okBody];
            const statusKept = (update: Raw): Raw => {
                const stored = events.get(String(update.event));
                return { ...update, status: stored?.status, completedAt: stored?.completedAt };
            };
            payload.trackedEntities.forEach(update => Object.assign(trackedEntity, update));
            payload.enrollments.forEach(update =>
                enrollments.set(
                    String(update.enrollment),
                    merge(enrollments.get(String(update.enrollment)), update)
                )
            );
            payload.events.forEach(update => {
                const applied = options.ignoresStatusOn?.includes(kind)
                    ? statusKept(update)
                    : update;
                events.set(String(update.event), merge(events.get(String(update.event)), applied));
            });
            options.afterImport?.(kind, fakeState);
            if (options.networkErrorAfter === kind) return dropConnection();
            const answer = options.appliesButAnswers?.[kind];
            if (answer) return [answer, ""];
            return options.warnOn?.includes(kind)
                ? [200, { status: "WARNING", validationReport: { errorReports: [] } }]
                : [200, okBody];
        }
        if (method === "PUT" && url === "/tracker/ownership/transfer") {
            ownershipRequests.push(params);
            // 2.43 dropped the old `ou` parameter: without `orgUnit` it answers Tomcat's 400.
            if (!params.orgUnit) return orgUnitParameterMissing();
            if (options.failOwnership?.includes(String(params.program)))
                return [409, { status: "ERROR" }];
            if (!options.ownershipChangesNothing)
                owners.set(String(params.program), String(params.orgUnit));
            return [200, { status: "OK" }];
        }
        if (url.startsWith("/dataStore/")) {
            const key = url.split("/").slice(-1)[0] ?? "";
            if (method === "GET") {
                if (readAfterPutFails) {
                    readAfterPutFails = false;
                    return dropConnection();
                }
                return dataStore.has(key) ? [200, dataStore.get(key)] : [404, { status: "ERROR" }];
            }
            if (method === "POST") {
                if (dataStore.has(key) || options.pendingCreateConflict)
                    return [409, { status: "ERROR" }];
                dataStore.set(key, body);
                options.afterPendingPost?.(fakeState);
                return [201, { status: "OK" }];
            }
            const writesFail =
                options.failPendingWritesAfterImport === true && trackerRequests.length > 0;
            if ((method === "PUT" || method === "DELETE") && writesFail) return dropConnection();
            if (method === "PUT") {
                dataStore.set(key, body);
                options.afterPendingPut?.(dataStore, key);
                readAfterPutFails =
                    options.failPendingReadAfterPut === true && trackerRequests.length === 0;
                return [200, { status: "OK" }];
            }
            if (method === "DELETE") {
                if (options.failPendingDelete) return dropConnection();
                return dataStore.delete(key) ? [200, { status: "OK" }] : [404, { status: "ERROR" }];
            }
        }
        return [500, { message: `fakeDhis2 has no route for ${method} ${url}` }];
    });

    return {
        api,
        state: { trackedEntity, owners, enrollments, events, dataStore },
        trackerRequests,
        ownershipRequests,
        programFieldRequests,
    };
};
