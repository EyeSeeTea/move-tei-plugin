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
import { MovePlan } from "../../../domain/entities/MovePlan";
import { listOf, Names } from "./names";

export const previewSummaryDataTest = "ocba-move-tei-summary";

type PreviewSummaryProps = Readonly<{ plan: MovePlan; names: Names }>;

export function PreviewSummary({ plan, names }: PreviewSummaryProps): React.ReactElement {
    const programs = [...new Set(plan.moves.map(move => move.program))].map(program => {
        const moves = plan.moves.filter(move => move.program === program);
        return {
            program,
            from: listOf(moves.map(move => names.orgUnit(move.from))),
            to: listOf(moves.map(move => names.orgUnit(move.to))),
            enrollments: moves.length,
            events: moves.reduce((total, move) => total + move.events.length, 0),
        };
    });

    return (
        <div data-test={previewSummaryDataTest}>
            <p>
                {i18n.t("Registering unit")}: {names.orgUnit(plan.trackedEntityOrgUnit.from)} →{" "}
                {names.orgUnit(plan.trackedEntityOrgUnit.to)}
            </p>
            <DataTable>
                <DataTableHead>
                    <DataTableRow>
                        <DataTableColumnHeader>{i18n.t("Program")}</DataTableColumnHeader>
                        <DataTableColumnHeader>{i18n.t("From")}</DataTableColumnHeader>
                        <DataTableColumnHeader>{i18n.t("To")}</DataTableColumnHeader>
                        <DataTableColumnHeader>{i18n.t("Enrollments")}</DataTableColumnHeader>
                        <DataTableColumnHeader>{i18n.t("Events")}</DataTableColumnHeader>
                    </DataTableRow>
                </DataTableHead>
                <DataTableBody>
                    {programs.map(row => (
                        <DataTableRow key={row.program}>
                            <DataTableCell>{names.program(row.program)}</DataTableCell>
                            <DataTableCell>{row.from}</DataTableCell>
                            <DataTableCell>{row.to}</DataTableCell>
                            <DataTableCell>{row.enrollments}</DataTableCell>
                            <DataTableCell>{row.events}</DataTableCell>
                        </DataTableRow>
                    ))}
                </DataTableBody>
            </DataTable>
            <p>{i18n.t("Every event of each enrollment is moved, whatever its status.")}</p>
        </div>
    );
}
