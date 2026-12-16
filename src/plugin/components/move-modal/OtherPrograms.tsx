import i18n from "../../i18n";
import { SingleSelect, SingleSelectOption } from "@dhis2/ui";
import React from "react";
import { MoveContext } from "../../../domain/entities/MoveContext";
import { OrgUnitId, ProgramId } from "../../../domain/entities/Ref";
import { destinationOptions, originsOf } from "./destinations";
import { listOf, Names } from "./names";
import { notMovableText } from "./problem-messages";

export const otherProgramsDataTest = "ocba-move-tei-other-programs";
export const otherProgramDataTest = (program: ProgramId): string =>
    `ocba-move-tei-other-program-${program}`;
export const doNotMoveLabel = (): string => i18n.t("Do not move");

// SingleSelect needs a string value for every option, and "" reads as "nothing selected".
const doNotMoveValue = "do-not-move";

const programStyle: React.CSSProperties = { padding: "8px 0", borderTop: "1px solid #e8edf2" };
const summaryStyle: React.CSSProperties = { color: "#4a5768", fontSize: 13, margin: "2px 0 6px" };

type OtherProgramsProps = Readonly<{
    context: MoveContext;
    currentProgram: ProgramId;
    captureRoots: ReadonlyArray<OrgUnitId>;
    destinations: ReadonlyMap<ProgramId, OrgUnitId>;
    names: Names;
    onChange: (program: ProgramId, orgUnit: OrgUnitId | undefined) => void;
}>;

export function OtherPrograms(props: OtherProgramsProps): React.ReactElement | null {
    const { context, currentProgram, captureRoots, destinations, names, onChange } = props;
    const programs = [...new Set(context.enrollments.map(enrollment => enrollment.program))].filter(
        program => program !== currentProgram
    );
    if (programs.length === 0) return null;

    return (
        <section data-test={otherProgramsDataTest}>
            <h3>{i18n.t("Other programs")}</h3>
            <p>
                {programs.length === 1
                    ? i18n.t(
                          "This record is also enrolled in 1 other program. Each service has its own organisation units, so choose a destination for it or leave it where it is."
                      )
                    : i18n.t(
                          "This record is also enrolled in {{programs}} other programs. Each service has its own organisation units, so choose a destination for each one or leave it where it is.",
                          { programs: programs.length }
                      )}
            </p>
            {programs.map(program => {
                const enrollments = context.enrollments.filter(
                    enrollment => enrollment.program === program
                );
                const events = enrollments.reduce(
                    (total, enrollment) => total + enrollment.events.length,
                    0
                );
                const origin = listOf(originsOf(context, program).map(names.orgUnit));
                const notMovable = context.notMovable.find(flagged => flagged.program === program);
                const options = destinationOptions(context, program, captureRoots);

                return (
                    <div
                        key={program}
                        style={programStyle}
                        data-test={otherProgramDataTest(program)}
                    >
                        <strong>{names.program(program)}</strong>
                        <p style={summaryStyle}>
                            {i18n.t("{{enrollments}} · {{events}} · at {{origin}}", {
                                enrollments:
                                    enrollments.length === 1
                                        ? i18n.t("1 enrollment")
                                        : i18n.t("{{enrollments}} enrollments", {
                                              enrollments: enrollments.length,
                                          }),
                                events:
                                    events === 1
                                        ? i18n.t("1 event")
                                        : i18n.t("{{events}} events", { events }),
                                origin,
                            })}
                        </p>
                        {notMovable ? (
                            <p>
                                {i18n.t("Cannot be moved. {{reason}} It will stay at {{origin}}.", {
                                    reason: notMovableText(program, notMovable.reason, names),
                                    origin,
                                })}
                            </p>
                        ) : (
                            <SingleSelect
                                dense
                                selected={destinations.get(program) ?? doNotMoveValue}
                                onChange={({ selected }) =>
                                    onChange(
                                        program,
                                        selected === doNotMoveValue ? undefined : selected
                                    )
                                }
                            >
                                {[
                                    <SingleSelectOption
                                        key={doNotMoveValue}
                                        value={doNotMoveValue}
                                        label={doNotMoveLabel()}
                                    />,
                                    ...options.map(orgUnit => (
                                        <SingleSelectOption
                                            key={orgUnit.id}
                                            value={orgUnit.id}
                                            label={orgUnit.name}
                                        />
                                    )),
                                ]}
                            </SingleSelect>
                        )}
                    </div>
                );
            })}
        </section>
    );
}
