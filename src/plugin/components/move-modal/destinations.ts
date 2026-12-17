import { MoveContext, validDestinations } from "../../../domain/entities/MoveContext";
import i18n from "../../i18n";
import { OrgUnitId, ProgramId } from "../../../domain/entities/Ref";
import { OrgUnit, pathIdsOf } from "../../../domain/entities/Tracker";

/** The program's valid destinations, by name. */
export const destinationOptions = (
    context: MoveContext,
    program: ProgramId,
    captureRoots: ReadonlyArray<OrgUnitId>
): ReadonlyArray<OrgUnit> =>
    [...validDestinations(context, program, captureRoots)].sort((a, b) =>
        a.name.localeCompare(b.name)
    );

export type Origin = Readonly<{ orgUnit: OrgUnit; suffix: string }>;

/** An origin that is also a destination gathers the program's enrollments there, so it is not labelled "current". */
export const originsOfProgram = (
    context: MoveContext,
    program: ProgramId,
    options: ReadonlyArray<OrgUnit>
): ReadonlyArray<Origin> => {
    const enrollments = context.enrollments.filter(enrollment => enrollment.program === program);
    const selectable = new Set(options.map(orgUnit => orgUnit.id));

    return context.orgUnits.flatMap(orgUnit => {
        const here = enrollments.filter(enrollment => enrollment.orgUnit === orgUnit.id).length;
        if (here === 0) return [];
        const label = selectable.has(orgUnit.id)
            ? i18n.t("({{here}} of {{total}} enrollments here)", {
                  here,
                  total: enrollments.length,
              })
            : i18n.t("(current)");
        const suffix = ` ${label}`;
        return [{ orgUnit, suffix }];
    });
};

/**
 * OrganisationUnitTree compares paths that start at one of its roots (`/<root>/.../<id>`), not
 * the full paths the API returns, so a filter with full paths hides every root below the top.
 */
export const treePathsOf = (
    orgUnits: ReadonlyArray<OrgUnit>,
    captureRoots: ReadonlyArray<OrgUnitId>
): ReadonlyArray<string> =>
    orgUnits.flatMap(orgUnit => {
        const ids = pathIdsOf(orgUnit);
        return captureRoots.flatMap(root => {
            const rootIndex = ids.indexOf(root);
            return rootIndex === -1 ? [] : [`/${ids.slice(rootIndex).join("/")}`];
        });
    });

export const ancestorPathsOf = (paths: ReadonlyArray<string>): ReadonlyArray<string> => [
    ...new Set(
        paths.flatMap(path => {
            const ids = path.split("/").filter(id => id !== "");
            return ids.slice(0, -1).map((_, index) => `/${ids.slice(0, index + 1).join("/")}`);
        })
    ),
];

/** More search matches than this stay collapsed: opening them all would make the tree query DHIS2 for each node on the way. */
export const maxRevealedMatches = 20;

export type TreeView = Readonly<{
    searchText: string;
    matching: ReadonlyArray<OrgUnit>;
    origins: ReadonlyArray<OrgUnit>;
    selected: ReadonlyArray<OrgUnit>;
}>;

/**
 * The org units whose ancestors the tree opens when it mounts. Every node the tree shows asks DHIS2
 * for its data, and a program can be assigned to hundreds of org units (183 in one MSF capture
 * scope), so it opens the way to the origin and the chosen destination, or to a few search matches.
 */
export const revealedOrgUnits = (view: TreeView): ReadonlyArray<OrgUnit> => {
    if (view.searchText === "") return [...view.origins, ...view.selected];
    return view.matching.length <= maxRevealedMatches ? view.matching : [];
};
