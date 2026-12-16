import i18n from "../../i18n";
import { Input, OrganisationUnitTree } from "@dhis2/ui";
import React from "react";
import { OrgUnitId } from "../../../domain/entities/Ref";
import { OrgUnit } from "../../../domain/entities/Tracker";
import {
    ancestorPathsOf,
    maxRevealedMatches,
    Origin,
    revealedOrgUnits,
    treePathsOf,
} from "./destinations";

export const destinationTreeDataTest = "ocba-move-tei-destination-tree";
export const destinationSearchDataTest = "ocba-move-tei-destination-search";

type DestinationPickerProps = Readonly<{
    options: ReadonlyArray<OrgUnit>;
    origins: ReadonlyArray<Origin>;
    captureRoots: ReadonlyArray<OrgUnitId>;
    selected: OrgUnitId | undefined;
    onSelect: (orgUnit: OrgUnitId) => void;
}>;

export function DestinationPicker(props: DestinationPickerProps): React.ReactElement {
    const { options, origins, captureRoots, selected, onSelect } = props;
    const [search, setSearch] = React.useState("");

    const searchText = search.trim().toLowerCase();
    const matching = options.filter(orgUnit => orgUnit.name.toLowerCase().includes(searchText));
    const shownOrigins = searchText === "" ? origins.map(origin => origin.orgUnit) : [];
    const filter = treePathsOf([...matching, ...shownOrigins], captureRoots);
    const selectable = new Set(options.map(orgUnit => orgUnit.id));
    const suffixes = new Map(origins.map(origin => [origin.orgUnit.id, origin.suffix]));
    const selectedOrgUnits = options.filter(orgUnit => orgUnit.id === selected);
    const selectedPaths = treePathsOf(selectedOrgUnits, captureRoots);
    const revealed = revealedOrgUnits({
        searchText,
        matching,
        origins: origins.map(origin => origin.orgUnit),
        selected: selectedOrgUnits,
    });

    return (
        <div>
            <Input
                dense
                dataTest={destinationSearchDataTest}
                placeholder={i18n.t("Search organisation units")}
                value={search}
                onChange={({ value }) => setSearch(value ?? "")}
            />
            {matching.length > maxRevealedMatches && searchText !== "" && (
                <p>
                    {i18n.t(
                        "{{matches}} organisation units match. Open the tree or keep typing to narrow it down.",
                        { matches: matching.length }
                    )}
                </p>
            )}
            {filter.length === 0 ? (
                <p>
                    {i18n.t('No organisation unit matches "{{search}}".', {
                        search: search.trim(),
                    })}
                </p>
            ) : (
                <OrganisationUnitTree
                    // The tree reads initiallyExpanded once, so a new search mounts a new tree.
                    key={searchText}
                    dataTest={destinationTreeDataTest}
                    roots={[...captureRoots]}
                    filter={[...filter]}
                    initiallyExpanded={[...ancestorPathsOf(treePathsOf(revealed, captureRoots))]}
                    selected={[...selectedPaths]}
                    singleSelection
                    renderNodeLabel={({ node, label }) => `${label}${suffixes.get(node.id) ?? ""}`}
                    onChange={({ id }) => {
                        if (selectable.has(id)) onSelect(id);
                    }}
                />
            )}
        </div>
    );
}
