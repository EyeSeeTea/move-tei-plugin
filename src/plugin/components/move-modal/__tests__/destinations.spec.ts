import { describe, expect, it } from "vitest";
import {
    ancestorPathsOf,
    destinationOptions,
    maxRevealedMatches,
    revealedOrgUnits,
    treePathsOf,
} from "../destinations";
import {
    captureRoot,
    mh,
    mhDestination,
    mhUnit,
    moveContext,
    ngelehun,
    njandama,
    outsideScope,
    sv,
} from "./moveModalFixtures";

const deepUnit = {
    id: "OrgUnitDeep",
    name: "Deep clinic",
    path: "/CountryRoot/DistrictUnit/ChiefdomUnit/OrgUnitDeep",
};

describe("destinationOptions", () => {
    it("offers the program's assigned org units inside the capture scope, except where its enrollments are", () => {
        expect([
            destinationOptions(moveContext(), sv, [captureRoot.id]),
            destinationOptions(moveContext(), mh, [captureRoot.id]),
        ]).toEqual([[njandama], [mhDestination]]);
    });

    it("keeps every org unit when the program's enrollments are in several of them", () => {
        const context = moveContext();
        const spread = moveContext({
            enrollments: [
                ...context.enrollments,
                { id: "EnrollSV002", program: sv, orgUnit: njandama.id, events: [] },
            ],
        });

        expect(
            destinationOptions(spread, sv, [captureRoot.id]).map(orgUnit => orgUnit.name)
        ).toEqual(["Ngelehun CHC", "Njandama MCHP"]);
    });

    it("offers an org unit below any capture root, sorted by name", () => {
        expect(
            destinationOptions(moveContext(), sv, [captureRoot.id, "OtherRoot01"]).map(
                orgUnit => orgUnit.name
            )
        ).toEqual(["Far away clinic", "Njandama MCHP"]);
    });

    it("offers nothing for a program without metadata", () => {
        expect(destinationOptions(moveContext({ programs: [] }), sv, [captureRoot.id])).toEqual([]);
    });
});

describe("treePathsOf", () => {
    it("starts each path at the capture root it is under, as OrganisationUnitTree expects", () => {
        expect(
            treePathsOf([deepUnit, ngelehun, outsideScope], ["DistrictUnit", captureRoot.id])
        ).toEqual(["/DistrictUnit/ChiefdomUnit/OrgUnitDeep", `/${captureRoot.id}/${ngelehun.id}`]);
    });

    it("gives one path per root when the roots are nested", () => {
        expect(treePathsOf([deepUnit], ["CountryRoot", "ChiefdomUnit"])).toEqual([
            "/CountryRoot/DistrictUnit/ChiefdomUnit/OrgUnitDeep",
            "/ChiefdomUnit/OrgUnitDeep",
        ]);
    });
});

describe("ancestorPathsOf", () => {
    it("lists every ancestor once, without the org units themselves", () => {
        expect(
            ancestorPathsOf([
                "/CountryRoot/DistrictUnit/OrgUnitDeep",
                "/CountryRoot/DistrictUnit/OrgUnitNear",
                `/${captureRoot.id}/${mhUnit.id}`,
            ])
        ).toEqual(["/CountryRoot", "/CountryRoot/DistrictUnit", `/${captureRoot.id}`]);
    });
});

describe("revealedOrgUnits", () => {
    const view = {
        searchText: "",
        matching: [njandama, mhDestination, deepUnit],
        origins: [ngelehun],
        selected: [],
    };
    const manyMatches = Array.from({ length: maxRevealedMatches + 1 }, (_, index) => ({
        ...deepUnit,
        id: `OrgUnit${String(index).padStart(5, "0")}`,
    }));

    it("opens only the way to the origin when nothing is searched, not to every destination", () => {
        expect(revealedOrgUnits(view)).toEqual([ngelehun]);
    });

    it("also opens the way to the chosen destination, so going back shows it", () => {
        expect(revealedOrgUnits({ ...view, selected: [njandama] })).toEqual([ngelehun, njandama]);
    });

    it("opens the way to each match of a narrow search", () => {
        expect(revealedOrgUnits({ ...view, searchText: "clinic", matching: [deepUnit] })).toEqual([
            deepUnit,
        ]);
    });

    it("leaves a broad search collapsed", () => {
        expect(revealedOrgUnits({ ...view, searchText: "o", matching: manyMatches })).toEqual([]);
    });
});
