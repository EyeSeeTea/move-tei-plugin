import { Codec, GetType, array, boolean, optional, string } from "purify-ts";

const trackedEntityCodec = Codec.interface({
    trackedEntity: string,
    orgUnit: string,
    trackedEntityType: string,
    programOwners: optional(array(Codec.interface({ program: string, orgUnit: string }))),
});

// fields=* on a tracked entity lists its enrollments (2.42 and 2.43), whatever the program.
const enrolledProgramsCodec = Codec.interface({
    enrollments: array(Codec.interface({ program: string })),
});

const enrollmentCodec = Codec.interface({
    enrollment: string,
    program: string,
    orgUnit: string,
});

const eventCodec = Codec.interface({
    event: string,
    enrollment: string,
    program: string,
    programStage: string,
    orgUnit: string,
    status: string,
    occurredAt: optional(string),
    completedAt: optional(string),
    updatedAt: optional(string),
});

const orgUnitCodec = Codec.interface({ id: string, displayName: string, path: string });

const dataElementCodec = Codec.interface({ id: string, displayName: string });

const dataAccessCodec = Codec.interface({
    data: Codec.interface({ read: boolean, write: boolean }),
});

const programCodec = Codec.interface({
    id: string,
    displayName: string,
    organisationUnits: array(orgUnitCodec),
    access: dataAccessCodec,
    programStages: array(
        Codec.interface({
            id: string,
            displayName: string,
            blockEntryForm: optional(boolean),
            access: dataAccessCodec,
        })
    ),
});

const programStagesCodec = Codec.interface({
    id: string,
    programStages: array(Codec.interface({ id: string, blockEntryForm: optional(boolean) })),
});

type Raw = Readonly<Record<string, unknown>>;

export type D2TrackedEntity = Raw & Readonly<GetType<typeof trackedEntityCodec>>;
export type D2Enrollment = Raw & Readonly<GetType<typeof enrollmentCodec>>;
export type D2Event = Raw & Readonly<GetType<typeof eventCodec>>;
export type D2Program = Readonly<GetType<typeof programCodec>>;
export type D2ProgramStages = Readonly<GetType<typeof programStagesCodec>>;
export type D2OrgUnit = Readonly<GetType<typeof orgUnitCodec>>;

export type TrackerRead = Readonly<{
    trackedEntity: D2TrackedEntity;
    enrollments: ReadonlyArray<D2Enrollment>;
    events: ReadonlyArray<D2Event>;
}>;

export type TrackerPayload = Readonly<{
    trackedEntities: ReadonlyArray<Raw>;
    enrollments: ReadonlyArray<Raw>;
    events: ReadonlyArray<Raw>;
}>;

const keepingAllFields =
    <T>(codec: Codec<T>, what: string) =>
    (raw: unknown): Raw & T =>
        codec
            .decode(raw)
            .map(known => ({ ...(raw as Raw), ...known }))
            .caseOf({
                Left: error => {
                    throw new Error(
                        `OCBA Move TEI: unexpected ${what} from the DHIS2 API. ${error}`
                    );
                },
                Right: value => value,
            });

export const parseTrackedEntity = keepingAllFields(trackedEntityCodec, "tracked entity");
export const parseEnrollment = keepingAllFields(enrollmentCodec, "enrollment");
export const parseEvent = keepingAllFields(eventCodec, "event");

/** The programs a tracked entity is enrolled in, read from its own `fields=*` read. */
export const parseEnrolledPrograms = (trackedEntity: unknown): ReadonlyArray<string> => [
    ...new Set(
        keepingAllFields(
            enrolledProgramsCodec,
            "tracked entity enrollments"
        )(trackedEntity).enrollments.map(enrollment => enrollment.program)
    ),
];

const parsing =
    <T>(codec: Codec<T>, what: string) =>
    (raw: unknown): T =>
        codec.decode(raw).caseOf({
            Left: error => {
                throw new Error(`OCBA Move TEI: unexpected ${what} from the DHIS2 API. ${error}`);
            },
            Right: value => value,
        });

export const parseProgram = parsing(programCodec, "program metadata");
export const parseProgramStages = parsing(programStagesCodec, "program stages");
export const parseOrgUnit = parsing(orgUnitCodec, "organisation unit");
export const parseDataElement = parsing(dataElementCodec, "data element");

const dataWriteCodec = Codec.interface({ data: Codec.interface({ write: boolean }) });

/** Whether an `access` grants data write. d2-api types `access` without its `data` part, which the server sends. */
export const grantsDataWrite = (access: unknown): boolean =>
    dataWriteCodec
        .decode(access)
        .map(({ data }) => data.write)
        .orDefault(false);
