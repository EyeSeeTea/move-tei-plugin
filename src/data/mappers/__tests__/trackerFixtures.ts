import { MovePlan } from "../../../domain/entities/MovePlan";
import { parseEnrollment, parseEvent, parseTrackedEntity, TrackerRead } from "../D2Tracker";
import readT20 from "./fixtures/read-T20.json";
import readT28 from "./fixtures/read-T28.json";

type ReadFixture = Readonly<{
    trackedEntity: unknown;
    enrollments: ReadonlyArray<unknown>;
    events: ReadonlyArray<unknown>;
}>;

const parseRead = (fixture: ReadFixture): TrackerRead => ({
    trackedEntity: parseTrackedEntity(fixture.trackedEntity),
    enrollments: fixture.enrollments.map(parseEnrollment),
    events: fixture.events.map(parseEvent),
});

export const t20 = parseRead(readT20);
export const t28 = parseRead(readT28);

export const destination = "OrgUnitDest1";

export const planAllTo = (read: TrackerRead, to: string = destination): MovePlan => {
    const [first, ...rest] = read.enrollments.map(enrollment => ({
        program: enrollment.program,
        enrollment: enrollment.enrollment,
        from: enrollment.orgUnit,
        to,
        events: read.events
            .filter(event => event.enrollment === enrollment.enrollment)
            .map(event => event.event),
    }));
    if (!first) throw new Error("the fixture has no enrollment");
    return {
        trackedEntity: read.trackedEntity.trackedEntity,
        currentProgram: first.program,
        trackedEntityOrgUnit: { from: read.trackedEntity.orgUnit, to },
        moves: [first, ...rest],
    };
};
