import { randomInt, randomUUID } from "node:crypto";
import moveRole from "../../../../metadata/move_tei_role.json";
import { D2Api } from "../../../types/d2-api";

/** Stock metadata of the d2-docker Sierra Leone demo, the same on 2.42 and 2.43. */
export const sierraLeone = {
    origin: "DiszpKrYNg8", // Ngelehun CHC
    destination: "g8upMTyEZGZ", // Njandama MCHP
    person: "nEenWmSyUEp",
    attributes: {
        firstName: "w75KJ2mc4zz",
        lastName: "zDhUuAYrxNC",
        gender: "cejWyOfXge6",
        birthDate: "gHGyrwKPzej",
        uniqueId: "lZGmxYbs97q",
    },
    childProgramme: { id: "IpHINAT79UW", birth: "A03MvHHogjR", postnatal: "ZzYYXq4fJie" },
    tbProgram: { id: "ur1Edk5Oe2n", labMonitoring: "EPEcjy3FWmI" },
    // Its stage "First antenatal care visit" blocks the entry form once completed.
    rmnch: { id: "WSGAb5XwJ3Y", firstAntenatalVisit: "WZbXY0S00lP" },
    // A user group that can write the data of the three programs.
    dataWriters: "Kk12LkEWtXp",
} as const;

export const keptNote = "Note kept by the move";
// More than one page of the repository's event reads (50).
const labMonitoringEvents = 60;

export type Credentials = Readonly<{ username: string; password: string }>;

type Raw = Record<string, unknown>;

const uidChars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const uid = (): string =>
    [uidChars.slice(0, 52), ...Array.from({ length: 10 }, () => uidChars)]
        .map(chars => chars[randomInt(chars.length)])
        .join("");

const today = new Date().toISOString().slice(0, 10);
const { origin, attributes } = sierraLeone;

const event = (
    program: string,
    programStage: string,
    status: "ACTIVE" | "COMPLETED",
    id: string = uid()
): Raw => ({ event: id, program, programStage, orgUnit: origin, occurredAt: today, status });

const enrollment = (
    id: string,
    program: string,
    values: Readonly<Record<string, string>>,
    events: ReadonlyArray<Raw>,
    extra: Raw = {}
): Raw => ({
    enrollment: id,
    program,
    orgUnit: origin,
    enrolledAt: today,
    occurredAt: today,
    status: "ACTIVE",
    attributes: Object.entries(values).map(([attribute, value]) => ({ attribute, value })),
    events,
    ...extra,
});

const asError = (step: string, error: unknown): Error => {
    const body = (error as { response?: { data?: unknown } }).response?.data;
    return new Error(`${step}: ${body ? JSON.stringify(body) : String(error)}`);
};

/**
 * Two TEIs and two users of its own for each run, so runs never collide and leave nothing behind:
 * - `twoPrograms`, enrolled in the Child Programme (with followUp, a note and one active event)
 *   and in the TB program, 62 events in all, moved by a user without F_UNCOMPLETE_EVENT;
 * - `lockedStage`, with a completed event in a stage that blocks its entry form, moved by a user
 *   with F_UNCOMPLETE_EVENT.
 */
