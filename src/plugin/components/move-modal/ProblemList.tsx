import i18n from "../../i18n";
import {
    DataTable,
    DataTableBody,
    DataTableCell,
    DataTableColumnHeader,
    DataTableHead,
    DataTableRow,
} from "@dhis2/ui";
import React from "react";
import { MoveProblem } from "../../../domain/entities/MoveProblem";
import { Names } from "./names";
import { Authorities, problemBlocks, ProblemStep } from "./problem-messages";

export const problemListDataTest = "ocba-move-tei-problems";

const blockStyle: React.CSSProperties = { margin: "8px 0 12px" };

type ProblemListProps = Readonly<{
    problems: ReadonlyArray<MoveProblem>;
    names: Names;
    authorities: Authorities;
    step: ProblemStep;
}>;

export function ProblemList({
    problems,
    names,
    authorities,
    step,
}: ProblemListProps): React.ReactElement {
    return (
        <div data-test={problemListDataTest}>
            {problemBlocks(problems, names, authorities, step).map(block => (
                <div key={block.text} style={blockStyle}>
                    <p>{block.text}</p>
                    {block.events.length > 0 && (
                        <DataTable layout="fixed">
                            <DataTableHead>
                                <DataTableRow>
                                    <DataTableColumnHeader>{i18n.t("Event")}</DataTableColumnHeader>
                                    <DataTableColumnHeader>
                                        {i18n.t("Program")}
                                    </DataTableColumnHeader>
                                    <DataTableColumnHeader>
                                        {i18n.t("Reason")}
                                    </DataTableColumnHeader>
                                </DataTableRow>
                            </DataTableHead>
                            <DataTableBody>
                                {block.events.map(row => (
                                    <DataTableRow key={row.id}>
                                        <DataTableCell>{row.event}</DataTableCell>
                                        <DataTableCell>{row.program}</DataTableCell>
                                        <DataTableCell>{row.detail}</DataTableCell>
                                    </DataTableRow>
                                ))}
                            </DataTableBody>
                        </DataTable>
                    )}
                </div>
            ))}
        </div>
    );
}
