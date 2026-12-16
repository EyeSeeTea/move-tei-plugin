import { MoveContext } from "../../../domain/entities/MoveContext";
import { Id, OrgUnitId, ProgramId } from "../../../domain/entities/Ref";
import { TrackerEvent } from "../../../domain/entities/Tracker";

export type Names = Readonly<{
    program: (id: ProgramId) => string;
    orgUnit: (id: OrgUnitId) => string;
    event: (id: Id) => string;
}>;

const eventName = (event: TrackerEvent): string =>
    event.occurredAt
        ? `${event.stageName}, ${event.occurredAt.slice(0, "yyyy-mm-dd".length)}`
        : event.stageName;

export const namesOf = (context: MoveContext): Names => {
    const programNames = new Map(context.programs.map(program => [program.id, program.name]));
    const orgUnitNames = new Map(context.orgUnits.map(orgUnit => [orgUnit.id, orgUnit.name]));
    const eventNames = new Map(
        context.enrollments.flatMap(enrollment =>
            enrollment.events.map(event => [event.id, eventName(event)] as const)
        )
    );

    return {
        program: id => programNames.get(id) ?? id,
        orgUnit: id => orgUnitNames.get(id) ?? id,
        event: id => eventNames.get(id) ?? id,
    };
};

export const listOf = (items: ReadonlyArray<string>): string => [...new Set(items)].join(", ");