export const sierraLeoneSeed = () => {
    const run = uid().toLowerCase();
    const password = `Move-${randomUUID()}-9`;
    const user = (username: string) => ({
        id: uid(),
        username,
        password,
        firstName: "Move",
        surname: `Integration test ${run}`,
    });
    const moveUser = user(`move_it_${run}`);
    const uncompleteUser = user(`move_it_uncomplete_${run}`);
    const roles = [
        {
            id: uid(),
            name: `Move integration test ${run}`,
            authorities: moveRole.authorities.filter(name => name !== "F_UNCOMPLETE_EVENT"),
        },
        {
            id: uid(),
            name: `Move integration test uncomplete ${run}`,
            authorities: moveRole.authorities,
        },
    ] as const;
    const orgUnits = [{ id: origin }, { id: sierraLeone.destination }];

    const name = { [attributes.firstName]: "move-it", [attributes.lastName]: run };
    const twoPrograms = {
        teiId: uid(),
        enrollmentA: uid(),
        programA: sierraLeone.childProgramme.id,
        programB: sierraLeone.tbProgram.id,
    };
    const childEvents = [
        event(twoPrograms.programA, sierraLeone.childProgramme.birth, "COMPLETED"),
        event(twoPrograms.programA, sierraLeone.childProgramme.postnatal, "ACTIVE"),
    ];
    const tbEvents = Array.from({ length: labMonitoringEvents }, () =>
        event(twoPrograms.programB, sierraLeone.tbProgram.labMonitoring, "COMPLETED")
    );
    const lockedStage = { teiId: uid(), program: sierraLeone.rmnch.id, event: uid() };

    const trackedEntity = (id: string, enrollments: ReadonlyArray<Raw>): Raw => ({
        trackedEntity: id,
        trackedEntityType: sierraLeone.person,
        orgUnit: origin,
        enrollments,
    });
    const teiIds = [twoPrograms.teiId, lockedStage.teiId];

    const create = async (admin: D2Api): Promise<void> => {
        // Generic: d2-api has no endpoint to generate an attribute value.
        const { value: uniqueId } = await admin
            .get<{ value: string }>(`/trackedEntityAttributes/${attributes.uniqueId}/generate`)
            .getData();
        const trackedEntities = [
            trackedEntity(twoPrograms.teiId, [
                enrollment(twoPrograms.enrollmentA, twoPrograms.programA, name, childEvents, {
                    followUp: true,
                    notes: [{ value: keptNote }],
                }),
                enrollment(
                    uid(),
                    twoPrograms.programB,
                    { ...name, [attributes.gender]: "Female" },
                    tbEvents
                ),
            ]),
            trackedEntity(lockedStage.teiId, [
                enrollment(
                    uid(),
                    lockedStage.program,
                    {
                        ...name,
                        [attributes.birthDate]: "1990-01-01",
                        [attributes.uniqueId]: uniqueId,
                    },
                    [
                        event(
                            lockedStage.program,
                            sierraLeone.rmnch.firstAntenatalVisit,
                            "COMPLETED",
                            lockedStage.event
                        ),
                    ]
                ),
            ]),
        ];
        // Generic: d2-api's api.tracker.post types each note with the fields the server assigns.
        await admin
            .post("/tracker", { async: false, importStrategy: "CREATE" }, { trackedEntities })
            .getData()
            .catch(error => Promise.reject(asError("seeding the TEIs", error)));

        const users = [
            { ...moveUser, userRoles: [{ id: roles[0].id }] },
            { ...uncompleteUser, userRoles: [{ id: roles[1].id }] },
        ].map(user => ({
            ...user,
            organisationUnits: orgUnits,
            teiSearchOrganisationUnits: orgUnits,
            dataViewOrganisationUnits: orgUnits,
        }));
        await admin.metadata
            .post({ userRoles: [...roles], users }, { atomicMode: "ALL" })
            .getData()
            .catch(error => Promise.reject(asError("creating the users", error)));
        await Promise.all(
            users.map(user =>
                // Generic: d2-api has no endpoint to add a user to a group.
                admin
                    .post(`/userGroups/${sierraLeone.dataWriters}/users/${user.id}`, {}, {})
                    .getData()
            )
        );
    };

    /** Deletes the TEIs, their pending records, the users and their roles, whatever exists. */
    const remove = async (admin: D2Api): Promise<void> => {
        const steps = await Promise.allSettled([
            admin
                .post(
                    "/tracker",
                    { async: false, importStrategy: "DELETE" },
                    { trackedEntities: teiIds.map(id => ({ trackedEntity: id })) }
                )
                .getData(),
            ...teiIds.map(id => admin.dataStore("ocba-move-tei").delete(`pending-${id}`).getData()),
        ]);
        // A role is only deleted once no user holds it, so users and roles go in two requests.
        const deleteMetadata = (step: string, objects: Parameters<D2Api["metadata"]["post"]>[0]) =>
            admin.metadata
                .post(objects, { importStrategy: "DELETE" })
                .getData()
                .then(
                    () => undefined,
                    error => asError(step, error)
                );
        const users = await deleteMetadata("deleting the users", {
            users: [moveUser, uncompleteUser].map(({ id }) => ({ id })),
        });
        const userRoles = await deleteMetadata("deleting the roles", {
            userRoles: roles.map(({ id }) => ({ id })),
        });
        const failures = [
            ...steps.flatMap(step =>
                step.status === "rejected" ? [asError("deleting the TEIs", step.reason)] : []
            ),
            ...[users, userRoles].flatMap(failure => (failure ? [failure] : [])),
        ];
        if (failures.length > 0) throw new AggregateError(failures, "the seed was not removed");
    };

    return {
        moveUser: { username: moveUser.username, password },
        uncompleteUser: { username: uncompleteUser.username, password },
        twoPrograms: { ...twoPrograms, events: childEvents.length + tbEvents.length },
        lockedStage,
        create,
        remove,
    };
};
